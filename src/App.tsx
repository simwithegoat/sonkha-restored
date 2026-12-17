import React, { useState, useEffect, useRef } from 'react';
import { Header } from './components/common/Header';
import { BottomNav } from './components/common/BottomNav';
import { QrModal } from './components/common/QrModal';
import { HomePage } from './components/home/HomePage';
import { EventCreationWizard } from './components/wizard/EventCreationWizard';
import { PostCreationConfirmation } from './components/events/PostCreationConfirmation';
import { JoinEventScreen } from './components/join/JoinEventScreen';
import { RecentEventsScreen } from './components/events/RecentEventsScreen';
import { SonkhaCamera } from './components/camera/SonkhaCamera';
import { LiveAlbum } from './components/album/LiveAlbum';
import { MyContributions } from './components/contributions/MyContributions';
import { GuestHome } from './components/guest/GuestHome';
import { GuestLandingPage } from './components/guest/GuestLandingPage';
import { GuestAlbumEntry } from './components/guest/GuestAlbumEntry';
import { PhotoUploadModal } from './components/guest/PhotoUploadModal';
import { OrganizerDashboard } from './components/dashboard/OrganizerDashboard';
import { HostAuthScreen } from './components/auth/HostAuthScreen';
import { HostPortalDashboard } from './components/dashboard/HostPortalDashboard';
import { api, EventDetails, ContributionItem, CapacityStats } from './services/api';
import { queueService, LocalPhotoQueueItem } from './services/dbQueue';
import { devStorage, SonkhaDevEvent, devEventToEventDetails, HostUser, GuestSession } from './services/devStorage';

type AppView =
  | 'homepage'
  | 'wizard'
  | 'post-create'
  | 'join'
  | 'recent'
  | 'host-auth'
  | 'host-portal'
  | 'event-landing'
  | 'event-guest'
  | 'event-album'
  | 'event-contributions'
  | 'event-dashboard';

