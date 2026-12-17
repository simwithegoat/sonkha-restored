import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Camera,
  Calendar,
  Layers,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  Clock,
  KeyRound,
  RotateCcw,
  QrCode,
  Users,
} from 'lucide-react';
import { SonkhaDevEvent, devStorage, GuestSession } from '../../services/devStorage';

interface GuestLandingPageProps {
  event: SonkhaDevEvent;
  onJoinAlbum: () => void;
  onReturnToAlbum: () => void;
  onGoHome: () => void;
  onChangePin: () => void;
}

export const GuestLandingPage: React.FC<GuestLandingPageProps> = ({
  event,
  onJoinAlbum,
  onReturnToAlbum,
  onGoHome,
  onChangePin,
}) => {
  const [existingSession, setExistingSession] = useState<GuestSession | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => {
    const session = devStorage.getGuestSession(event.id);
    setExistingSession(session);
  }, [event.id]);

  const handleJoin = () => {
    setIsJoining(true);
    // Ensure anonymous session is created/restored
    devStorage.createGuestSession(event.id);
    // Record in recents
    devStorage.addRecentEvent({
      id: event.id,
      name: event.name,
      eventType: event.eventType,
      accessCode: event.accessCode,
      coverImageUrl: event.coverImageUrl,
      lastVisited: Date.now(),
      role: 'guest',
      isLocalDev: true,
    });
    setTimeout(() => {
      onJoinAlbum();
    }, 250);
  };

  const handleReturn = () => {
    setIsJoining(true);
    devStorage.addRecentEvent({
      id: event.id,
      name: event.name,
      eventType: event.eventType,
      accessCode: event.accessCode,
      coverImageUrl: event.coverImageUrl,
      lastVisited: Date.now(),
      role: 'guest',
      isLocalDev: true,
    });
    setTimeout(() => {
      onReturnToAlbum();
    }, 150);
  };

  // Format event date nicely
  const formattedDate = React.useMemo(() => {
    if (!event.eventDate) return null;
    try {
      const d = new Date(event.eventDate);
      if (isNaN(d.getTime())) return null;
      return d.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return null;
    }
  }, [event.eventDate]);

  const isLive = event.status === 'live';

  return (
    <div className="w-full max-w-xl mx-auto space-y-6 animate-fadeIn pb-12">
      {/* Top Navigation Bar */}
      <div className="flex items-center justify-between pb-2 border-b border-[#E8E2D8]">
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#70675F] hover:text-[#D96A45] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>

        <button
          type="button"
          onClick={onChangePin}
          className="inline-flex items-center gap-1 text-xs text-[#70675F] hover:text-[#221C19] transition-colors cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5 text-[#D96A45]" />
          <span>Enter different PIN</span>
        </button>
      </div>

      {/* Main Guest Invitation Bento Card */}
      <div className="rounded-3xl overflow-hidden bg-white border border-[#E8E2D8] shadow-bento-card">
        {/* Cover Photo Backdrop Header */}
        <div className="relative h-64 sm:h-72 w-full bg-[#221C19] overflow-hidden">
          {event.coverImageUrl ? (
            <img
              src={event.coverImageUrl}
              alt={event.name}
              className="w-full h-full object-cover object-center filter brightness-95"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#2D241F] to-[#171311] text-[#968C82]">
              <Camera className="w-16 h-16 opacity-30" />
            </div>
          )}

          {/* Dark luxury gradient overlays */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#221C19] via-[#221C19]/40 to-transparent" />

          {/* Top Brand Tag inside Cover */}
          <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
            {/* Sonkha Branding Pill */}
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#221C19]/80 backdrop-blur-md border border-white/10 text-white text-xs shadow-md">
              <span className="w-2 h-2 rounded-full bg-[#D96A45]" />
              <span className="font-serif font-bold tracking-tight">Sonkha</span>
              <span className="text-white/40">|</span>
              <span className="text-[11px] text-white/80">Guest Invitation</span>
            </div>

            {/* Status Pill */}
            <span
              className={`px-3 py-1 text-[11px] font-bold uppercase rounded-full tracking-wider flex items-center gap-1.5 backdrop-blur-md ${
                isLive
                  ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/30'
                  : 'bg-[#221C19]/80 text-[#E8E2D8] border border-white/10'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isLive ? 'bg-emerald-400 animate-pulse' : 'bg-[#968C82]'
                }`}
              />
              {isLive ? 'Live Album' : 'Upcoming'}
            </span>
          </div>

          {/* Event Title & Type in Cover Lower Half */}
          <div className="absolute bottom-4 left-5 right-5 text-white space-y-1">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#E88665]">
              <span>{event.eventType}</span>
              <span>•</span>
              <span className="font-mono text-white/80">PIN: {event.accessCode}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight leading-snug drop-shadow-sm">
              {event.name}
            </h1>
          </div>
        </div>

        {/* Card Content & Guest Joining Actions */}
        <div className="p-6 sm:p-8 space-y-6">
          {/* Metadata Row: Date & Description */}
          <div className="space-y-3">
            {formattedDate && (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#70675F]">
                <Calendar className="w-4 h-4 text-[#D96A45]" />
                <span>{formattedDate}</span>
                {event.timeZone && <span className="text-[#A89F95]">({event.timeZone})</span>}
              </div>
            )}

            {event.description ? (
              <p className="text-sm text-[#4A423C] leading-relaxed">
                {event.description}
              </p>
            ) : null}
          </div>

          {/* Central Invitation Hook: "Help capture the moments everyone experienced." */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#221C19] text-white space-y-2 border border-white/5 shadow-md">
            <div className="flex items-center gap-2 text-[#E88665] text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-4 h-4" />
              <span>Collective Guest Memory</span>
            </div>
            <p className="font-serif text-lg sm:text-xl font-bold text-white leading-snug">
              Help capture the moments everyone experienced.
            </p>
            <p className="text-xs text-white/70 leading-relaxed">
              The official photographer documents the highlights. You and your table document the real laughs, heartfelt toasts, and authentic memories.
            </p>
          </div>

          {/* Existing Session Alert / Returning Guest Status */}
          {existingSession && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-start gap-3 text-xs text-amber-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 flex-1">
                <p className="font-bold text-amber-900">
                  Guest session active on this device
                </p>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  You previously joined this album as an anonymous guest. You can continue sharing moments without restarting.
                </p>
              </div>
            </div>
          )}

          {/* Primary Action Button: "Join Album" */}
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={handleJoin}
              disabled={isJoining}
              className="w-full py-4 px-6 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] active:scale-[0.99] text-white font-bold text-sm sm:text-base uppercase tracking-wider shadow-lg shadow-[#D96A45]/25 flex items-center justify-center gap-3 transition-all cursor-pointer"
            >
              {isJoining ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Connecting to Album...</span>
                </>
              ) : (
                <>
                  <Camera className="w-5 h-5 stroke-[2.2]" />
                  <span>{existingSession ? 'Enter Album' : 'Join Album'}</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>

            {/* Secondary Action: "Already joined? Return to Album" */}
            {existingSession && (
              <button
                type="button"
                onClick={handleReturn}
                disabled={isJoining}
                className="w-full py-3 px-4 rounded-2xl bg-[#FAF7F2] hover:bg-[#F2ECE3] border border-[#E8E2D8] hover:border-[#D96A45] text-[#221C19] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-[#D96A45]" />
                <span>Already joined? Return to Album</span>
              </button>
            )}
          </div>

          {/* Anonymous Guest Access Guarantees */}
          <div className="pt-4 border-t border-[#E8E2D8]/80 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#221C19]">
              <ShieldCheck className="w-4 h-4 text-[#D96A45]" />
              <span>Zero-Friction Guest Experience</span>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[#70675F]">
              <li className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D96A45]" />
                <span>No account or sign-in needed</span>
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D96A45]" />
                <span>100% anonymous by default</span>
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D96A45]" />
                <span>No phone number or app install</span>
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D96A45]" />
                <span>Upload limit: up to {event.maxContributionsPerGuest || 20} moments</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
