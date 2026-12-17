import React, { useState } from 'react';
import {
  Sparkles,
  KeyRound,
  QrCode,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Camera,
  Layers,
  UserCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { devStorage, SonkhaDevEvent, RecentEventEntry, type HostUser } from '../../services/devStorage';
import { SonkhaLogo } from '../common/SonkhaLogo';

interface HomePageProps {
  onCreateEvent: () => void;
  onJoinEvent: () => void;
  onViewRecentEvents: () => void;
  onSelectEvent: (event: SonkhaDevEvent, isHost: boolean) => void;
  onOpenHostAuth: () => void;
  hostUser?: HostUser | null;
}

export const HomePage: React.FC<HomePageProps> = ({
  onCreateEvent,
  onJoinEvent,
  onViewRecentEvents,
  onSelectEvent,
  onOpenHostAuth,
  hostUser,
}) => {
  const [quickCode, setQuickCode] = useState('');
  const [quickCodeError, setQuickCodeError] = useState<string | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [closedEventNotice, setClosedEventNotice] = useState<string | null>(null);

  const recentEvents: RecentEventEntry[] = devStorage.getRecentEvents();
  const allEvents = devStorage.getEvents();

  // Determine user experience state reliably:
  // 1. returning_host: signed in as host AND has hosted events
  // 2. host_no_events: signed in as host BUT 0 hosted events
  // 3. returning_guest: not signed in as host, has recent events in browser storage
  // 4. first_time: not signed in, no recent events
  const hostOwnedEvents = hostUser
    ? allEvents.filter(e => e.ownerEmail === hostUser.email || recentEvents.some(r => r.id === e.id && r.role === 'owner'))
    : [];

  const userState: 'returning_host' | 'host_no_events' | 'returning_guest' | 'first_time' = (() => {
    if (hostUser) {
      return hostOwnedEvents.length > 0 ? 'returning_host' : 'host_no_events';
    }
    if (recentEvents.length > 0) {
      return 'returning_guest';
    }
    return 'first_time';
  })();

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickCode.trim().toUpperCase();
    if (!clean) {
      setQuickCodeError('Please enter an event PIN.');
      return;
    }
    const match = devStorage.getEventByCode(clean);
    if (match) {
      setQuickCodeError(null);
      onSelectEvent(match, false);
    } else {
      setQuickCodeError(`PIN "${clean}" was not found. Please check your PIN.`);
    }
  };

  const handleOpenRecent = (entry: RecentEventEntry) => {
    const full = devStorage.getEventById(entry.id) || devStorage.getEventByCode(entry.accessCode);
    const isOwner = entry.role === 'owner';
    
    // Check if album is closed/expired
    const isClosed = entry.albumStatus === 'closed' || full?.albumStatus === 'closed';
    if (isClosed && !isOwner) {
      setClosedEventNotice(`"${entry.name}" has concluded and uploads are closed. You can still view previously shared memories.`);
    }

    if (full) {
      onSelectEvent(full, isOwner);
    } else {
      // Fallback
      const fallback: SonkhaDevEvent = {
        id: entry.id,
        name: entry.name,
        eventType: entry.eventType || 'celebration',
        eventDate: entry.eventDate || new Date().toISOString(),
        timeZone: 'Africa/Lusaka',
        coverImageUrl: entry.coverImageUrl,
        visibility: 'public',
        hardCapacity: 5000,
        maxContributionsPerGuest: 20,
        albumDurationDays: 90,
        openingMode: 'open_now',
        status: entry.status || 'live',
        albumStatus: entry.albumStatus || 'active',
        accessCode: entry.accessCode,
        createdAt: new Date().toISOString(),
        shareLink: typeof window !== 'undefined' ? `${window.location.origin}/?code=${entry.accessCode}` : `https://sonkha.app/?code=${entry.accessCode}`,
        isDevPlaceholder: true,
      };
      onSelectEvent(fallback, isOwner);
    }
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return '';
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto space-y-6 sm:space-y-8 animate-fadeIn pb-8 px-3">
      {/* Closed Event Dismissible Notification */}
      {closedEventNotice && (
        <div className="p-3 rounded-2xl bg-[#FBF9F6] border border-[#E8E2D8] flex items-center justify-between gap-3 text-xs text-[#221C19]">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#D96A45] shrink-0" />
            <span>{closedEventNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setClosedEventNotice(null)}
            className="p-1 text-[#70675F] hover:text-[#221C19] cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 1. COMPACT BRAND WORDMARK & TAGLINE                                  */}
      {/* ==================================================================== */}
      <header className="flex justify-center pt-2 sm:pt-4">
        <SonkhaLogo variant="full" />
      </header>

      {/* ==================================================================== */}
      {/* 2. SHORT HEADING & SUBTITLE (STATE-AWARE)                            */}
      {/* ==================================================================== */}
      <section className="text-center space-y-2 max-w-lg mx-auto">
        {userState === 'returning_guest' ? (
          <>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#221C19] tracking-tight">
              Welcome back.
            </h2>
            <p className="text-xs sm:text-sm text-[#4A423C] leading-relaxed">
              Reopen your recent celebrations or enter a new event PIN below.
            </p>
          </>
        ) : userState === 'returning_host' ? (
          <>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#221C19] tracking-tight">
              Host Workspace
            </h2>
            <p className="text-xs sm:text-sm text-[#4A423C] leading-relaxed">
              Signed in as <strong className="text-[#221C19]">{hostUser?.email}</strong>. Manage your live albums and guest contributions.
            </p>
          </>
        ) : userState === 'host_no_events' ? (
          <>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#221C19] tracking-tight">
              Host Workspace
            </h2>
            <p className="text-xs sm:text-sm text-[#4A423C] leading-relaxed">
              Signed in as <strong className="text-[#221C19]">{hostUser?.email}</strong>. Create your first celebration album in minutes.
            </p>
          </>
        ) : (
          <>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#221C19] tracking-tight">
              Your moments, together.
            </h2>
            <p className="text-xs sm:text-sm text-[#4A423C] leading-relaxed">
              Authentic memories gathered from every table. No guest apps or accounts required.
            </p>
          </>
        )}
      </section>

      {/* ==================================================================== */}
      {/* 3. TWO PROMINENT ACTIONS (CREATE & JOIN)                             */}
      {/* ==================================================================== */}
      <section className="space-y-3 max-w-md mx-auto">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Action 1: Create an Event */}
          <button
            type="button"
            onClick={onCreateEvent}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-sm shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer hover:scale-[1.01]"
          >
            <Sparkles className="w-4 h-4" />
            <span>Create an Event</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {/* Action 2: Join an Event */}
          <button
            type="button"
            onClick={onJoinEvent}
            className="w-full py-3.5 px-4 rounded-2xl bg-white hover:bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45] text-[#221C19] text-xs font-bold uppercase tracking-wider shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-[#D96A45]" />
            <span>Join with PIN / QR</span>
          </button>
        </div>

        {/* Compact Inline PIN Entry */}
        <form
          onSubmit={handleQuickJoin}
          className="p-1.5 bg-white border border-[#E8E2D8] rounded-2xl flex items-center gap-2 shadow-sm focus-within:border-[#D96A45] focus-within:ring-2 focus-within:ring-[#D96A45]/20 transition-all"
        >
          <div className="pl-3 text-[#70675F]">
            <KeyRound className="w-4 h-4 text-[#D96A45]" />
          </div>
          <input
            type="text"
            value={quickCode}
            onChange={e => {
              setQuickCode(e.target.value.toUpperCase());
              if (quickCodeError) setQuickCodeError(null);
            }}
            placeholder="Enter PIN (e.g. WED-2026)"
            maxLength={14}
            className="flex-1 bg-transparent border-none text-xs font-mono font-bold text-[#221C19] placeholder:text-[#A89F95] outline-none uppercase"
          />
          <button
            type="button"
            onClick={onJoinEvent}
            title="Scan QR Code"
            className="p-2 text-[#70675F] hover:text-[#D96A45] rounded-xl hover:bg-[#FAF7F2] transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[#221C19] hover:bg-[#3D332D] text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer"
          >
            Join
          </button>
        </form>

        {quickCodeError && (
          <p className="text-[11px] text-rose-600 font-medium pl-3">{quickCodeError}</p>
        )}
      </section>

      {/* ==================================================================== */}
      {/* 4. COMPACT RECENT EVENTS SECTION (WHEN RELEVANT)                     */}
      {/* ==================================================================== */}
      {recentEvents.length > 0 && (
        <section className="space-y-3 pt-1">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-[#D96A45]" />
              <h3 className="font-serif font-bold text-base text-[#221C19]">
                {userState === 'returning_host' ? 'My Events' : 'Recent Events'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onViewRecentEvents}
              className="text-xs font-semibold text-[#D96A45] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View all ({recentEvents.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {recentEvents.slice(0, 4).map(evt => {
              const full = devStorage.getEventById(evt.id) || devStorage.getEventByCode(evt.accessCode);
              const isOwner = evt.role === 'owner';
              const isClosed = evt.albumStatus === 'closed' || full?.albumStatus === 'closed';
              const isLive = (evt.status === 'live' || full?.status === 'live') && !isClosed;
              const photoCount = evt.acceptedCount ?? (full ? devStorage.getContributions(full.id).length : 0);
              const dateStr = formatDate(evt.eventDate || full?.eventDate);

              return (
                <div
                  key={evt.id}
                  onClick={() => handleOpenRecent(evt)}
                  className="p-3 rounded-2xl bg-white border border-[#E8E2D8] hover:border-[#D96A45] flex items-center justify-between gap-3 cursor-pointer transition-all hover:shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={evt.coverImageUrl || 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=300&q=80'}
                      alt={evt.name}
                      className="w-11 h-11 rounded-xl object-cover border border-[#E8E2D8] shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-serif font-bold text-[#221C19] truncate">
                        {evt.name}
                      </p>

                      {/* Zero-Pill Clean Typographic Metadata */}
                      <div className="flex items-center gap-1.5 text-[11px] text-[#70675F] truncate">
                        {isOwner ? (
                          <span className="font-semibold text-[#D96A45]">Host</span>
                        ) : (
                          <span>Guest</span>
                        )}

                        <span className="text-[#A89F95]">·</span>

                        {isLive ? (
                          <span className="inline-flex items-center gap-1 text-[#059669] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse" />
                            Live
                          </span>
                        ) : isClosed ? (
                          <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Closed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#70675F]">
                            Concluded
                          </span>
                        )}

                        <span className="text-[#A89F95]">·</span>
                        <span>{photoCount} photos</span>

                        {dateStr && (
                          <>
                            <span className="text-[#A89F95] hidden sm:inline">·</span>
                            <span className="hidden sm:inline">{dateStr}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <ArrowRight className="w-4 h-4 text-[#D96A45] shrink-0" />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================================================================== */}
      {/* 5. COLLAPSIBLE "HOW SONKHA WORKS" (HIDDEN BY DEFAULT)               */}
      {/* ==================================================================== */}
      <section className="text-center pt-1">
        <button
          type="button"
          onClick={() => setShowHowItWorks(prev => !prev)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#70675F] hover:text-[#D96A45] transition-colors py-1 cursor-pointer"
        >
          <span>How does Sonkha work?</span>
          {showHowItWorks ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>

        {showHowItWorks && (
          <div className="mt-3 p-4 sm:p-5 rounded-3xl bg-white border border-[#E8E2D8] text-left shadow-sm animate-fadeIn">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <span className="font-serif font-extrabold text-[#D96A45] text-sm">01</span>
                <h4 className="font-serif font-bold text-xs text-[#221C19]">Create Album</h4>
                <p className="text-[11px] text-[#70675F] leading-relaxed">
                  Set event title, date, and upload limit in under 2 minutes.
                </p>
              </div>
              <div className="space-y-1">
                <span className="font-serif font-extrabold text-[#D96A45] text-sm">02</span>
                <h4 className="font-serif font-bold text-xs text-[#221C19]">Table QR Placards</h4>
                <p className="text-[11px] text-[#70675F] leading-relaxed">
                  Guests scan the table sign with phone camera. Zero app download, zero accounts.
                </p>
              </div>
              <div className="space-y-1">
                <span className="font-serif font-extrabold text-[#D96A45] text-sm">03</span>
                <h4 className="font-serif font-bold text-xs text-[#221C19]">Gather Memories</h4>
                <p className="text-[11px] text-[#70675F] leading-relaxed">
                  Photos stream live into one shared gallery. Download full-res archive anytime.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* 6. DISCREET HOST PORTAL ENTRY (DOES NOT COMPETE WITH PRIMARY CTAS)    */}
      {/* ==================================================================== */}
      <footer className="pt-4 border-t border-[#E8E2D8]/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#70675F]">
        <div className="flex items-center gap-2 text-center sm:text-left">
          <UserCircle2 className="w-4 h-4 text-[#D96A45] shrink-0" />
          {hostUser ? (
            <span>
              Host Account: <strong className="text-[#221C19]">{hostUser.email}</strong>
            </span>
          ) : (
            <span>Hosting an event? Manage albums and download archives.</span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenHostAuth}
          className="font-bold text-[#D96A45] hover:underline flex items-center gap-1 text-[11px] uppercase tracking-wider shrink-0 cursor-pointer"
        >
          <span>{hostUser ? 'Open Host Portal' : 'Host Sign In'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </footer>
    </div>
  );
};
