import React from 'react';
import {
  QrCode,
  KeyRound,
  Shield,
  User,
  Plus,
  WifiOff,
  LogOut,
  Clock,
  Home,
  UserCircle2,
} from 'lucide-react';
import type { HostUser } from '../../services/devStorage';
import { SonkhaLogo } from './SonkhaLogo';

interface HeaderProps {
  currentView:
    | 'homepage'
    | 'wizard'
    | 'post-create'
    | 'join'
    | 'recent'
    | 'event-landing'
    | 'event-guest'
    | 'event-album'
    | 'event-contributions'
    | 'event-dashboard'
    | 'host-auth'
    | 'host-portal';
  isOrganizerMode: boolean;
  onToggleOrganizerMode: () => void;
  onGoHome: () => void;
  onOpenJoinCode: () => void;
  onOpenQrPlacard?: () => void;
  onCreateEvent: () => void;
  onViewRecent: () => void;
  onOpenHostAuth: () => void;
  hostUser?: HostUser | null;
  onSignOut?: () => void;
  isOnline: boolean;
  hasEvent: boolean;
  eventName?: string;
  activeCount?: number;
  maxAllowed?: number;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  isOrganizerMode,
  onToggleOrganizerMode,
  onGoHome,
  onOpenJoinCode,
  onOpenQrPlacard,
  onCreateEvent,
  onViewRecent,
  onOpenHostAuth,
  hostUser,
  onSignOut,
  isOnline,
  hasEvent,
  eventName,
}) => {
  const isInEvent = hasEvent && currentView.startsWith('event-') && currentView !== 'event-landing';

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E8E2D8] px-4 py-3 select-none">
      <div className="max-w-4xl mx-auto flex items-center justify-between">
        {/* Brand Logo & Name */}
        <div
          onClick={onGoHome}
          className="cursor-pointer group shrink-0"
          title="Sonkha Home"
        >
          <SonkhaLogo
            variant="header"
            eventName={isInEvent ? eventName : undefined}
            isOffline={!isOnline}
          />
        </div>

        {/* Right Navigation Controls */}
        <div className="flex items-center gap-2 font-sans-ui">
          {/* Recent Events shortcut */}
          <button
            onClick={onViewRecent}
            className={`p-2 rounded-2xl border transition-colors shadow-bento-card ${
              currentView === 'recent'
                ? 'bg-[#D96A45] text-white border-[#D96A45]'
                : 'bg-white text-[#4A423C] hover:text-[#221C19] border-[#E8E2D8] hover:border-[#D96A45]/40'
            }`}
            title="My Recent Events"
          >
            <Clock className="w-4 h-4" />
          </button>

          {/* Join with Code */}
          <button
            onClick={onOpenJoinCode}
            className={`p-2 rounded-2xl border transition-colors shadow-bento-card ${
              currentView === 'join'
                ? 'bg-[#D96A45] text-white border-[#D96A45]'
                : 'bg-white text-[#4A423C] hover:text-[#221C19] border-[#E8E2D8] hover:border-[#D96A45]/40'
            }`}
            title="Enter Event PIN / Join"
          >
            <KeyRound className="w-4 h-4" />
          </button>

          {/* QR Code Placard Modal (when an event is loaded) */}
          {isInEvent && onOpenQrPlacard && (
            <button
              onClick={onOpenQrPlacard}
              className="p-2 text-[#4A423C] hover:text-[#221C19] rounded-2xl bg-white border border-[#E8E2D8] hover:border-[#D96A45]/40 shadow-bento-card transition-colors"
              title="Event QR & Sharing"
            >
              <QrCode className="w-4 h-4 text-[#D96A45]" />
            </button>
          )}

          {/* Organizer / Guest View Toggle Switch (when an event is loaded) */}
          {isInEvent && (
            <button
              onClick={onToggleOrganizerMode}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-2xl border transition-all ${
                isOrganizerMode
                  ? 'bg-[#2D4A3E] text-white border-[#2D4A3E] shadow-sm'
                  : 'bg-white text-[#221C19] border-[#E8E2D8] hover:border-[#D96A45]/40 shadow-bento-card'
              }`}
            >
              {isOrganizerMode ? (
                <>
                  <Shield className="w-3.5 h-3.5 text-[#D96A45] stroke-[2.2]" />
                  <span className="hidden sm:inline">Host Mode</span>
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5 text-[#D96A45]" />
                  <span className="hidden sm:inline">Guest View</span>
                </>
              )}
            </button>
          )}

          {/* Host Sign In / Host Portal Button */}
          <button
            onClick={onOpenHostAuth}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-2xl border transition-colors shadow-bento-card ${
              currentView === 'host-auth' || currentView === 'host-portal'
                ? 'bg-[#221C19] text-white border-[#221C19]'
                : 'bg-white text-[#221C19] border-[#E8E2D8] hover:border-[#D96A45]/40 hover:text-[#D96A45]'
            }`}
            title={hostUser ? `Signed in as ${hostUser.email} - Open Host Portal` : 'Host Sign In'}
          >
            <UserCircle2 className="w-4 h-4 text-[#D96A45]" />
            <span className="hidden sm:inline">{hostUser ? 'Host Portal' : 'Host Sign In'}</span>
            <span className="sm:hidden">Host</span>
          </button>

          {/* Create Event Button */}
          <button
            onClick={onCreateEvent}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D96A45] hover:bg-[#C55B37] text-white text-xs font-semibold rounded-2xl transition-colors shadow-sm shadow-[#D96A45]/25 font-sans-ui cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Create Event</span>
            <span className="sm:hidden">Create</span>
          </button>

          {/* If in an event, show Exit to Home button */}
          {isInEvent && (
            <button
              onClick={onGoHome}
              className="p-2 text-[#70675F] hover:text-[#221C19] rounded-2xl bg-white border border-[#E8E2D8] hover:border-[#D96A45]/40 shadow-bento-card transition-colors"
              title="Return to Homepage"
            >
              <Home className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