export default function App() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [currentView, setCurrentView] = useState<AppView>('homepage');
  const [hostUser, setHostUser] = useState<HostUser | null>(() => devStorage.getHostSession());

  // Currently active event (for in-event views)
  const [currentEvent, setCurrentEvent] = useState<EventDetails | null>(null);
  const [activeDevEvent, setActiveDevEvent] = useState<SonkhaDevEvent | null>(null);

  // Modals & Camera
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);

  // Guest Session State
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [guestSession, setGuestSession] = useState<any>(null);
  const [isOrganizerMode, setIsOrganizerMode] = useState(false);

  // Contributions & Queue Data
  const [contributions, setContributions] = useState<ContributionItem[]>([]);
  const [capacityStats, setCapacityStats] = useState<CapacityStats | null>(null);
  const [queueItems, setQueueItems] = useState<LocalPhotoQueueItem[]>([]);

  // Hidden gallery input
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Monitor online status
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Check URL parameters for direct guest join links (e.g. ?code=XYZ)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('code') || params.get('pin');
    const hashMatch = window.location.hash.match(/(?:code|pin)=([^&]+)/i);
    const targetCode = codeParam || (hashMatch ? hashMatch[1] : null);

    if (targetCode) {
      const match = devStorage.getEventByCode(targetCode);
      if (match) {
        handleSelectEvent(match, false);
      } else {
        api.getEventByCode(targetCode)
          .then(serverRes => {
            if (serverRes?.event) {
              const ev = serverRes.event;
              const mapped: SonkhaDevEvent = {
                id: ev.id,
                name: ev.name,
                eventType: 'celebration',
                description: ev.description,
                eventDate: ev.eventDate,
                timeZone: ev.timeZone || 'Africa/Lusaka',
                coverImageUrl: ev.coverImageUrl || '',
                visibility: ev.visibility || 'public',
                hardCapacity: ev.hardCapacity || 5000,
                maxContributionsPerGuest: ev.maxContributionsPerGuest || 20,
                albumDurationDays: ev.albumDurationDays || 90,
                openingMode: 'open_now',
                status: ev.status === 'completed' ? 'completed' : 'live',
                albumStatus: ev.albumStatus === 'expired' ? 'archived' : 'active',
                accessCode: ev.accessCode,
                shareLink: typeof window !== 'undefined' ? `${window.location.origin}/?code=${ev.accessCode}` : `https://sonkha.app/?code=${ev.accessCode}`,
                createdAt: new Date().toISOString(),
                isDevPlaceholder: true,
              };
              devStorage.saveEvent(mapped);
              handleSelectEvent(mapped, false);
            }
          })
          .catch(() => {});
      }
    }
  }, []);

  // Listen to IndexedDB queue updates and trigger immediate reactive refresh when photos are accepted
  useEffect(() => {
    let lastAcceptedKey = '';
    const unsubscribe = queueService.subscribe(items => {
      const eventItems = currentEvent
        ? items.filter(i => i.eventId === currentEvent.id && i.status !== 'deleted')
        : items.filter(i => i.status !== 'deleted');
      setQueueItems(eventItems);

      // Track accepted items for this event to immediately reflect newly uploaded photos in gallery
      const acceptedItems = eventItems.filter(i => i.status === 'accepted');
      const currentAcceptedKey = acceptedItems.map(i => i.acceptedContributionId || i.id).sort().join(',');

      if (currentAcceptedKey !== lastAcceptedKey) {
        lastAcceptedKey = currentAcceptedKey;
        if (currentEvent) {
          refreshEventData(currentEvent.id);
        }
      }
    });
    return () => unsubscribe();
  }, [currentEvent?.id]);

  // Load contributions & capacity for active event - merges server, local storage, and accepted queue items so photos are never lost or delayed
  const refreshEventData = async (eventId: string) => {
    let serverContribs: ContributionItem[] = [];
    const sessionIdToQuery = guestSession?.id || guestSession?.sessionId;
    try {
      const res = await api.getContributions(eventId, sessionIdToQuery);
      if (res?.contributions && Array.isArray(res.contributions)) {
        serverContribs = res.contributions;
      }
      if (res?.stats) {
        setCapacityStats(res.stats);
      }
    } catch {
      // In dev mode without backend, ignore
    }

    const localContribs = devStorage.getContributions(eventId) || [];
    
    // Also include accepted photos directly from client queue so the very first photo appears instantly
    let queueAcceptedContribs: ContributionItem[] = [];
    try {
      const queueList = await queueService.getItemsForEvent(eventId);
      queueAcceptedContribs = queueList
        .filter(i => i.status === 'accepted')
        .map(item => ({
          id: item.acceptedContributionId || item.id,
          eventId: item.eventId,
          guestSessionId: item.guestSessionId,
          contributorName: item.contributorName || (item.contributorRole === 'owner' ? 'Host' : 'Guest'),
          contributorRole: item.contributorRole || 'guest',
          userId: item.userId,
          caption: item.caption,
          createdAt: new Date(item.createdAt).toISOString(),
          acceptedAt: item.acceptedAt || new Date(item.updatedAt || Date.now()).toISOString(),
          width: item.width || 1200,
          height: item.height || 900,
          mediaUrl: item.acceptedContributionId ? `/api/media/${item.acceptedContributionId}` : item.dataUrl,
          thumbnailUrl: item.acceptedContributionId ? `/api/media/${item.acceptedContributionId}?thumb=true` : item.dataUrl,
          isOwn: !isOrganizerMode && Boolean(sessionIdToQuery && item.guestSessionId === sessionIdToQuery),
        }));
    } catch {
      // IndexedDB fallback
    }

    // Single consistent map keyed by stable contribution ID
    const mergedMap = new Map<string, ContributionItem>();
    serverContribs.forEach(c => mergedMap.set(c.id, c));
    localContribs.forEach(c => {
      if (!mergedMap.has(c.id)) {
        mergedMap.set(c.id, c);
      }
    });
    queueAcceptedContribs.forEach(c => {
      if (!mergedMap.has(c.id)) {
        mergedMap.set(c.id, c);
      }
    });

    const all = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    // Normalize isOwn strictly based on active guest session vs host role
    const normalized = all.map(c => ({
      ...c,
      isOwn: Boolean(
        !isOrganizerMode &&
        sessionIdToQuery &&
        c.contributorRole === 'guest' &&
        c.guestSessionId === sessionIdToQuery
      ),
    }));

    setContributions(normalized);
    setCurrentEvent(prev => {
      if (!prev || prev.id !== eventId) return prev;
      return {
        ...prev,
        acceptedCount: normalized.length,
      };
    });
  };

  // Join as guest session - resumes existing session via token if present
  const joinGuestSession = async (eventId: string, name?: string) => {
    const savedToken = devStorage.getGuestToken(eventId);
    if (savedToken) {
      try {
        const mySession = await api.getMySession(savedToken, eventId);
        if (mySession?.session) {
          setGuestSession(mySession.session);
          setGuestToken(savedToken);
          return;
        }
      } catch {
        // Token invalid or expired, continue to joinEvent
      }
    }
    try {
      const res = await api.joinEvent(eventId, name);
      setGuestSession(res.session);
      setGuestToken(res.token);
      if (res.token) {
        devStorage.setGuestToken(eventId, res.token);
      }
    } catch {
      // Dev mode fallback
      const fallbackId = `guest-${Date.now()}`;
      setGuestSession({ id: fallbackId, sessionId: fallbackId, displayName: name || 'Guest' });
    }
  };

  // Handler: Selecting an event to open
  const handleSelectEvent = async (event: SonkhaDevEvent, isHost = false) => {
    setActiveDevEvent(event);
    const details = devEventToEventDetails(event);
    setCurrentEvent(details);
    setIsOrganizerMode(isHost);

    if (isHost) {
      if (!hostUser) {
        const defaultHost: HostUser = {
          id: 'host-owner-001',
          email: event.ownerEmail || 'host@sonkha.app',
          name: 'Event Host',
          role: 'owner',
          createdAt: new Date().toISOString(),
        };
        setHostUser(defaultHost);
        devStorage.setHostSession(defaultHost);
      }
      await refreshEventData(event.id);
      setCurrentView('event-dashboard');
    } else {
      // Guest access: load existing device session if available
      const existing = devStorage.getGuestSession(event.id);
      if (existing) {
        setGuestSession(existing);
        await joinGuestSession(event.id);
        await refreshEventData(event.id);
        // Returning guest: return directly to album/contribution view
        setCurrentView('event-guest');
      } else {
        await joinGuestSession(event.id);
        await refreshEventData(event.id);
        // First-time guest: route to dedicated Guest Invitation Landing Page
        setCurrentView('event-landing');
      }
    }
  };

  // Handler: Guest confirmed joining or returning to album from landing page
  const handleGuestJoin = async (event: SonkhaDevEvent) => {
    let session = devStorage.getGuestSession(event.id);
    if (!session) {
      session = devStorage.createGuestSession(event.id);
    }
    setGuestSession(session);
    setIsOrganizerMode(false);
    await joinGuestSession(event.id);
    await refreshEventData(event.id);
    setCurrentView('event-guest');
  };

  // Handler: Post-creation event completion - automatically redirected to event page!
  const handleEventCreated = async (createdEvent: SonkhaDevEvent) => {
    setActiveDevEvent(createdEvent);
    const details = devEventToEventDetails(createdEvent);
    setCurrentEvent(details);
    setIsOrganizerMode(true);

    if (!hostUser) {
      const defaultHost: HostUser = {
        id: 'host-owner-001',
        email: createdEvent.ownerEmail || 'host@sonkha.app',
        name: 'Event Host',
        role: 'owner',
        createdAt: new Date().toISOString(),
      };
      setHostUser(defaultHost);
      devStorage.setHostSession(defaultHost);
    }
    await refreshEventData(createdEvent.id);

    // Automatically redirected to the event page with album controls & pictures!
    setCurrentView('event-dashboard');
  };

  // Handler: Gallery selection - opens photo upload modal with selected files
  const handleGallerySelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !currentEvent) return;
    setPendingUploadFiles(Array.from(files));
    setIsUploadModalOpen(true);
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const handleOpenPhotoPicker = () => {
    setPendingUploadFiles([]);
    setIsUploadModalOpen(true);
  };

  // Authoritative accepted moments shared in the album for this event
  const sharedMomentsCount = contributions.length;

  // Personal guest quota: each unique contribution owned by the current guest session with contributorRole === 'guest'
  const currentGuestId = !isOrganizerMode ? (guestSession?.id || guestSession?.sessionId) : null;
  const acceptedOwnIds = new Set(
    contributions
      .filter(
        c =>
          currentGuestId &&
          c.contributorRole === 'guest' &&
          ((c as any).guestSessionId ? (c as any).guestSessionId === currentGuestId : c.isOwn)
      )
      .map(c => c.id)
  );
  const ownAcceptedCount = acceptedOwnIds.size;

  // 2. Queue items holding a guest reservation slot:
  const unacceptedQueueItems = queueItems.filter(
    i =>
      i.status !== 'deleted' &&
      i.status !== 'accepted' &&
      i.status !== 'failed_terminal' &&
      i.contributorRole !== 'owner' &&
      i.contributorRole !== 'manager' &&
      (currentGuestId ? i.guestSessionId === currentGuestId : true) &&
      (!i.acceptedContributionId || !acceptedOwnIds.has(i.acceptedContributionId))
  );

  const pendingUploadsCount = queueItems.filter(
    i =>
      (i.status === 'local' ||
        i.status === 'queued' ||
        i.status === 'uploading' ||
        i.status === 'waiting_for_connection') &&
      i.contributorRole !== 'owner' &&
      i.contributorRole !== 'manager' &&
      (currentGuestId ? i.guestSessionId === currentGuestId : true)
  ).length;

  const failedUploadsCount = queueItems.filter(
    i =>
      i.status === 'failed_retryable' &&
      i.contributorRole !== 'owner' &&
      i.contributorRole !== 'manager' &&
      (currentGuestId ? i.guestSessionId === currentGuestId : true)
  ).length;

  // Personal quota used = unique accepted own photos + active unaccepted queue reservations
  const activeCount = ownAcceptedCount + unacceptedQueueItems.length;

  const handleOpenHostAuth = () => {
    if (hostUser) {
      setCurrentView('host-portal');
    } else {
      setCurrentView('host-auth');
    }
  };

  const handleHostSignOut = () => {
    devStorage.setHostSession(null);
    setHostUser(null);
    setCurrentView('homepage');
  };

  const maxAllowed = currentEvent?.maxContributionsPerGuest || 20;

  return (
    <div className="min-h-screen bg-white text-[#4A423C] flex flex-col antialiased selection:bg-[#D96A45]/20 selection:text-[#D96A45]" style={{ backgroundColor: '#FFFFFF' }}>
      {/* Top Application Header */}
      <Header
        currentView={currentView}
        isOrganizerMode={isOrganizerMode}
        onToggleOrganizerMode={() => {
          const next = !isOrganizerMode;
          setIsOrganizerMode(next);
          setCurrentView(next ? 'event-dashboard' : 'event-guest');
        }}
        onGoHome={() => setCurrentView('homepage')}
        onOpenJoinCode={() => setCurrentView('join')}
        onOpenQrPlacard={() => setIsQrModalOpen(true)}
        onCreateEvent={() => setCurrentView('wizard')}
        onViewRecent={() => setCurrentView('recent')}
        onOpenHostAuth={handleOpenHostAuth}
        hostUser={hostUser}
        onSignOut={handleHostSignOut}
        isOnline={isOnline}
        hasEvent={Boolean(currentEvent)}
        eventName={currentEvent?.name}
        activeCount={activeCount}
        maxAllowed={maxAllowed}
      />

      {/* Main Responsive Viewport */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 pb-24 bg-white" style={{ backgroundColor: '#FFFFFF' }}>
        {/* VIEW 1: HOMEPAGE (Goal 1) */}
        {currentView === 'homepage' && (
          <HomePage
            onCreateEvent={() => setCurrentView('wizard')}
            onJoinEvent={() => setCurrentView('join')}
            onViewRecentEvents={() => setCurrentView('recent')}
            onSelectEvent={handleSelectEvent}
            onOpenHostAuth={handleOpenHostAuth}
            hostUser={hostUser}
          />
        )}

        {/* VIEW: HOST SIGN IN / REGISTRATION */}
        {currentView === 'host-auth' && (
          <HostAuthScreen
            onSuccess={user => {
              setHostUser(user);
              setCurrentView('host-portal');
            }}
            onGoHome={() => setCurrentView('homepage')}
          />
        )}

        {/* VIEW: HOST PORTAL DASHBOARD */}
        {currentView === 'host-portal' &&
          (hostUser ? (
            <HostPortalDashboard
              hostUser={hostUser}
              onSelectEvent={(ev, isHost) => handleSelectEvent(ev, isHost)}
              onCreateEvent={() => setCurrentView('wizard')}
              onSignOut={handleHostSignOut}
              onGoHome={() => setCurrentView('homepage')}
              onOpenQrPlacard={ev => {
                setActiveDevEvent(ev);
                const details = devEventToEventDetails(ev);
                setCurrentEvent(details);
                setIsQrModalOpen(true);
              }}
            />
          ) : (
            <HostAuthScreen
              onSuccess={user => {
                setHostUser(user);
                setCurrentView('host-portal');
              }}
              onGoHome={() => setCurrentView('homepage')}
            />
          ))}

        {/* VIEW 2: 3-STEP EVENT CREATION WIZARD (Goal 2 & 3) */}
        {currentView === 'wizard' && (
          <EventCreationWizard
            onComplete={handleEventCreated}
            onCancel={() => setCurrentView('homepage')}
          />
        )}

        {/* VIEW 3: POST-CREATION EXPERIENCE (Goal 4) */}
        {currentView === 'post-create' && activeDevEvent && (
          <PostCreationConfirmation
            event={activeDevEvent}
            onViewAlbum={() => {
              setIsOrganizerMode(false);
              setCurrentView('event-album');
            }}
            onManageEvent={() => {
              setIsOrganizerMode(true);
              setCurrentView('event-dashboard');
            }}
            onCreateAnother={() => setCurrentView('wizard')}
            onGoHome={() => setCurrentView('homepage')}
          />
        )}

        {/* VIEW 4: JOIN EVENT SCREEN (Goal 5) */}
        {currentView === 'join' && (
          <JoinEventScreen
            onJoinSuccess={matchedEvent => {
              handleSelectEvent(matchedEvent, false);
            }}
            onGoHome={() => setCurrentView('homepage')}
          />
        )}

        {/* VIEW 5: RECENT EVENTS SCREEN (Goal 6) */}
        {currentView === 'recent' && (
          <RecentEventsScreen
            onSelectEvent={handleSelectEvent}
            onCreateEvent={() => setCurrentView('wizard')}
            onJoinEvent={() => setCurrentView('join')}
            onGoHome={() => setCurrentView('homepage')}
          />
        )}

        {/* VIEW: GUEST INVITATION LANDING PAGE */}
        {currentView === 'event-landing' && activeDevEvent && (
          <GuestLandingPage
            event={activeDevEvent}
            onJoinAlbum={() => handleGuestJoin(activeDevEvent)}
            onReturnToAlbum={() => handleGuestJoin(activeDevEvent)}
            onGoHome={() => setCurrentView('homepage')}
            onChangePin={() => setCurrentView('join')}
          />
        )}

        {/* VIEW 6: GUEST ALBUM ENTRY (Three Core Actions) */}
        {currentView === 'event-guest' && currentEvent && (
          <GuestAlbumEntry
            event={currentEvent}
            activeCount={activeCount}
            maxAllowed={maxAllowed}
            sharedMomentsCount={sharedMomentsCount}
            pendingUploadsCount={pendingUploadsCount}
            failedUploadsCount={failedUploadsCount}
            guestSession={guestSession}
            onLaunchCamera={() => setIsCameraOpen(true)}
            onPickPhotos={handleOpenPhotoPicker}
            onViewAlbum={() => setCurrentView('event-album')}
            onViewMyContributions={() => setCurrentView('event-contributions')}
            onOpenQr={() => setIsQrModalOpen(true)}
            onReturnToLanding={() => setCurrentView('event-landing')}
          />
        )}

        {/* VIEW 7: IN-EVENT LIVE ALBUM */}
        {currentView === 'event-album' && currentEvent && (
          <LiveAlbum
            eventName={currentEvent.name}
            isLive={currentEvent.status === 'live'}
            contributions={contributions}
            onTakePhotos={() => setIsCameraOpen(true)}
            onPickPhotos={handleOpenPhotoPicker}
            onRefresh={() => refreshEventData(currentEvent.id)}
          />
        )}

        {/* VIEW 8: IN-EVENT MY CONTRIBUTIONS */}
        {currentView === 'event-contributions' && currentEvent && (
          <MyContributions
            queueItems={queueItems}
            activeCount={activeCount}
            maxAllowed={maxAllowed}
            onTakePhotos={() => setIsCameraOpen(true)}
            onRefresh={() => refreshEventData(currentEvent.id)}
          />
        )}

        {/* VIEW 9: IN-EVENT ORGANIZER DASHBOARD (Host Event Album & Controls Page) */}
        {currentView === 'event-dashboard' && currentEvent && (
          <OrganizerDashboard
            event={currentEvent}
            capacityStats={capacityStats}
            contributions={contributions}
            onRefresh={() => refreshEventData(currentEvent.id)}
            onOpenQr={() => setIsQrModalOpen(true)}
            onViewAlbum={() => setCurrentView('event-album')}
            onLaunchCamera={() => setIsCameraOpen(true)}
            onPickPhotos={handleOpenPhotoPicker}
            onToggleGuestView={() => {
              setIsOrganizerMode(false);
              setCurrentView('event-guest');
            }}
          />
        )}
      </main>

      {/* Hidden File Input for Native Gallery Uploads */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleGallerySelected}
      />

      {/* Bottom Navigation (Only visible when actively inside event album views, not on invitation landing) */}
      {currentEvent && currentView.startsWith('event-') && currentView !== 'event-landing' && (
        <BottomNav
          currentTab={
            currentView === 'event-guest'
              ? 'home'
              : currentView === 'event-album'
              ? 'album'
              : currentView === 'event-contributions'
              ? 'contributions'
              : 'dashboard'
          }
          onChangeTab={tab => {
            if (tab === 'home') setCurrentView('event-guest');
            else if (tab === 'album') setCurrentView('event-album');
            else if (tab === 'contributions') setCurrentView('event-contributions');
            else setCurrentView('event-dashboard');
          }}
          onLaunchCamera={() => setIsCameraOpen(true)}
          isOrganizerMode={isOrganizerMode}
          contributionsCount={contributions.length}
          activeCount={activeCount}
        />
      )}

      {/* Photo Upload Modal (Choose from Device) */}
      {isUploadModalOpen && currentEvent && (
        <PhotoUploadModal
          isOpen={isUploadModalOpen}
          onClose={() => {
            setIsUploadModalOpen(false);
            setPendingUploadFiles([]);
          }}
          eventId={currentEvent.id}
          eventName={currentEvent.name}
          maxAllowed={maxAllowed}
          activeCount={activeCount}
          isOrganizer={isOrganizerMode}
          contributorRole={isOrganizerMode ? (hostUser?.role || 'owner') : 'guest'}
          userId={isOrganizerMode ? (hostUser?.id || 'host-owner') : undefined}
          guestSessionId={!isOrganizerMode ? (guestSession?.id || guestSession?.sessionId) : undefined}
          guestToken={isOrganizerMode ? undefined : (guestToken || undefined)}
          guestDisplayName={
            isOrganizerMode
              ? (hostUser?.name || 'Event Host')
              : (guestSession?.displayName || 'Anonymous Guest')
          }
          initialFiles={pendingUploadFiles}
          onUploadSuccess={async () => {
            await refreshEventData(currentEvent.id);
          }}
          onViewLiveAlbum={() => {
            setIsUploadModalOpen(false);
            setCurrentView('event-album');
          }}
        />
      )}

      {/* Camera Capture Modal */}
      {isCameraOpen && currentEvent && (
        <SonkhaCamera
          eventId={currentEvent.id}
          isOrganizer={isOrganizerMode}
          contributorRole={isOrganizerMode ? (hostUser?.role || 'owner') : 'guest'}
          contributorName={
            isOrganizerMode
              ? (hostUser?.name || 'Event Host')
              : (guestSession?.displayName || 'Guest')
          }
          userId={isOrganizerMode ? (hostUser?.id || 'host-owner') : undefined}
          guestSessionId={!isOrganizerMode ? (guestSession?.id || guestSession?.sessionId) : undefined}
          guestToken={isOrganizerMode ? undefined : (guestToken || undefined)}
          activeCount={activeCount}
          maxAllowed={maxAllowed}
          onClose={() => setIsCameraOpen(false)}
          onPhotoQueued={async () => {
            await refreshEventData(currentEvent.id);
          }}
        />
      )}

      {/* QR Placard Modal */}
      {isQrModalOpen && currentEvent && (
        <QrModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
          eventName={currentEvent.name}
          accessCode={currentEvent.accessCode}
          eventUrl={`${window.location.origin}/?code=${currentEvent.accessCode}`}
          eventDate={currentEvent.eventDate}
          eventDescription={currentEvent.description}
        />
      )}
    </div>
  );
}
