import React, { useState } from 'react';
import {
  KeyRound,
  QrCode,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Camera,
  Info,
  Clock,
  Sparkles,
  Shield,
} from 'lucide-react';
import { devStorage, SonkhaDevEvent } from '../../services/devStorage';

interface JoinEventScreenProps {
  onJoinSuccess: (event: SonkhaDevEvent) => void;
  onGoHome: () => void;
}

export const JoinEventScreen: React.FC<JoinEventScreenProps> = ({
  onJoinSuccess,
  onGoHome,
}) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showQrGuide, setShowQrGuide] = useState(false);

  const availableEvents = devStorage.getEvents();

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();

    if (!cleanCode) {
      setError('Please enter an event PIN or access code.');
      return;
    }

    if (cleanCode.length < 3) {
      setError('Event PIN must be at least 3 characters.');
      return;
    }

    setLoading(true);
    setError(null);

    // Development lookup in frontend data layer
    setTimeout(() => {
      const match = devStorage.getEventByCode(cleanCode);

      if (match) {
        onJoinSuccess(match);
      } else {
        // Keeps user's entered code in input so they don't have to re-type
        setError(
          `Event PIN "${cleanCode}" was not found in available events. Please verify the code or try sample codes below.`
        );
      }
      setLoading(false);
    }, 250);
  };

  return (
    <div className="w-full max-w-lg mx-auto space-y-5 animate-fadeIn">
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

        <span className="text-[11px] font-mono font-medium text-[#70675F]">
          Phase 1: Frontend Foundation
        </span>
      </div>

      {/* Development Notice */}
      <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <span className="font-bold">Development Mode Notice</span>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            Since the backend is not yet configured, this screen searches your browser's local development storage. In Phase 2, this interface will perform live Supabase database lookups and validate private event credentials.
          </p>
        </div>
      </div>

      {/* Main Card */}
      <div className="bg-white border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-card space-y-6">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45]">
            <KeyRound className="w-3.5 h-3.5 text-[#D96A45]" />
            Guest Entry
          </span>
          <h2 className="text-2xl font-serif font-bold text-[#221C19] mt-1">
            Join an Event Album
          </h2>
          <p className="text-xs text-[#70675F] mt-1 leading-relaxed">
            Enter the 4 to 8-character event PIN provided by your host or printed on table placards.
          </p>
        </div>

        {error && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-2xl flex items-start gap-2 animate-fadeIn">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">{error}</div>
          </div>
        )}

        <form onSubmit={handleJoinSubmit} className="space-y-4">
          {/* Event PIN input */}
          <div>
            <label className="block text-xs font-bold text-[#221C19] uppercase tracking-wide mb-1.5">
              Event Access PIN / Code *
            </label>
            <div className="relative">
              <input
                type="text"
                value={code}
                onChange={e => {
                  setCode(e.target.value.toUpperCase());
                  if (error) setError(null);
                }}
                placeholder="e.g. SONKHA-2026 or WED-2026"
                maxLength={18}
                className="w-full pl-10 pr-4 py-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl font-mono text-base font-semibold tracking-wider text-[#221C19] placeholder:text-[#968C82] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/40 focus:border-[#D96A45] uppercase transition-all"
                autoFocus
              />
              <KeyRound className="w-4 h-4 text-[#70675F] absolute left-3.5 top-3.5" />
            </div>

            {/* Quick development sample codes */}
            <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-[#70675F]">Try sample code:</span>
              {availableEvents.slice(0, 3).map(evt => (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => setCode(evt.accessCode)}
                  className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45] text-[#221C19] hover:text-[#D96A45] transition-colors"
                >
                  {evt.accessCode}
                </button>
              ))}
            </div>
          </div>

          {/* Anonymous Guest Guarantee */}
          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] flex items-center gap-2.5 text-xs text-[#70675F]">
            <Shield className="w-4 h-4 text-[#D96A45] shrink-0" />
            <span>
              <strong className="text-[#221C19]">Anonymous guest access:</strong> No email, name, or phone number required.
            </span>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading || !code.trim()}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] disabled:opacity-50 text-white font-semibold text-xs uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {loading ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Finding event...</span>
              </>
            ) : (
              <>
                <span>View Event Invitation</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* QR Code Entry Helper */}
        <div className="pt-4 border-t border-[#E8E2D8] space-y-2">
          <button
            type="button"
            onClick={() => setShowQrGuide(!showQrGuide)}
            className="w-full p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45] flex items-center justify-between text-left transition-all"
          >
            <div className="flex items-center gap-2.5">
              <QrCode className="w-4 h-4 text-[#D96A45]" />
              <span className="text-xs font-semibold text-[#221C19]">
                Joining via QR Code at an Event?
              </span>
            </div>
            <span className="text-[11px] text-[#D96A45] font-semibold">
              {showQrGuide ? 'Hide Guide' : 'View Instructions'}
            </span>
          </button>

          {showQrGuide && (
            <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] text-xs text-[#4A423C] space-y-2 animate-fadeIn">
              <p className="font-semibold text-[#221C19]">How to join with camera:</p>
              <ol className="list-decimal pl-4 space-y-1 text-[11px] text-[#70675F]">
                <li>Open your smartphone's built-in camera app.</li>
                <li>Point it directly at the Sonkha QR placard on your table.</li>
                <li>Tap the link notification that appears on screen.</li>
                <li>You will enter the event album instantly without creating an account.</li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
