import React from 'react';
import { Camera, Image, Layers, User, LayoutDashboard } from 'lucide-react';

interface BottomNavProps {
  currentTab: 'home' | 'album' | 'contributions' | 'dashboard';
  onChangeTab: (tab: 'home' | 'album' | 'contributions' | 'dashboard') => void;
  onLaunchCamera: () => void;
  isOrganizerMode: boolean;
  contributionsCount: number;
  activeCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onChangeTab,
  onLaunchCamera,
  isOrganizerMode,
  contributionsCount,
  activeCount,
}) => {
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-lg border-t border-[#E8E2D8] px-4 py-2 pb-safe select-none shadow-bento-floating">
      <div className="max-w-md mx-auto flex items-center justify-around font-sans-ui">
        {!isOrganizerMode ? (
          <>
            {/* Guest Home */}
            <button
              onClick={() => onChangeTab('home')}
              className={`flex flex-col items-center gap-1 p-1.5 transition-colors ${
                currentTab === 'home' ? 'text-[#D96A45] font-bold' : 'text-[#7A7067] hover:text-[#D96A45]'
              }`}
            >
              <User className="w-5 h-5" />
              <span className="text-[11px]">Event</span>
            </button>

            {/* Live Album */}
            <button
              onClick={() => onChangeTab('album')}
              className={`flex flex-col items-center gap-1 p-1.5 transition-colors ${
                currentTab === 'album' ? 'text-[#D96A45] font-bold' : 'text-[#7A7067] hover:text-[#D96A45]'
              }`}
            >
              <Layers className="w-5 h-5" />
              <span className="text-[11px]">Album ({contributionsCount})</span>
            </button>

            {/* Central 'take photo' FAB in vibrant warm terracotta #D96A45 */}
            <button
              onClick={onLaunchCamera}
              className="relative -top-4 p-4 rounded-full bg-[#D96A45] hover:bg-[#C55B37] text-white shadow-xl shadow-[#D96A45]/35 active:scale-95 transition-transform"
              aria-label="Launch Sonkha Camera"
            >
              <Camera className="w-6 h-6 stroke-[2.2]" />
            </button>

            {/* My Contributions */}
            <button
              onClick={() => onChangeTab('contributions')}
              className={`flex flex-col items-center gap-1 p-1.5 transition-colors ${
                currentTab === 'contributions' ? 'text-[#D96A45] font-bold' : 'text-[#7A7067] hover:text-[#D96A45]'
              }`}
            >
              <div className="relative">
                <Image className="w-5 h-5" />
                {activeCount > 0 && (
                  <span className="absolute -top-1 -right-2 px-1.5 py-0.2 text-[10px] font-bold bg-[#D96A45] text-white rounded-full min-w-[16px] text-center shadow-sm">
                    {activeCount}
                  </span>
                )}
              </div>
              <span className="text-[11px]">My Photos</span>
            </button>
          </>
        ) : (
          <>
            {/* Organizer Dashboard */}
            <button
              onClick={() => onChangeTab('dashboard')}
              className={`flex flex-col items-center gap-1 p-1.5 transition-colors ${
                currentTab === 'dashboard' ? 'text-[#D96A45] font-bold' : 'text-[#7A7067] hover:text-[#D96A45]'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span className="text-[11px]">Controls</span>
            </button>

            {/* Central 'take photo' FAB in vibrant warm terracotta #D96A45 */}
            <button
              onClick={onLaunchCamera}
              className="relative -top-4 p-4 rounded-full bg-[#D96A45] hover:bg-[#C55B37] text-white shadow-xl shadow-[#D96A45]/35 active:scale-95 transition-transform"
              aria-label="Launch Sonkha Camera"
            >
              <Camera className="w-6 h-6 stroke-[2.2]" />
            </button>

            {/* Live Album */}
            <button
              onClick={() => onChangeTab('album')}
              className={`flex flex-col items-center gap-1 p-1.5 transition-colors ${
                currentTab === 'album' ? 'text-[#D96A45] font-bold' : 'text-[#7A7067] hover:text-[#D96A45]'
              }`}
            >
              <Layers className="w-5 h-5" />
              <span className="text-[11px]">Album ({contributionsCount})</span>
            </button>
          </>
        )}
      </div>
    </nav>
  );
};
