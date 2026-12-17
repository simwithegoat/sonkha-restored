// Server-side domain types for Sonkha
export type EventStatus = 'draft' | 'live' | 'completed';
export type AlbumStatus = 'active' | 'expired';
export type EventVisibility = 'public' | 'private';
export type ContributionState = 'pending_upload' | 'accepted' | 'rejected' | 'deleted';
export type ContributorRole = 'guest' | 'manager' | 'owner';
export type CapacityPurchasePolicy = 'owner_only' | 'all_managers' | 'owner_and_selected';

export interface ManagerPermissions {
  canViewDashboard: boolean;
  canViewAlbum: boolean;
  canAddPhotos: boolean;
  canRemovePhotos: boolean;
  canDownloadPhotos: boolean;
  canDownloadFullAlbum: boolean;
  canManageEventStatus: boolean;
  canReopenEvent: boolean;
  canPurchaseCapacity: boolean;
  canManageManagers: boolean;
  canChangeAccessSettings: boolean;
  canExtendAlbum: boolean;
  canDeleteEvent: boolean;
}

export interface HostUser {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'manager';
  createdAt: string;
}

export interface SonkhaEvent {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  coverImageUrl?: string;
  eventDate: string;
  endDate?: string;
  timeZone: string;
  visibility: EventVisibility;
  status: EventStatus;
  albumStatus: AlbumStatus;
  albumDurationDays: number;
  openedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  gracePeriodDays: number;
  hardCapacity: number;
  overflowBuffer: number;
  maxContributionsPerGuest: number;
  capacityPurchasePolicy: CapacityPurchasePolicy;
  accessCode: string;
  createdAt: string;
  updatedAt: string;
}

export interface GuestSession {
  id: string;
  eventId: string;
  tokenHash: string;
  displayName: string;
  phoneNumberHash?: string;
  isVerified: boolean;
  createdAt: string;
  lastActiveAt: string;
}

export interface Contribution {
  id: string;
  eventId: string;
  guestSessionId?: string;
  userId?: string;
  contributorRole: ContributorRole;
  contributorName: string;
  idempotencyKey: string;
  state: ContributionState;
  storagePath: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  caption?: string;
  acceptedAt?: string;
  deletedAt?: string;
  deletedByRole?: string;
  createdAt: string;
}

export interface CapacityPurchase {
  id: string;
  eventId: string;
  purchasedByUserId?: string;
  purchaserName?: string;
  capacityUnits: number;
  amountPaid: number;
  currency: string;
  status: 'pending' | 'completed' | 'failed';
  provider: string;
  providerReference: string;
  completedAt?: string;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  eventId: string;
  actorId?: string;
  actorRole: ContributorRole | 'system';
  actorName: string;
  action: string;
  metadata: Record<string, any>;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  eventId: string;
  recipientType: 'organizer' | 'guest_session' | 'all';
  guestSessionId?: string;
  title: string;
  message: string;
  category: 'capacity' | 'event_status' | 'contribution' | 'expiry';
  isRead: boolean;
  createdAt: string;
}
