import React, { useState, useEffect } from 'react';
import { X, ArrowRight, Clock, Sparkles } from 'lucide-react';
import { api } from '../../services/api';

interface JoinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEventSelected: (eventId: string) => void;
}

interface RecentEvent {
  id: string;
  name: string;
  accessCode: string;
  lastVisited: number;
}

export const JoinModal: React.FC<JoinModalProps> = ({
  isOpen,
  onClose,
  onEventSelected,
}) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recentEvents, setRecentEvents] = useState<RecentEvent[]>([]);

  useEffect(() => {
    if (isOpen) {
      try {
        const stored = localStorage.getItem('sonkha_recent_events');
        if (stored) {
          setRecentEvents(JSON.parse(stored));
        }
      } catch (e) {
        // Ignored
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;

    setError(null);
    setLoading(true);

    try {
      const res = await api.getEventByCode(code.trim());
      // Save to recent events
      const updated: RecentEvent[] = [
        {
          id: res.event.id,
          name: res.event.name,
          accessCode: res.event.accessCode,
          lastVisited: Date.now(),
        },
        ...recentEvents.filter(r => r.id !== res.event.id),
      ].slice(0, 5);

      localStorage.setItem('sonkha_recent_events', JSON.stringify(updated));
      onEventSelected(res.event.id);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Event code not found. Please verify with the event host.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecentClick = (eventId: string) => {
    onEventSelected(eventId);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2D241E]/25 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-sm bg-[#FAF7F2] border border-[#E8E2D8] rounded-3xl p-6 sm:p-7 shadow-bento-floating text-[#4A423C]">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-[#968C82] hover:text-[#221C19] rounded-full bg-white hover:bg-[#F5EFE6] border border-[#E8E2D8] transition-colors"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-6 font-sans-ui">
          <span className="text-[11px] uppercase tracking-widest font-semibold text-[#D96A45]">
            Join Album
          </span>
          <h3 className="text-xl font-bold font-serif mt-1 text-[#221C19]">Enter Event Code</h3>
          <p className="text-xs text-[#7A7067] mt-1 leading-relaxed">
            Type the 8-character code from your invitation or placard
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 font-sans-ui">
          <div>
            <div className="relative">
              <input
                type="text"
                placeholder="e.g. SONKHA-2026"
                value={code}
                onChange={e => {
                  setCode(e.target.value.toUpperCase());
                  setError(null);
                }}
                className="w-full bg-white border border-[#E8E2D8] focus:border-[#D96A45] focus:ring-1 focus:ring-[#D96A45] rounded-2xl px-4 py-3.5 text-base font-mono uppercase tracking-wider text-[#221C19] placeholder:text-[#968C82] outline-none transition-all"
                autoFocus
                maxLength={20}
              />
              {/* Primary Action Button — Terracotta #D96A45 */}
              <button
                type="submit"
                disabled={!code.trim() || loading}
                className="absolute right-2 top-2 bottom-2 px-3.5 bg-[#D96A45] hover:bg-[#C55B37] disabled:opacity-40 disabled:hover:bg-[#D96A45] text-white font-bold rounded-xl flex items-center justify-center transition-all shadow-sm shadow-[#D96A45]/25"
              >
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
              </button>
            </div>
            {error && <p className="text-xs text-rose-500 mt-2 font-medium">{error}</p>}
          </div>
        </form>

        {/* Recent Events Section */}
        {recentEvents.length > 0 && (
          <div className="mt-6 pt-5 border-t border-[#E8E2D8] font-sans-ui">
            <div className="flex items-center gap-1.5 text-xs text-[#4A423C] font-semibold mb-3">
              <Clock className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>Recent Events on this Device</span>
            </div>
            <div className="space-y-2">
              {recentEvents.map(evt => (
                <button
                  key={evt.id}
                  onClick={() => handleRecentClick(evt.id)}
                  className="w-full flex items-center justify-between p-3.5 bg-white hover:bg-[#FAF7F2] rounded-2xl border border-[#E8E2D8] text-left transition-colors group"
                >
                  <div className="truncate pr-2">
                    <p className="text-sm font-bold font-serif text-[#221C19] group-hover:text-[#D96A45] transition-colors truncate">
                      {evt.name}
                    </p>
                    <p className="text-[11px] font-mono text-[#7A7067]">{evt.accessCode}</p>
                  </div>
                  <span className="text-xs text-[#D96A45] font-semibold flex items-center gap-1">
                    Open <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 text-center font-sans-ui">
          <p className="text-[11px] text-[#7A7067] flex items-center justify-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#D96A45]" />
            No registration or native app required
          </p>
        </div>
      </div>
    </div>
  );
};
