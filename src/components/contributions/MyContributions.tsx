import React from 'react';
import {
  RotateCcw,
  Trash2,
  CheckCircle,
  Clock,
  AlertTriangle,
  WifiOff,
  Plus,
} from 'lucide-react';
import { LocalPhotoQueueItem, queueService } from '../../services/dbQueue';

interface MyContributionsProps {
  queueItems: LocalPhotoQueueItem[];
  activeCount: number;
  maxAllowed: number;
  onTakePhotos: () => void;
  onRefresh: () => void;
}

export const MyContributions: React.FC<MyContributionsProps> = ({
  queueItems,
  activeCount,
  maxAllowed,
  onTakePhotos,
  onRefresh,
}) => {
  const isLimitReached = activeCount >= maxAllowed;
  const hasFailedItems = queueItems.some(i => i.status === 'failed_retryable' || i.status === 'waiting_for_connection');

  const handleRetryItem = async (id: string) => {
    await queueService.retryItem(id);
    onRefresh();
  };

  const handleRetryAll = async () => {
    if (queueItems.length > 0) {
      await queueService.retryAll(queueItems[0].eventId);
      onRefresh();
    }
  };

  const handleRemoveItem = async (id: string) => {
    await queueService.removeItem(id);
    onRefresh();
  };

  return (
    <div className="space-y-6 pb-24 text-[#4A423C]">
      {/* Slots Allocation Bento Box */}
      <div className="p-6 rounded-3xl bg-white border border-[#E8E2D8] shadow-bento-card">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold font-serif text-[#221C19]">Your Moment Allocation</h3>
            <p className="text-xs text-[#7A7067] font-sans-ui mt-0.5">
              Active and queued uploads hold your reservation
            </p>
          </div>
          <div className="text-right font-sans-ui">
            <span
              className={`text-xl font-bold font-mono ${
                isLimitReached ? 'text-[#D96A45]' : 'text-[#221C19]'
              }`}
            >
              {activeCount} / {maxAllowed}
            </span>
            <p className="text-[10px] uppercase font-bold text-[#7A7067]">Slots Used</p>
          </div>
        </div>

        {/* Progress Bar with Sunset Terracotta #D96A45 */}
        <div className="w-full bg-[#F5EFE6] h-3 rounded-full overflow-hidden p-0.5 border border-[#E8E2D8]">
          <div
            className="h-full rounded-full transition-all duration-500 bg-[#D96A45]"
            style={{ width: `${Math.min(100, (activeCount / maxAllowed) * 100)}%` }}
          />
        </div>

        {isLimitReached && (
          <div className="mt-4 p-4 rounded-2xl bg-[#D96A45]/10 border border-[#D96A45]/25 text-xs text-[#D96A45] flex items-start gap-2.5 font-sans-ui">
            <AlertTriangle className="w-4 h-4 text-[#D96A45] shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              You have reached your limit of {maxAllowed} moments. Remove an existing moment below to share another.
            </span>
          </div>
        )}
      </div>

      {/* Global Retry Action if network failures */}
      {hasFailedItems && (
        <div className="flex items-center justify-between p-4 bg-white border border-[#E8E2D8] rounded-3xl shadow-bento-card font-sans-ui">
          <div className="flex items-center gap-2 text-xs text-[#4A423C]">
            <AlertTriangle className="w-4 h-4 text-[#D96A45] shrink-0" />
            <span>Some uploads paused due to network. Will retry automatically when online.</span>
          </div>
          <button
            onClick={handleRetryAll}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold rounded-xl text-xs transition-colors shadow-sm shadow-[#D96A45]/20"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry All
          </button>
        </div>
      )}

      {/* Grid of Contributions */}
      {queueItems.length === 0 ? (
        <div className="py-20 text-center border border-[#E8E2D8] rounded-3xl bg-white shadow-bento-card p-6">
          <h4 className="text-base font-bold font-serif text-[#221C19]">You haven't contributed any moments yet</h4>
          <p className="text-xs text-[#7A7067] mt-1.5 mb-6 font-sans-ui max-w-sm mx-auto leading-relaxed">
            Take a candid picture or select from your gallery to share what you experienced.
          </p>
          <button
            onClick={onTakePhotos}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md shadow-[#D96A45]/25 font-sans-ui"
          >
            <Plus className="w-4 h-4" />
            Add First Photo
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {queueItems.map(item => {
            const isAccepted = item.status === 'accepted';
            const isFailed = item.status === 'failed_retryable';
            const isTerminalFailed = item.status === 'failed_terminal';
            const isWaiting =
              item.status === 'waiting_for_connection' ||
              item.status === 'queued' ||
              item.status === 'local';
            const isUploading = item.status === 'uploading';

            return (
              <div
                key={item.id}
                className="relative group bg-white border border-[#E8E2D8] rounded-3xl overflow-hidden flex flex-col shadow-bento-card hover:shadow-md transition-all"
              >
                {/* Photo Preview */}
                <div className="relative aspect-square bg-[#F5EFE6] overflow-hidden">
                  <img
                    src={item.dataUrl}
                    alt={item.fileName}
                    className="w-full h-full object-cover"
                  />

                  {/* Status Badge */}
                  <div className="absolute top-2.5 left-2.5 z-10 font-sans-ui">
                    {isAccepted && (
                      <span className="flex items-center gap-1.5 px-2.5 py-1 bg-[#D96A45] text-white text-[10px] font-semibold rounded-full shadow-md shadow-[#D96A45]/20">
                        <CheckCircle className="w-3 h-3 stroke-[2.5]" />
                        Accepted
                      </span>
                    )}
                    {isUploading && (
                      <span className="flex items-center gap-1 px-2.5 py-1 bg-[#FAF7F2] border border-[#E8E2D8] text-[#221C19] text-[10px] font-semibold rounded-full shadow-md">
                        <Clock className="w-3 h-3 animate-spin text-[#D96A45]" />
                        Uploading
                      </span>
                    )}
                    {isWaiting && (
                      <span className="flex items-center gap-1 px-2.5 py-1 bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold rounded-full shadow-sm">
                        <WifiOff className="w-3 h-3" />
                        Queued
                      </span>
                    )}
                    {isFailed && (
                      <span className="flex items-center gap-1 px-2.5 py-1 bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-semibold rounded-full shadow-sm">
                        <AlertTriangle className="w-3 h-3" />
                        Retryable
                      </span>
                    )}
                    {isTerminalFailed && (
                      <span className="flex items-center gap-1 px-2.5 py-1 bg-gray-100 border border-gray-300 text-gray-700 text-[10px] font-semibold rounded-full shadow-sm">
                        <AlertTriangle className="w-3 h-3" />
                        Rejected
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Controls */}
                <div className="p-3.5 bg-white flex items-center justify-between mt-auto border-t border-[#E8E2D8]/80 font-sans-ui">
                  <span className="text-[11px] text-[#4A423C] font-mono truncate max-w-[90px]">
                    {item.fileName}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {isFailed && (
                      <button
                        onClick={() => handleRetryItem(item.id)}
                        className="p-1.5 text-[#D96A45] hover:bg-[#FAF7F2] rounded-lg transition-colors"
                        title="Retry upload"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      onClick={() => handleRemoveItem(item.id)}
                      className="p-1.5 text-[#968C82] hover:text-rose-600 hover:bg-[#FAF7F2] rounded-lg transition-colors"
                      title="Remove photo & release slot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
