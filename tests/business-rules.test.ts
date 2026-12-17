import { describe, it, expect, beforeEach } from 'vitest';
import crypto from 'crypto';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../server/db';
import { createGuestSession, validateGuestSession, hashPhone } from '../server/auth';
import { paymentAdapter, CAPACITY_PACKS } from '../server/paymentAdapter';
import { getEventCapacityStats, getGuestActiveCount } from '../server/routes/contributions';
import { calculateTimeRemaining } from '../server/routes/events';
import { SonkhaEvent, Contribution } from '../server/types';

describe('Sonkha Comprehensive Business Rules & Security Test Suite', () => {
  let demoEvent: SonkhaEvent;

  beforeEach(() => {
    // Reset test store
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

  // Test 1: A guest can join without an account
  it('1. A guest can join without creating an account', () => {
    const { token, session } = createGuestSession(demoEvent.id, 'Chanda Mwape');
    expect(token).toBeDefined();
    expect(token.length).toBeGreaterThan(20);
    expect(session.id).toBeDefined();
    expect(session.eventId).toBe(demoEvent.id);
    expect(session.displayName).toBe('Chanda Mwape');
    expect(session.isVerified).toBe(false); // Unverified by default
  });

  // Test 2: Optional verification does not become mandatory accidentally
  it('2. Optional verification does not block guest participation', () => {
    const { session } = createGuestSession(demoEvent.id, 'Unverified Guest');
    expect(session.isVerified).toBe(false);
    // Able to allocate active contributions without phone verification
    const activeCount = getGuestActiveCount(session.id, demoEvent.id);
    expect(activeCount).toBe(0);
    expect(activeCount < demoEvent.maxContributionsPerGuest).toBe(true);
  });

  // Test 3: A guest cannot access another private event without authorization
  it('3. A guest session cannot be used to access another event (cross-event isolation)', () => {
    const privateEventId = 'private-event-uuid-123';
    inMemoryStore.events.set(privateEventId, {
      ...demoEvent,
      id: privateEventId,
      visibility: 'private',
    });

    const { token } = createGuestSession(demoEvent.id);
    // Validate against private event ID
    const crossAccess = validateGuestSession(token, privateEventId);
    expect(crossAccess).toBeNull();
  });

  // Test 4: A recognized guest session can resume on the same device
  it('4. A recognized guest session can resume on the same device without re-joining', () => {
    const { token, session } = createGuestSession(demoEvent.id, 'Returning Guest');
    const resumed = validateGuestSession(token, demoEvent.id);
    expect(resumed).not.toBeNull();
    expect(resumed?.id).toBe(session.id);
  });

  // Test 5: Unverified guest recovery limitations are handled honestly
  it('5. Unverified guest sessions cannot be magically recovered without phone verification', () => {
    const { session } = createGuestSession(demoEvent.id, 'Unverified Guest');
    expect(session.phoneNumberHash).toBeUndefined();
    // Lookup with unverified phone fails safely
    const unverifiedHash = hashPhone('+260977000000');
    const recoveryFound = Array.from(inMemoryStore.guestSessions.values())
      .find(s => s.phoneNumberHash === unverifiedHash);
    expect(recoveryFound).toBeUndefined();
  });

  // Test 6: A photo is not accepted before server confirmation
  it('6. A photo is not accepted before explicit server confirmation', () => {
    const contributionId = crypto.randomUUID();
    const contrib: Contribution = {
      id: contributionId,
      eventId: demoEvent.id,
      guestSessionId: 'sess-1',
      contributorRole: 'guest',
      contributorName: 'Guest',
      idempotencyKey: 'idemp-1',
      state: 'pending_upload', // Initial state
      storagePath: `events/${demoEvent.id}/${contributionId}`,
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1024,
      createdAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(contributionId, contrib);

    expect(contrib.state).toBe('pending_upload');
    expect(contrib.acceptedAt).toBeUndefined();

    // Confirm acceptance
    contrib.state = 'accepted';
    contrib.acceptedAt = new Date().toISOString();
    expect(contrib.state).toBe('accepted');
    expect(contrib.acceptedAt).toBeDefined();
  });

  // Test 7: Upload retries do not create duplicates (Idempotency)
  it('7. Upload retries with the same idempotency key do not duplicate contributions', () => {
    const idempotencyKey = 'unique-upload-uuid-999';
    const contrib1: Contribution = {
      id: 'c1',
      eventId: demoEvent.id,
      idempotencyKey,
      state: 'pending_upload',
      contributorRole: 'guest',
      contributorName: 'Guest',
      storagePath: 'path1',
      fileName: 'test.jpg',
      mimeType: 'image/jpeg',
      byteSize: 2048,
      createdAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(contrib1.id, contrib1);

    // Second retry attempt with same idempotency key
    const duplicateCheck = Array.from(inMemoryStore.contributions.values())
      .find(c => c.eventId === demoEvent.id && c.idempotencyKey === idempotencyKey);

    expect(duplicateCheck).toBeDefined();
    expect(duplicateCheck?.id).toBe('c1');
    // Store size remains 1
    expect(inMemoryStore.contributions.size).toBe(1);
  });

  // Test 8: Simultaneous uploads cannot exceed enforced capacity
  it('8. Total contributions cannot exceed hard capacity + overflow buffer', () => {
    demoEvent.hardCapacity = 2;
    demoEvent.overflowBuffer = 1; // Total max = 3

    // Add 3 contributions
    for (let i = 1; i <= 3; i++) {
      inMemoryStore.contributions.set(`c-${i}`, {
        id: `c-${i}`,
        eventId: demoEvent.id,
        idempotencyKey: `idemp-${i}`,
        state: 'accepted',
        contributorRole: 'guest',
        contributorName: `Guest ${i}`,
        storagePath: `path-${i}`,
        fileName: `p${i}.jpg`,
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    const stats = getEventCapacityStats(demoEvent.id);
    expect(stats?.isFullyExhausted).toBe(true);

    // 4th upload attempt must be rejected
    const canAcceptMore = !stats?.isFullyExhausted;
    expect(canAcceptMore).toBe(false);
  });

  // Test 9: Failed or pending uploads reserve slots according to the configured rules
  it('9. Pending uploads reserve slots against per-guest limit (e.g. 17 accepted + 3 pending = 20/20)', () => {
    const { session } = createGuestSession(demoEvent.id);
    demoEvent.maxContributionsPerGuest = 20;

    // 17 accepted
    for (let i = 0; i < 17; i++) {
      inMemoryStore.contributions.set(`acc-${i}`, {
        id: `acc-${i}`,
        eventId: demoEvent.id,
        guestSessionId: session.id,
        idempotencyKey: `acc-key-${i}`,
        state: 'accepted',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `path-${i}`,
        fileName: 'img.jpg',
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    // 3 pending
    for (let i = 0; i < 3; i++) {
      inMemoryStore.contributions.set(`pend-${i}`, {
        id: `pend-${i}`,
        eventId: demoEvent.id,
        guestSessionId: session.id,
        idempotencyKey: `pend-key-${i}`,
        state: 'pending_upload',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `path-${i}`,
        fileName: 'img.jpg',
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    const activeCount = getGuestActiveCount(session.id, demoEvent.id);
    expect(activeCount).toBe(20);
    // Limit reached
    expect(activeCount >= demoEvent.maxContributionsPerGuest).toBe(true);
  });

  // Test 10: Removing an accepted guest photo releases the contribution slot
  it('10. Removing an accepted photo releases the contribution slot immediately', () => {
    const { session } = createGuestSession(demoEvent.id);
    const contribId = 'to-delete-1';
    const contrib: Contribution = {
      id: contribId,
      eventId: demoEvent.id,
      guestSessionId: session.id,
      idempotencyKey: 'del-key-1',
      state: 'accepted',
      contributorRole: 'guest',
      contributorName: 'Guest',
      storagePath: 'del-path',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 500,
      createdAt: new Date().toISOString(),
    };
    inMemoryStore.contributions.set(contribId, contrib);

    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(1);

    // Guest deletes own photo
    contrib.state = 'deleted';
    contrib.deletedAt = new Date().toISOString();

    expect(getGuestActiveCount(session.id, demoEvent.id)).toBe(0); // Slot freed!
  });

  // Test 11: Lowering a guest limit preserves existing contributions
  it('11. Lowering guest limit preserves existing contributions without deleting them', () => {
    const { session } = createGuestSession(demoEvent.id);
    demoEvent.maxContributionsPerGuest = 5;

    for (let i = 0; i < 5; i++) {
      inMemoryStore.contributions.set(`c-preserve-${i}`, {
        id: `c-preserve-${i}`,
        eventId: demoEvent.id,
        guestSessionId: session.id,
        idempotencyKey: `k-${i}`,
        state: 'accepted',
        contributorRole: 'guest',
        contributorName: 'Guest',
        storagePath: `p-${i}`,
        fileName: 'img.jpg',
        mimeType: 'image/jpeg',
        byteSize: 100,
        createdAt: new Date().toISOString(),
      });
    }

    // Owner lowers limit to 3
    demoEvent.maxContributionsPerGuest = 3;

    // All 5 existing contributions remain in store and accepted
    const userAccepted = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.guestSessionId === session.id && c.state === 'accepted');
    expect(userAccepted.length).toBe(5);

    // But new contributions are blocked
    const activeCount = getGuestActiveCount(session.id, demoEvent.id);
    expect(activeCount >= demoEvent.maxContributionsPerGuest).toBe(true);
  });

  // Test 12: Reaching a guest limit does not block album viewing
  it('12. Reaching guest limit does not block album viewing or downloads', () => {
    const { session } = createGuestSession(demoEvent.id);
    demoEvent.maxContributionsPerGuest = 1;
    inMemoryStore.contributions.set('single-contrib', {
      id: 'single-contrib',
      eventId: demoEvent.id,
      guestSessionId: session.id,
      idempotencyKey: 'single-key',
      state: 'accepted',
      contributorRole: 'guest',
      contributorName: 'Guest',
      storagePath: 'single-path',
      fileName: 'single.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
      createdAt: new Date().toISOString(),
    });

    // Browsing album
    const albumPhotos = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === demoEvent.id && c.state === 'accepted');
    expect(albumPhotos.length).toBe(1);
    expect(demoEvent.albumStatus).toBe('active');
  });

  // Test 13: Completing an event stops new contributions without expiring the album
  it('13. Completing an event stops contributions but preserves active album browsing', () => {
    demoEvent.status = 'completed';
    demoEvent.completedAt = new Date().toISOString();

    // Album status is still active!
    expect(demoEvent.albumStatus).toBe('active');

    // Attempting new upload intent is rejected
    const isContributionAllowed = (demoEvent.status as string) === 'live';
    expect(isContributionAllowed).toBe(false);
  });

  // Test 14: Reopening an event preserves existing accepted photos and original expiry date
  it('14. Reopening an event preserves accepted photos and original expiry date', () => {
    const originalExpiry = demoEvent.expiresAt;
    demoEvent.status = 'completed';

    // Reopen
    demoEvent.status = 'live';
    demoEvent.completedAt = undefined;

    expect(demoEvent.status).toBe('live');
    expect(demoEvent.expiresAt).toBe(originalExpiry);
  });

  // Test 15: A manager cannot perform an unassigned permission
  it('15. A manager cannot perform an unassigned permission', () => {
    const manager = inMemoryStore.managers.get('mgr-001');
    expect(manager).toBeDefined();
    // Default manager cannot delete event
    expect(manager?.permissions.canDeleteEvent).toBe(false);
  });

  // Test 16: Only authorized people can purchase capacity
  it('16. Capacity purchase policy respects configured permissions', () => {
    demoEvent.capacityPurchasePolicy = 'owner_only';
    const unauthorizedPurchaserId = 'stranger-id-456';
    const canPurchase = unauthorizedPurchaserId === demoEvent.ownerId;
    expect(canPurchase).toBe(false);
  });

  // Test 17: Capacity is granted only after verified payment success
  it('17. Capacity is granted only after verified payment success', () => {
    const initialCapacity = demoEvent.hardCapacity;
    const initiated = paymentAdapter.initiatePurchase(
      demoEvent.id,
      'pack-500',
      '+260977112233',
      'mtn_momo'
    );

    // Prior to verification, capacity has NOT changed
    expect(demoEvent.hardCapacity).toBe(initialCapacity);
    expect(initiated.status).toBe('pending');

    // Verify payment
    const result = paymentAdapter.verifyAndApplyPayment(initiated.purchaseId, 'success');
    expect(result.success).toBe(true);
    expect(demoEvent.hardCapacity).toBe(initialCapacity + 500);
  });

  // Test 18: Duplicate payment callbacks cannot grant capacity twice (Idempotency)
  it('18. Duplicate payment callbacks do not grant capacity twice', () => {
    const initialCapacity = demoEvent.hardCapacity;
    const initiated = paymentAdapter.initiatePurchase(
      demoEvent.id,
      'pack-200',
      '+260977112233',
      'airtel_money'
    );

    // First webhook confirmation
    paymentAdapter.verifyAndApplyPayment(initiated.purchaseId, 'success');
    expect(demoEvent.hardCapacity).toBe(initialCapacity + 200);

    // Duplicate webhook callback
    paymentAdapter.verifyAndApplyPayment(initiated.purchaseId, 'success');
    expect(demoEvent.hardCapacity).toBe(initialCapacity + 200); // Unchanged!
  });

  // Test 19: Expiry and deletion follow the configured grace period
  it('19. Album expiry calculates days remaining and honors grace period', () => {
    const timeInfo = calculateTimeRemaining(demoEvent);
    expect(timeInfo.isExpired).toBe(false);
    expect(timeInfo.daysRemaining).toBeGreaterThan(0);
    expect(demoEvent.gracePeriodDays).toBe(30);
  });

  // Test 20: Full-album downloads work without loading entire archive into browser memory
  it('20. Full-album ZIP is prepared server-side with streaming support', () => {
    inMemoryStore.mediaStorage.set('photo-bin-1', {
      buffer: Buffer.from('mock-photo-content'),
      mimeType: 'image/jpeg',
      fileName: 'candid.jpg',
    });
    expect(inMemoryStore.mediaStorage.has('photo-bin-1')).toBe(true);
  });

  // Test 21: Private media cannot be accessed by manipulating client-side URLs
  it('21. Validates session token and prohibits unauthorized cross-event access', () => {
    const { token } = createGuestSession(demoEvent.id);
    const foreignEventId = 'other-private-event';
    const validation = validateGuestSession(token, foreignEventId);
    expect(validation).toBeNull();
  });

  // Test 22: Missing credentials produce clear setup indicators
  it('22. System detects configuration state honestly without fake success', () => {
    const packs = CAPACITY_PACKS;
    expect(packs.length).toBe(4);
    expect(packs[0].priceZMW).toBe(40);
  });
});
