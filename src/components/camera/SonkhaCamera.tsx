import React, { useState, useRef, useEffect } from 'react';
import { X, SwitchCamera, Image, Sparkles, AlertCircle, Camera, CheckCircle, Clock, WifiOff, RotateCcw } from 'lucide-react';
import { queueService, LocalPhotoQueueItem } from '../../services/dbQueue';
import { devStorage } from '../../services/devStorage';

interface SonkhaCameraProps {
  eventId: string;
  guestToken?: string;
  guestSessionId?: string;
  activeCount: number;
  maxAllowed: number;
  isOrganizer?: boolean;
  contributorRole?: 'guest' | 'manager' | 'owner';
  contributorName?: string;
  userId?: string;
  onClose: () => void;
  onPhotoQueued?: () => void;
}

export const SonkhaCamera: React.FC<SonkhaCameraProps> = ({
  eventId,
  guestToken,
  guestSessionId,
  activeCount,
  maxAllowed,
  isOrganizer = false,
  contributorRole = 'guest',
  contributorName,
  userId,
  onClose,
  onPhotoQueued,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [recentCapture, setRecentCapture] = useState<LocalPhotoQueueItem | null>(null);

  const isLimitReached = !isOrganizer && activeCount >= maxAllowed;

  // Listen to queue changes to reflect real-time upload status of captured moments
  useEffect(() => {
    const unsubscribe = queueService.subscribe(items => {
      if (recentCapture) {
        const updated = items.find(i => i.id === recentCapture.id);
        if (updated) setRecentCapture(updated);
      }
    });
    return () => unsubscribe();
  }, [recentCapture?.id]);

  const startCamera = async (mode: 'environment' | 'user') => {
    try {
      setCameraError(null);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera streaming not supported on this browser. You can use Choose from Photos below.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err: any) {
      console.warn('Camera access issue:', err);
      let msg = 'Could not access device camera. Please check permissions or select from your gallery.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Camera permission was denied. You can grant access in browser settings or choose photos from your gallery.';
      }
      setCameraError(msg);
    }
  };

  useEffect(() => {
    startCamera(facingMode);
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
    };
  }, [facingMode]);

  const toggleCamera = () => {
    setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleCapture = async () => {
    if (isLimitReached) {
      setFeedbackToast(`Contribution limit reached (${maxAllowed}/${maxAllowed}). Remove a photo first.`);
      setTimeout(() => setFeedbackToast(null), 3000);
      return;
    }

    if (!videoRef.current || isCapturing) return;

    try {
      setIsCapturing(true);

      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');

      if (!ctx) return;

      // Handle front camera mirror inversion
      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

      const effectiveRole = isOrganizer ? (contributorRole || 'owner') : 'guest';
      const effectiveName = isOrganizer ? (contributorName || 'Host') : (contributorName || 'Guest');
      const effectiveGuestSessionId = isOrganizer ? undefined : (guestSessionId || devStorage.getGuestSession(eventId)?.id);
      const effectiveUserId = isOrganizer ? (userId || devStorage.getHostSession()?.id || 'host-owner') : undefined;

      // Instantly queue upload in IndexedDB and kick off queue processor immediately
      const item = await queueService.enqueuePhoto(
        eventId,
        {
          dataUrl,
          name: `moment_${Date.now()}.jpg`,
          type: 'image/jpeg',
          size: Math.round(dataUrl.length * 0.75),
          width: canvas.width,
          height: canvas.height,
        },
        isOrganizer ? undefined : guestToken,
        undefined,
        {
          contributorRole: effectiveRole,
          contributorName: effectiveName,
          userId: effectiveUserId,
          guestSessionId: effectiveGuestSessionId,
        }
      );

      setRecentCapture(item);
      setFeedbackToast('Moment captured & uploading!');
      setTimeout(() => setFeedbackToast(null), 2500);

      onPhotoQueued?.();
    } catch (err: any) {
      console.error('Capture error:', err);
      setFeedbackToast('Failed to save snapshot');
      setTimeout(() => setFeedbackToast(null), 2500);
    } finally {
      setIsCapturing(false);
    }
  };

  // Gallery fallback upload
  const handleGallerySelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const effectiveRole = isOrganizer ? (contributorRole || 'owner') : 'guest';
    const effectiveName = isOrganizer ? (contributorName || 'Host') : (contributorName || 'Guest');
    const effectiveGuestSessionId = isOrganizer ? undefined : (guestSessionId || devStorage.getGuestSession(eventId)?.id);
    const effectiveUserId = isOrganizer ? (userId || devStorage.getHostSession()?.id || 'host-owner') : undefined;

    for (let i = 0; i < files.length; i++) {
      if (!isOrganizer && activeCount + i >= maxAllowed) {
        setFeedbackToast(`Slot limit reached (${maxAllowed}/${maxAllowed})`);
        break;
      }
      await queueService.enqueuePhoto(
        eventId,
        files[i],
        isOrganizer ? undefined : guestToken,
        undefined,
        {
          contributorRole: effectiveRole,
          contributorName: effectiveName,
          userId: effectiveUserId,
          guestSessionId: effectiveGuestSessionId,
        }
      );
    }

    setFeedbackToast(`${files.length} photo(s) queued for upload`);
    setTimeout(() => {
      setFeedbackToast(null);
      onPhotoQueued?.();
      onClose();
    }, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col justify-between overflow-hidden select-none" style={{ backgroundColor: '#FFFFFF' }}>
      {/* Top Overlay Bar */}
      <div className="relative z-10 flex items-center justify-between p-4 sm:p-5 bg-white/95 backdrop-blur-md border-b border-[#E8E2D8]">
        <button
          onClick={onClose}
          className="p-3 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white border border-[#E8E2D8] shadow-sm active:scale-95 transition-all"
          aria-label="Close Camera"
        >
          <X className="w-6 h-6" />
        </button>

        {/* Limit Counter Pill with Terracotta accent */}
        <div className="flex items-center gap-2 px-4 py-2 bg-white border border-[#E8E2D8] rounded-full text-xs font-medium font-sans-ui shadow-sm">
          {isOrganizer ? (
            <span className="text-[#D96A45] font-bold">Host Camera • Event Album</span>
          ) : (
            <>
              <span className="text-[#D96A45] font-bold">{activeCount}</span>
              <span className="text-[#7A7067]">/ {maxAllowed} moments</span>
            </>
          )}
        </div>

        <button
          onClick={toggleCamera}
          className="p-3 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white border border-[#E8E2D8] shadow-sm active:scale-95 transition-all"
          aria-label="Switch Camera"
        >
          <SwitchCamera className="w-6 h-6" />
        </button>
      </div>

      {/* Viewfinder Center */}
      <div className="relative flex-1 flex items-center justify-center bg-[#F4EFE6] overflow-hidden p-3 sm:p-6">
        <div className="relative w-full h-full max-w-2xl max-h-[75vh] rounded-3xl overflow-hidden border border-[#E8E2D8] bg-white shadow-bento-floating flex items-center justify-center">
          {cameraError ? (
            <div className="p-7 text-center max-w-sm bg-white border border-[#E8E2D8] rounded-3xl mx-4 shadow-bento-card text-[#4A423C]">
              <AlertCircle className="w-10 h-10 text-[#D96A45] mx-auto mb-3" />
              <h4 className="text-base font-bold font-serif text-[#221C19] mb-2">Camera Unavailable</h4>
              <p className="text-xs text-[#4A423C] mb-5 leading-relaxed font-sans-ui">{cameraError}</p>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3.5 px-4 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md shadow-[#D96A45]/25 font-sans-ui"
              >
                <Image className="w-4 h-4" />
                Choose from Gallery
              </button>
            </div>
          ) : (
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                isCapturing ? 'opacity-40 brightness-110' : 'opacity-100'
              }`}
            />
          )}

          {/* Real-time upload status of last captured moment */}
          {recentCapture && (
            <div className="absolute bottom-4 left-4 right-4 max-w-xs mx-auto p-2.5 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E8E2D8] shadow-lg flex items-center gap-3 animate-fadeIn font-sans-ui">
              <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-[#E8E2D8] bg-[#F5EFE6]">
                <img
                  src={recentCapture.dataUrl}
                  alt="Recent capture"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#221C19]">
                  {recentCapture.status === 'uploading' && (
                    <>
                      <Clock className="w-3.5 h-3.5 animate-spin text-[#D96A45]" />
                      <span>Uploading moment...</span>
                    </>
                  )}
                  {recentCapture.status === 'accepted' && (
                    <>
                      <CheckCircle className="w-3.5 h-3.5 text-[#D96A45]" />
                      <span className="text-[#D96A45]">Moment shared</span>
                    </>
                  )}
                  {(recentCapture.status === 'queued' || recentCapture.status === 'local') && (
                    <>
                      <Clock className="w-3.5 h-3.5 text-[#7A7067]" />
                      <span className="text-[#7A7067]">Queued for upload</span>
                    </>
                  )}
                  {recentCapture.status === 'waiting_for_connection' && (
                    <>
                      <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                      <span className="text-amber-700">Waiting for network</span>
                    </>
                  )}
                  {recentCapture.status === 'failed_retryable' && (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                      <span className="text-rose-700">Upload paused</span>
                    </>
                  )}
                  {recentCapture.status === 'failed_terminal' && (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 text-gray-500" />
                      <span className="text-gray-600">Limit reached</span>
                    </>
                  )}
                </div>
                <p className="text-[10px] text-[#7A7067] truncate">
                  {recentCapture.status === 'accepted'
                    ? 'Confirmed in shared album'
                    : recentCapture.status === 'failed_retryable'
                    ? 'Tap retry to resend'
                    : 'Auto-uploading to album'}
                </p>
              </div>

              {recentCapture.status === 'failed_retryable' && (
                <button
                  type="button"
                  onClick={() => queueService.retryItem(recentCapture.id)}
                  className="p-2 text-[#D96A45] hover:bg-[#F5EFE6] rounded-xl transition-colors"
                  title="Retry upload"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* Transient Feedback Toast — Terracotta Accent #D96A45 */}
          {feedbackToast && (
            <div className="absolute top-6 px-5 py-2.5 bg-[#D96A45] text-white font-bold rounded-full text-xs tracking-wide shadow-xl shadow-[#D96A45]/35 flex items-center gap-2 animate-in slide-in-from-top duration-200 font-sans-ui">
              <Sparkles className="w-4 h-4" />
              {feedbackToast}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls Bar */}
      <div className="relative z-10 flex items-center justify-around px-8 py-5 sm:py-6 bg-white/95 backdrop-blur-md border-t border-[#E8E2D8]">
        {/* Gallery button */}
        <button
          onClick={() => fileInputRef.current?.click()}
          className="p-3.5 text-[#4A423C] hover:text-[#D96A45] rounded-full bg-white border border-[#E8E2D8] shadow-sm active:scale-90 transition-all flex flex-col items-center gap-1"
          title="Choose from Photos"
        >
          <Image className="w-6 h-6" />
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleGallerySelected}
        />

        {/* Main Shutter Button — Primary Accent Rich Terracotta #D96A45 */}
        <button
          onClick={handleCapture}
          disabled={cameraError !== null}
          className={`relative p-2 rounded-full border-4 ${
            isLimitReached ? 'border-[#E8E2D8] opacity-60' : 'border-white'
          } active:scale-95 transition-all shadow-xl bg-white`}
          aria-label="Capture Photo"
        >
          <div
            className={`w-16 h-16 rounded-full ${
              isLimitReached
                ? 'bg-[#968C82]'
                : 'bg-[#D96A45] active:bg-[#C55B37]'
            } flex items-center justify-center transition-all shadow-lg shadow-[#D96A45]/30`}
          >
            <Camera className="w-7 h-7 text-white stroke-[2.2]" />
          </div>
        </button>

        {/* Placeholder spacer */}
        <div className="w-12 h-12" />
      </div>
    </div>
  );
};
