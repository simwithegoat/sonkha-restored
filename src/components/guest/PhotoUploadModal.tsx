import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  Sparkles,
  Layers,
  ArrowRight,
  Info,
} from 'lucide-react';
import { optimizeImageFile, OptimizedImageResult } from '../../services/imageUtils';
import { devStorage } from '../../services/devStorage';
import { queueService } from '../../services/dbQueue';
import { api, ContributionItem } from '../../services/api';

interface SelectedPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  caption: string;
  optimized?: OptimizedImageResult;
}

interface PhotoUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventId: string;
  eventName: string;
  maxAllowed: number;
  activeCount: number;
  isOrganizer?: boolean;
  contributorRole?: 'guest' | 'manager' | 'owner';
  userId?: string;
  guestSessionId?: string;
  guestToken?: string;
  guestDisplayName?: string;
  initialFiles?: File[];
  onUploadSuccess: (newItems: ContributionItem[]) => void;
  onViewLiveAlbum: () => void;
}

export const PhotoUploadModal: React.FC<PhotoUploadModalProps> = ({
  isOpen,
  onClose,
  eventId,
  eventName,
  maxAllowed,
  activeCount,
  isOrganizer = false,
  contributorRole,
  userId,
  guestSessionId,
  guestToken,
  guestDisplayName,
  initialFiles,
  onUploadSuccess,
  onViewLiveAlbum,
}) => {
  const [photos, setPhotos] = useState<SelectedPhotoItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; stage: string }>({
    current: 0,
    total: 0,
    stage: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [uploadComplete, setUploadComplete] = useState(false);
  const [uploadedItems, setUploadedItems] = useState<ContributionItem[]>([]);
  const [uploadResults, setUploadResults] = useState<{ total: number; accepted: number; failed: number }>({
    total: 0,
    accepted: 0,
    failed: 0,
  });
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Available slots for the guest (hosts and managers contribute without personal quota constraint)
  const remainingSlots = isOrganizer ? 50 : Math.max(0, maxAllowed - activeCount);

  // Populate initial files if passed
  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      addFiles(initialFiles);
    }
  }, [initialFiles]);

  // Reset state when closed
  useEffect(() => {
    if (!isOpen) {
      setPhotos([]);
      setError(null);
      setIsUploading(false);
      setUploadComplete(false);
      setUploadedItems([]);
    }
  }, [isOpen]);

  const addFiles = (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter(f => f.type.startsWith('image/'));
    if (fileArray.length === 0) {
      setError('Please select valid image files (JPG, PNG, WebP).');
      return;
    }

    setError(null);

    const availableToTake = remainingSlots - photos.length;
    if (availableToTake <= 0) {
      setError(
        isOrganizer
          ? 'You can select up to 50 photos at a time.'
          : `You have reached your event limit of ${maxAllowed} photos. Remove existing photos to upload more.`
      );
      return;
    }

    const filesToAdd = fileArray.slice(0, availableToTake);
    if (fileArray.length > availableToTake) {
      setError(`Only adding ${availableToTake} photo(s) to stay within upload batch limit.`);
    }

    const newItems: SelectedPhotoItem[] = filesToAdd.map(file => ({
      id: `sel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      caption: '',
    }));

    setPhotos(prev => [...prev, ...newItems]);
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos(prev => {
      const target = prev.find(p => p.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter(p => p.id !== id);
    });
  };

  const handleUpdateCaption = (id: string, caption: string) => {
    setPhotos(prev =>
      prev.map(p => (p.id === id ? { ...p, caption } : p))
    );
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(e.target.files);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  };

  const handleStartUpload = async () => {
    if (photos.length === 0) return;

    setIsUploading(true);
    setError(null);
    setUploadProgress({ current: 0, total: photos.length, stage: 'Preparing photos...' });

    try {
      // 1. Optimize all selected files
      const batchEntries: Array<{
        fileOrData: { dataUrl: string; name: string; type: string; size: number; width?: number; height?: number };
        caption: string;
      }> = [];

      for (let i = 0; i < photos.length; i++) {
        const item = photos[i];
        setUploadProgress({
          current: i + 1,
          total: photos.length,
          stage: `Optimizing photo ${i + 1} of ${photos.length}...`,
        });

        const optimized = await optimizeImageFile(item.file);
        const cleanCaption = item.caption.trim() || item.file.name.replace(/\.[^/.]+$/, '');
        batchEntries.push({
          fileOrData: {
            dataUrl: optimized.dataUrl,
            name: optimized.fileName,
            type: 'image/jpeg',
            size: optimized.byteSize,
            width: optimized.width,
            height: optimized.height,
          },
          caption: cleanCaption,
        });
      }

      // 2. Submit batch through the single authoritative queue pipeline
      const effectiveRole = isOrganizer ? (contributorRole || 'owner') : 'guest';
      const effectiveName = isOrganizer ? (guestDisplayName || 'Host') : (guestDisplayName || 'Anonymous Guest');
      const effectiveGuestSessionId = isOrganizer ? undefined : (guestSessionId || devStorage.getGuestSession(eventId)?.id);
      const effectiveUserId = isOrganizer ? (userId || devStorage.getHostSession()?.id || 'host-owner') : undefined;

      const { results, acceptedCount, failedCount } = await queueService.submitBatch(
        eventId,
        batchEntries,
        {
          guestToken: isOrganizer ? undefined : (guestToken || undefined),
          guestSessionId: effectiveGuestSessionId,
          contributorName: effectiveName,
          contributorRole: effectiveRole,
          userId: effectiveUserId,
          onProgress: p => setUploadProgress(p),
        }
      );

      const acceptedList: ContributionItem[] = results
        .filter(r => r.status === 'accepted')
        .map(r => ({
          id: r.acceptedContributionId || r.id,
          eventId,
          guestSessionId: effectiveGuestSessionId,
          contributorName: effectiveName,
          contributorRole: effectiveRole,
          userId: effectiveUserId,
          caption: r.caption,
          createdAt: new Date(r.createdAt).toISOString(),
          acceptedAt: r.acceptedAt || new Date().toISOString(),
          width: r.width,
          height: r.height,
          mediaUrl: r.dataUrl,
          thumbnailUrl: r.dataUrl,
          isOwn: true,
        }));

      setUploadedItems(acceptedList);
      setUploadResults({
        total: photos.length,
        accepted: acceptedCount,
        failed: failedCount,
      });
      setUploadComplete(true);
      onUploadSuccess(acceptedList);
    } catch (err: any) {
      console.error('Upload failure:', err);
      setError(err?.message || 'Failed to complete photo upload. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#221C19]/80 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-[#E8E2D8] overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E8E2D8] bg-[#FAF7F2]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45]">
              <ImageIcon className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="font-serif font-bold text-base text-[#221C19]">
                {uploadComplete ? 'Upload Outcome' : 'Choose & Upload Photos'}
              </h3>
              <p className="text-[11px] text-[#70675F] truncate max-w-[220px]">
                {eventName}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            disabled={isUploading}
            className="p-2 text-[#70675F] hover:text-[#221C19] rounded-xl hover:bg-black/5 transition-colors disabled:opacity-40 cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* HONEST OUTCOME SCREEN */}
          {uploadComplete ? (
            <div className="text-center py-6 space-y-5 animate-fadeIn">
              {uploadResults.failed === 0 ? (
                <div className="w-16 h-16 rounded-full bg-emerald-100 border-2 border-emerald-300 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-8 h-8 stroke-[2.2]" />
                </div>
              ) : uploadResults.accepted > 0 ? (
                <div className="w-16 h-16 rounded-full bg-amber-100 border-2 border-amber-300 text-amber-600 flex items-center justify-center mx-auto shadow-sm">
                  <AlertCircle className="w-8 h-8 stroke-[2.2]" />
                </div>
              ) : (
                <div className="w-16 h-16 rounded-full bg-rose-100 border-2 border-rose-300 text-rose-600 flex items-center justify-center mx-auto shadow-sm">
                  <AlertCircle className="w-8 h-8 stroke-[2.2]" />
                </div>
              )}

              <div className="space-y-1">
                <h4 className="font-serif font-bold text-xl text-[#221C19]">
                  {uploadResults.failed === 0
                    ? `${uploadResults.accepted} ${uploadResults.accepted === 1 ? 'Moment' : 'Moments'} Added!`
                    : uploadResults.accepted > 0
                    ? `${uploadResults.accepted} of ${uploadResults.total} Moments Shared`
                    : 'Uploads Paused'}
                </h4>
                <p className="text-xs text-[#70675F] max-w-sm mx-auto leading-relaxed">
                  {uploadResults.failed === 0
                    ? 'Your photos have been durably added directly to the live event album for everyone at the celebration to enjoy.'
                    : uploadResults.accepted > 0
                    ? `${uploadResults.accepted} photos were confirmed accepted. ${uploadResults.failed} remain safely stored on your device and will retry automatically when connection stabilizes.`
                    : 'Photos could not be accepted by the server at this time. They remain preserved in your device queue.'}
                </p>
              </div>

              {/* Uploaded Thumbnails Preview */}
              {uploadedItems.length > 0 && (
                <div className="flex items-center justify-center gap-2 overflow-x-auto py-2 px-1">
                  {uploadedItems.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      className="w-16 h-16 rounded-xl overflow-hidden border border-[#E8E2D8] bg-[#FAF7F2] shrink-0 shadow-sm"
                    >
                      <img
                        src={item.mediaUrl}
                        alt={item.caption || 'Uploaded photo'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Actions */}
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-3.5 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Done</span>
                </button>

                {uploadResults.accepted > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewLiveAlbum();
                    }}
                    className="w-full py-3 px-4 rounded-2xl bg-[#FAF7F2] hover:bg-[#F2ECE3] border border-[#E8E2D8] text-[#221C19] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-[#D96A45]" />
                    <span>View in Live Album</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setUploadComplete(false);
                    setPhotos([]);
                    setUploadedItems([]);
                    fileInputRef.current?.click();
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl bg-transparent hover:bg-black/5 text-[#70675F] text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#D96A45]" />
                  <span>Upload More Photos</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Quota & Info Pill */}
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] text-xs">
                <div className="flex items-center gap-2 text-[#70675F]">
                  <Sparkles className="w-4 h-4 text-[#D96A45]" />
                  <span>{isOrganizer ? 'Host Event Album Upload' : 'Your Moment Quota'}</span>
                </div>
                <div className="font-semibold text-[#221C19]">
                  {isOrganizer ? (
                    <span>
                      {photos.length} {photos.length === 1 ? 'photo' : 'photos'} ready
                    </span>
                  ) : (
                    <>
                      {activeCount + photos.length} / {maxAllowed} moments
                      {photos.length > 0 && (
                        <span className="text-[#D96A45] ml-1">
                          (+{photos.length} selected)
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Error Alert */}
              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs flex items-start gap-2.5 animate-fadeIn">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              {/* Photos Selected Preview Grid */}
              {photos.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#70675F]">
                      Selected Photos ({photos.length})
                    </span>
                    {photos.length < remainingSlots && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs text-[#D96A45] font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add more</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 max-h-64 overflow-y-auto p-1">
                    {photos.map((item, index) => (
                      <div
                        key={item.id}
                        className="relative rounded-2xl border border-[#E8E2D8] bg-[#FAF7F2] p-2 space-y-1.5 shadow-sm group"
                      >
                        <div className="relative h-28 rounded-xl overflow-hidden bg-black/10">
                          <img
                            src={item.previewUrl}
                            alt={`Preview ${index + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(item.id)}
                            disabled={isUploading}
                            className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 hover:bg-rose-600 text-white transition-colors cursor-pointer"
                            title="Remove photo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <span className="absolute bottom-1 left-1.5 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/60 text-white">
                            {(item.file.size / 1024 / 1024).toFixed(1)}MB
                          </span>
                        </div>

                        {/* Optional Caption Field */}
                        <input
                          type="text"
                          value={item.caption}
                          onChange={e => handleUpdateCaption(item.id, e.target.value)}
                          placeholder="Add caption (optional)..."
                          maxLength={60}
                          disabled={isUploading}
                          className="w-full text-[11px] px-2 py-1 bg-white border border-[#E8E2D8] rounded-lg text-[#221C19] placeholder:text-[#A89F95] focus:outline-none focus:border-[#D96A45]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                /* Empty Dropzone / Selector Area */
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-3xl p-8 text-center cursor-pointer transition-all ${
                    isDragging
                      ? 'border-[#D96A45] bg-[#D96A45]/5 scale-[0.99]'
                      : 'border-[#E8E2D8] hover:border-[#D96A45] hover:bg-[#FAF7F2]'
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#D96A45]/10 border border-[#D96A45]/20 text-[#D96A45] flex items-center justify-center mx-auto mb-3">
                    <Upload className="w-7 h-7 stroke-[2]" />
                  </div>
                  <h4 className="font-serif font-bold text-base text-[#221C19]">
                    Select Photos from Your Device
                  </h4>
                  <p className="text-xs text-[#70675F] mt-1 max-w-xs mx-auto leading-relaxed">
                    Tap to open your phone's photo library or drag and drop images directly here.
                  </p>
                  <div className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#221C19] hover:bg-[#3D332D] text-white text-xs font-semibold shadow-sm transition-colors">
                    <ImageIcon className="w-3.5 h-3.5 text-[#E88665]" />
                    <span>Browse Gallery</span>
                  </div>
                  <p className="text-[10px] text-[#A89F95] mt-3">
                    Supports JPEG, PNG, WebP • Auto-optimized before upload
                  </p>
                </div>
              )}

              {/* Progress Indicator */}
              {isUploading && (
                <div className="space-y-2 p-4 rounded-2xl bg-amber-50 border border-amber-200/80">
                  <div className="flex items-center justify-between text-xs text-amber-950 font-semibold">
                    <span>{uploadProgress.stage}</span>
                    <span>
                      {uploadProgress.current} / {uploadProgress.total}
                    </span>
                  </div>
                  <div className="w-full bg-amber-200/60 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-[#D96A45] h-full transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (uploadProgress.current / Math.max(1, uploadProgress.total)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileInputChange}
          />
        </div>

        {/* Modal Bottom Action Footer */}
        {!uploadComplete && (
          <div className="p-4 border-t border-[#E8E2D8] bg-[#FAF7F2] flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isUploading}
              className="flex-1 py-3 px-4 rounded-2xl bg-white hover:bg-[#F2ECE3] border border-[#E8E2D8] text-xs font-semibold text-[#4A423C] transition-colors cursor-pointer"
            >
              Cancel
            </button>

            {photos.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 py-3 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>Choose Photos</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartUpload}
                disabled={isUploading || photos.length === 0}
                className="flex-2 py-3 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {isUploading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Uploading {photos.length} Photo(s)...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Upload {photos.length} {photos.length === 1 ? 'Photo' : 'Photos'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
