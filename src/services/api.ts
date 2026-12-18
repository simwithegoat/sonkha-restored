// Client API layer for Sonkha

export interface EventDetails {
  id: string;
  name: string;
  description: string;
  coverImageUrl?: string;
  eventDate: string;
  endDate?: string;
  timeZone: string;
  visibility: 'public' | 'private';
  status: 'draft' | 'live' | 'completed';
  albumStatus: 'active' | 'expired';
  albumDurationDays: number;
  openedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  hardCapacity: number;
  overflowBuffer: number;
  maxContributionsPerGuest: number;
  capacityPurchasePolicy: string;
  accessCode: string;
  acceptedCount: number;
  pendingCount?: number;
  daysRemaining: number;
  timeRemainingLabel: string;
  isExpired: boolean;
}

export interface CapacityStats {
  hardCapacity: number;
  overflowBuffer: number;
  totalAllowedCapacity: number;
  acceptedCount: number;
  pendingCount: number;
  totalReserved: number;
  isOverflowActive: boolean;
  isFullyExhausted: boolean;
  percentage: number;
}

export interface ContributionItem {
  id: string;
  eventId: string;
  contributorName: string;
  contributorRole?: 'guest' | 'manager' | 'owner';
  guestSessionId?: string;
  userId?: string;
  caption?: string;
  createdAt: string;
  acceptedAt?: string;
  width: number;
  height: number;
  mediaUrl: string;
  thumbnailUrl: string;
  isOwn?: boolean;
  state?: string;
}

export interface GuestSessionData {
  id: string;
  eventId: string;
  displayName: string;
  isVerified: boolean;
  createdAt: string;
}

