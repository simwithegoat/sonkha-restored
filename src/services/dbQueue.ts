import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { api, ApiError, ContributionItem } from './api';
import { devStorage } from './devStorage';

// Phase A.3 (Finding 4): precise upload-error classification. The previous
// catch path matched on message text (and checked err.status on errors that
// never carried one), so HTTP semantics were lost: terminal 4xx payloads
// became "retryable", and every 429 — including transient capacity/rate
// limits — was treated as terminal. Classification now uses the structured
// ApiError status/code and maps to the queue's existing lifecycle states:
//   - failed_terminal:        401/403 (needs re-join), 429 GUEST_LIMIT_REACHED
//                             (needs user action), 400/404/413/415 and other
//                             4xx (payload will never be accepted). Only an
//                             explicit user retry re-queues these — no loops.
//   - failed_retryable:       409 (reservation released — the A.2 fresh-
//                             reservation recovery recovers on retry), 429
//                             capacity/rate, 408, 5xx, unknown throws.
//   - waiting_for_connection: network failures / offline — retried on reconnect.
export type UploadStage = 'intent' | 'confirm';
export type QueueErrorOutcome = 'failed_terminal' | 'failed_retryable' | 'waiting_for_connection';

export function classifyUploadError(err: unknown, _stage: UploadStage = 'intent'): { outcome: QueueErrorOutcome; message: string } {
  const status = err instanceof ApiError ? err.status : (err as { status?: unknown })?.status;
  const code = err instanceof ApiError ? err.code : (err as { code?: unknown })?.code;
  const message = (err instanceof Error ? err.message : String(err)) || 'Upload failed.';

  if (typeof status !== 'number') {
    // navigator.onLine is only a reliable offline signal when it is an
    // explicit `false` (browser); Node's navigator has no onLine property.
    const offline = typeof navigator !== 'undefined' && (navigator as { onLine?: boolean }).onLine === false;
    if (offline || /Failed to fetch|NetworkError|Network request failed|fetch failed/i.test(message)) {
      return { outcome: 'waiting_for_connection', message: 'Waiting for network connection.' };
    }
    return { outcome: 'failed_retryable', message };
  }

  if (status === 401 || status === 403) {
    return { outcome: 'failed_terminal', message: `${message} (authentication or permission required — re-join the event and retry)` };
  }
  if (status === 409) {
    return { outcome: 'failed_retryable', message: `${message} (reservation released — retrying will create a fresh reservation)` };
  }
  if (status === 429) {
    return code === 'GUEST_LIMIT_REACHED'
      ? { outcome: 'failed_terminal', message }
      : { outcome: 'failed_retryable', message };
  }
  if (status >= 500 || status === 408) {
    return { outcome: 'failed_retryable', message };
  }
  return { outcome: 'failed_terminal', message };
}

export type PhotoLifecycleState =
  | 'selected'
  | 'queued'
  | 'uploading'
  | 'waiting_for_connection'
  | 'failed_retryable'
  | 'failed_terminal'
  | 'accepted'
  | 'deleted';

// Backwards compatibility alias
export type QueueItemStatus = PhotoLifecycleState | 'local';

export interface LocalPhotoQueueItem {
  id: string; // Stable client operation ID
  eventId: string;
  guestToken?: string;
  guestSessionId?: string;
  contributorName?: string;
  contributorRole?: 'guest' | 'manager' | 'owner';
  userId?: string;
  idempotencyKey: string; // Stable idempotency key for retries
  dataUrl: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  caption?: string;
  status: QueueItemStatus;
  errorMessage?: string;
  attempts: number;
  createdAt: number;
  updatedAt?: number;
  acceptedContributionId?: string; // Stable authoritative server contribution ID
  acceptedAt?: string;
}

interface SonkhaDBSchema extends DBSchema {
  upload_queue: {
    key: string;
    value: LocalPhotoQueueItem;
    indexes: {
      'by-event': string;
      'by-status': string;
      'by-guest-session': string;
      'by-user': string;
    };
  };
}

const DB_NAME = 'sonkha-local-cache';
const DB_VERSION = 2;

