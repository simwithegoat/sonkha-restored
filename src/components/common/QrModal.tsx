import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import { X, Copy, Check, Download, Printer, Share2, Sparkles, RefreshCw } from 'lucide-react';
import { generatePlacardDataUrl } from '../../utils/placardGenerator';

interface QrModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventName: string;
  accessCode: string;
  eventUrl: string;
  eventDate?: string;
  eventDescription?: string;
}

export const QrModal: React.FC<QrModalProps> = ({
  isOpen,
  onClose,
  eventName,
  accessCode,
  eventUrl,
  eventDate,
  eventDescription,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [placardDataUrl, setPlacardDataUrl] = useState<string>('');
  const [isGeneratingPlacard, setIsGeneratingPlacard] = useState(false);
  const [copied, setCopied] = useState(false);
  const [theme, setTheme] = useState<'obsidian' | 'cream'>('obsidian');

  const placardRef = useRef<HTMLDivElement>(null);

  // Generate QR code and complete printable placard when modal opens
  useEffect(() => {
    if (!isOpen || !eventUrl) return;

    // 1. Generate standalone QR code for fast immediate preview
    QRCode.toDataURL(eventUrl, {
      width: 440,
      margin: 1,
      color: {
        dark: '#1C1613',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'H',
    })
      .then(setQrDataUrl)
      .catch(console.error);

    // 2. Generate high-resolution full printable placard
    setIsGeneratingPlacard(true);
    generatePlacardDataUrl({
      eventName,
      accessCode,
      eventUrl,
      eventDate,
      eventDescription,
      theme,
    })
      .then(dataUrl => {
        setPlacardDataUrl(dataUrl);
      })
      .catch(err => {
        console.error('Failed to generate printable placard:', err);
      })
      .finally(() => {
        setIsGeneratingPlacard(false);
      });
  }, [isOpen, eventUrl, eventName, accessCode, eventDate, eventDescription, theme]);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(eventUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join ${eventName} on Sonkha`,
          text: `Share your photos from ${eventName} on Sonkha! Gather every moment.`,
          url: eventUrl,
        });
      } catch (e) {
        // Ignored or cancelled
      }
    } else {
      handleCopy();
    }
  };

  const handleDownloadPlacard = async () => {
    try {
      setIsGeneratingPlacard(true);
      const dataUrl =
        placardDataUrl ||
        (await generatePlacardDataUrl({
          eventName,
          accessCode,
          eventUrl,
          eventDate,
          eventDescription,
          theme,
        }));

      const safeName = (eventName || 'Event').replace(/[^a-zA-Z0-9_-]/g, '_');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${safeName}_Sonkha_Placard_${theme}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Download placard error:', err);
    } finally {
      setIsGeneratingPlacard(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const formattedDate = eventDate
    ? (() => {
        try {
          const d = new Date(eventDate);
          return isNaN(d.getTime())
            ? undefined
            : d.toLocaleDateString(undefined, {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              });
        } catch {
          return undefined;
        }
      })()
    : undefined;

  const isObsidian = theme === 'obsidian';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
      {/* Print-specific style isolating the placard on print */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #sonkha-printable-placard,
          #sonkha-printable-placard * {
            visibility: visible !important;
          }
          #sonkha-printable-placard {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100vw !important;
            height: 100vh !important;
            margin: 0 !important;
            padding: 2.5rem !important;
            box-sizing: border-box !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      <div className="relative w-full max-w-lg my-auto bg-[#FAF7F2] border border-[#E8E2D8] rounded-3xl shadow-2xl overflow-hidden print:bg-transparent print:border-none print:shadow-none">
        {/* Top Modal Navigation Bar (Hidden during print) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E8E2D8] bg-white print:hidden">
          <div className="flex items-center gap-2 font-sans-ui">
            <div className="w-2.5 h-2.5 rounded-full bg-[#D96A45]" />
            <span className="text-xs font-bold uppercase tracking-wider text-[#221C19]">
              Printable Event Placard
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Theme switcher */}
            <div className="flex bg-[#F5EFE6] p-0.5 rounded-xl border border-[#E8E2D8] text-[11px] font-sans-ui">
              <button
                type="button"
                onClick={() => setTheme('obsidian')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  isObsidian
                    ? 'bg-[#1C1613] text-white shadow-sm'
                    : 'text-[#7A7067] hover:text-[#221C19]'
                }`}
              >
                Obsidian
              </button>
              <button
                type="button"
                onClick={() => setTheme('cream')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  !isObsidian
                    ? 'bg-white text-[#221C19] shadow-sm'
                    : 'text-[#7A7067] hover:text-[#221C19]'
                }`}
              >
                Oat Linen
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 text-[#968C82] hover:text-[#221C19] rounded-xl bg-white hover:bg-[#F5EFE6] border border-[#E8E2D8] transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Container for Preview */}
        <div className="p-4 sm:p-6 max-h-[75vh] overflow-y-auto">
          {/* ================================================================ */}
          {/* THE PRINTABLE PLACARD ARTIFACT                                    */}
          {/* Rendered identically on-screen and captured in export/print       */}
          {/* ================================================================ */}
          <div
            id="sonkha-printable-placard"
            ref={placardRef}
            className={`relative rounded-3xl p-6 sm:p-8 text-center transition-colors border shadow-xl ${
              isObsidian
                ? 'bg-[#181311] text-[#FAF7F2] border-[#D96A45]/40 shadow-black/40'
                : 'bg-white text-[#221C19] border-[#E8E2D8] shadow-warm'
            }`}
          >
            {/* Inner Decorative Framing Border */}
            <div
              className={`absolute inset-3 rounded-2xl pointer-events-none border ${
                isObsidian ? 'border-[#D96A45]/25' : 'border-[#D96A45]/30'
              }`}
            />
            <div
              className={`absolute inset-4 rounded-xl pointer-events-none border ${
                isObsidian ? 'border-white/5' : 'border-[#4A423C]/5'
              }`}
            />

            {/* Corner Decorative Brackets in Terracotta */}
            <div className="absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-[#D96A45]" />
            <div className="absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-[#D96A45]" />
            <div className="absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-[#D96A45]" />
            <div className="absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-[#D96A45]" />

            {/* Sonkha Brand Header */}
            <div className="relative z-10 flex flex-col items-center">
              {/* Logo symbol */}
              <div className="w-12 h-12 rounded-2xl bg-[#D96A45] flex items-center justify-center shadow-md shadow-[#D96A45]/30 mb-2">
                <svg
                  className="w-6 h-6 text-white"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a2.5 2.5 0 0 1-2.5-2.5Z" />
                  <path d="M6 6h10" />
                </svg>
              </div>

              <span className="font-serif font-bold text-2xl tracking-wide text-current">
                SONKHA
              </span>
              <span className="text-[10px] uppercase font-bold tracking-[0.25em] text-[#D96A45] font-sans-ui mt-0.5">
                Gather Every Moment
              </span>

              {/* Delicate Divider */}
              <div className="w-24 h-px bg-current opacity-20 my-3 flex items-center justify-center">
                <span className="w-1.5 h-1.5 rotate-45 bg-[#D96A45]" />
              </div>

              {/* Category Pill */}
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#D96A45] font-sans-ui mb-2">
                Shared Event Photo Album
              </span>

              {/* Dynamic Event Name */}
              <h2 className="text-2xl sm:text-3xl font-bold font-serif tracking-tight max-w-sm mx-auto leading-snug text-current">
                {eventName}
              </h2>

              {/* Welcoming Guest Invitation */}
              <p
                className={`text-xs sm:text-sm mt-2 max-w-xs sm:max-w-sm mx-auto font-sans-ui leading-relaxed ${
                  isObsidian ? 'text-[#C8BFB5]' : 'text-[#70675F]'
                }`}
              >
                Share your perspective from today’s celebration. Every candid table laugh, toast, and dance floor memory belongs in our shared album.
              </p>

              {/* Featured QR Code Card */}
              <div className="my-5 p-4 sm:p-5 rounded-2xl bg-white border border-[#E8E2D8] shadow-lg flex flex-col items-center">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR Code for ${eventName}`}
                    className="w-48 h-48 sm:w-56 sm:h-56 object-contain"
                  />
                ) : (
                  <div className="w-48 h-48 sm:w-56 sm:h-56 flex items-center justify-center text-xs text-[#7A7067] font-sans-ui">
                    Generating QR code...
                  </div>
                )}
                <span className="text-[10px] font-bold tracking-widest uppercase text-[#D96A45] font-sans-ui mt-2">
                  Point camera to open album
                </span>
              </div>

              {/* Call to Action */}
              <h3 className="font-serif font-bold text-lg sm:text-xl text-current">
                Scan to share your moments
              </h3>
              <p
                className={`text-xs mt-0.5 font-sans-ui ${
                  isObsidian ? 'text-[#C8BFB5]' : 'text-[#70675F]'
                }`}
              >
                No app download or user account required
              </p>

              {/* Fallback Join Box */}
              <div
                className={`mt-4 w-full max-w-xs p-3 rounded-2xl border text-center font-sans-ui ${
                  isObsidian
                    ? 'bg-[#241B17]/70 border-[#D96A45]/30'
                    : 'bg-[#F5EFE6] border-[#D96A45]/30'
                }`}
              >
                <p
                  className={`text-[11px] font-medium ${
                    isObsidian ? 'text-[#C8BFB5]' : 'text-[#70675F]'
                  }`}
                >
                  Prefer to enter with a PIN? Visit <strong className="text-current">sonkha.app</strong>
                </p>
                <div className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#D96A45]/15 border border-[#D96A45]/30 font-mono font-bold text-sm text-[#D96A45]">
                  <span>PIN:</span>
                  <span className="tracking-widest text-base">{accessCode}</span>
                </div>
              </div>

              {/* Optional Date / Details */}
              {formattedDate && (
                <p
                  className={`text-[11px] mt-4 font-sans-ui ${
                    isObsidian ? 'text-[#8E8278]' : 'text-[#9E948A]'
                  }`}
                >
                  {formattedDate}
                </p>
              )}

              {/* Placard Footer */}
              <div
                className={`mt-5 pt-3 border-t w-full text-[10px] font-sans-ui ${
                  isObsidian
                    ? 'border-white/10 text-[#8E8278]'
                    : 'border-[#E8E2D8] text-[#9E948A]'
                }`}
              >
                <span>Sonkha • Effortless Event Photo Sharing • www.sonkha.app</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Actions Toolbar (Hidden during print) */}
        <div className="p-4 sm:p-5 bg-white border-t border-[#E8E2D8] flex flex-col gap-2.5 print:hidden font-sans-ui">
          {/* Primary Download Action */}
          <button
            onClick={handleDownloadPlacard}
            disabled={isGeneratingPlacard}
            className="w-full flex items-center justify-center gap-2 py-3.5 px-5 bg-[#D96A45] hover:bg-[#C55B37] active:scale-[0.99] text-white font-bold rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md shadow-[#D96A45]/25 cursor-pointer disabled:opacity-60"
          >
            {isGeneratingPlacard ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Generating High-Res Placard...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Download Printable Placard (A4 PNG)</span>
              </>
            )}
          </button>

          {/* Secondary Actions */}
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#221C19] rounded-2xl border border-[#E8E2D8] transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>Print Sign</span>
            </button>

            <button
              onClick={handleShare}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#221C19] rounded-2xl border border-[#E8E2D8] transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>Share Link</span>
            </button>

            <button
              onClick={handleCopy}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#221C19] rounded-2xl border border-[#E8E2D8] transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#D96A45]" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
