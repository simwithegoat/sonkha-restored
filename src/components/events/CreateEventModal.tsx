import React, { useState } from 'react';
import { X, Lock, Globe } from 'lucide-react';
import { api } from '../../services/api';

interface CreateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEventCreated: (eventId: string) => void;
}

export const CreateEventModal: React.FC<CreateEventModalProps> = ({
  isOpen,
  onClose,
  onEventCreated,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [albumDurationDays, setAlbumDurationDays] = useState(90);
  const [openingMode, setOpeningMode] = useState<'manual' | 'open_now'>('manual');
  const [maxPerGuest, setMaxPerGuest] = useState(20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setError(null);
    setLoading(true);

    try {
      const res = await api.createEvent({
        name: name.trim(),
        description: description.trim(),
        eventDate: new Date(eventDate).toISOString(),
        visibility,
        albumDurationDays,
        openingMode,
        maxContributionsPerGuest: maxPerGuest,
        hardCapacity: 5000,
        overflowBuffer: 500,
      });

      onEventCreated(res.event.id);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create event');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2D241E]/25 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-[#FAF7F2] border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-floating text-[#4A423C] max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-[#968C82] hover:text-[#221C19] rounded-full bg-white hover:bg-[#F5EFE6] border border-[#E8E2D8] transition-colors"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-6 font-sans-ui">
          <span className="text-[11px] uppercase tracking-widest font-semibold text-[#D96A45]">
            Host on Sonkha
          </span>
          <h3 className="text-2xl font-bold font-serif text-[#221C19] mt-1">Create Shared Event</h3>
          <p className="text-xs text-[#7A7067] mt-1 leading-relaxed">
            Configure album capacity, duration, and guest contribution permissions.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-2xl font-sans-ui">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 font-sans-ui">
          <div>
            <label className="text-xs font-semibold text-[#221C19] block mb-1">
              Event Name *
            </label>
            <input
              type="text"
              placeholder="e.g. Kondwani & Mutinta's Wedding"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-4 py-3 text-sm text-[#221C19] outline-none transition-colors placeholder:text-[#968C82]"
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-[#221C19] block mb-1">
              Description or Welcome Note
            </label>
            <textarea
              placeholder="Capture the toasts, laughter, and authentic moments from your table!"
              value={description}
              onChange={e => setDescription(e.target.value)}
              rows={2}
              className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-4 py-2.5 text-xs text-[#221C19] outline-none transition-colors leading-relaxed placeholder:text-[#968C82]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                Event Date
              </label>
              <input
                type="date"
                value={eventDate}
                onChange={e => setEventDate(e.target.value)}
                className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-3.5 py-2.5 text-xs text-[#221C19] outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                Album Duration
              </label>
              <select
                value={albumDurationDays}
                onChange={e => setAlbumDurationDays(Number(e.target.value))}
                className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-3.5 py-2.5 text-xs text-[#221C19] outline-none"
              >
                <option value={30}>30 Days</option>
                <option value={90}>90 Days (Default)</option>
                <option value={180}>180 Days</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                Guest Photo Limit
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={maxPerGuest}
                onChange={e => setMaxPerGuest(Number(e.target.value))}
                className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-3.5 py-2.5 text-xs text-[#221C19] outline-none"
              />
              <span className="text-[10px] text-[#7A7067] mt-0.5 block">Max per guest (default: 20)</span>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                Opening Mode
              </label>
              <select
                value={openingMode}
                onChange={e => setOpeningMode(e.target.value as any)}
                className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] rounded-2xl px-3.5 py-2.5 text-xs text-[#221C19] outline-none"
              >
                <option value="manual">Manual Opening (Default)</option>
                <option value="open_now">Open Immediately</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#221C19] block mb-1.5">
              Album Visibility
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setVisibility('public')}
                className={`p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-colors ${
                  visibility === 'public'
                    ? 'border-[#D96A45] bg-[#D96A45]/5 ring-1 ring-[#D96A45]'
                    : 'border-[#E8E2D8] bg-white text-[#4A423C]'
                }`}
              >
                <Globe className="w-4 h-4 text-[#D96A45]" />
                <div>
                  <h4 className="text-xs font-bold font-serif text-[#221C19]">Public Link</h4>
                  <p className="text-[10px] text-[#7A7067]">Join via QR or code</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setVisibility('private')}
                className={`p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-colors ${
                  visibility === 'private'
                    ? 'border-[#D96A45] bg-[#D96A45]/10 ring-1 ring-[#D96A45]'
                    : 'border-[#E8E2D8] bg-white text-[#4A423C]'
                }`}
              >
                <Lock className="w-4 h-4 text-[#D96A45]" />
                <div>
                  <h4 className="text-xs font-bold font-serif text-[#221C19]">Private</h4>
                  <p className="text-[10px] text-[#7A7067]">Invited guests only</p>
                </div>
              </button>
            </div>
          </div>

          <div className="pt-3">
            {/* Primary Action Button — Rich Terracotta #D96A45 */}
            <button
              type="submit"
              disabled={loading || !name.trim()}
              className="w-full py-4 bg-[#D96A45] hover:bg-[#C55B37] text-white font-bold rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md shadow-[#D96A45]/25"
            >
              {loading ? 'Creating...' : 'Create Event Album'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
