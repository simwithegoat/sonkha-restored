import React, { useState } from 'react';
import {
  Calendar,
  Sparkles,
  Plus,
  ArrowRight,
  LogOut,
  Shield,
  KeyRound,
  QrCode,
  Image as ImageIcon,
  Sliders,
  Users,
  CheckCircle2,
  Clock,
  ExternalLink,
  ChevronRight,
  Copy,
  Check,
  Eye,
  AlertCircle,
  FolderOpen,
} from 'lucide-react';
import { devStorage, HostUser, SonkhaDevEvent, HostManagerPermission } from '../../services/devStorage';

interface HostPortalDashboardProps {
  hostUser: HostUser;
  onSelectEvent: (event: SonkhaDevEvent, isHost: boolean) => void;
  onCreateEvent: () => void;
  onSignOut: () => void;
  onGoHome: () => void;
  onOpenQrPlacard: (event: SonkhaDevEvent) => void;
}

export const HostPortalDashboard: React.FC<HostPortalDashboardProps> = ({
  hostUser,
  onSelectEvent,
  onCreateEvent,
  onSignOut,
  onGoHome,
  onOpenQrPlacard,
}) => {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Retrieve events owned by this host
  const ownedEvents = devStorage.getEventsForHost(hostUser.email);
  // Retrieve events managed by this host/manager
  const managedEvents = devStorage.getManagedEventsForHost(hostUser.email);

  const handleCopyCode = (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const isManagerRole = hostUser.role === 'manager';

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6 sm:space-y-8 animate-fadeIn pb-12">
      {/* Top Host Profile Banner */}
      <div className="bg-white rounded-3xl border border-[#E8E2D8] p-5 sm:p-7 shadow-bento-card">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#D96A45]/10 text-[#D96A45] flex items-center justify-center font-bold text-lg font-serif">
              {hostUser.email.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-xl sm:text-2xl font-bold text-[#221C19]">
                  Host Portal
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#D96A45]/15 text-[#D96A45] flex items-center gap-1">
                  <Shield className="w-3 h-3" />
                  {isManagerRole ? 'Manager' : 'Event Host'}
                </span>
              </div>
              <p className="text-xs text-[#70675F] mt-0.5">
                Signed in as <strong className="text-[#221C19] font-mono">{hostUser.email}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={onCreateEvent}
              className="flex-1 sm:flex-initial px-4 py-2.5 bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm shadow-[#D96A45]/20 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Event</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="px-3.5 py-2.5 bg-[#FAF7F2] hover:bg-[#F2ECE4] border border-[#E8E2D8] text-[#70675F] hover:text-[#221C19] text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Prototype architecture banner */}
        <div className="mt-4 pt-4 border-t border-[#E8E2D8] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#70675F]">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Authenticated host session active without requiring event PINs.</span>
          </div>
          <button
            type="button"
            onClick={onGoHome}
            className="text-[#D96A45] font-semibold hover:underline flex items-center gap-1"
          >
            <span>Public Homepage</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Owned Events Section */}
      {!isManagerRole && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-[#D96A45]" />
              <h2 className="font-serif text-lg sm:text-xl font-bold text-[#221C19]">
                Your Events ({ownedEvents.length})
              </h2>
            </div>
            <span className="text-xs text-[#70675F]">
              Click any event to open dashboard controls
            </span>
          </div>

          {ownedEvents.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#E8E2D8] p-8 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FAF7F2] text-[#A89F95] flex items-center justify-center">
                <Calendar className="w-6 h-6 text-[#D96A45]" />
              </div>
              <div className="space-y-1">
                <h3 className="font-serif font-bold text-lg text-[#221C19]">
                  No events created yet
                </h3>
                <p className="text-xs text-[#70675F] max-w-sm mx-auto">
                  Get started by creating your first celebration album. Guests will be able to join via QR code or event PIN.
                </p>
              </div>
              <button
                type="button"
                onClick={onCreateEvent}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Create Your First Event</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {ownedEvents.map(event => {
                const photos = devStorage.getContributions(event.id);
                return (
                  <div
                    key={event.id}
                    className="bg-white rounded-3xl border border-[#E8E2D8] hover:border-[#D96A45]/50 p-5 space-y-4 shadow-bento-card transition-all flex flex-col justify-between group"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#FAF7F2] text-[#70675F] border border-[#E8E2D8]">
                            {event.eventType}
                          </span>
                          <h3 className="font-serif font-bold text-lg text-[#221C19] group-hover:text-[#D96A45] transition-colors leading-snug">
                            {event.name}
                          </h3>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                            event.status === 'live'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {event.status === 'live' ? 'Live' : 'Draft / Scheduled'}
                        </span>
                      </div>

                      {/* Event Details Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs text-[#70675F] pt-1">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#A89F95]" />
                          <span>{new Date(event.eventDate).toLocaleDateString()}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-[#A89F95]" />
                          <span>{photos.length} Photos</span>
                        </div>
                      </div>

                      {/* Guest PIN Box */}
                      <div className="flex items-center justify-between p-2.5 bg-[#FAF7F2] rounded-xl border border-[#E8E2D8] text-xs">
                        <div className="flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-[#D96A45]" />
                          <span className="text-[11px] text-[#70675F]">Guest PIN:</span>
                          <span className="font-mono font-bold text-[#221C19]">{event.accessCode}</span>
                        </div>
                        <button
                          type="button"
                          onClick={e => handleCopyCode(event.accessCode, e)}
                          className="px-2 py-1 rounded-md bg-white border border-[#E8E2D8] text-[10px] font-semibold text-[#70675F] hover:text-[#221C19] flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          {copiedCode === event.accessCode ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span className="text-emerald-600">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="pt-2 border-t border-[#E8E2D8] flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEvent(event, true)}
                        className="flex-1 py-2 px-3 bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Manage Event</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenQrPlacard(event)}
                        className="p-2 bg-[#FAF7F2] hover:bg-[#F2ECE4] border border-[#E8E2D8] text-[#221C19] rounded-xl transition-colors cursor-pointer"
                        title="View Table QR Code"
                      >
                        <QrCode className="w-4 h-4 text-[#D96A45]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Managed Events Section (For Managers or Co-Hosts) */}
      {(isManagerRole || managedEvents.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#2D4A3E]" />
              <h2 className="font-serif text-lg sm:text-xl font-bold text-[#221C19]">
                Managed Events ({managedEvents.length})
              </h2>
            </div>
            <span className="text-xs text-[#70675F]">
              Scoped Manager Permissions
            </span>
          </div>

          {managedEvents.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#E8E2D8] p-6 text-center text-xs text-[#70675F]">
              No events currently assigned to your manager account ({hostUser.email}).
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {managedEvents.map(({ event, permissions }) => {
                const photos = devStorage.getContributions(event.id);
                return (
                  <div
                    key={event.id}
                    className="bg-white rounded-3xl border border-[#E8E2D8] hover:border-[#2D4A3E]/50 p-5 space-y-4 shadow-bento-card transition-all flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#2D4A3E]/10 text-[#2D4A3E]">
                            Manager Access
                          </span>
                          <h3 className="font-serif font-bold text-lg text-[#221C19] mt-1">
                            {event.name}
                          </h3>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                            event.status === 'live'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {event.status === 'live' ? 'Live' : 'Draft'}
                        </span>
                      </div>

                      {/* Granted Permissions List */}
                      <div className="p-3 bg-[#FAF7F2] rounded-xl border border-[#E8E2D8] space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#70675F]">
                          Your Granted Permissions
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {permissions.canViewDashboard && (
                            <span className="px-2 py-0.5 bg-white border border-[#E8E2D8] rounded text-[10px] text-[#221C19] font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" /> Dashboard
                            </span>
                          )}
                          {permissions.canDownloadPhotos && (
                            <span className="px-2 py-0.5 bg-white border border-[#E8E2D8] rounded text-[10px] text-[#221C19] font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" /> Downloads
                            </span>
                          )}
                          {permissions.canAddPhotos && (
                            <span className="px-2 py-0.5 bg-white border border-[#E8E2D8] rounded text-[10px] text-[#221C19] font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" /> Uploads
                            </span>
                          )}
                          {permissions.canManageEventStatus && (
                            <span className="px-2 py-0.5 bg-white border border-[#E8E2D8] rounded text-[10px] text-[#221C19] font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" /> Status Control
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#E8E2D8] flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEvent(event, true)}
                        className="flex-1 py-2 px-3 bg-[#2D4A3E] hover:bg-[#233B31] text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Open as Manager</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenQrPlacard(event)}
                        className="p-2 bg-[#FAF7F2] hover:bg-[#F2ECE4] border border-[#E8E2D8] text-[#221C19] rounded-xl transition-colors cursor-pointer"
                        title="View Table QR Code"
                      >
                        <QrCode className="w-4 h-4 text-[#2D4A3E]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
