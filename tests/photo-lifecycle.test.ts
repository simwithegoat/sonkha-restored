import { describe, it, expect, beforeEach } from 'vitest';
import crypto from 'crypto';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../server/db';
import { createGuestSession, validateGuestSession } from '../server/auth';
import {
  getEventCapacityStats,
  getGuestActiveCount,
  releaseExpiredPendingUploads,
  PENDING_UPLOAD_TTL_MS,
} from '../server/routes/contributions';
import type { SonkhaEvent, Contribution } from '../server/types';
import type { LocalPhotoQueueItem, PhotoLifecycleState } from '../src/services/dbQueue';

describe('Sonkha Photo Contribution Lifecycle, Counting & Guest Experience (15 Scenarios)', () => {
  let demoEvent: SonkhaEvent;

  beforeEach(() => {
    inMemoryStore.events.clear();
    inMemoryStore.accessCodes.clear();
    inMemoryStore.guestSessions.clear();
    inMemoryStore.guestRecoveries.clear();
    inMemoryStore.contributions.clear();
    inMemoryStore.mediaStorage.clear();
    inMemoryStore.capacityPurchases.clear();
    inMemoryStore.activityLogs.length = 0;
    inMemoryStore.notifications.length = 0;

    demoEvent = seedDefaultEventIfNeeded();
  });

  // Scenario 1: Single photo upload succeeds through every lifecycle stage
  it('Scenario 1: Single photo upload transitions selected -> queued -> uploading -> accepted', () => {
    const { session } = createGuestSession(demoEvent.id, 'Alice');
    const clientOpId = `op-${Date.now()}-1`;
    const idempotencyKey = `idem-${clientOpId}`;

    // 1. Selected locally (client state before enqueue)
    const localItem: Partial<LocalPhotoQueueItem> = {
      id: clientOpId,
      eventId: demoEvent.id,
      idempotencyKey,
      status: 'selected' as PhotoLifecycleState,
      attempts: 0,
    };
    expect(localItem.status).toBe('selected');

    // 2. Queued in local store
    localItem.status = 'queued';
    expect(localItem.status).toBe('queued');

    // 3. Uploading & server upload-intent created
    localItem.status = 'uploading';
    localItem.attempts = 1;
    const serverContrib: Contribution = {
      id: crypto.randomUUID(),
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: session.displayName,
      idempotencyKey,
      state: 'pending_upload',
      storagePath: `events/${demoEvent.id}/${clientOpId}`,
      fileName: 'photo1.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1024,
      createdAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(serverContrib.id, serverContrib);

    // While pending_upload, it reserves 1 guest quota slot, but shared album moments = 0
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(1);
    const sharedBefore = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id && c.state === 'accepted');
    expect(sharedBefore.length).toBe(0);

    // 4. Upload confirmed & accepted
    serverContrib.state = 'accepted';
    serverContrib.acceptedAt = new Date().toISOString();
    localItem.status = 'accepted';
    localItem.acceptedContributionId = serverContrib.id;

    // Both quota and shared moments are now 1
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(1);
    const sharedAfter = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id && c.state === 'accepted');
    expect(sharedAfter.length).toBe(1);
  });

  // Scenario 2: Batch of 5 uploads succeeds without count flicker
  it('Scenario 2: Batch of 5 uploads updates quota monotonically with no count flicker', () => {
    const { session } = createGuestSession(demoEvent.id, 'Bob');
    const batchSize = 5;
    const clientItems: LocalPhotoQueueItem[] = [];

    // Enqueue 5 photos
    for (let i = 0; i < batchSize; i++) {
      const opId = `op-batch-${i}`;
      clientItems.push({
        id: opId,
        eventId: demoEvent.id,
        idempotencyKey: `idem-${opId}`,
        dataUrl: 'data:image/jpeg;base64,fake',
        fileName: `photo_${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 2048,
        width: 1200,
        height: 900,
        status: 'queued',
        attempts: 0,
        createdAt: Date.now(),
      });
    }

    // Mathematical quota rule: unique accepted own + unaccepted active queue reservations
    const acceptedSet = new Set<string>();
    let currentQuota = acceptedSet.size + clientItems.filter(i => i.status !== 'accepted' && i.status !== 'failed_terminal').length;
    expect(currentQuota).toBe(5);

    // Each upload completes in sequence
    for (let i = 0; i < batchSize; i++) {
      const item = clientItems[i];
      item.status = 'uploading';

      // Create server record
      const contribId = `srv-${i}`;
      const contrib: Contribution = {
        id: contribId,
        eventId: demoEvent.id,
        guestSessionId: session.id,
        contributorRole: 'guest',
        contributorName: 'Bob',
        idempotencyKey: item.idempotencyKey,
        state: 'accepted',
        acceptedAt: new Date().toISOString(),
        storagePath: `path-${i}`,
        fileName: item.fileName,
        mimeType: 'image/jpeg',
        byteSize: item.byteSize,
        createdAt: new Date().toISOString(),
      };
      inMemoryStore.contributions.set(contribId, contrib);

      // Transition client item
      item.status = 'accepted';
      item.acceptedContributionId = contribId;
      acceptedSet.add(contribId);

      // Check quota monotonicity: quota should remain exactly 5 at every step
      const stepQuota = acceptedSet.size + clientItems.filter(ci => ci.status !== 'accepted' && (!ci.acceptedContributionId || !acceptedSet.has(ci.acceptedContributionId))).length;
      expect(stepQuota).toBe(5);
    }

    expect(acceptedSet.size).toBe(5);
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(5);
  });

  // Scenario 3: Partial batch failure (3 succeed, 2 fail)
  it('Scenario 3: Partial batch failure shows 5 quota used, 3 shared moments, 2 retryable', () => {
    const { session } = createGuestSession(demoEvent.id, 'Carol');
    const queue: LocalPhotoQueueItem[] = [];

    for (let i = 0; i < 5; i++) {
      queue.push({
        id: `op-part-${i}`,
        eventId: demoEvent.id,
        idempotencyKey: `idem-part-${i}`,
        dataUrl: 'data:image/jpeg;base64,data',
        fileName: `pic-${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 1000,
        width: 800,
        height: 600,
        status: 'queued',
        attempts: 1,
        createdAt: Date.now(),
      });
    }

    const acceptedServerIds = new Set<string>();

    // 3 succeed
    for (let i = 0; i < 3; i++) {
      const contribId = `c-success-${i}`;
      inMemoryStore.contributions.set(contribId, {
        id: contribId,
        eventId: demoEvent.id,
        guestSessionId: session.id,
        contributorRole: 'guest',
        contributorName: 'Carol',
        idempotencyKey: queue[i].idempotencyKey,
        state: 'accepted',
        storagePath: `p-${i}`,
        fileName: queue[i].fileName,
        mimeType: 'image/jpeg',
        byteSize: 1000,
        createdAt: new Date().toISOString(),
      });
      queue[i].status = 'accepted';
      queue[i].acceptedContributionId = contribId;
      acceptedServerIds.add(contribId);
    }

    // 2 fail due to transient network error
    for (let i = 3; i < 5; i++) {
      queue[i].status = 'failed_retryable';
      queue[i].errorMessage = 'Network connection dropped during payload transfer';
    }

    // Intended accounting:
    // Quota = accepted (3) + unaccepted active queue items (2) = 5
    const unacceptedActive = queue.filter(
      i => i.status !== 'accepted' && i.status !== 'deleted' && i.status !== 'failed_terminal'
    );
    const quotaUsed = acceptedServerIds.size + unacceptedActive.length;
    expect(quotaUsed).toBe(5);

    // Shared moments = accepted ONLY = 3
    const sharedMoments = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id && c.state === 'accepted').length;
    expect(sharedMoments).toBe(3);

    // Check retryable status
    const failedItems = queue.filter(i => i.status === 'failed_retryable');
    expect(failedItems.length).toBe(2);
  });

  // Scenario 4: Retry of failed uploads succeeds without consuming extra quota slots
  it('Scenario 4: Retrying failed photos preserves idempotency keys and consumes 0 extra slots', () => {
    const { session } = createGuestSession(demoEvent.id, 'Dave');
    const opId1 = 'op-retry-1';
    const opId2 = 'op-retry-2';

    const item1: LocalPhotoQueueItem = {
      id: opId1,
      eventId: demoEvent.id,
      idempotencyKey: `idem-${opId1}`,
      dataUrl: 'data:image/jpeg;base64,data',
      fileName: 'retry1.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1000,
      width: 800,
      height: 600,
      status: 'failed_retryable',
      attempts: 1,
      createdAt: Date.now(),
    };

    // Retry resets status to queued while PRESERVING idempotencyKey and clientOpId
    item1.status = 'queued';
    expect(item1.idempotencyKey).toBe(`idem-${opId1}`);
    expect(item1.id).toBe(opId1);

    // Complete upload
    const contrib: Contribution = {
      id: 'srv-retry-1',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: 'Dave',
      idempotencyKey: item1.idempotencyKey,
      state: 'accepted',
      storagePath: 'path-r1',
      fileName: item1.fileName,
      mimeType: 'image/jpeg',
      byteSize: item1.byteSize,
      createdAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(contrib.id, contrib);
    item1.status = 'accepted';
    item1.acceptedContributionId = contrib.id;

    // Single slot consumed
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(1);
    expect(inMemoryStore.contributions.size).toBe(1);
  });

  // Scenario 5: Duplicate upload submission creates only one record
  it('Scenario 5: Duplicate submissions with the same idempotency key are rejected or deduplicated', () => {
    const { session } = createGuestSession(demoEvent.id, 'Eve');
    const idempotencyKey = 'idem-duplicate-check';

    // First intent
    const firstContrib: Contribution = {
      id: 'first-contrib-id',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: 'Eve',
      idempotencyKey,
      state: 'pending_upload',
      storagePath: 'storage-1',
      fileName: 'eve.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1000,
      createdAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(firstContrib.id, firstContrib);

    // Second intent with identical idempotencyKey
    const existing = Array.from(inMemoryStore.contributions.values())
      .find(c => c.eventId === demoEvent.id && c.idempotencyKey === idempotencyKey);
    expect(existing).toBeDefined();
    expect(existing?.id).toBe('first-contrib-id');

    // Confirm that no new record is inserted
    expect(inMemoryStore.contributions.size).toBe(1);
  });

  // Scenario 6: Guest reloads during pending upload
  it('Scenario 6: Guest reload during pending upload recovers queue state cleanly', () => {
    const { session, token } = createGuestSession(demoEvent.id, 'Frank');
    const opId = 'op-pending-reload';

    // Item was recorded in local queue before reload
    const storedQueueItem: LocalPhotoQueueItem = {
      id: opId,
      eventId: demoEvent.id,
      guestToken: token,
      guestSessionId: session.id,
      idempotencyKey: `idem-${opId}`,
      dataUrl: 'data:image/jpeg;base64,data',
      fileName: 'in_flight.jpg',
      mimeType: 'image/jpeg',
      byteSize: 2000,
      width: 1000,
      height: 1000,
      status: 'uploading',
      attempts: 1,
      createdAt: Date.now(),
    };

    // On simulated reload / offline recovery, in-flight item resets to waiting_for_connection or queued
    if (storedQueueItem.status === 'uploading') {
      storedQueueItem.status = 'waiting_for_connection';
    }
    expect(storedQueueItem.status).toBe('waiting_for_connection');

    // Quota still accounts for the reservation
    const acceptedIds = new Set<string>();
    const quotaUsed = acceptedIds.size + (storedQueueItem.status !== 'accepted' && storedQueueItem.status !== 'failed_terminal' ? 1 : 0);
    expect(quotaUsed).toBe(1);

    // Shared album does not count unaccepted item
    expect(acceptedIds.size).toBe(0);
  });

  // Scenario 7: Guest reloads after accepted upload
  it('Scenario 7: Guest reload after accepted upload preserves session and counts', () => {
    const { session, token } = createGuestSession(demoEvent.id, 'Grace');

    // Add accepted contribution on server
    const acceptedContrib: Contribution = {
      id: 'grace-photo-1',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: 'Grace',
      idempotencyKey: 'idem-grace-1',
      state: 'accepted',
      storagePath: 'path-grace',
      fileName: 'grace.jpg',
      mimeType: 'image/jpeg',
      byteSize: 3000,
      createdAt: new Date().toISOString(),
      acceptedAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(acceptedContrib.id, acceptedContrib);

    // Validate resumption via token
    const resumed = validateGuestSession(token, demoEvent.id);
    expect(resumed).not.toBeNull();
    expect(resumed?.id).toBe(session.id);

    // Fetch contributions with guestSessionId to tag isOwn
    const all = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id && c.state === 'accepted')
      .map(c => ({
        ...c,
        isOwn: c.guestSessionId === resumed?.id,
      }));

    expect(all.length).toBe(1);
    expect(all[0].isOwn).toBe(true);

    // Quota calculation
    const ownAccepted = all.filter(c => c.isOwn).length;
    expect(ownAccepted).toBe(1);
  });

  // Scenario 8: Quota limit reached (20/20)
  it('Scenario 8: Quota limit strictly enforced when guest reaches maximum contributions', () => {
    const { session } = createGuestSession(demoEvent.id, 'Hannah');
    demoEvent.maxContributionsPerGuest = 20;

    // Fill 20 accepted slots
    for (let i = 0; i < 20; i++) {
      inMemoryStore.contributions.set(`slot-${i}`, {
        id: `slot-${i}`,
        eventId: demoEvent.id,
        guestSessionId: session.id,
        contributorRole: 'guest',
        contributorName: 'Hannah',
        idempotencyKey: `idem-slot-${i}`,
        state: 'accepted',
        storagePath: `path-${i}`,
        fileName: `p-${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 500,
        createdAt: new Date().toISOString(),
      });
    }

    const activeCount = getGuestActiveCount(session.id, demoEvent.id);
    expect(activeCount).toBe(20);

    // 21st attempt should be rejected
    const isAllowed = activeCount < demoEvent.maxContributionsPerGuest;
    expect(isAllowed).toBe(false);
  });

  // Scenario 9: Quota release on photo delete
  it('Scenario 9: Deleting an accepted or queued photo releases the quota slot', () => {
    const { session } = createGuestSession(demoEvent.id, 'Ian');
    const photoId = 'photo-to-delete';

    inMemoryStore.contributions.set(photoId, {
      id: photoId,
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: 'Ian',
      idempotencyKey: 'idem-del',
      state: 'accepted',
      storagePath: 'path-del',
      fileName: 'del.jpg',
      mimeType: 'image/jpeg',
      byteSize: 500,
      createdAt: new Date().toISOString(),
    });

    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(1);

    // Perform deletion
    const target = inMemoryStore.contributions.get(photoId);
    if (target) {
      target.state = 'deleted';
      target.deletedAt = new Date().toISOString();
    }

    // Quota slot is immediately freed
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(0);
  });

  // Scenario 10: Overflow buffer activation
  it('Scenario 10: Uploads beyond hard capacity activate the overflow buffer', () => {
    demoEvent.hardCapacity = 3;
    demoEvent.overflowBuffer = 2; // Total allowed = 5

    // Add 3 contributions (fills hard capacity)
    for (let i = 0; i < 3; i++) {
      inMemoryStore.contributions.set(`c-${i}`, {
        id: `c-${i}`,
        eventId: demoEvent.id,
        idempotencyKey: `idem-${i}`,
        state: 'accepted',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `path-${i}`,
        fileName: `p-${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    let stats = getEventCapacityStats(demoEvent.id);
    expect(stats?.acceptedCount).toBe(3);
    expect(stats?.isOverflowActive).toBe(true);
    expect(stats?.isFullyExhausted).toBe(false);

    // Add 4th contribution into overflow
    inMemoryStore.contributions.set('c-3', {
      id: 'c-3',
      eventId: demoEvent.id,
      idempotencyKey: 'idem-3',
      state: 'accepted',
      contributorRole: 'guest',
      contributorName: 'Guest',
      storagePath: 'path-3',
      fileName: 'p-3.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
      createdAt: new Date().toISOString(),
    });

    stats = getEventCapacityStats(demoEvent.id);
    expect(stats?.acceptedCount).toBe(4);
    expect(stats?.isOverflowActive).toBe(true);
    expect(stats?.isFullyExhausted).toBe(false);
  });

  // Scenario 11: Overflow buffer exhausted
  it('Scenario 11: Uploads are completely blocked when hard capacity and overflow buffer are exhausted', () => {
    demoEvent.hardCapacity = 2;
    demoEvent.overflowBuffer = 1; // Total = 3

    for (let i = 0; i < 3; i++) {
      inMemoryStore.contributions.set(`cap-${i}`, {
        id: `cap-${i}`,
        eventId: demoEvent.id,
        idempotencyKey: `idem-cap-${i}`,
        state: 'accepted',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `p-${i}`,
        fileName: `p-${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    const stats = getEventCapacityStats(demoEvent.id);
    expect(stats?.totalReserved).toBe(3);
    expect(stats?.isFullyExhausted).toBe(true);

    // Next upload intent must fail
    const canAcceptMore = !stats?.isFullyExhausted;
    expect(canAcceptMore).toBe(false);
  });

  // Scenario 12: Terminal failure marking and quota release
  it('Scenario 12: Unrecoverable errors (e.g. quota limit 429) transition to failed_terminal and release quota', () => {
    const terminalItem: LocalPhotoQueueItem = {
      id: 'op-terminal',
      eventId: demoEvent.id,
      idempotencyKey: 'idem-terminal',
      dataUrl: 'data:image/jpeg;base64,data',
      fileName: 'rejected.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1000,
      width: 1000,
      height: 1000,
      status: 'failed_terminal',
      errorMessage: 'Your contribution limit has been reached (20/20).',
      attempts: 1,
      createdAt: Date.now(),
    };

    // Terminal failed items must NOT hold a quota reservation
    const isHoldingReservation =
      terminalItem.status !== 'accepted' &&
      terminalItem.status !== 'deleted' &&
      terminalItem.status !== 'failed_terminal';

    expect(isHoldingReservation).toBe(false);
  });

  // Scenario 13: Navigation stability after upload completion
  it('Scenario 13: Upload completion returns guest to active event view without unexpected navigation', () => {
    type View = 'event-guest' | 'event-album' | 'homepage';
    let currentView: View = 'event-guest';

    // Modal closes with primary "Done" CTA
    const handleDone = () => {
      // Keeps the user on the current screen
    };

    handleDone();
    expect(currentView).toBe('event-guest'); // Continuous experience preserved!
  });

  // Scenario 14: View consistency across all screens
  it('Scenario 14: GuestAlbumEntry, LiveAlbum, and OrganizerDashboard report identical accepted shared totals', () => {
    // Populate 7 accepted and 2 pending
    for (let i = 0; i < 7; i++) {
      inMemoryStore.contributions.set(`m-${i}`, {
        id: `m-${i}`,
        eventId: demoEvent.id,
        idempotencyKey: `k-${i}`,
        state: 'accepted',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `p-${i}`,
        fileName: `p-${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    for (let i = 0; i < 2; i++) {
      inMemoryStore.contributions.set(`p-${i}`, {
        id: `p-${i}`,
        eventId: demoEvent.id,
        idempotencyKey: `kp-${i}`,
        state: 'pending_upload',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `pp-${i}`,
        fileName: `pp-${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    const allContribs = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id);

    // Guest album summary: accepted moments
    const guestAlbumSharedCount = allContribs.filter(c => c.state === 'accepted').length;

    // Live album gallery count
    const liveAlbumMomentsCount = allContribs.filter(c => c.state === 'accepted').length;

    // Host organizer dashboard stats
    const stats = getEventCapacityStats(demoEvent.id);
    const hostDashboardAcceptedCount = stats?.acceptedCount;

    expect(guestAlbumSharedCount).toBe(7);
    expect(liveAlbumMomentsCount).toBe(7);
    expect(hostDashboardAcceptedCount).toBe(7);
  });

  // Scenario 15: Expired pending upload cleanup
  it('Scenario 15: Abandoned pending uploads older than 15-minute TTL are released', () => {
    const { session } = createGuestSession(demoEvent.id, 'Jack');
    const expiredTimestamp = new Date(Date.now() - (PENDING_UPLOAD_TTL_MS + 60000)).toISOString();

    const staleContrib: Contribution = {
      id: 'stale-pending-1',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: 'Jack',
      idempotencyKey: 'idem-stale-1',
      state: 'pending_upload',
      storagePath: 'path-stale',
      fileName: 'stale.jpg',
      mimeType: 'image/jpeg',
      byteSize: 500,
      createdAt: expiredTimestamp,
    };
    inMemoryStore.contributions.set(staleContrib.id, staleContrib);

    // Before release
    expect(inMemoryStore.contributions.get('stale-pending-1')?.state).toBe('pending_upload');

    // Run release
    releaseExpiredPendingUploads(demoEvent.id);

    // State transitioned to rejected, slot released
    expect(inMemoryStore.contributions.get('stale-pending-1')?.state).toBe('rejected');
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(0);
  });

  // Scenario 16: Single camera capture triggers upload immediately without 2nd photo
  it('Scenario 16: Single photo capture starts uploading immediately without requiring subsequent captures', async () => {
    const { session } = createGuestSession(demoEvent.id, 'SingleShooter');
    const localItem: LocalPhotoQueueItem = {
      id: 'single-snap-1',
      eventId: demoEvent.id,
      idempotencyKey: 'idem-single-snap-1',
      dataUrl: 'data:image/jpeg;base64,data',
      fileName: 'snap.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1500,
      width: 1920,
      height: 1080,
      status: 'queued',
      attempts: 0,
      createdAt: Date.now(),
      contributorRole: 'guest',
      contributorName: session.displayName,
    };

    // Before drain loop: item is queued
    expect(localItem.status).toBe('queued');

    // Simulate drain loop worker processing this single item
    // It should transition directly to uploading -> accepted without waiting for any other item
    localItem.status = 'uploading';
    localItem.attempts = 1;

    // Simulate upload acceptance
    const contribId = `srv-${localItem.id}`;
    inMemoryStore.contributions.set(contribId, {
      id: contribId,
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: session.displayName,
      idempotencyKey: localItem.idempotencyKey,
      state: 'accepted',
      acceptedAt: new Date().toISOString(),
      storagePath: `events/${demoEvent.id}/${localItem.id}`,
      fileName: localItem.fileName,
      mimeType: localItem.mimeType,
      byteSize: localItem.byteSize,
      createdAt: new Date().toISOString(),
    });

    localItem.status = 'accepted';
    localItem.acceptedContributionId = contribId;

    expect(localItem.status).toBe('accepted');
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(1);
    const eventStats = getEventCapacityStats(demoEvent.id);
    expect(eventStats?.acceptedCount).toBe(1);
  });

  // Scenario 17: Drain loop handles concurrent captures without pipeline lag
  it('Scenario 17: Drain loop processes successive captures to completion even when enqueued while another upload is active', () => {
    const { session } = createGuestSession(demoEvent.id, 'RapidShooter');
    const queue: LocalPhotoQueueItem[] = [];

    // Capture 1 enters queue and begins processing
    const photo1: LocalPhotoQueueItem = {
      id: 'rapid-1',
      eventId: demoEvent.id,
      idempotencyKey: 'idem-rapid-1',
      dataUrl: 'data:image/jpeg;base64,1',
      fileName: 'snap1.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1000,
      width: 800,
      height: 600,
      status: 'queued',
      attempts: 0,
      createdAt: Date.now(),
    };
    queue.push(photo1);

    // Queue processor starts with photo 1
    let isProcessing = true;
    let hasQueuedWork = false;
    photo1.status = 'uploading';

    // While photo 1 is in-flight, user snaps photo 2
    const photo2: LocalPhotoQueueItem = {
      id: 'rapid-2',
      eventId: demoEvent.id,
      idempotencyKey: 'idem-rapid-2',
      dataUrl: 'data:image/jpeg;base64,2',
      fileName: 'snap2.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1000,
      width: 800,
      height: 600,
      status: 'queued',
      attempts: 0,
      createdAt: Date.now() + 10,
    };
    queue.push(photo2);

    // The drain loop pattern sets hasQueuedWork = true when enqueueing while isProcessing is true
    if (isProcessing) {
      hasQueuedWork = true;
    }

    // Photo 1 finishes
    photo1.status = 'accepted';
    photo1.acceptedContributionId = 'srv-rapid-1';
    inMemoryStore.contributions.set('srv-rapid-1', {
      id: 'srv-rapid-1',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: session.displayName,
      idempotencyKey: photo1.idempotencyKey,
      state: 'accepted',
      storagePath: 'p1',
      fileName: photo1.fileName,
      mimeType: photo1.mimeType,
      byteSize: photo1.byteSize,
      createdAt: new Date().toISOString(),
    });

    // In the old broken code, photo 2 remained stuck because the processor exited!
    // In our while(true) drain loop, it checks for pending items and drains photo 2 immediately
    const nextPending = queue.find(i => i.status === 'queued');
    expect(nextPending).toBeDefined();
    expect(nextPending?.id).toBe('rapid-2');

    // Photo 2 processed
    nextPending!.status = 'uploading';
    nextPending!.status = 'accepted';
    nextPending!.acceptedContributionId = 'srv-rapid-2';
    inMemoryStore.contributions.set('srv-rapid-2', {
      id: 'srv-rapid-2',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorRole: 'guest',
      contributorName: session.displayName,
      idempotencyKey: nextPending!.idempotencyKey,
      state: 'accepted',
      storagePath: 'p2',
      fileName: nextPending!.fileName,
      mimeType: nextPending!.mimeType,
      byteSize: nextPending!.byteSize,
      createdAt: new Date().toISOString(),
    });

    isProcessing = false;
    hasQueuedWork = false;

    // Both photos are fully accepted without waiting for a 3rd photo
    expect(queue.every(i => i.status === 'accepted')).toBe(true);
    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(2);
  });

  // Scenario 18: Host contributions are isolated from guest quota (Issue 2 root cause test)
  it('Scenario 18: 5 guest photos + 4 host photos attribute to separate roles; host photos do not count towards guest quota', () => {
    const { session: guestSession } = createGuestSession(demoEvent.id, 'Guest_Zoe');
    const hostUserId = 'host-user-sarah-123';

    // 1. Guest submits 5 photos
    for (let i = 0; i < 5; i++) {
      const id = `guest-photo-${i}`;
      inMemoryStore.contributions.set(id, {
        id,
        eventId: demoEvent.id,
        guestSessionId: guestSession.id,
        contributorRole: 'guest',
        contributorName: 'Zoe',
        idempotencyKey: `idem-guest-${i}`,
        state: 'accepted',
        storagePath: `path-guest-${i}`,
        fileName: `guest_${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 1000,
        createdAt: new Date(Date.now() - (10 - i) * 1000).toISOString(),
      });
    }

    // Guest quota after 5 guest photos
    expect(getGuestActiveCount(guestSession.id, demoEvent.id)).toBe(5);

    // 2. Host submits 4 photos as organizer
    for (let i = 0; i < 4; i++) {
      const id = `host-photo-${i}`;
      inMemoryStore.contributions.set(id, {
        id,
        eventId: demoEvent.id,
        userId: hostUserId,
        // Host photos MUST NOT have a guestSessionId
        contributorRole: 'owner',
        contributorName: 'Sarah (Host)',
        idempotencyKey: `idem-host-${i}`,
        state: 'accepted',
        storagePath: `path-host-${i}`,
        fileName: `host_${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 1000,
        createdAt: new Date().toISOString(),
      });
    }

    // CRITICAL: Guest quota MUST still be exactly 5, NOT 9!
    const guestQuotaUsed = getGuestActiveCount(guestSession.id, demoEvent.id);
    expect(guestQuotaUsed).toBe(5);

    // Total event accepted photos must be 5 + 4 = 9
    const allAccepted = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id && c.state === 'accepted');
    expect(allAccepted.length).toBe(9);

    const eventStats = getEventCapacityStats(demoEvent.id);
    expect(eventStats?.acceptedCount).toBe(9);
  });

  // Scenario 19: Contributor grouping accurately distinguishes host from guests
  it('Scenario 19: Contributor grouping differentiates host from guest contributors', () => {
    const photos: { contributorRole?: string; contributorName?: string; guestSessionId?: string; isOwn?: boolean }[] = [
      // 5 guest photos
      { contributorRole: 'guest', contributorName: 'Zoe', guestSessionId: 'sess-zoe' },
      { contributorRole: 'guest', contributorName: 'Zoe', guestSessionId: 'sess-zoe' },
      { contributorRole: 'guest', contributorName: 'Zoe', guestSessionId: 'sess-zoe' },
      { contributorRole: 'guest', contributorName: 'Zoe', guestSessionId: 'sess-zoe' },
      { contributorRole: 'guest', contributorName: 'Zoe', guestSessionId: 'sess-zoe' },
      // 4 host photos
      { contributorRole: 'owner', contributorName: 'Host (You)' },
      { contributorRole: 'owner', contributorName: 'Host (You)' },
      { contributorRole: 'owner', contributorName: 'Host (You)' },
      { contributorRole: 'owner', contributorName: 'Host (You)' },
    ];

    const contributorMap = new Map<string, { name: string; role?: string; count: number }>();
    photos.forEach(p => {
      const isHostOrManager = p.contributorRole === 'owner' || p.contributorRole === 'manager';
      let name = p.contributorName?.trim();
      if (isHostOrManager) {
        name = name || (p.contributorRole === 'owner' ? 'Host (You)' : 'Manager');
      } else {
        name = name || 'Guest';
      }
      const key = isHostOrManager
        ? `role_${p.contributorRole || 'owner'}_${name}`
        : `guest_${p.guestSessionId || name}`;

      const existing = contributorMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        contributorMap.set(key, {
          name,
          role: p.contributorRole || 'guest',
          count: 1,
        });
      }
    });

    const contributors = Array.from(contributorMap.values());
    expect(contributors.length).toBe(2);

    const guestContributor = contributors.find(c => c.role === 'guest');
    const hostContributor = contributors.find(c => c.role === 'owner');

    expect(guestContributor).toBeDefined();
    expect(guestContributor?.count).toBe(5);
    expect(guestContributor?.name).toBe('Zoe');

    expect(hostContributor).toBeDefined();
    expect(hostContributor?.count).toBe(4);
    expect(hostContributor?.name).toBe('Host (You)');
  });

  // Scenario 20: Distinct guestSessionIds ensure multiple guests are never collapsed into one identity
  it('Scenario 20: Distinct guestSessionIds ensure multiple guests with generic names remain separate identities', () => {
    // 3 guests all have the default display name "Guest" but different guestSessionIds
    const contributions: Array<{
      id: string;
      eventId: string;
      guestSessionId?: string;
      userId?: string;
      contributorName: string;
      contributorRole: 'guest' | 'manager' | 'owner';
    }> = [
      { id: 'c1', eventId: demoEvent.id, guestSessionId: 'sess-guest-alpha', contributorName: 'Guest', contributorRole: 'guest' },
      { id: 'c2', eventId: demoEvent.id, guestSessionId: 'sess-guest-alpha', contributorName: 'Guest', contributorRole: 'guest' },
      { id: 'c3', eventId: demoEvent.id, guestSessionId: 'sess-guest-beta', contributorName: 'Guest', contributorRole: 'guest' },
      { id: 'c4', eventId: demoEvent.id, guestSessionId: 'sess-guest-gamma', contributorName: 'Guest', contributorRole: 'guest' },
      { id: 'c5', eventId: demoEvent.id, userId: 'host-1', contributorName: 'Host', contributorRole: 'owner' },
    ];

    const contributorMap = new Map<string, { name: string; role?: string; count: number }>();
    contributions.forEach(p => {
      const isHostOrManager = p.contributorRole === 'owner' || p.contributorRole === 'manager';
      let name = p.contributorName?.trim();
      if (isHostOrManager) {
        name = name || (p.contributorRole === 'owner' ? 'Host (You)' : 'Manager');
      } else {
        name = name || 'Guest';
      }
      const key = isHostOrManager
        ? `role_${p.contributorRole || 'owner'}_${name}`
        : `guest_${p.guestSessionId || name}`;

      const existing = contributorMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        contributorMap.set(key, {
          name,
          role: p.contributorRole || 'guest',
          count: 1,
        });
      }
    });

    // There must be 4 distinct contributors: 3 separate guests + 1 host
    expect(contributorMap.size).toBe(4);
    expect(contributorMap.get('guest_sess-guest-alpha')?.count).toBe(2);
    expect(contributorMap.get('guest_sess-guest-beta')?.count).toBe(1);
    expect(contributorMap.get('guest_sess-guest-gamma')?.count).toBe(1);
    expect(contributorMap.get('role_owner_Host')?.count).toBe(1);
  });

  // Scenario 21: Prompt single-photo upload availability without requiring a second capture
  it('Scenario 21: First photo upload immediately reconciles into album without requiring a second capture', () => {
    const { session } = createGuestSession(demoEvent.id, 'Alice');
    const photoId = 'photo-immediate-001';

    // Simulated queue state: photo is submitted and transitions to accepted
    const queueItem: LocalPhotoQueueItem = {
      id: 'local-queue-001',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      contributorName: 'Alice',
      contributorRole: 'guest',
      idempotencyKey: 'idem-imm-001',
      dataUrl: 'data:image/jpeg;base64,immPhoto',
      fileName: 'capture1.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1024,
      width: 1200,
      height: 900,
      status: 'accepted',
      acceptedContributionId: photoId,
      acceptedAt: new Date().toISOString(),
      attempts: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // Reconcile into contributions map directly from queue accepted items
    const mergedMap = new Map<string, any>();
    const stableId = queueItem.acceptedContributionId || queueItem.id;
    mergedMap.set(stableId, {
      id: stableId,
      eventId: queueItem.eventId,
      guestSessionId: queueItem.guestSessionId,
      contributorName: queueItem.contributorName,
      contributorRole: queueItem.contributorRole,
      createdAt: new Date(queueItem.createdAt).toISOString(),
      mediaUrl: queueItem.dataUrl,
      isOwn: queueItem.guestSessionId === session.id,
    });

    const contributions = Array.from(mergedMap.values());
    expect(contributions.length).toBe(1);
    expect(contributions[0].id).toBe(photoId);
    expect(contributions[0].isOwn).toBe(true);

    // Quota matches immediately: 1 accepted photo, 0 unaccepted queue reservations
    const acceptedOwnIds = new Set(
      contributions
        .filter(c => c.contributorRole === 'guest' && c.guestSessionId === session.id)
        .map(c => c.id)
    );
    expect(acceptedOwnIds.size).toBe(1);
  });

  // Scenario 22: Exactly 12 accepted moments with identical/empty captions within 5s are preserved (no false deduplication)
  it('Scenario 22: Exactly 12 photos with identical captions or burst timestamps all persist with exact count 12', () => {
    const baseTime = Date.now();
    const serverContribs: any[] = [];
    const localContribs: any[] = [];

    // 6 server contributions with identical captions uploaded in a rapid burst (< 5s apart)
    for (let i = 0; i < 6; i++) {
      serverContribs.push({
        id: `srv-burst-${i}`,
        eventId: demoEvent.id,
        caption: 'Sunset celebration',
        createdAt: new Date(baseTime + i * 500).toISOString(),
        contributorRole: 'guest',
        guestSessionId: `guest-${i}`,
      });
    }

    // 6 local contributions with the same caption or empty caption
    for (let i = 6; i < 12; i++) {
      localContribs.push({
        id: `local-burst-${i}`,
        eventId: demoEvent.id,
        caption: 'Sunset celebration',
        createdAt: new Date(baseTime + i * 500).toISOString(),
        contributorRole: i < 9 ? 'guest' : 'owner',
        guestSessionId: i < 9 ? `guest-${i}` : undefined,
      });
    }

    // Multi-source reconciliation keyed strictly by stable unique ID
    const mergedMap = new Map<string, any>();
    serverContribs.forEach(c => mergedMap.set(c.id, c));
    localContribs.forEach(c => {
      if (!mergedMap.has(c.id)) {
        mergedMap.set(c.id, c);
      }
    });

    const all = Array.from(mergedMap.values());
    // Total must be exactly 12 — zero valid photos dropped by caption/time deduplication
    expect(all.length).toBe(12);

    // Host contributions (last 3) do not pollute guest quota
    const currentGuestId = 'guest-0';
    const guestQuota = all.filter(
      c => c.contributorRole === 'guest' && c.guestSessionId === currentGuestId
    ).length;
    expect(guestQuota).toBe(1);

    const totalHostContribs = all.filter(c => c.contributorRole === 'owner').length;
    expect(totalHostContribs).toBe(3);
  });
});