// Phase A.3 (Finding 4): structured API errors preserve the HTTP status code
// (and the server's error code when present) so upload-queue logic can classify
// failures precisely instead of matching on message text.
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly body?: unknown;

  constructor(message: string, status: number, code?: string, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

async function toApiError(res: Response, fallbackMessage: string): Promise<ApiError> {
  let body: any;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const message = (body && typeof body.error === 'string' && body.error) || fallbackMessage;
  const code = body && typeof body.code === 'string' ? body.code : undefined;
  return new ApiError(message, res.status, code, body);
}

export const api = {
  // System diagnostics
  async getStatus() {
    const res = await fetch('/api/status');
    return res.json();
  },

  // Events
  async getEvents(): Promise<{ events: EventDetails[] }> {
    const res = await fetch('/api/events');
    return res.json();
  },

  async getEvent(id: string): Promise<{ event: EventDetails }> {
    const res = await fetch(`/api/events/${id}`);
    if (!res.ok) throw await toApiError(res, 'Event not found');
    return res.json();
  },

  async getEventByCode(code: string): Promise<{ event: EventDetails }> {
    const res = await fetch(`/api/events/by-code/${encodeURIComponent(code)}`);
    if (!res.ok) throw await toApiError(res, 'Event code not found');
    return res.json();
  },

  async createEvent(data: any): Promise<{ event: EventDetails }> {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to create event');
    return res.json();
  },

  async updateEventStatus(id: string, targetStatus: 'live' | 'completed' | 'reopen'): Promise<{ event: EventDetails }> {
    const res = await fetch(`/api/events/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetStatus }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to update event status');
    return res.json();
  },

  async extendAlbum(id: string, days: number): Promise<{ event: EventDetails; message: string }> {
    const res = await fetch(`/api/events/${id}/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ days }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to extend album');
    return res.json();
  },

  // Guest Sessions
  async joinEvent(eventId: string, displayName?: string): Promise<{
    token: string;
    session: GuestSessionData;
    event: any;
  }> {
    const res = await fetch('/api/guest/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, displayName }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to join event');
    return res.json();
  },

  async getMySession(token: string, eventId: string): Promise<{
    session: GuestSessionData;
    activeContributionsCount: number;
  }> {
    const res = await fetch(`/api/guest/me?eventId=${encodeURIComponent(eventId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw await toApiError(res, 'Session expired or invalid');
    return res.json();
  },

  async requestOtp(token: string, eventId: string, phoneNumber: string) {
    const res = await fetch('/api/guest/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, eventId, phoneNumber }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to request OTP');
    return res.json();
  },

  async verifyOtp(token: string, eventId: string, phoneNumber: string, otp: string) {
    const res = await fetch('/api/guest/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, eventId, phoneNumber, otp }),
    });
    if (!res.ok) throw await toApiError(res, 'Invalid OTP');
    return res.json();
  },

  async recoverSession(eventId: string, phoneNumber: string, otp: string) {
    const res = await fetch('/api/guest/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, phoneNumber, otp }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to recover session');
    return res.json();
  },

  // Host & Organizer Authentication
  async requestHostOtp(email: string): Promise<{ success: boolean; message: string; debugOtp?: string }> {
    const res = await fetch('/api/host/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to request verification code');
    return res.json();
  },

  async verifyHostOtp(email: string, otp: string): Promise<{ token: string; user: any }> {
    const res = await fetch('/api/host/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otp }),
    });
    if (!res.ok) throw await toApiError(res, 'Invalid or expired verification code');
    return res.json();
  },

  async getHostEvents(token: string): Promise<{ user: any; ownedEvents: any[]; managedEvents: any[] }> {
    const res = await fetch('/api/host/events', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw await toApiError(res, 'Failed to retrieve host events');
    return res.json();
  },

  async logoutHost(token?: string): Promise<void> {
    if (!token) return;
    try {
      await fetch('/api/host/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Ignored
    }
  },

  // Contributions
  async getContributions(eventId: string, guestSessionId?: string): Promise<{
    contributions: ContributionItem[];
    myContributions: any[];
    stats: CapacityStats;
  }> {
    const url = `/api/contributions?eventId=${encodeURIComponent(eventId)}${
      guestSessionId ? `&guestSessionId=${encodeURIComponent(guestSessionId)}` : ''
    }`;
    const res = await fetch(url);
    if (!res.ok) throw await toApiError(res, 'Failed to load contributions');
    return res.json();
  },

  async createUploadIntent(payload: {
    eventId: string;
    token?: string;
    guestSessionId?: string;
    contributorRole?: 'guest' | 'manager' | 'owner';
    contributorName?: string;
    organizerRole?: string;
    userId?: string;
    idempotencyKey: string;
    fileName: string;
    mimeType: string;
    byteSize: number;
    width?: number;
    height?: number;
    caption?: string;
  }) {
    const res = await fetch('/api/contributions/upload-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw await toApiError(res, 'Upload intent rejected');
    return res.json();
  },

  async confirmUpload(contributionId: string, fileDataUrl: string, width?: number, height?: number, token?: string) {
    const res = await fetch(`/api/contributions/${contributionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileDataUrl, width, height, token }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to confirm upload');
    return res.json();
  },

  async removeContribution(contributionId: string, token?: string, organizerRole?: string) {
    const res = await fetch(`/api/contributions/${contributionId}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, organizerRole }),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to remove photo');
    return res.json();
  },

  // Capacity & Payments
  async getCapacityPacks() {
    const res = await fetch('/api/capacity/packs');
    return res.json();
  },

  async initiatePurchase(payload: {
    eventId: string;
    packId: string;
    payerPhone: string;
    channel: string;
    purchaserUserId?: string;
    purchaserName?: string;
  }) {
    const res = await fetch('/api/capacity/initiate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to initiate purchase');
    return res.json();
  },

  async verifyPurchase(purchaseId: string, simulateOutcome: 'success' | 'failure' = 'success') {
    const res = await fetch('/api/capacity/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchaseId, simulateOutcome }),
    });
    if (!res.ok) throw await toApiError(res, 'Payment verification failed');
    return res.json();
  },

  // Activity Logs & Managers
  async getActivityLogs(eventId: string) {
    const res = await fetch(`/api/album/${eventId}/activity-logs`);
    return res.json();
  },

  async getManagers(eventId: string) {
    const res = await fetch(`/api/events/${eventId}/managers`);
    return res.json();
  },

  async addManager(eventId: string, data: any) {
    const res = await fetch(`/api/events/${eventId}/managers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw await toApiError(res, 'Failed to appoint manager');
    return res.json();
  },
};
