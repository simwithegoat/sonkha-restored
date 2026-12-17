import React, { useState } from 'react';
import {
  Camera,
  Image,
  Layers,
  ShieldCheck,
  Calendar,
  Share2,
} from 'lucide-react';
import { EventDetails, api } from '../../services/api';

interface GuestHomeProps {
  event: EventDetails;
  activeCount: number;
  maxAllowed: number;
  guestToken?: string;
  isVerified?: boolean;
  onLaunchCamera: () => void;
  onPickPhotos: () => void;
  onViewAlbum: () => void;
  onViewMyContributions: () => void;
  onOpenQr: () => void;
  onVerifiedSuccess?: () => void;
  onCreateOwnEvent: () => void;
}

export const GuestHome: React.FC<GuestHomeProps> = ({
  event,
  activeCount,
  maxAllowed,
  guestToken,
  isVerified,
  onLaunchCamera,
  onPickPhotos,
  onViewAlbum,
  onViewMyContributions,
  onOpenQr,
  onVerifiedSuccess,
  onCreateOwnEvent,
}) => {
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('+260');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'phone' | 'otp' | 'done'>('phone');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [simulatedOtp, setSimulatedOtp] = useState<string | null>(null);

  const isLive = event.status === 'live';
  const isLimitReached = activeCount >= maxAllowed;

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber || phoneNumber.length < 8) {
      setError('Please enter a valid phone number');
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const res = await api.requestOtp(guestToken || '', event.id, phoneNumber);
      setSimulatedOtp(res.debugOtp);
      setStep('otp');
    } catch (err: any) {
      setError(err.message || 'Failed to send verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp) return;
    setError(null);
    setLoading(true);

    try {
      await api.verifyOtp(guestToken || '', event.id, phoneNumber, otp);
      setStep('done');
      onVerifiedSuccess?.();
    } catch (err: any) {
      setError(err.message || 'Invalid verification code');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-24 text-[#4A423C]">
      {/* Event Hero Bento Card */}
      <div className="relative rounded-3xl overflow-hidden border border-[#E8E2D8] bg-white shadow-bento-card">
        {/* Cover Photo Backdrop */}
        {event.coverImageUrl && (
          <div className="relative h-48 sm:h-56 overflow-hidden">
            <img
              src={event.coverImageUrl}
              alt={event.name}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-white via-white/50 to-transparent" />
          </div>
        )}

        <div className="p-6 sm:p-8 pt-4">
          <div className="flex items-center justify-between mb-3">
            {/* Live badge in Deep Forest Green #2D4A3E */}
            <span
              className={`px-3 py-1 text-[11px] font-bold uppercase rounded-full tracking-wider flex items-center gap-1.5 ${
                isLive
                  ? 'bg-[#2D4A3E]/10 text-[#2D4A3E] border border-[#2D4A3E]/20'
                  : 'bg-[#F5EFE6] text-[#7A7067] border border-[#E8E2D8]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${isLive ? 'bg-[#2D4A3E] animate-pulse' : 'bg-[#968C82]'}`} />
              {isLive ? 'Live Event Album' : 'Event Concluded'}
            </span>

            <button
              onClick={onOpenQr}
              className="p-2.5 text-[#4A423C] hover:text-[#221C19] rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45]/40 transition-colors shadow-sm"
              title="Share event link & QR"
            >
              <Share2 className="w-4 h-4 text-[#D96A45]" />
            </button>
          </div>

          {/* Serif header ('Kafue Sunset Gathering') in deep obsidian #221C19 */}
          <h1 className="text-2xl sm:text-3xl font-bold font-serif text-[#221C19] tracking-tight">
            {event.name}
          </h1>

          {/* Main body text in warm mocha */}
          {event.description && (
            <p className="text-sm text-[#4A423C] mt-2 leading-relaxed">
              {event.description}
            </p>
          )}

          <div className="mt-5 pt-4 border-t border-[#E8E2D8]/60 flex flex-wrap items-center gap-5 text-xs text-[#7A7067] font-sans-ui">
            <div className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#D96A45]" />
              <span>{event.timeRemainingLabel}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[#D96A45]" />
              <span>{event.acceptedCount} moments gathered</span>
            </div>
          </div>
        </div>
      </div>

      {/* Guest Slots Summary Bento Card */}
      <div className="p-5 rounded-3xl bg-white border border-[#E8E2D8] shadow-bento-card flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#D96A45]/10 border border-[#D96A45]/20 flex items-center justify-center text-[#D96A45]">
            <Camera className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h4 className="text-sm font-bold font-serif text-[#221C19]">Your Moment Quota</h4>
            <p className="text-xs text-[#7A7067] font-sans-ui mt-0.5">
              Active: <span className="font-semibold text-[#221C19]">{activeCount}</span> of {maxAllowed} allowed moments
            </p>
          </div>
        </div>

        {/* Text labels like 'Manage' in deep terracotta #D96A45 */}
        <button
          onClick={onViewMyContributions}
          className="px-3.5 py-1.5 text-xs font-semibold text-[#D96A45] hover:text-[#C55B37] bg-[#D96A45]/10 hover:bg-[#D96A45]/15 rounded-xl transition-colors font-sans-ui"
        >
          Manage ({activeCount})
        </button>
      </div>

      {/* Primary Bento Actions Grid */}
      <div className="grid grid-cols-2 gap-4">
        {/* Take Photo — Primary Orange Panel in Vibrant Warm Terracotta #D96A45 */}
        <button
          onClick={onLaunchCamera}
          disabled={isLimitReached}
          className={`p-6 rounded-3xl text-left flex flex-col justify-between h-44 transition-all cursor-pointer ${
            isLimitReached
              ? 'bg-[#EFE7DC] text-[#968C82] border border-[#E8E2D8] cursor-not-allowed opacity-60'
              : 'bg-[#D96A45] hover:bg-[#C55B37] text-white shadow-lg shadow-[#D96A45]/25 active:scale-[0.98]'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center text-white backdrop-blur-sm">
            <Camera className="w-6 h-6 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="font-bold font-serif text-lg text-white">Take Photo</h3>
            <p className="text-xs font-sans-ui text-white/90 mt-0.5">
              Live viewfinder capture
            </p>
          </div>
        </button>

        {/* Choose from Photos — Container in white with subtle #E8E2D8 border */}
        <button
          onClick={onPickPhotos}
          disabled={isLimitReached}
          className={`p-6 rounded-3xl border border-[#D96A45]/30 text-left flex flex-col justify-between h-44 transition-all shadow-bento-card cursor-pointer ring-1 ring-[#D96A45]/15 ${
            isLimitReached
              ? 'bg-[#FAF7F2] text-[#968C82] cursor-not-allowed opacity-60'
              : 'bg-white hover:bg-[#FAF7F2] active:scale-[0.98]'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45]">
            <Image className="w-6 h-6 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="font-bold font-serif text-lg text-[#221C19]">Choose Photos</h3>
            <p className="text-xs font-sans-ui text-[#7A7067] mt-0.5">
              Select from device gallery
            </p>
          </div>
        </button>
      </div>

      {/* View Live Album Banner */}
      <button
        onClick={onViewAlbum}
        className="w-full p-5 rounded-3xl bg-white hover:bg-[#FAF7F2] border border-[#E8E2D8] flex items-center justify-between text-left transition-colors shadow-bento-card group"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45] group-hover:scale-105 transition-transform">
            <Layers className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h4 className="text-base font-bold font-serif text-[#221C19]">Browse Shared Album</h4>
            <p className="text-xs text-[#7A7067] font-sans-ui mt-0.5">
              Explore {event.acceptedCount} authentic moments captured by everyone
            </p>
          </div>
        </div>
        {/* Label in deep terracotta #D96A45 */}
        <span className="text-xs font-semibold text-[#D96A45] group-hover:translate-x-1 transition-transform font-sans-ui">
          Browse &rarr;
        </span>
      </button>

      {/* Optional Phone Verification Card */}
      {!isVerified ? (
        <div className="p-5 rounded-3xl bg-white border border-[#E8E2D8] shadow-bento-card flex items-center justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#D96A45] shrink-0 mt-0.5 stroke-[2.2]" />
            <div>
              <h4 className="text-sm font-bold font-serif text-[#221C19]">
                Optional: Protect your photos
              </h4>
              <p className="text-xs text-[#7A7067] leading-relaxed mt-0.5 font-sans-ui">
                Verify with a phone number to recover your uploaded moments if you clear browser data or switch devices.
              </p>
            </div>
          </div>
          {/* Action button in vibrant warm terracotta #D96A45 */}
          <button
            onClick={() => setShowVerifyModal(true)}
            className="shrink-0 ml-3 px-4 py-2 bg-[#D96A45] hover:bg-[#C55B37] text-white text-xs font-semibold rounded-2xl transition-colors font-sans-ui shadow-sm shadow-[#D96A45]/20"
          >
            Verify
          </button>
        </div>
      ) : (
        <div className="p-4 bg-white border border-[#E8E2D8] rounded-3xl flex items-center gap-2.5 text-xs text-[#4A423C] font-sans-ui font-medium">
          <ShieldCheck className="w-4 h-4 text-[#D96A45] stroke-[2.5]" />
          <span>Your session is verified. Contributions are recoverable across devices.</span>
        </div>
      )}

      {/* Gentle Guest-to-User Conversion */}
      <div className="pt-6 border-t border-[#E8E2D8]/80 text-center font-sans-ui">
        <p className="text-xs text-[#7A7067]">Want your own Sonkha for an upcoming wedding or celebration?</p>
        <button
          onClick={onCreateOwnEvent}
          className="mt-2 text-xs font-semibold text-[#D96A45] hover:text-[#C55B37] transition-colors inline-flex items-center gap-1"
        >
          Create an event album in minutes &rarr;
        </button>
      </div>

      {/* Optional Verification Modal — Warm translucent veil without black scrim */}
      {showVerifyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2D241E]/25 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-sm bg-[#FAF7F2] border border-[#E8E2D8] rounded-3xl p-6 sm:p-7 shadow-bento-floating text-[#4A423C]">
            <div className="mb-4">
              <span className="text-[11px] uppercase tracking-widest font-semibold text-[#D96A45] font-sans-ui">
                Optional Recovery
              </span>
              <h3 className="text-xl font-bold font-serif text-[#221C19] mt-1">Phone Verification</h3>
              <p className="text-xs text-[#7A7067] mt-1 font-sans-ui leading-relaxed">
                Your phone number is hashed server-side and never exposed to other guests or used for marketing.
              </p>
            </div>

            {step === 'phone' && (
              <form onSubmit={handleSendOtp} className="space-y-4 font-sans-ui">
                <div>
                  <label className="text-xs font-semibold text-[#221C19] block mb-1">Phone Number</label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={e => setPhoneNumber(e.target.value)}
                    placeholder="+260 977 123456"
                    className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-4 py-3 text-sm font-mono text-[#221C19] outline-none"
                    required
                  />
                  {error && <p className="text-xs text-rose-500 mt-1.5">{error}</p>}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowVerifyModal(false)}
                    className="flex-1 py-3 bg-white border border-[#E8E2D8] hover:bg-[#FAF7F2] text-[#4A423C] text-xs font-semibold rounded-2xl transition-colors"
                  >
                    Skip
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-3 bg-[#D96A45] hover:bg-[#C55B37] text-white text-xs font-bold rounded-2xl transition-all shadow-sm shadow-[#D96A45]/25"
                  >
                    {loading ? 'Sending...' : 'Send Code'}
                  </button>
                </div>
              </form>
            )}

            {step === 'otp' && (
              <form onSubmit={handleConfirmOtp} className="space-y-4 font-sans-ui">
                {simulatedOtp && (
                  <div className="p-3 bg-[#D96A45]/10 border border-[#D96A45]/25 rounded-2xl text-xs text-[#D96A45]">
                    Test Verification Code: <span className="font-mono font-bold">{simulatedOtp}</span>
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold text-[#221C19] block mb-1">6-Digit Code</label>
                  <input
                    type="text"
                    value={otp}
                    onChange={e => setOtp(e.target.value)}
                    placeholder="123456"
                    className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-4 py-3 text-sm font-mono text-center tracking-widest text-[#221C19] outline-none"
                    maxLength={6}
                    required
                  />
                  {error && <p className="text-xs text-rose-500 mt-1.5">{error}</p>}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('phone')}
                    className="flex-1 py-3 bg-white border border-[#E8E2D8] text-[#4A423C] text-xs font-semibold rounded-2xl"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-3 bg-[#D96A45] hover:bg-[#C55B37] text-white text-xs font-bold rounded-2xl transition-all shadow-sm shadow-[#D96A45]/25"
                  >
                    {loading ? 'Verifying...' : 'Confirm'}
                  </button>
                </div>
              </form>
            )}

            {step === 'done' && (
              <div className="text-center py-4 space-y-3 font-sans-ui">
                <div className="w-12 h-12 rounded-full bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45] mx-auto">
                  <ShieldCheck className="w-6 h-6 stroke-[2.5]" />
                </div>
                <h4 className="text-lg font-bold font-serif text-[#221C19]">Phone Verified</h4>
                <p className="text-xs text-[#7A7067]">
                  Your moments are securely linked to your phone for future device recovery.
                </p>
                <button
                  onClick={() => setShowVerifyModal(false)}
                  className="w-full py-3 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold text-xs rounded-2xl mt-2 transition-colors shadow-sm shadow-[#D96A45]/25"
                >
                  Continue to Album
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
