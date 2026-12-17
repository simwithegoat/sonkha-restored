import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Image,
  QrCode,
  Download,
  Share2,
  Play,
  Pause,
  Tv,
  Settings,
  Users,
  CheckCircle2,
  Clock,
  Sparkles,
  ArrowRight,
  Eye,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  X,
  Plus,
  AlertCircle,
  Shield,
  Layers,
  RotateCcw,
  Sliders,
  Maximize2,
  Heart,
} from 'lucide-react';
import { EventDetails, CapacityStats, ContributionItem, api } from '../../services/api';
import { devStorage } from '../../services/devStorage';

interface OrganizerDashboardProps {
  event: EventDetails;
  capacityStats: CapacityStats | null;
  contributions?: ContributionItem[];
  onRefresh: () => void;
  onOpenQr: () => void;
  onViewAlbum?: () => void;
  onLaunchCamera?: () => void;
  onPickPhotos?: () => void;
  onToggleGuestView?: () => void;
}

export const OrganizerDashboard: React.FC<OrganizerDashboardProps> = ({
  event,
  capacityStats,
  contributions: propContributions = [],
  onRefresh,
  onOpenQr,
  onViewAlbum,
  onLaunchCamera,
  onPickPhotos,
  onToggleGuestView,
}) => {
  // Local list of contributions (synced with dev storage or backend)
  const [photos, setPhotos] = useState<ContributionItem[]>(propContributions);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Status toggle loading
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Selection mode for batch download
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());

  // Lightbox
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);

  // Slideshow Mode
  const [isSlideshowOpen, setIsSlideshowOpen] = useState(false);
  const [slideshowIndex, setSlideshowIndex] = useState(0);
  const [isSlideshowPlaying, setIsSlideshowPlaying] = useState(true);

  // Settings modal
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [guestQuota, setGuestQuota] = useState(event.maxContributionsPerGuest || 20);
  const [albumDuration, setAlbumDuration] = useState(event.albumDurationDays || 90);
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Keep photos in sync with props or devStorage
  useEffect(() => {
    if (propContributions !== undefined && Array.isArray(propContributions)) {
      setPhotos(propContributions);
    } else {
      const stored = devStorage.getContributions(event.id);
      setPhotos(stored);
    }
  }, [propContributions, event.id]);

  // Slideshow timer
  useEffect(() => {
    if (!isSlideshowOpen || !isSlideshowPlaying || photos.length === 0) return;
    const interval = setInterval(() => {
      setSlideshowIndex(prev => (prev + 1) % photos.length);
    }, 4500);
    return () => clearInterval(interval);
  }, [isSlideshowOpen, isSlideshowPlaying, photos.length]);

  const isLive = event.status === 'live';
  const totalPhotos = photos.length;
  const hardCapacity = event.hardCapacity || 5000;
  const capacityPercent = Math.min(100, Math.round((totalPhotos / hardCapacity) * 100));

  // Compute unique contributors strictly from actual uploads
  const contributorMap = new Map<string, { name: string; role?: string; count: number; lastUploaded: string }>();
  photos.forEach(p => {
    const isHostOrManager = p.contributorRole === 'owner' || p.contributorRole === 'manager';
    let name = p.contributorName?.trim();
    if (isHostOrManager) {
      name = name || (p.contributorRole === 'owner' ? 'Host (You)' : 'Manager');
    } else {
      name = name || (p.isOwn ? 'You' : 'Guest');
    }
    const key = isHostOrManager
      ? `role_${p.contributorRole || 'owner'}_${name}`
      : `guest_${p.guestSessionId || name}`;

    const existing = contributorMap.get(key);
    if (existing) {
      existing.count += 1;
      if (new Date(p.createdAt || 0).getTime() > new Date(existing.lastUploaded || 0).getTime()) {
        existing.lastUploaded = p.createdAt || '';
      }
    } else {
      contributorMap.set(key, {
        name,
        role: p.contributorRole || 'guest',
        count: 1,
        lastUploaded: p.createdAt || '',
      });
    }
  });

  const actualContributors = Array.from(contributorMap.values()).map(data => {
    const isHost = data.role === 'owner' || data.role === 'manager';
    const displayName = isHost ? (data.name.includes('Host') ? data.name : `${data.name} (Host)`) : data.name;
    const initials = displayName
      .replace(/[\(\)]/g, '')
      .split(' ')
      .filter(Boolean)
      .map(part => part[0]?.toUpperCase())
      .slice(0, 2)
      .join('') || 'G';
    return {
      name: displayName,
      role: data.role,
      initials,
      count: data.count,
      lastUploaded: data.lastUploaded,
    };
  });

  // Recent actual uploads stream sorted by creation date descending
  const recentUploads = [...photos]
    .sort((a, b) => new Date(b.createdAt || b.acceptedAt || 0).getTime() - new Date(a.createdAt || a.acceptedAt || 0).getTime())
    .slice(0, 5);

  const formatTimeAgo = (dateStr?: string) => {
    if (!dateStr) return 'Just now';
    const ms = Date.now() - new Date(dateStr).getTime();
    if (ms < 60000) return 'Just now';
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sonkha.app';
  const shareUrl = `${origin}/?code=${event.accessCode}`;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(event.accessCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleToggleStatus = async () => {
    const nextStatus = isLive ? 'completed' : 'live';
    setIsUpdatingStatus(true);
    try {
      await api.updateEventStatus(event.id, nextStatus === 'completed' ? 'completed' : 'reopen');
      onRefresh();
    } catch {
      // In dev mode, update local event
      event.status = nextStatus;
      onRefresh();
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleClearUploads = () => {
    const ok = window.confirm('Reset all uploaded photos for this album? This will clear test uploads back to 0.');
    if (!ok) return;
    devStorage.clearContributions(event.id);
    setPhotos([]);
    onRefresh();
  };

  const handleIndividualDownload = (photo: ContributionItem) => {
    const link = document.createElement('a');
    link.href = photo.mediaUrl;
    link.download = `Sonkha_${event.name.replace(/\s+/g, '_')}_${photo.id}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleBatchDownload = () => {
    const targetPhotos = isSelectionMode && selectedPhotoIds.size > 0
      ? photos.filter(p => selectedPhotoIds.has(p.id))
      : photos;

    if (targetPhotos.length === 0) return;

    targetPhotos.forEach((photo, idx) => {
      setTimeout(() => {
        handleIndividualDownload(photo);
      }, idx * 200);
    });

    setIsSelectionMode(false);
    setSelectedPhotoIds(new Set());
  };

  const toggleSelectPhoto = (id: string) => {
    setSelectedPhotoIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveSettings = () => {
    event.maxContributionsPerGuest = guestQuota;
    event.albumDurationDays = albumDuration;
    setSettingsSaved(true);
    setTimeout(() => {
      setSettingsSaved(false);
      setIsSettingsOpen(false);
    }, 1200);
  };

  const activePhoto = activePhotoIndex !== null ? photos[activePhotoIndex] : null;

  return (
    <div className="space-y-6 pb-24 text-[#4A423C]">
      {/* 1. Celebratory Success Toast / Live Ready Banner */}
      <div className="bg-[#2D4A3E]/10 border border-[#2D4A3E]/20 rounded-2xl p-4 sm:p-5 text-[#2D4A3E] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm animate-fadeIn">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#2D4A3E] text-white flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="text-sm font-bold tracking-tight text-[#221C19]">
              Your Event Album is Live & Ready!
            </h3>
            <p className="text-xs text-[#4A423C] mt-0.5">
              Guests can scan your table QR code or enter PIN <span className="font-mono font-bold text-[#D96A45]">{event.accessCode}</span> to share photos without creating an account.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
          <button
            onClick={onOpenQr}
            className="px-3.5 py-2 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45]/50 text-xs font-bold text-[#221C19] flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-[#D96A45]" />
            <span>Table Placard</span>
          </button>
          {onToggleGuestView && (
            <button
              onClick={onToggleGuestView}
              className="px-3.5 py-2 rounded-xl bg-[#2D4A3E] hover:bg-[#233B31] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Guest View</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Hero Event Card with Cover Photo & Album Controls */}
      <div className="bg-white rounded-3xl border border-[#E8E2D8] overflow-hidden shadow-bento-card">
        {/* Cover Photo Backdrop */}
        <div className="relative h-48 sm:h-60 w-full overflow-hidden">
          <img
            src={event.coverImageUrl || 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80'}
            alt={event.name}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-6 flex flex-col justify-end text-white">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-[#D96A45] text-white text-[11px] font-bold tracking-wider uppercase shadow-sm">
                Event Host Controls
              </span>
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase flex items-center gap-1.5 shadow-sm ${
                  isLive
                    ? 'bg-emerald-500 text-white'
                    : 'bg-zinc-700 text-zinc-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${isLive ? 'bg-white animate-pulse' : 'bg-zinc-400'}`} />
                {isLive ? 'Accepting Photos' : 'Uploads Paused'}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/20 backdrop-blur-sm text-[11px] font-medium text-white/90">
                {event.timeRemainingLabel || `${event.albumDurationDays || 90} days active`}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white drop-shadow">
              {event.name}
            </h1>
            {event.description && (
              <p className="text-xs sm:text-sm text-white/85 mt-1 max-w-2xl line-clamp-2">
                {event.description}
              </p>
            )}
          </div>
        </div>

        {/* Host Quick-Access Bar (PIN, Link, QR) */}
        <div className="p-4 sm:p-6 bg-[#FAF7F2] border-b border-[#E8E2D8] flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            {/* Unique PIN Pill */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#E8E2D8] shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#70675F]">
                Event PIN:
              </span>
              <span className="font-mono text-base font-bold text-[#D96A45] tracking-wider">
                {event.accessCode}
              </span>
              <button
                onClick={handleCopyCode}
                className="p-1 rounded text-[#70675F] hover:text-[#221C19] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
                title="Copy PIN"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Direct Link Pill */}
            <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#E8E2D8] shadow-sm text-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#70675F]">
                Link:
              </span>
              <span className="font-mono text-[11px] text-[#4A423C] max-w-[160px] truncate">
                {shareUrl}
              </span>
              <button
                onClick={handleCopyLink}
                className="p-1 rounded text-[#70675F] hover:text-[#221C19] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
                title="Copy Link"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Quick Buttons */}
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              onClick={onOpenQr}
              className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45]/50 text-xs font-bold text-[#221C19] flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-[#D96A45]" />
              <span>Show QR Code</span>
            </button>
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45]/50 text-[#4A423C] hover:text-[#221C19] shadow-sm transition-all cursor-pointer"
              title="Album Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Primary Album Action Controls */}
        <div className="p-4 sm:p-6 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white">
          {/* Action 1: Upload Photo */}
          <button
            onClick={() => {
              if (onLaunchCamera) onLaunchCamera();
              else if (onPickPhotos) onPickPhotos();
            }}
            className="p-3.5 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white flex flex-col items-center justify-center text-center gap-1.5 shadow-md shadow-[#D96A45]/20 transition-all cursor-pointer group active:scale-95"
          >
            <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center group-hover:scale-110 transition-transform">
              <Camera className="w-5 h-5 text-white" />
            </div>
            <span className="text-xs font-bold uppercase tracking-wider">Upload Photos</span>
            <span className="text-[10px] text-white/80">Camera or gallery</span>
          </button>

          {/* Action 2: Live Slideshow Presentation */}
          <button
            onClick={() => {
              if (photos.length === 0) {
                alert('Add photos first to launch slideshow presentation mode!');
                return;
              }
              setIsSlideshowOpen(true);
            }}
            className="p-3.5 rounded-2xl bg-[#FAF7F2] hover:bg-[#F2ECE4] border border-[#E8E2D8] flex flex-col items-center justify-center text-center gap-1.5 transition-all cursor-pointer group active:scale-95"
          >
            <div className="w-9 h-9 rounded-full bg-[#2D4A3E]/10 text-[#2D4A3E] flex items-center justify-center group-hover:scale-110 transition-transform">
              <Tv className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold text-[#221C19] uppercase tracking-wider">Live Slideshow</span>
            <span className="text-[10px] text-[#70675F]">Project on venue TV</span>
          </button>

          {/* Action 3: Download All Photos */}
          <button
            onClick={handleBatchDownload}
            disabled={photos.length === 0}
            className="p-3.5 rounded-2xl bg-[#FAF7F2] hover:bg-[#F2ECE4] disabled:opacity-50 border border-[#E8E2D8] flex flex-col items-center justify-center text-center gap-1.5 transition-all cursor-pointer group active:scale-95"
          >
            <div className="w-9 h-9 rounded-full bg-amber-500/10 text-amber-700 flex items-center justify-center group-hover:scale-110 transition-transform">
              <Download className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold text-[#221C19] uppercase tracking-wider">Download All</span>
            <span className="text-[10px] text-[#70675F]">{photos.length} photos ready</span>
          </button>

          {/* Action 4: Toggle Status (Live / Paused) */}
          <button
            onClick={handleToggleStatus}
            disabled={isUpdatingStatus}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center text-center gap-1.5 transition-all cursor-pointer group active:scale-95 ${
              isLive
                ? 'bg-[#FAF7F2] hover:bg-rose-50 border-[#E8E2D8] hover:border-rose-300 text-rose-700'
                : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
            }`}
          >
            <div className="w-9 h-9 rounded-full bg-current/10 flex items-center justify-center group-hover:scale-110 transition-transform">
              {isLive ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </div>
            <span className="text-xs font-bold uppercase tracking-wider">
              {isLive ? 'Pause Uploads' : 'Resume Album'}
            </span>
            <span className="text-[10px] opacity-80">
              {isLive ? 'Close to new photos' : 'Open for guests'}
            </span>
          </button>
        </div>
      </div>

      {/* 3. Real-Time Upload Stats: Contributor Presence & Live Stream */}
      <div className="bg-white border border-[#E8E2D8] rounded-3xl p-5 sm:p-6 shadow-bento-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E8E2D8]/80 gap-3">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-10 h-10 rounded-2xl bg-[#2D4A3E]/10 flex items-center justify-center text-[#2D4A3E]">
                <Users className="w-5 h-5" />
              </div>
              <span className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white ${
                totalPhotos > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
              }`} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-[#221C19]">
                  Live Upload Stats & Contributors
                </h3>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                  totalPhotos > 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}>
                  {totalPhotos > 0
                    ? `🟢 ${actualContributors.length} ${actualContributors.length === 1 ? 'Contributor' : 'Contributors'} Active`
                    : '⏳ Ready for First Upload'}
                </span>
              </div>
              <p className="text-xs text-[#70675F] mt-0.5">
                {totalPhotos > 0
                  ? `${totalPhotos} ${totalPhotos === 1 ? 'photo' : 'photos'} uploaded across ${actualContributors.length} ${actualContributors.length === 1 ? 'guest' : 'guests'}. Quota is ${event.maxContributionsPerGuest || 20} photos per guest.`
                  : `Waiting for photos. Guests can upload up to ${event.maxContributionsPerGuest || 20} photos each with PIN or QR.`}
              </p>
            </div>
          </div>

          {/* Actual Stats Counters */}
          <div className="flex items-center gap-4 bg-[#FAF7F2] px-4 py-2 rounded-2xl border border-[#E8E2D8] self-start sm:self-auto text-xs">
            <div>
              <span className="text-[10px] uppercase font-bold text-[#70675F] block">Uploaders</span>
              <span className="font-bold text-[#221C19]">
                {actualContributors.length} {actualContributors.length === 1 ? 'Person' : 'People'}
              </span>
            </div>
            <div className="h-6 w-px bg-[#E8E2D8]" />
            <div>
              <span className="text-[10px] uppercase font-bold text-[#70675F] block">Uploaded</span>
              <span className="font-bold text-[#D96A45]">
                {totalPhotos} {totalPhotos === 1 ? 'photo' : 'photos'}
              </span>
            </div>
          </div>
        </div>

        {/* Dynamic Contributors & Real Upload Activity */}
        <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Real Contributors List */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#70675F] block">
              People Who Contributed Photos ({actualContributors.length})
            </span>
            {actualContributors.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E8E2D8]/80 text-xs text-[#70675F] text-center">
                <p className="font-medium text-[#221C19]">No contributors yet</p>
                <p className="text-[11px] mt-0.5">
                  Anyone who snaps a photo via camera or uploads from their gallery will be listed here.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {actualContributors.map((c, i) => (
                  <div key={i} className="flex items-center justify-between p-2.5 rounded-xl bg-[#FAF7F2] border border-[#E8E2D8]/80 text-xs">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-7 h-7 rounded-full ${c.role === 'owner' || c.role === 'manager' ? 'bg-[#2D4A3E]' : 'bg-[#D96A45]'} text-white font-bold text-[10px] flex items-center justify-center shadow-sm`}>
                        {c.initials}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#221C19] block">{c.name}</span>
                          {(c.role === 'owner' || c.role === 'manager') && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#2D4A3E]/10 text-[#2D4A3E]">
                              Host
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-[#70675F]">
                          {c.count} {c.count === 1 ? 'photo' : 'photos'} shared
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-[#70675F]">
                      {formatTimeAgo(c.lastUploaded)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Actual Recent Moments Stream */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#70675F] block">
              Recent Actual Uploads Stream
            </span>
            {recentUploads.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E8E2D8]/80 text-xs text-[#70675F] text-center">
                <p className="font-medium text-[#221C19]">Waiting for your test uploads</p>
                <p className="text-[11px] mt-0.5">
                  As you test uploading photos, each moment and its timestamp will display here in real time.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {recentUploads.map((photo, i) => (
                  <div key={photo.id || i} className="p-2 rounded-xl bg-[#FAF7F2] border border-[#E8E2D8]/80 flex items-center justify-between gap-2.5 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={photo.thumbnailUrl || photo.mediaUrl}
                        alt="Upload preview"
                        className="w-8 h-8 rounded-lg object-cover border border-[#E8E2D8] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[#221C19] font-medium block truncate">
                            {photo.contributorName || (photo.contributorRole === 'owner' ? 'Host' : 'Guest')}
                          </span>
                          {(photo.contributorRole === 'owner' || photo.contributorRole === 'manager') && (
                            <span className="px-1 py-0.2 rounded text-[8px] font-bold bg-[#2D4A3E]/10 text-[#2D4A3E] shrink-0">
                              Host
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-[#70675F] block truncate">
                          {photo.caption || 'Photo moment'}
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] text-[#70675F] font-mono shrink-0">
                      {formatTimeAgo(photo.createdAt || photo.acceptedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. "PICTURES THAT HAVE BEEN UPLOADED SO FAR" */}
      <div className="bg-white border border-[#E8E2D8] rounded-3xl p-5 sm:p-7 shadow-bento-card space-y-5">
        {/* Gallery Header & Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E8E2D8]">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-serif font-bold text-[#221C19]">
                Pictures Uploaded So Far
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#D96A45]/10 text-[#D96A45] font-bold text-xs">
                {photos.length} {photos.length === 1 ? 'Photo' : 'Photos'}
              </span>
            </div>
            <p className="text-xs text-[#70675F] mt-0.5">
              {photos.length} of {hardCapacity.toLocaleString()} album capacity used ({capacityPercent}%)
            </p>
          </div>

          {/* Action buttons on gallery */}
          <div className="flex items-center gap-2">
            {photos.length > 0 && (
              <>
                <button
                  onClick={() => {
                    setIsSelectionMode(!isSelectionMode);
                    setSelectedPhotoIds(new Set());
                  }}
                  className={`px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    isSelectionMode
                      ? 'bg-[#D96A45] text-white border-[#D96A45]'
                      : 'bg-white text-[#4A423C] border-[#E8E2D8] hover:border-[#D96A45]/50'
                  }`}
                >
                  {isSelectionMode ? 'Done Selecting' : 'Select'}
                </button>

                {isSelectionMode && selectedPhotoIds.size > 0 && (
                  <button
                    onClick={handleBatchDownload}
                    className="px-3.5 py-1.5 rounded-xl bg-[#2D4A3E] hover:bg-[#233B31] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download ({selectedPhotoIds.size})</span>
                  </button>
                )}
              </>
            )}

            <button
              onClick={() => {
                if (onLaunchCamera) onLaunchCamera();
                else if (onPickPhotos) onPickPhotos();
              }}
              className="px-4 py-1.5 rounded-xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Photos</span>
            </button>

            {photos.length > 0 && (
              <button
                onClick={handleClearUploads}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#E8E2D8] hover:border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                title="Reset test uploads"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reset Test</span>
              </button>
            )}
          </div>
        </div>

        {/* Capacity Progress Bar */}
        <div className="space-y-1">
          <div className="w-full h-2 rounded-full bg-[#FAF7F2] border border-[#E8E2D8] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#D96A45] to-[#2D4A3E] rounded-full transition-all duration-500"
              style={{ width: `${Math.max(2, capacityPercent)}%` }}
            />
          </div>
        </div>

        {/* Photo Gallery Grid */}
        {photos.length === 0 ? (
          <div className="py-16 px-6 text-center border border-dashed border-[#E8E2D8] rounded-2xl bg-[#FAF7F2] space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D96A45]/10 text-[#D96A45] flex items-center justify-center">
              <Camera className="w-7 h-7 stroke-[1.75]" />
            </div>
            <div>
              <h3 className="text-base font-serif font-bold text-[#221C19]">
                No moments uploaded yet
              </h3>
              <p className="text-xs text-[#70675F] max-w-sm mx-auto mt-1 leading-relaxed">
                Be the first to capture a memory, or share your table QR code with guests to get the album buzzing!
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                onClick={() => {
                  if (onLaunchCamera) onLaunchCamera();
                  else if (onPickPhotos) onPickPhotos();
                }}
                className="px-5 py-2.5 rounded-xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-sm flex items-center gap-2 transition-all cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Upload First Photo</span>
              </button>
              <button
                onClick={onOpenQr}
                className="px-4 py-2.5 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45]/50 text-xs font-bold text-[#221C19] flex items-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-[#D96A45]" />
                <span>Show Table QR Placard</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="columns-2 sm:columns-3 md:columns-4 gap-3.5 space-y-3.5">
            {photos.map((photo, index) => {
              const isSelected = selectedPhotoIds.has(photo.id);

              return (
                <div
                  key={photo.id}
                  onClick={() => {
                    if (isSelectionMode) {
                      toggleSelectPhoto(photo.id);
                    } else {
                      setActivePhotoIndex(index);
                    }
                  }}
                  className={`relative group rounded-2xl overflow-hidden bg-white border ${
                    isSelected
                      ? 'border-[#D96A45] ring-2 ring-[#D96A45]'
                      : 'border-[#E8E2D8] hover:border-[#D96A45]/40'
                  } cursor-pointer transition-all shadow-bento-card hover:shadow-md break-inside-avoid`}
                >
                  <img
                    src={photo.mediaUrl}
                    alt={photo.caption || `Photo by ${photo.contributorName}`}
                    loading="lazy"
                    className="w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />

                  {/* Selection Checkbox */}
                  {isSelectionMode && (
                    <div className="absolute top-2.5 right-2.5 z-10">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center transition-all ${
                          isSelected
                            ? 'bg-[#D96A45] text-white shadow-md'
                            : 'bg-black/40 border border-white/80 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                    </div>
                  )}

                  {/* Contributor Pill Overlay */}
                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex items-end justify-between text-white text-[11px]">
                    <span className="font-semibold truncate pr-1">
                      {photo.contributorName}
                    </span>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleIndividualDownload(photo);
                      }}
                      className="p-1 rounded bg-white/20 hover:bg-white/40 text-white shrink-0 transition-colors"
                      title="Download photo"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 5. Lightbox Modal */}
      {activePhoto && (
        <div className="fixed inset-0 z-50 bg-white/95 backdrop-blur-md flex flex-col justify-between animate-fadeIn select-none p-4 sm:p-6" style={{ backgroundColor: 'rgba(255, 255, 255, 0.95)' }}>
          {/* Top Bar */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setActivePhotoIndex(null)}
                className="p-2 rounded-xl bg-white border border-[#E8E2D8] text-[#221C19] hover:bg-[#FAF7F2] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <div>
                <span className="font-serif font-bold text-sm text-[#221C19] block">
                  {activePhoto.contributorName}
                </span>
                <span className="text-[10px] text-[#70675F]">
                  Photo {activePhotoIndex! + 1} of {photos.length}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleIndividualDownload(activePhoto)}
                className="px-3 py-1.5 rounded-xl bg-[#D96A45] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </div>
          </div>

          {/* Photo Display */}
          <div className="relative flex-1 flex items-center justify-center my-4 overflow-hidden">
            <img
              src={activePhoto.mediaUrl}
              alt={activePhoto.caption || 'Full view'}
              className="max-h-full max-w-full object-contain rounded-2xl shadow-xl border border-[#E8E2D8]"
            />

            {/* Prev & Next */}
            {activePhotoIndex! > 0 && (
              <button
                onClick={() => setActivePhotoIndex(activePhotoIndex! - 1)}
                className="absolute left-2 p-3 rounded-full bg-white/90 border border-[#E8E2D8] text-[#221C19] hover:scale-110 transition-transform shadow-md"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {activePhotoIndex! < photos.length - 1 && (
              <button
                onClick={() => setActivePhotoIndex(activePhotoIndex! + 1)}
                className="absolute right-2 p-3 rounded-full bg-white/90 border border-[#E8E2D8] text-[#221C19] hover:scale-110 transition-transform shadow-md"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Bottom Caption */}
          {activePhoto.caption && (
            <div className="text-center text-xs text-[#221C19] italic font-serif max-w-lg mx-auto bg-white px-4 py-2 rounded-xl border border-[#E8E2D8] shadow-sm">
              "{activePhoto.caption}"
            </div>
          )}
        </div>
      )}

      {/* 6. Live Slideshow Presentation Overlay (TV / Projector Mode) */}
      {isSlideshowOpen && photos.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col justify-between text-white animate-fadeIn select-none p-6">
          {/* Top Bar with Event Name & Controls */}
          <div className="flex items-center justify-between z-10">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <div>
                <h3 className="font-serif font-bold text-lg text-white">
                  {event.name} • Live Slideshow
                </h3>
                <span className="text-xs text-white/70">
                  Moment {slideshowIndex + 1} of {photos.length}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsSlideshowPlaying(!isSlideshowPlaying)}
                className="p-2.5 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-md text-white transition-colors"
                title={isSlideshowPlaying ? 'Pause Slideshow' : 'Play Slideshow'}
              >
                {isSlideshowPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              </button>
              <button
                onClick={() => setIsSlideshowOpen(false)}
                className="p-2.5 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-md text-white transition-colors"
                title="Exit Slideshow"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Central Photo */}
          <div className="relative flex-1 flex items-center justify-center my-4 overflow-hidden">
            <img
              key={slideshowIndex}
              src={photos[slideshowIndex].mediaUrl}
              alt="Slideshow"
              className="max-h-full max-w-full object-contain rounded-2xl shadow-2xl animate-fadeIn duration-500"
            />
          </div>

          {/* Bottom Bar with Contributor & QR Code for Audience */}
          <div className="flex items-center justify-between z-10 bg-black/60 backdrop-blur-md p-4 rounded-2xl border border-white/10">
            <div className="space-y-1">
              <span className="text-xs text-[#D96A45] font-bold uppercase tracking-wider">
                Captured by {photos[slideshowIndex].contributorName}
              </span>
              {photos[slideshowIndex].caption && (
                <p className="text-sm font-serif italic text-white/90">
                  "{photos[slideshowIndex].caption}"
                </p>
              )}
            </div>

            {/* Corner QR prompt for audience */}
            <div className="flex items-center gap-3 bg-white text-[#221C19] px-4 py-2 rounded-xl shadow-lg">
              <QrCode className="w-5 h-5 text-[#D96A45]" />
              <div className="text-left">
                <span className="text-[10px] font-bold uppercase tracking-wider block">
                  Scan to share photos
                </span>
                <span className="font-mono text-xs font-bold text-[#D96A45]">
                  PIN: {event.accessCode}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7. Friendly Album Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl border border-[#E8E2D8] max-w-md w-full p-6 space-y-5 shadow-2xl text-[#4A423C]">
            <div className="flex items-center justify-between pb-3 border-b border-[#E8E2D8]">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-[#D96A45]" />
                <h3 className="font-serif font-bold text-lg text-[#221C19]">
                  Album Settings
                </h3>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="p-1.5 rounded-lg text-[#70675F] hover:bg-[#FAF7F2] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#221C19] uppercase tracking-wide mb-1.5">
                  Guest Contribution Quota
                </label>
                <p className="text-[11px] text-[#70675F] mb-2">
                  Maximum photos each guest can upload without signing up.
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {[10, 20, 30, 50].map(quota => (
                    <button
                      key={quota}
                      type="button"
                      onClick={() => setGuestQuota(quota)}
                      className={`py-2 rounded-xl border text-xs font-bold transition-all ${
                        guestQuota === quota
                          ? 'bg-[#D96A45] text-white border-[#D96A45]'
                          : 'bg-[#FAF7F2] text-[#4A423C] border-[#E8E2D8]'
                      }`}
                    >
                      {quota} photos
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E8E2D8]">
                <label className="block font-bold text-[#221C19] uppercase tracking-wide mb-1.5">
                  Album Duration
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[30, 90, 180].map(days => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setAlbumDuration(days)}
                      className={`py-2 rounded-xl border text-xs font-bold transition-all ${
                        albumDuration === days
                          ? 'bg-[#D96A45] text-white border-[#D96A45]'
                          : 'bg-[#FAF7F2] text-[#4A423C] border-[#E8E2D8]'
                      }`}
                    >
                      {days} days
                    </button>
                  ))}
                </div>
              </div>

              {settingsSaved && (
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Album settings updated successfully!</span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#E8E2D8] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E8E2D8] text-xs font-semibold text-[#4A423C]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                className="px-5 py-2 rounded-xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-sm"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
