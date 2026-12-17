import React from 'react';
import {
  Camera,
  Image as ImageIcon,
  Layers,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Calendar,
  Share2,
  Lock,
  Info,
  CheckCircle2,
  Clock,
  ArrowLeft,
  AlertCircle,
} from 'lucide-react';
import { EventDetails } from '../../services/api';
import { GuestSession } from '../../services/devStorage';

interface GuestAlbumEntryProps {
  event: EventDetails;
  activeCount: number;
  maxAllowed: number;
  sharedMomentsCount?: number;
  pendingUploadsCount?: number;
  failedUploadsCount?: number;
  guestSession?: GuestSession | null;
  onLaunchCamera: () => void;
  onPickPhotos: () => void;
  onViewAlbum: () => void;
  onViewMyContributions: () => void;
  onOpenQr: () => void;
  onReturnToLanding: () => void;
}

export const GuestAlbumEntry: React.FC<GuestAlbumEntryProps> = ({
  event,
  activeCount,
  maxAllowed,
  sharedMomentsCount,
  pendingUploadsCount = 0,
  failedUploadsCount = 0,
  guestSession,
  onLaunchCamera,
  onPickPhotos,
  onViewAlbum,
  onViewMyContributions,
  onOpenQr,
  onReturnToLanding,
}) => {
  const [quotaToast, setQuotaToast] = React.useState<string | null>(null);
  const isLive = event.status === 'live';
  const isClosed = event.status === 'completed' || event.albumStatus === 'expired';
  const isLimitReached = activeCount >= maxAllowed;

  const handlePickPhotosClick = () => {
    if (isClosed) {
      setQuotaToast('This event album has concluded. New uploads are closed.');
      setTimeout(() => setQuotaToast(null), 3500);
      return;
    }
    if (isLimitReached) {
      setQuotaToast(`You've used all ${maxAllowed} moment slots. Tap 'Manage' above to remove a photo first.`);
      setTimeout(() => setQuotaToast(null), 3500);
      return;
    }
    onPickPhotos();
  };

  const handleLaunchCameraClick = () => {
    if (isClosed) {
      setQuotaToast('This event album has concluded. New uploads are closed.');
      setTimeout(() => setQuotaToast(null), 3500);
      return;
    }
    if (isLimitReached) {
      setQuotaToast(`You've used all ${maxAllowed} moment slots. Tap 'Manage' above to remove a photo first.`);
      setTimeout(() => setQuotaToast(null), 3500);
      return;
    }
    onLaunchCamera();
  };

  return (
    <div className="w-full max-w-xl mx-auto space-y-6 animate-fadeIn pb-24 text-[#4A423C]">
      {/* Top Breadcrumb & Status */}
      <div className="flex items-center justify-between pb-2 border-b border-[#E8E2D8]">
        <button
          type="button"
          onClick={onReturnToLanding}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#70675F] hover:text-[#D96A45] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Event Overview</span>
        </button>

        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#E8E2D8] text-[11px] text-[#70675F]">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span className="font-medium text-[#221C19]">Anonymous Guest Session</span>
        </div>
      </div>

      {/* Event Header Bento Card */}
      <div className="relative rounded-3xl overflow-hidden border border-[#E8E2D8] bg-white shadow-bento-card">
        {event.coverImageUrl && (
          <div className="relative h-44 sm:h-52 overflow-hidden bg-[#221C19]">
            <img
              src={event.coverImageUrl}
              alt={event.name}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-white via-white/50 to-transparent" />
          </div>
        )}

        <div className="p-6 pt-4">
          <div className="flex items-center justify-between mb-2">
            <span
              className={`px-3 py-1 text-[11px] font-bold uppercase rounded-full tracking-wider flex items-center gap-1.5 ${
                isLive
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-[#F5EFE6] text-[#7A7067] border border-[#E8E2D8]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isLive ? 'bg-emerald-600 animate-pulse' : 'bg-[#968C82]'
                }`}
              />
              {isLive ? 'Live Event Album' : 'Event Concluded'}
            </span>

            <button
              onClick={onOpenQr}
              className="p-2.5 text-[#4A423C] hover:text-[#221C19] rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45]/40 transition-colors shadow-sm cursor-pointer"
              title="Share event link & QR"
            >
              <Share2 className="w-4 h-4 text-[#D96A45]" />
            </button>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold font-serif text-[#221C19] tracking-tight">
            {event.name}
          </h1>

          <div className="mt-3 pt-3 border-t border-[#E8E2D8]/60 flex flex-wrap items-center gap-4 text-xs text-[#70675F]">
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>{event.timeRemainingLabel || 'Active event'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>{sharedMomentsCount !== undefined ? sharedMomentsCount : (event.acceptedCount ?? 0)} shared moments</span>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[11px]">
              <span className="text-[#A89F95]">PIN:</span>
              <strong className="text-[#221C19]">{event.accessCode}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Guest Moment Quota Bento Summary */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white border border-[#E8E2D8] shadow-bento-card flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#D96A45]/10 border border-[#D96A45]/20 flex items-center justify-center text-[#D96A45] shrink-0">
            <Camera className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h4 className="text-sm font-bold font-serif text-[#221C19]">Your Moment Quota</h4>
            <p className="text-xs text-[#70675F] mt-0.5">
              Active: <strong className="text-[#221C19]">{activeCount}</strong> of {maxAllowed} allowed moments
              {pendingUploadsCount > 0 && (
                <span className="text-[#D96A45] font-semibold"> ({pendingUploadsCount} in-flight)</span>
              )}
              {failedUploadsCount > 0 && (
                <span className="text-rose-700 font-semibold"> ({failedUploadsCount} paused/failed)</span>
              )}
            </p>
          </div>
        </div>

        {activeCount > 0 ? (
          <button
            onClick={onViewMyContributions}
            className="px-3.5 py-1.5 text-xs font-semibold text-[#D96A45] hover:text-[#C55A36] bg-[#D96A45]/10 hover:bg-[#D96A45]/15 rounded-xl transition-colors cursor-pointer"
          >
            Manage ({activeCount})
          </button>
        ) : (
          <span className="text-[11px] text-[#A89F95] font-mono">0 used</span>
        )}
      </div>

      {/* ==================================================================== */}
      {/* THE THREE CORE ACTIONS REQUESTED                                     */}
      {/* 1. "Take Photo"                                                      */}
      {/* 2. "Choose Photos"                                                   */}
      {/* 3. "View Album"                                                      */}
      {/* ==================================================================== */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#70675F]">
            Guest Album Actions
          </h2>
          <span className="text-[11px] text-[#A89F95]">Choose how to participate</span>
        </div>

        {/* Quota / Status Warning Toast */}
        {quotaToast && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-2xl flex items-center gap-2.5 animate-fadeIn shadow-sm">
            <AlertCircle className="w-4 h-4 text-[#D96A45] shrink-0" />
            <span className="font-medium">{quotaToast}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* ACTION 1: TAKE PHOTO */}
          <button
            type="button"
            onClick={handleLaunchCameraClick}
            className="p-6 rounded-3xl text-left flex flex-col justify-between h-48 transition-all relative overflow-hidden group cursor-pointer bg-[#D96A45] hover:bg-[#C55A36] text-white shadow-lg shadow-[#D96A45]/25 active:scale-[0.98]"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center text-white backdrop-blur-sm group-hover:scale-105 transition-transform">
                <Camera className="w-6 h-6 stroke-[2.2]" />
              </div>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-white/20 text-white backdrop-blur-sm">
                Viewfinder
              </span>
            </div>

            <div className="space-y-1">
              <h3 className="font-bold font-serif text-xl text-white">
                Take Photo
              </h3>
              <p className="text-xs text-white/90 leading-relaxed">
                Open live viewfinder to capture candid moments from your table.
              </p>
            </div>
          </button>

          {/* ACTION 2: CHOOSE PHOTOS (ACTIVE DEVICE UPLOAD) */}
          <button
            type="button"
            onClick={handlePickPhotosClick}
            className="p-6 rounded-3xl border border-[#D96A45]/40 bg-white hover:bg-[#FAF7F2] text-left flex flex-col justify-between h-48 transition-all shadow-bento-card group cursor-pointer active:scale-[0.98] ring-1 ring-[#D96A45]/20"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-12 h-12 rounded-2xl bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45] group-hover:scale-105 transition-transform">
                <ImageIcon className="w-6 h-6 stroke-[2.2]" />
              </div>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-[#D96A45]/10 text-[#D96A45] font-semibold">
                Active Upload
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <h3 className="font-bold font-serif text-xl text-[#221C19]">
                  Choose Photos
                </h3>
              </div>
              <p className="text-xs text-[#70675F] leading-relaxed">
                Upload candid photos and memories directly from your device library.
              </p>
            </div>
          </button>
        </div>

        {/* ACTION 3: VIEW ALBUM */}
        <button
          type="button"
          onClick={onViewAlbum}
          className="w-full p-5 sm:p-6 rounded-3xl bg-[#221C19] hover:bg-[#2F2622] text-white border border-white/5 flex items-center justify-between text-left transition-all shadow-bento-card group cursor-pointer"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-[#E88665] group-hover:scale-105 transition-transform">
              <Layers className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold font-serif text-white">
                  View Album
                </h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-white/80">
                  Live Gallery
                </span>
              </div>
              <p className="text-xs text-white/70 mt-0.5">
                Browse all real photos and candid stories shared by guests at this event.
              </p>
            </div>
          </div>

          <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-[#E88665] group-hover:translate-x-1 transition-transform shrink-0">
            <ArrowRight className="w-4 h-4" />
          </div>
        </button>
      </div>

      {/* Access Boundary & Privacy Reassurance */}
      <div className="p-4 rounded-2xl bg-white border border-[#E8E2D8] shadow-sm space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#221C19]">
          <ShieldCheck className="w-4 h-4 text-[#D96A45]" />
          <span>Guest Privacy & Role Boundary</span>
        </div>
        <p className="text-xs text-[#70675F] leading-relaxed">
          You are contributing as an anonymous guest. Your session never grants host or manager controls. You can delete or manage your own uploaded photos at any time.
        </p>
      </div>

      {/* Device Photo Upload Active Notice */}
      <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 text-xs text-emerald-950 flex items-start gap-3">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-emerald-900">Device Photo Upload Active</p>
          <p className="text-[11px] text-emerald-800 leading-relaxed">
            Guests can upload pictures directly from their smartphone or computer. Uploaded photos are stored, synchronized to the collective album, and counted against your moment quota.
          </p>
        </div>
      </div>
    </div>
  );
};
