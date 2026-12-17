import React, { useState } from 'react';
import {
  Clock,
  Trash2,
  ArrowRight,
  ArrowLeft,
  ExternalLink,
  Shield,
  Camera,
  AlertCircle,
  Plus,
  KeyRound,
  Info,
} from 'lucide-react';
import { devStorage, RecentEventEntry, SonkhaDevEvent } from '../../services/devStorage';

interface RecentEventsScreenProps {
  onSelectEvent: (event: SonkhaDevEvent, isHost: boolean) => void;
  onCreateEvent: () => void;
  onJoinEvent: () => void;
  onGoHome: () => void;
}

export const RecentEventsScreen: React.FC<RecentEventsScreenProps> = ({
  onSelectEvent,
  onCreateEvent,
  onJoinEvent,
  onGoHome,
}) => {
  const [recents, setRecents] = useState<RecentEventEntry[]>(() => devStorage.getRecentEvents());

  const handleClear = () => {
    if (confirm('Clear your browser-local recent events history?')) {
      devStorage.clearRecentEvents();
      setRecents([]);
    }
  };

  const handleRemoveOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    devStorage.removeRecentEvent(id);
    setRecents(devStorage.getRecentEvents());
  };

  const handleOpen = (entry: RecentEventEntry) => {
    const full = devStorage.getEventById(entry.id) || devStorage.getEventByCode(entry.accessCode);
    if (full) {
      onSelectEvent(full, entry.role === 'owner');
    } else {
      // Fallback object if removed
      const fallback: SonkhaDevEvent = {
        id: entry.id,
        name: entry.name,
        eventType: entry.eventType,
        eventDate: new Date().toISOString(),
        timeZone: 'Africa/Lusaka',
        coverImageUrl: entry.coverImageUrl,
        visibility: 'public',
        hardCapacity: 5000,
        maxContributionsPerGuest: 20,
        albumDurationDays: 90,
        openingMode: 'open_now',
        status: 'live',
        albumStatus: 'active',
        accessCode: entry.accessCode,
        shareLink: typeof window !== 'undefined' ? `${window.location.origin}/?code=${entry.accessCode}` : `https://sonkha.app/?code=${entry.accessCode}`,
        createdAt: new Date().toISOString(),
        isDevPlaceholder: true,
      };
      onSelectEvent(fallback, entry.role === 'owner');
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto space-y-5 animate-fadeIn">
      {/* Top Navigation */}
      <div className="flex items-center justify-between pb-2 border-b border-[#E8E2D8]">
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#70675F] hover:text-[#D96A45] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Homepage</span>
        </button>

        {recents.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="text-xs text-rose-600 hover:text-rose-800 flex items-center gap-1 font-semibold"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* Development Disclaimer Notice */}
      <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <span className="font-bold">Browser Local Storage Notice</span>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            These entries represent your browser's local exploration history for Phase 1. They do not constitute server-validated identity or authorization. In Phase 2, this will be integrated with Supabase user accounts and verified guest sessions.
          </p>
        </div>
      </div>

      {/* Main Card */}
      <div className="bg-white border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-card space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45]">
              <Clock className="w-3.5 h-3.5 text-[#D96A45]" />
              Local Session Memory
            </span>
            <h2 className="text-2xl font-serif font-bold text-[#221C19] mt-1">
              My Recent Events
            </h2>
            <p className="text-xs text-[#70675F] mt-1">
              Events you've recently created or joined on this device.
            </p>
          </div>

          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-[#FAF7F2] border border-[#E8E2D8] text-[#70675F]">
            {recents.length} {recents.length === 1 ? 'event' : 'events'}
          </span>
        </div>

        {recents.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-2xl bg-[#FAF7F2] border border-dashed border-[#E8E2D8] space-y-3">
            <Clock className="w-8 h-8 text-[#968C82] mx-auto opacity-60" />
            <h3 className="font-serif font-bold text-base text-[#221C19]">
              No Recent Events Found
            </h3>
            <p className="text-xs text-[#70675F] max-w-sm mx-auto">
              You haven't visited or created any events in this browser session yet.
            </p>
            <div className="pt-2 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onCreateEvent}
                className="px-4 py-2 rounded-xl bg-[#D96A45] text-white text-xs font-semibold hover:bg-[#C55A36] transition-all shadow-sm"
              >
                Create an Event
              </button>
              <button
                type="button"
                onClick={onJoinEvent}
                className="px-4 py-2 rounded-xl bg-white border border-[#E8E2D8] text-xs font-semibold text-[#221C19] hover:border-[#D96A45] transition-all"
              >
                Join with PIN
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {recents.map(item => (
              <div
                key={item.id}
                onClick={() => handleOpen(item)}
                className="p-3.5 sm:p-4 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45] flex items-center justify-between gap-3 cursor-pointer transition-all hover:shadow-sm group"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={item.coverImageUrl}
                    alt={item.name}
                    className="w-12 h-12 rounded-xl object-cover border border-[#E8E2D8] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[10px] font-bold tracking-wider uppercase text-[#D96A45]">
                        {item.eventType}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-white border border-[#E8E2D8] text-[#70675F] font-mono">
                        {item.role === 'owner' ? 'Host/Owner' : 'Guest'}
                      </span>
                    </div>
                    <h4 className="font-serif font-bold text-sm text-[#221C19] truncate group-hover:text-[#D96A45] transition-colors">
                      {item.name}
                    </h4>
                    <p className="text-[11px] font-mono text-[#70675F]">
                      PIN: {item.accessCode}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => handleRemoveOne(item.id, e)}
                    className="p-1.5 rounded-lg text-[#968C82] hover:text-rose-600 hover:bg-white transition-colors"
                    title="Remove from history"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <div className="p-2 rounded-xl bg-white border border-[#E8E2D8] text-[#D96A45] group-hover:bg-[#D96A45] group-hover:text-white transition-all">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
