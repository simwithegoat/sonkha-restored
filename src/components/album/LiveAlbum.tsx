import React, { useState, useEffect } from 'react';
import {
  Download,
  Share2,
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ArrowUp,
  Layers,
  Check,
  Plus,
  Image as ImageIcon,
  Camera,
} from 'lucide-react';
import { ContributionItem } from '../../services/api';

interface LiveAlbumProps {
  eventName: string;
  isLive: boolean;
  contributions: ContributionItem[];
  onTakePhotos: () => void;
  onPickPhotos?: () => void;
  onRefresh: () => void;
}

export const LiveAlbum: React.FC<LiveAlbumProps> = ({
  eventName,
  isLive,
  contributions,
  onTakePhotos,
  onPickPhotos,
  onRefresh,
}) => {
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);
  const [previousCount, setPreviousCount] = useState<number>(contributions.length);
  const [newMomentsCount, setNewMomentsCount] = useState<number>(0);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);

  // Detect incoming photos without disrupting scroll
  useEffect(() => {
    if (contributions.length > previousCount) {
      setNewMomentsCount(contributions.length - previousCount);
    }
    setPreviousCount(contributions.length);
  }, [contributions.length]);

  const handleViewNewPhotos = () => {
    setNewMomentsCount(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onRefresh();
  };

  const activePhoto = activePhotoIndex !== null ? contributions[activePhotoIndex] : null;

  const handleNextPhoto = () => {
    if (activePhotoIndex !== null && activePhotoIndex < contributions.length - 1) {
      setActivePhotoIndex(activePhotoIndex + 1);
    }
  };

  const handlePrevPhoto = () => {
    if (activePhotoIndex !== null && activePhotoIndex > 0) {
      setActivePhotoIndex(activePhotoIndex - 1);
    }
  };

  const handleIndividualDownload = (photo: ContributionItem) => {
    const link = document.createElement('a');
    link.href = photo.mediaUrl;
    link.download = `Sonkha_${eventName.replace(/\s+/g, '_')}_${photo.id}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSharePhoto = async (photo: ContributionItem) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${eventName} on Sonkha`,
          text: `A captured moment by ${photo.contributorName} at ${eventName}`,
          url: window.location.href,
        });
      } catch (e) {
        // Ignored
      }
    }
  };

  const toggleSelectPhoto = (id: string) => {
    setSelectedPhotoIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchDownload = () => {
    const selected = contributions.filter(c => selectedPhotoIds.has(c.id));
    selected.forEach((photo, idx) => {
      setTimeout(() => {
        handleIndividualDownload(photo);
      }, idx * 250);
    });
    setIsSelectionMode(false);
    setSelectedPhotoIds(new Set());
  };

  return (
    <div className="relative pb-24 text-[#4A423C]">
      {/* Floating New Photos Banner — Terracotta #D96A45 */}
      {newMomentsCount > 0 && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 animate-in slide-in-from-top duration-300">
          <button
            onClick={handleViewNewPhotos}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold text-xs uppercase tracking-wider rounded-full shadow-xl shadow-[#D96A45]/35 transition-transform active:scale-95 font-sans-ui"
          >
            <Sparkles className="w-4 h-4" />
            <span>{newMomentsCount} new moments</span>
            <ArrowUp className="w-3.5 h-3.5 ml-1" />
          </button>
        </div>
      )}

      {/* Album Toolbar */}
      <div className="flex items-center justify-between mb-4 px-1">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base sm:text-lg font-bold font-serif text-[#221C19]">
            {contributions.length} {contributions.length === 1 ? 'Moment' : 'Moments'} Gathered
          </h2>
          {!isLive && (
            <span className="text-[10px] uppercase font-bold px-2 py-0.5 bg-[#F5EFE6] text-[#7A7067] rounded-md font-sans-ui border border-[#E8E2D8]">
              Concluded
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 font-sans-ui">
          {onPickPhotos && (
            <button
              onClick={onPickPhotos}
              className="flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-2xl bg-[#D96A45] hover:bg-[#C55B37] text-white font-semibold transition-colors shadow-sm shadow-[#D96A45]/20 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Photos</span>
            </button>
          )}

          {contributions.length > 0 && (
            <button
              onClick={() => {
                setIsSelectionMode(!isSelectionMode);
                setSelectedPhotoIds(new Set());
              }}
              className={`text-xs px-3.5 py-1.5 rounded-2xl border font-medium transition-colors ${
                isSelectionMode
                  ? 'bg-[#D96A45] text-white border-[#D96A45] font-semibold shadow-sm'
                  : 'bg-white text-[#221C19] border-[#E8E2D8] hover:border-[#D96A45]/40 shadow-bento-card'
              }`}
            >
              {isSelectionMode ? 'Done' : 'Select'}
            </button>
          )}

          {isSelectionMode && selectedPhotoIds.size > 0 && (
            <button
              onClick={handleBatchDownload}
              className="flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-2xl bg-[#D96A45] hover:bg-[#C55B37] text-white font-semibold transition-colors shadow-sm shadow-[#D96A45]/20"
            >
              <Download className="w-3.5 h-3.5" />
              Download ({selectedPhotoIds.size})
            </button>
          )}
        </div>
      </div>

      {/* Empty State Bento Box */}
      {contributions.length === 0 ? (
        <div className="py-20 px-6 text-center border border-[#E8E2D8] rounded-3xl bg-white shadow-bento-card">
          <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45]">
            <Layers className="w-7 h-7 stroke-[2]" />
          </div>
          <h3 className="text-lg font-bold font-serif text-[#221C19]">No moments gathered yet</h3>
          <p className="text-xs text-[#4A423C] max-w-sm mx-auto mt-2 mb-6 font-sans-ui leading-relaxed">
            The photographer documents the stage. Be the first to share your table laughs, toasts, and candid perspectives!
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {onPickPhotos && (
              <button
                onClick={onPickPhotos}
                className="px-6 py-3 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md shadow-[#D96A45]/25 font-sans-ui flex items-center gap-2 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>Choose Photos from Device</span>
              </button>
            )}
            <button
              onClick={onTakePhotos}
              className="px-5 py-3 bg-white hover:bg-[#FAF7F2] border border-[#E8E2D8] text-[#221C19] font-bold rounded-2xl text-xs uppercase tracking-wider transition-all shadow-sm font-sans-ui flex items-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4 text-[#D96A45]" />
              <span>Take Photo</span>
            </button>
          </div>
        </div>
      ) : (
        /* Masonry Grid — White Bento Cards with #E8E2D8 border & rounded-3xl */
        <div className="columns-2 sm:columns-3 md:columns-4 gap-3.5 space-y-3.5">
          {contributions.map((photo, index) => {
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
                className={`relative group rounded-3xl overflow-hidden bg-white border ${
                  isSelected
                    ? 'border-[#D96A45] ring-2 ring-[#D96A45]'
                    : 'border-[#E8E2D8] hover:border-[#D96A45]/40'
                } cursor-pointer transition-all shadow-bento-card hover:shadow-md break-inside-avoid`}
              >
                <img
                  src={photo.mediaUrl}
                  alt={photo.caption || `Moment by ${photo.contributorName}`}
                  loading="lazy"
                  className="w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />

                {/* Selection Checkbox */}
                {isSelectionMode && (
                  <div className="absolute top-3 right-3 z-10">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-[#D96A45] text-white shadow-md'
                          : 'bg-[#221C19]/50 border border-white/80 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  </div>
                )}

                {/* Contributor Pill Overlay */}
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-[#221C19]/80 via-[#221C19]/30 to-transparent opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-end justify-between font-sans-ui">
                  <span className="text-[11px] font-medium text-white truncate pr-2">
                    {photo.contributorName}
                  </span>
                  {photo.isOwn && (
                    <span className="text-[9px] px-2 py-0.5 bg-[#D96A45] text-white font-bold rounded-full shadow-sm">
                      You
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fullscreen Photo Lightbox Modal — Pure White Environment */}
      {activePhoto && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col justify-between animate-in fade-in duration-200 select-none" style={{ backgroundColor: '#FFFFFF' }}>
          {/* Top Bar */}
          <div className="flex items-center justify-between p-4 sm:p-6 bg-white/95 backdrop-blur-md border-b border-[#E8E2D8] z-10">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setActivePhotoIndex(null)}
                className="p-2.5 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white border border-[#E8E2D8] shadow-sm transition-colors"
                aria-label="Close photo"
              >
                <X className="w-5 h-5" />
              </button>
              <div>
                <p className="text-sm font-serif font-bold text-[#221C19] truncate max-w-[200px]">
                  {activePhoto.contributorName}
                </p>
                <p className="text-[11px] text-[#7A7067] font-sans-ui">
                  {new Date(activePhoto.acceptedAt || activePhoto.createdAt).toLocaleDateString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleSharePhoto(activePhoto)}
                className="p-2.5 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white border border-[#E8E2D8] shadow-sm transition-colors"
                title="Share"
              >
                <Share2 className="w-5 h-5" />
              </button>
              {/* Primary Action in vibrant warm terracotta #D96A45 */}
              <button
                onClick={() => handleIndividualDownload(activePhoto)}
                className="p-2.5 text-white rounded-full bg-[#D96A45] hover:bg-[#C55B37] transition-colors shadow-md shadow-[#D96A45]/25"
                title="Download original"
              >
                <Download className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Photo Viewport */}
          <div className="relative flex-1 flex items-center justify-center p-3 sm:p-6 overflow-hidden bg-[#F4EFE6]/60">
            <img
              src={activePhoto.mediaUrl}
              alt={activePhoto.caption || 'Sonkha Event Moment'}
              className="max-h-full max-w-full object-contain rounded-2xl shadow-xl border border-[#E8E2D8]"
            />

            {/* Left Nav Button */}
            {activePhotoIndex !== null && activePhotoIndex > 0 && (
              <button
                onClick={handlePrevPhoto}
                className="absolute left-4 top-1/2 -translate-y-1/2 p-3 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white/90 hover:bg-white border border-[#E8E2D8] shadow-md backdrop-blur-sm transition-all"
                aria-label="Previous photo"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            {/* Right Nav Button */}
            {activePhotoIndex !== null && activePhotoIndex < contributions.length - 1 && (
              <button
                onClick={handleNextPhoto}
                className="absolute right-4 top-1/2 -translate-y-1/2 p-3 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white/90 hover:bg-white border border-[#E8E2D8] shadow-md backdrop-blur-sm transition-all"
                aria-label="Next photo"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Bottom Caption Bar */}
          <div className="p-4 sm:p-6 bg-white/95 border-t border-[#E8E2D8] text-center z-10 font-sans-ui">
            {activePhoto.caption ? (
              <p className="text-sm text-[#4A423C] max-w-md mx-auto">{activePhoto.caption}</p>
            ) : (
              <p className="text-xs text-[#7A7067]">
                Photo {activePhotoIndex! + 1} of {contributions.length}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
