import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Check,
  Share2,
  QrCode,
  ArrowRight,
  ExternalLink,
  Shield,
  Camera,
  AlertCircle,
  Clock,
  Layers,
  Sparkles,
  Info,
} from 'lucide-react';
import { SonkhaDevEvent } from '../../services/devStorage';

interface PostCreationConfirmationProps {
  event: SonkhaDevEvent;
  onViewAlbum: () => void;
  onManageEvent: () => void;
  onCreateAnother: () => void;
  onGoHome: () => void;
}

export const PostCreationConfirmation: React.FC<PostCreationConfirmationProps> = ({
  event,
  onViewAlbum,
  onManageEvent,
  onCreateAnother,
  onGoHome,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyCode = () => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(event.accessCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleCopyLink = () => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(event.shareLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto space-y-5 animate-fadeIn">
      {/* Top Banner Notice: Development Preview */}
      <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <span className="font-bold">Development Mode Preview</span>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            This confirmation screen demonstrates the post-creation experience. The event is stored in browser memory. Live backend persistence, cloud storage, and authenticated Supabase records will be established in Phase 2.
          </p>
        </div>
      </div>

      {/* Main Success Confirmation Card */}
      <div className="bg-white border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-card space-y-6">
        {/* Celebration Header */}
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2D4A3E]/10 text-[#2D4A3E] text-[11px] font-bold uppercase tracking-wider font-mono">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Event Initialized (Development Preview)
            </span>
            <h2 className="text-2xl sm:text-3xl font-serif font-bold text-[#221C19] pt-1">
              {event.name}
            </h2>
            <p className="text-xs text-[#70675F]">
              Your event album configuration is ready for guests to start sharing memories.
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-[#D96A45]/10 border border-[#D96A45]/20 flex items-center justify-center text-[#D96A45] shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
        </div>

        {/* Status Pills Bento */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[#E8E2D8]/80 text-xs">
          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8]">
            <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
              Event Status
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#221C19] capitalize">
              <span className="w-2 h-2 rounded-full bg-[#2D4A3E]" />
              {event.status} ({event.openingMode})
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8]">
            <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
              Album Status
            </span>
            <span className="font-semibold text-[#221C19] capitalize">
              {event.albumStatus}
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8]">
            <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
              Max Capacity
            </span>
            <span className="font-semibold text-[#221C19]">
              {event.hardCapacity.toLocaleString()} photos
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8]">
            <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
              Guest Quota
            </span>
            <span className="font-semibold text-[#221C19]">
              {event.maxContributionsPerGuest} photos / guest
            </span>
          </div>
        </div>

        {/* Share Credentials Box (Code + Share Link) */}
        <div className="p-5 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] space-y-4">
          {/* Event Access Code */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-bold text-[#70675F] uppercase tracking-wider">
                Event Access Code (Placeholder)
              </label>
              <span className="text-[10px] text-[#D96A45] font-mono font-semibold">
                Development Preview
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 px-4 py-3 bg-white border border-[#E8E2D8] rounded-2xl font-mono text-xl sm:text-2xl font-extrabold tracking-widest text-[#221C19] text-center select-all shadow-inner">
                {event.accessCode}
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-4 py-3 rounded-2xl bg-white border border-[#E8E2D8] hover:border-[#D96A45] text-xs font-semibold text-[#221C19] hover:text-[#D96A45] flex items-center gap-1.5 transition-all shadow-sm"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-4 h-4 text-[#2D4A3E]" />
                    <span className="text-[#2D4A3E]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Share Link */}
          <div>
            <label className="text-[11px] font-bold text-[#70675F] uppercase tracking-wider block mb-1.5">
              Guest Share Link (Placeholder)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={event.shareLink}
                className="flex-1 px-3.5 py-2.5 bg-white border border-[#E8E2D8] rounded-xl text-xs font-mono text-[#4A423C] outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45] text-xs font-semibold text-[#221C19] hover:text-[#D96A45] flex items-center gap-1.5 transition-all shadow-sm"
              >
                {copiedLink ? (
                  <Check className="w-4 h-4 text-[#2D4A3E]" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* QR Code Area Preview */}
        <div className="p-5 rounded-2xl border border-[#E8E2D8] bg-white flex flex-col sm:flex-row items-center gap-5">
          {/* Simulated High-contrast QR Preview */}
          <div className="relative w-36 h-36 bg-white border-2 border-[#221C19] rounded-2xl p-2.5 flex flex-col items-center justify-center shrink-0 shadow-sm">
            {/* SVG QR Code Pattern */}
            <svg
              className="w-full h-full text-[#221C19]"
              viewBox="0 0 100 100"
              fill="currentColor"
            >
              {/* Corner position markers */}
              <rect x="5" y="5" width="28" height="28" rx="4" fill="#221C19" />
              <rect x="9" y="9" width="20" height="20" rx="2" fill="white" />
              <rect x="13" y="13" width="12" height="12" fill="#221C19" />

              <rect x="67" y="5" width="28" height="28" rx="4" fill="#221C19" />
              <rect x="71" y="9" width="20" height="20" rx="2" fill="white" />
              <rect x="75" y="13" width="12" height="12" fill="#221C19" />

              <rect x="5" y="67" width="28" height="28" rx="4" fill="#221C19" />
              <rect x="9" y="71" width="20" height="20" rx="2" fill="white" />
              <rect x="13" y="75" width="12" height="12" fill="#221C19" />

              {/* Data pixel simulation */}
              <rect x="38" y="10" width="8" height="8" />
              <rect x="50" y="14" width="8" height="8" />
              <rect x="38" y="24" width="12" height="6" />
              <rect x="10" y="38" width="6" height="10" />
              <rect x="22" y="44" width="8" height="8" />
              <rect x="44" y="38" width="12" height="12" fill="#D96A45" />
              <rect x="68" y="42" width="10" height="8" />
              <rect x="82" y="38" width="8" height="12" />
              <rect x="38" y="58" width="8" height="14" />
              <rect x="52" y="64" width="14" height="6" />
              <rect x="68" y="68" width="10" height="10" />
              <rect x="82" y="74" width="8" height="12" />
              <rect x="44" y="80" width="10" height="10" />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="px-1.5 py-0.5 rounded bg-[#FAF7F2] border border-[#221C19] text-[8px] font-mono font-bold text-[#D96A45]">
                PREVIEW
              </span>
            </div>
          </div>

          <div className="space-y-2 text-center sm:text-left">
            <span className="text-[10px] uppercase font-bold tracking-wider text-[#D96A45] font-mono">
              Table Placard QR Area
            </span>
            <h4 className="font-serif font-bold text-base text-[#221C19]">
              Printed Table Placards & Entrances
            </h4>
            <p className="text-xs text-[#70675F] leading-relaxed">
              In Phase 2, this area connects to backend generated vector QR codes and printable PDF placards for wedding tables and banquet entrances.
            </p>
          </div>
        </div>

        {/* Action Buttons: View Album & Manage Event */}
        <div className="pt-2 border-t border-[#E8E2D8] grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onViewAlbum}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>View Album (Guest Experience)</span>
          </button>

          <button
            type="button"
            onClick={onManageEvent}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#2D4A3E] hover:bg-[#233B31] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#2D4A3E]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Shield className="w-4 h-4" />
            <span>Manage Event (Host Dashboard)</span>
          </button>
        </div>

        {/* Secondary Navigation */}
        <div className="flex items-center justify-between text-xs pt-2">
          <button
            type="button"
            onClick={onGoHome}
            className="text-[#70675F] hover:text-[#221C19] font-medium"
          >
            ← Back to Homepage
          </button>
          <button
            type="button"
            onClick={onCreateAnother}
            className="text-[#D96A45] hover:underline font-semibold"
          >
            + Create Another Event
          </button>
        </div>
      </div>
    </div>
  );
};