class QueueService {
  private dbPromise: Promise<IDBPDatabase<SonkhaDBSchema>> | null = null;
  private isProcessing = false;
  private hasQueuedWork = false;
  private listeners: Set<(items: LocalPhotoQueueItem[]) => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        console.log('[Sonkha Queue] Network restored. Resuming pending uploads.');
        this.resumePendingUploads();
      });
      window.addEventListener('offline', () => {
        this.markOfflinePending();
      });
      this.recoverStrandedUploads();
    }
  }

  private async resumePendingUploads() {
    try {
      const db = await this.getDB();
      const items = await db.getAll('upload_queue');
      let changed = false;
      for (const item of items) {
        if (item.status === 'waiting_for_connection') {
          item.status = 'queued';
          item.errorMessage = undefined;
          item.updatedAt = Date.now();
          await db.put('upload_queue', item);
          changed = true;
        }
      }
      if (changed) {
        await this.notifyListeners();
        this.processQueue();
      }
    } catch (err) {
      console.warn('[Sonkha Queue] Error resuming pending uploads:', err);
    }
  }

  private async recoverStrandedUploads() {
    try {
      const db = await this.getDB();
      const items = await db.getAll('upload_queue');
      let changed = false;
      for (const item of items) {
        if (item.status === 'uploading') {
          item.status = 'queued';
          item.updatedAt = Date.now();
          await db.put('upload_queue', item);
          changed = true;
        }
      }
      if (changed) {
        await this.notifyListeners();
        this.processQueue();
      }
    } catch {
      // Ignored
    }
  }

  private async getDB(): Promise<IDBPDatabase<SonkhaDBSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<SonkhaDBSchema>(DB_NAME, DB_VERSION, {
        upgrade(db, oldVersion, newVersion, transaction) {
          let store;
          if (!db.objectStoreNames.contains('upload_queue')) {
            store = db.createObjectStore('upload_queue', { keyPath: 'id' });
          } else {
            store = transaction.objectStore('upload_queue');
          }
          if (!store.indexNames.contains('by-event')) {
            store.createIndex('by-event', 'eventId');
          }
          if (!store.indexNames.contains('by-status')) {
            store.createIndex('by-status', 'status');
          }
          if (!store.indexNames.contains('by-guest-session')) {
            store.createIndex('by-guest-session', 'guestSessionId');
          }
          if (!store.indexNames.contains('by-user')) {
            store.createIndex('by-user', 'userId');
          }
        },
      });
    }
    return this.dbPromise;
  }

  public subscribe(callback: (items: LocalPhotoQueueItem[]) => void): () => void {
    this.listeners.add(callback);
    this.getAllItems().then(items => callback(items));
    return () => {
      this.listeners.delete(callback);
    };
  }

  private async notifyListeners() {
    const items = await this.getAllItems();
    this.listeners.forEach(cb => {
      try {
        cb(items);
      } catch (err) {
        console.error('[Sonkha Queue] Listener error:', err);
      }
    });
  }

  public async getAllItems(): Promise<LocalPhotoQueueItem[]> {
    try {
      const db = await this.getDB();
      return await db.getAll('upload_queue');
    } catch (err) {
      console.warn('[Sonkha Queue] IndexedDB unavailable:', err);
      return [];
    }
  }

  public async getItemsForEvent(eventId: string): Promise<LocalPhotoQueueItem[]> {
    const items = await this.getAllItems();
    return items.filter(i => i.eventId === eventId && i.status !== 'deleted');
  }

  private async markOfflinePending() {
    try {
      const db = await this.getDB();
      const items = await db.getAll('upload_queue');
      let changed = false;
      for (const item of items) {
        if (item.status === 'queued' || item.status === 'uploading' || item.status === 'local') {
          item.status = 'waiting_for_connection';
          await db.put('upload_queue', item);
          changed = true;
        }
      }
      if (changed) await this.notifyListeners();
    } catch (err) {
      console.warn('[Sonkha Queue] Error updating offline items:', err);
    }
  }

  /**
   * Authoritative single upload pipeline for a single photo
   */
  public async submitPhoto(
    eventId: string,
    fileOrData: File | { dataUrl: string; name: string; type: string; size: number; width?: number; height?: number },
    options: {
      guestToken?: string;
      guestSessionId?: string;
      caption?: string;
      contributorName?: string;
      contributorRole?: 'guest' | 'manager' | 'owner';
      userId?: string;
    } = {}
  ): Promise<LocalPhotoQueueItem> {
    const db = await this.getDB();
    const clientOpId = `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const idempotencyKey = `idem-${clientOpId}`;

    let dataUrl: string;
    let fileName: string;
    let mimeType: string;
    let byteSize: number;
    let width = 1200;
    let height = 900;

    if (fileOrData instanceof File) {
      dataUrl = await this.fileToDataUrl(fileOrData);
      fileName = fileOrData.name;
      mimeType = fileOrData.type || 'image/jpeg';
      byteSize = fileOrData.size;
    } else {
      dataUrl = fileOrData.dataUrl;
      fileName = fileOrData.name;
      mimeType = fileOrData.type || 'image/jpeg';
      byteSize = fileOrData.size;
      if (fileOrData.width) width = fileOrData.width;
      if (fileOrData.height) height = fileOrData.height;
    }

    const effectiveRole: 'guest' | 'manager' | 'owner' = options.contributorRole || 'guest';
    const isHost = effectiveRole === 'owner' || effectiveRole === 'manager';

    let effectiveGuestSessionId = options.guestSessionId;
    let effectiveUserId = options.userId;

    if (!isHost) {
      if (!effectiveGuestSessionId && typeof window !== 'undefined') {
        const stored = devStorage.getGuestSession(eventId);
        if (stored) effectiveGuestSessionId = stored.id;
      }
      if (!effectiveGuestSessionId) {
        effectiveGuestSessionId = `guest-session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      }
      effectiveUserId = undefined;
    } else {
      effectiveGuestSessionId = undefined;
      if (!effectiveUserId && typeof window !== 'undefined') {
        effectiveUserId = devStorage.getHostSession()?.id || 'host-owner';
      }
    }

    const item: LocalPhotoQueueItem = {
      id: clientOpId,
      eventId,
      guestToken: isHost ? undefined : options.guestToken,
      guestSessionId: effectiveGuestSessionId,
      contributorName: options.contributorName,
      contributorRole: effectiveRole,
      userId: effectiveUserId,
      idempotencyKey,
      dataUrl,
      fileName,
      mimeType,
      byteSize,
      width,
      height,
      caption: options.caption?.trim(),
      status: navigator.onLine ? 'queued' : 'waiting_for_connection',
      attempts: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // 1. Durably record queue reservation in IndexedDB
    await db.put('upload_queue', item);
    await this.notifyListeners();

    // 2. Trigger upload immediately via authoritative queue worker
    this.processQueue().catch(err => {
      console.warn('[Sonkha Queue] Background processing error:', err);
    });

    return item;
  }

  /**
   * Batch submission through the single authoritative pipeline with real progress tracking
   */
  public async submitBatch(
    eventId: string,
    items: Array<{
      fileOrData: File | { dataUrl: string; name: string; type: string; size: number; width?: number; height?: number };
      caption?: string;
    }>,
    options: {
      guestToken?: string;
      guestSessionId?: string;
      contributorName?: string;
      contributorRole?: 'guest' | 'manager' | 'owner';
      userId?: string;
      onProgress?: (p: { current: number; total: number; stage: string; item?: LocalPhotoQueueItem }) => void;
    } = {}
  ): Promise<{ results: LocalPhotoQueueItem[]; acceptedCount: number; failedCount: number }> {
    const results: LocalPhotoQueueItem[] = [];
    const total = items.length;

    for (let i = 0; i < total; i++) {
      const entry = items[i];
      options.onProgress?.({
        current: i + 1,
        total,
        stage: `Submitting photo ${i + 1} of ${total}...`,
      });

      const queueItem = await this.submitPhoto(eventId, entry.fileOrData, {
        guestToken: options.guestToken,
        guestSessionId: options.guestSessionId,
        caption: entry.caption,
        contributorName: options.contributorName,
        contributorRole: options.contributorRole,
        userId: options.userId,
      });

      results.push(queueItem);
    }

    // Await queue processing for this batch
    await this.processQueue();

    // Fetch latest states from database
    const db = await this.getDB();
    const finalItems: LocalPhotoQueueItem[] = [];
    let acceptedCount = 0;
    let failedCount = 0;

    for (const r of results) {
      const fresh = await db.get('upload_queue', r.id);
      if (fresh) {
        finalItems.push(fresh);
        if (fresh.status === 'accepted') acceptedCount++;
        else if (fresh.status === 'failed_retryable' || fresh.status === 'failed_terminal') failedCount++;
      } else {
        finalItems.push(r);
      }
    }

    return { results: finalItems, acceptedCount, failedCount };
  }

  /**
   * Enqueue photo with contributor role and context support
   */
  public async enqueuePhoto(
    eventId: string,
    file: File | { dataUrl: string; name: string; type: string; size: number; width?: number; height?: number },
    guestToken?: string,
    caption?: string,
    options: {
      contributorRole?: 'guest' | 'manager' | 'owner';
      contributorName?: string;
      userId?: string;
      guestSessionId?: string;
    } = {}
  ): Promise<LocalPhotoQueueItem> {
    return this.submitPhoto(eventId, file, {
      guestToken,
      caption,
      contributorRole: options.contributorRole,
      contributorName: options.contributorName,
      userId: options.userId,
      guestSessionId: options.guestSessionId,
    });
  }

  /**
   * Process a single item safely
   */
  private async processItem(item: LocalPhotoQueueItem, db: IDBPDatabase<SonkhaDBSchema>): Promise<void> {
    if (!item.dataUrl) {
      item.status = 'failed_terminal';
      item.errorMessage = 'Media data is missing';
      item.updatedAt = Date.now();
      await db.put('upload_queue', item);
      await this.notifyListeners();
      return;
    }

    try {
      item.status = 'uploading';
      item.attempts += 1;
      item.updatedAt = Date.now();
      await db.put('upload_queue', item);
      await this.notifyListeners();

      // Step 1: Request atomic upload intent on server
      const idempotencyKey = item.idempotencyKey || `idem-${item.id}`;
      const fileName = item.fileName || 'moment.jpg';
      const mimeType = item.mimeType || 'image/jpeg';
      const byteSize = item.byteSize || Math.round((item.dataUrl?.length || 0) * 0.75);

      const intent = await api.createUploadIntent({
        eventId: item.eventId,
        token: item.guestToken,
        guestSessionId: item.guestSessionId,
        contributorRole: item.contributorRole,
        contributorName: item.contributorName,
        userId: item.userId,
        idempotencyKey,
        fileName,
        mimeType,
        byteSize,
        width: item.width || 1200,
        height: item.height || 900,
        caption: item.caption,
      });

      if (!intent?.contributionId) {
        throw new Error(intent?.error || 'Server did not grant upload intent');
      }

      // Step 2: Confirm upload with real image bytes (Phase A.1: confirmation
      // now requires the owning guest's token — same body-token transport the
      // queue already uses for upload-intent and remove).
      const confirmation = await api.confirmUpload(
        intent.contributionId,
        item.dataUrl,
        item.width,
        item.height,
        item.guestToken
      );

      if (confirmation?.success) {
        item.status = 'accepted';
        item.acceptedContributionId = intent.contributionId;
        item.acceptedAt = confirmation.contribution?.acceptedAt || new Date().toISOString();
        item.errorMessage = undefined;
        item.updatedAt = Date.now();
        await db.put('upload_queue', item);

        // Reconcile into development storage so offline/local cache has matching ID, session, and role
        const contribItem: ContributionItem = {
          id: intent.contributionId,
          eventId: item.eventId,
          guestSessionId: item.guestSessionId,
          contributorName: item.contributorName || (item.contributorRole === 'owner' ? 'You (Host)' : 'Anonymous Guest'),
          contributorRole: item.contributorRole || 'guest',
          userId: item.userId,
          caption: item.caption,
          createdAt: new Date(item.createdAt).toISOString(),
          acceptedAt: item.acceptedAt,
          width: item.width,
          height: item.height,
          mediaUrl: confirmation.contribution?.mediaUrl || item.dataUrl,
          thumbnailUrl: confirmation.contribution?.mediaUrl || item.dataUrl,
          isOwn: item.contributorRole === 'guest',
        };
        devStorage.addContribution(item.eventId, contribItem);

        await this.notifyListeners();
      } else {
        throw new Error('Server declined confirmation');
      }
    } catch (err: any) {
      console.warn('[Sonkha Queue] Upload attempt paused for item:', item.id, err?.message || err);
      // Phase A.3 (Finding 4): classify by structured status/code — terminal
      // errors never re-enter the drain loop; transient ones stay retryable.
      const { outcome, message } = classifyUploadError(err);

      item.status = outcome;
      item.errorMessage = message;

      item.updatedAt = Date.now();
      await db.put('upload_queue', item);
      await this.notifyListeners();
    }
  }

  /**
   * Authoritative Queue Processor: drain-loop worker ensuring zero items are stranded
   */
  public async processQueue(): Promise<void> {
    if (this.isProcessing) {
      this.hasQueuedWork = true;
      return;
    }
    this.isProcessing = true;

    try {
      while (true) {
        if (!navigator.onLine) {
          await this.markOfflinePending();
          break;
        }

        const db = await this.getDB();
        const allItems = await db.getAll('upload_queue');
        // Only process items actively waiting to be uploaded ('queued' or 'local')
        const pendingItems = allItems.filter(
          i => i.status === 'queued' || i.status === 'local'
        );

        if (pendingItems.length === 0) {
          break; // Queue fully drained
        }

        // Process the next item in queue
        await this.processItem(pendingItems[0], db);
      }
    } finally {
      this.isProcessing = false;
      if (this.hasQueuedWork) {
        this.hasQueuedWork = false;
        setTimeout(() => this.processQueue(), 0);
      }
    }
  }

  /**
   * Retry a single failed contribution (reuses existing clientOpId and idempotencyKey)
   */
  public async retryItem(id: string) {
    const db = await this.getDB();
    const item = await db.get('upload_queue', id);
    if (item && (item.status === 'failed_retryable' || item.status === 'failed_terminal' || item.status === 'waiting_for_connection')) {
      item.status = navigator.onLine ? 'queued' : 'waiting_for_connection';
      item.errorMessage = undefined;
      item.updatedAt = Date.now();
      await db.put('upload_queue', item);
      await this.notifyListeners();
      this.processQueue();
    }
  }

  /**
   * Retry all retryable contributions for an event
   */
  public async retryAll(eventId: string) {
    const db = await this.getDB();
    const items = await db.getAll('upload_queue');
    let changed = false;
    for (const item of items) {
      if (item.eventId === eventId && (item.status === 'failed_retryable' || item.status === 'waiting_for_connection')) {
        item.status = navigator.onLine ? 'queued' : 'waiting_for_connection';
        item.errorMessage = undefined;
        item.updatedAt = Date.now();
        await db.put('upload_queue', item);
        changed = true;
      }
    }
    if (changed) {
      await this.notifyListeners();
      this.processQueue();
    }
  }

  /**
   * Explicitly remove a photo from queue and server (releases quota slot)
   */
  public async removeItem(id: string) {
    const db = await this.getDB();
    const item = await db.get('upload_queue', id);
    if (item) {
      if (item.acceptedContributionId) {
        try {
          await api.removeContribution(item.acceptedContributionId, item.guestToken);
        } catch (e) {
          console.warn('Server removal warning:', e);
        }
        devStorage.removeContribution(item.eventId, item.acceptedContributionId);
      }
      await db.delete('upload_queue', id);
      await this.notifyListeners();
    }
  }

  private fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
}

export const queueService = new QueueService();
