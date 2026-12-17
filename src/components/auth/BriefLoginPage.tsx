import React, { useState, useEffect, useRef } from 'react';
import {
  KeyRound,
  QrCode,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  User,
  Shield,
  Camera,
  CheckCircle2,
  Clock,
  ChevronRight,
  AlertCircle,
  HelpCircle,
  Upload,
  Image as ImageIcon,
  RotateCcw,
  Heart,
  Cake,
  GraduationCap,
  Briefcase,
  Users,
  Music,
  Trophy,
  Compass,
  Star,
  Calendar,
  Layers,
  Plus,
} from 'lucide-react';
import { api, EventDetails } from '../../services/api';
import { SonkhaLogo } from '../common/SonkhaLogo';

interface BriefLoginPageProps {
  onJoinSuccess: (event: EventDetails, guestName?: string, isHost?: boolean) => void;
  onOpenQrPlacard?: () => void;
  initialError?: string | null;
}

interface RecentEvent {
  id: string;
  name: string;
  accessCode: string;
  lastVisited: number;
}

export type EventTypeKey =
  | 'wedding'
  | 'kitchen_party'
  | 'birthday'
  | 'anniversary'
  | 'graduation'
  | 'school_event'
  | 'corporate_event'
  | 'workshop'
  | 'church_event'
  | 'concert_festivals'
  | 'parties'
  | 'sports_tours'
  | 'youth_summit'
  | 'other';

interface EventTypeConfig {
  key: EventTypeKey;
  label: string;
  icon: React.ElementType;
  defaultTitle: string;
  defaultCover: string;
  defaultPrefix: string;
  description: string;
}

export const EVENT_TYPES: EventTypeConfig[] = [
  {
    key: 'wedding',
    label: 'Wedding',
    icon: Heart,
    defaultTitle: "Mwamba & Thandiwe's Wedding Celebration",
    defaultCover: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'WED',
    description: 'Cherish every moment of your holy matrimony with guests.',
  },
  {
    key: 'kitchen_party',
    label: 'Kitchen party',
    icon: Sparkles,
    defaultTitle: "Chileshe's Kitchen Party & Bridal Celebration",
    defaultCover: 'https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'KP',
    description: 'Traditional songs, dancing, advice and vibrant gift presentations.',
  },
  {
    key: 'birthday',
    label: 'Birthday',
    icon: Cake,
    defaultTitle: "Kondwani's Milestone Birthday Bash",
    defaultCover: 'https://images.unsplash.com/photo-1513151233558-d860c5398176?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'BDAY',
    description: 'Toast another fantastic year with family and friends.',
  },
  {
    key: 'anniversary',
    label: 'Anniversary',
    icon: Heart,
    defaultTitle: 'Golden Wedding Anniversary Gala',
    defaultCover: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'ANNIV',
    description: 'Commemorate years of love, dedication, and shared adventures.',
  },
  {
    key: 'graduation',
    label: 'Graduation',
    icon: GraduationCap,
    defaultTitle: 'Class of 2026 Honours Graduation Feast',
    defaultCover: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'GRAD',
    description: 'Celebrate degrees, accomplishments, and bright beginnings.',
  },
  {
    key: 'school_event',
    label: 'School Event',
    icon: Layers,
    defaultTitle: 'Annual Inter-School Sports & Cultural Gala',
    defaultCover: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'SCH',
    description: 'Sports tournaments, drama festivals, and campus milestones.',
  },
  {
    key: 'corporate_event',
    label: 'Corporate event',
    icon: Briefcase,
    defaultTitle: 'Annual Leadership Summit & Executive Gala',
    defaultCover: 'https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'CORP',
    description: 'Town halls, awards banquets, retreats, and company milestones.',
  },
  {
    key: 'workshop',
    label: 'Workshop',
    icon: Users,
    defaultTitle: 'Collaborative Creative Workshop & Masterclass',
    defaultCover: 'https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'WKSHP',
    description: 'Interactive breakout sessions, training, and collective learning.',
  },
  {
    key: 'church_event',
    label: 'Church event',
    icon: Sparkles,
    defaultTitle: 'Grace & Praise Community Fellowship',
    defaultCover: 'https://images.unsplash.com/photo-1438232992991-995b7058bbb3?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'CHURCH',
    description: 'Revivals, choir conferences, youth rallies, and ministry feasts.',
  },
  {
    key: 'concert_festivals',
    label: 'Concert and festivals',
    icon: Music,
    defaultTitle: 'Sunset Grooves Music & Arts Festival',
    defaultCover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'FEST',
    description: 'Live stage, soulful performances, crowd cheers, and indie culture.',
  },
  {
    key: 'parties',
    label: 'Parties',
    icon: Sparkles,
    defaultTitle: 'Lakeside Rooftop Sunset Soiree',
    defaultCover: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'PARTY',
    description: 'Cocktails, rooftop beats, themed dress codes, and pure revelry.',
  },
  {
    key: 'sports_tours',
    label: 'Sports tours',
    icon: Trophy,
    defaultTitle: 'National Championship Tournament & Tour',
    defaultCover: 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'SPORT',
    description: 'Away matches, derby thrill, medals, and team celebrations.',
  },
  {
    key: 'youth_summit',
    label: 'Youth Summit',
    icon: Compass,
    defaultTitle: 'National Youth Leadership & Innovation Summit',
    defaultCover: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'YOUTH',
    description: 'Empowering young visionaries, tech founders, and leaders.',
  },
  {
    key: 'other',
    label: 'Other',
    icon: Star,
    defaultTitle: 'Special Celebration & Shared Moments',
    defaultCover: 'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=1200&q=80',
    defaultPrefix: 'SONKHA',
    description: 'Tailor your unique gathering, reunion, or special occasion.',
  },
];

export const BriefLoginPage: React.FC<BriefLoginPageProps> = ({
  onJoinSuccess,
  initialError,
}) => {
  // Navigation Role: unselected | guest | host
  const [selectedRole, setSelectedRole] = useState<'unselected' | 'guest' | 'host'>('unselected');

  // Guest State
  const [pinCode, setPinCode] = useState('');
  const [guestName, setGuestName] = useState('');
  const [showQrInfo, setShowQrInfo] = useState(false);

  // Host Mode: 'create' | 'manage'
  const [hostMode, setHostMode] = useState<'create' | 'manage'>('create');
  const [selectedEventType, setSelectedEventType] = useState<EventTypeKey>('wedding');
  const [albumTitle, setAlbumTitle] = useState(EVENT_TYPES[0].defaultTitle);
  const [coverImageUrl, setCoverImageUrl] = useState(EVENT_TYPES[0].defaultCover);
  const [isCustomCover, setIsCustomCover] = useState(false);
  const [hostName, setHostName] = useState('Event Host');
  const [customAccessCode, setCustomAccessCode] = useState('WED-2026');
  const [maxPhotosPerGuest, setMaxPhotosPerGuest] = useState(20);
  const [manageCode, setManageCode] = useState('');

  // General state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError || null);
  const [recentEvents, setRecentEvents] = useState<RecentEvent[]>([]);
  const [featuredEvents, setFeaturedEvents] = useState<EventDetails[]>([]);
  const [loadingFeatured, setLoadingFeatured] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load recent events & featured public events
  useEffect(() => {
    try {
      const stored = localStorage.getItem('sonkha_recent_events');
      if (stored) {
        setRecentEvents(JSON.parse(stored));
      }
    } catch {
      // Ignored
    }

    api
      .getEvents()
      .then(res => {
        if (res.events && res.events.length > 0) {
          setFeaturedEvents(res.events);
        }
      })
      .catch(err => {
        console.warn('Could not load featured events:', err);
      })
      .finally(() => {
        setLoadingFeatured(false);
      });
  }, []);

  // Update default title and cover when event type changes (unless user has uploaded custom cover)
  const handleSelectEventType = (typeKey: EventTypeKey) => {
    setSelectedEventType(typeKey);
    const config = EVENT_TYPES.find(t => t.key === typeKey) || EVENT_TYPES[0];

    // Always update title to matching default
    setAlbumTitle(config.defaultTitle);

    // If host hasn't uploaded a personal file, update cover image to default
    if (!isCustomCover) {
      setCoverImageUrl(config.defaultCover);
    }

    // Suggest a clean access code
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    setCustomAccessCode(`${config.defaultPrefix}-${randomSuffix}`);
  };

  // Handle Host Uploading Custom Cover File
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPEG, PNG, WebP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCoverImageUrl(reader.result);
        setIsCustomCover(true);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  // Reset to default cover for the current event type
  const handleResetDefaultCover = () => {
    const config = EVENT_TYPES.find(t => t.key === selectedEventType) || EVENT_TYPES[0];
    setCoverImageUrl(config.defaultCover);
    setIsCustomCover(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Reset to default title for current event type
  const handleResetDefaultTitle = () => {
    const config = EVENT_TYPES.find(t => t.key === selectedEventType) || EVENT_TYPES[0];
    setAlbumTitle(config.defaultTitle);
  };

  // Save successful join to recents
  const saveToRecent = (event: EventDetails) => {
    try {
      const updated: RecentEvent[] = [
        {
          id: event.id,
          name: event.name,
          accessCode: event.accessCode,
          lastVisited: Date.now(),
        },
        ...recentEvents.filter(r => r.id !== event.id),
      ].slice(0, 4);

      localStorage.setItem('sonkha_recent_events', JSON.stringify(updated));
      setRecentEvents(updated);
    } catch {
      // Ignored
    }
  };

  // Guest PIN Submit
  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinCode.trim()) return;

    setError(null);
    setLoading(true);

    try {
      const res = await api.getEventByCode(pinCode.trim());
      saveToRecent(res.event);
      onJoinSuccess(res.event, guestName.trim() || undefined, false);
    } catch (err: any) {
      setError(err.message || 'Event PIN not found. Please verify with your event organizer.');
    } finally {
      setLoading(false);
    }
  };

  // Quick join featured event as guest
  const handleFeaturedJoin = async (event: EventDetails) => {
    setError(null);
    setLoading(true);
    try {
      saveToRecent(event);
      onJoinSuccess(event, guestName.trim() || undefined, false);
    } catch (err: any) {
      setError(err.message || 'Unable to join event.');
    } finally {
      setLoading(false);
    }
  };

  // Host Create Event Submit
  const handleCreateEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!albumTitle.trim()) {
      setError('Please provide a title for your event album.');
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const activeConfig = EVENT_TYPES.find(t => t.key === selectedEventType);
      const res = await api.createEvent({
        name: albumTitle.trim(),
        description: `${activeConfig?.label || 'Special'} celebration album hosted by ${hostName.trim() || 'Host'}.`,
        coverImageUrl: coverImageUrl,
        accessCode: customAccessCode.trim().toUpperCase() || undefined,
        maxContributionsPerGuest: Number(maxPhotosPerGuest) || 20,
        eventType: activeConfig?.label,
        openingMode: 'open_now',
        albumDurationDays: 90,
      });

      if (res.event) {
        saveToRecent(res.event);
        onJoinSuccess(res.event, hostName.trim() || 'Event Host', true);
      } else {
        throw new Error('Event was not created. Please try again.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to create event album.');
    } finally {
      setLoading(false);
    }
  };

  // Host Manage Existing Event Submit
  const handleManageEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const codeToUse = manageCode.trim() || 'SONKHA-2026';
      const res = await api.getEventByCode(codeToUse);
      saveToRecent(res.event);
      onJoinSuccess(res.event, 'Event Organizer', true);
    } catch (err: any) {
      setError(err.message || 'Could not find event with this access code.');
    } finally {
      setLoading(false);
    }
  };

  const activeConfig = EVENT_TYPES.find(t => t.key === selectedEventType) || EVENT_TYPES[0];

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#4A423C] flex flex-col justify-between py-6 px-4 sm:px-6 antialiased selection:bg-[#D96A45]/20 selection:text-[#D96A45]">
      {/* Top Bar Branding */}
      <div className="max-w-xl w-full mx-auto flex items-center justify-between mb-4">
        {/* Brand Logo & Name */}
        <div className="flex items-center gap-2.5">
          <SonkhaLogo variant="header" />
        </div>

        {/* Live Service Indicator Badge */}
        <div className="flex items-center gap-1.5 px-3 py-1 bg-white border border-[#E8E2D8] rounded-full shadow-bento-card text-xs font-sans-ui text-[#2D4A3E] font-medium">
          <span className="w-2 h-2 rounded-full bg-[#2D4A3E] animate-pulse" />
          <span>Live Service</span>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-xl w-full mx-auto my-auto space-y-4">
        {/* Error notification banner if any */}
        {error && (
          <div className="flex items-start gap-3 p-4 bg-red-50/80 border border-red-200/90 rounded-2xl text-red-800 text-xs shadow-sm animate-fadeIn">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold block mb-0.5">Notice</span>
              <p>{error}</p>
            </div>
            <button
              onClick={() => setError(null)}
              className="text-red-500 hover:text-red-700 text-xs font-semibold px-1"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ==================================================================== */}
        {/* STEP 0: UNIFIED WELCOME & ROLE SELECTION (No Separation)             */}
        {/* ==================================================================== */}
        {selectedRole === 'unselected' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Welcome Card */}
            <div className="relative rounded-3xl bg-white border border-[#E8E2D8] p-6 sm:p-8 shadow-bento-card overflow-hidden">
              <div className="text-center max-w-md mx-auto space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF7F2] border border-[#E8E2D8] text-[11px] font-semibold tracking-wider uppercase text-[#D96A45] font-sans-ui">
                  <Sparkles className="w-3.5 h-3.5 text-[#D96A45]" />
                  Welcome to Sonkha!
                </span>
                <h2 className="text-2xl sm:text-3xl font-serif font-bold text-[#221C19] tracking-tight pt-1">
                  Are you coming in as a guest or as a host?
                </h2>
                <p className="text-sm text-[#70675F] leading-relaxed">
                  Choose how you'd like to experience Sonkha today. Guests can join with a PIN or QR code, while hosts can create albums for celebrations.
                </p>
              </div>

              {/* Two Prominent Role Selection Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-8">
                {/* Option 1: Guest */}
                <button
                  type="button"
                  onClick={() => setSelectedRole('guest')}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl bg-[#FAF7F2] hover:bg-white border-2 border-[#E8E2D8] hover:border-[#D96A45] transition-all duration-200 text-left shadow-sm hover:shadow-md cursor-pointer"
                >
                  <div className="space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#D96A45]/10 border border-[#D96A45]/20 flex items-center justify-center text-[#D96A45] group-hover:scale-105 transition-transform">
                      <Camera className="w-6 h-6" />
                    </div>
                    <div>
                      <span className="inline-block text-[10px] font-bold tracking-wider uppercase text-[#D96A45] bg-[#D96A45]/10 px-2 py-0.5 rounded-full mb-1">
                        Attendee / Friend
                      </span>
                      <h3 className="text-lg font-serif font-bold text-[#221C19] group-hover:text-[#D96A45] transition-colors">
                        I'm a Guest
                      </h3>
                      <p className="text-xs text-[#70675F] mt-1.5 leading-relaxed">
                        Join an event album with a PIN or QR code, snap photos during the celebration, and view shared memories.
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 mt-2 flex items-center justify-between border-t border-[#E8E2D8]/80 text-xs font-semibold text-[#D96A45]">
                    <span>Enter with Code</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </button>

                {/* Option 2: Host */}
                <button
                  type="button"
                  onClick={() => setSelectedRole('host')}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl bg-[#FAF7F2] hover:bg-white border-2 border-[#E8E2D8] hover:border-[#D96A45] transition-all duration-200 text-left shadow-sm hover:shadow-md cursor-pointer"
                >
                  <div className="space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#2D4A3E]/10 border border-[#2D4A3E]/20 flex items-center justify-center text-[#2D4A3E] group-hover:scale-105 transition-transform">
                      <Shield className="w-6 h-6" />
                    </div>
                    <div>
                      <span className="inline-block text-[10px] font-bold tracking-wider uppercase text-[#2D4A3E] bg-[#2D4A3E]/10 px-2 py-0.5 rounded-full mb-1">
                        Organizer / Couple
                      </span>
                      <h3 className="text-lg font-serif font-bold text-[#221C19] group-hover:text-[#2D4A3E] transition-colors">
                        I'm a Host
                      </h3>
                      <p className="text-xs text-[#70675F] mt-1.5 leading-relaxed">
                        Create a new album for your wedding, kitchen party, birthday, or event with custom covers, quotas & QR placards.
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 mt-2 flex items-center justify-between border-t border-[#E8E2D8]/80 text-xs font-semibold text-[#2D4A3E]">
                    <span>Create or Manage</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </button>
              </div>

              {/* Fast Resume for Recent Events */}
              {recentEvents.length > 0 && (
                <div className="mt-7 pt-5 border-t border-[#E8E2D8]">
                  <p className="text-[11px] font-medium text-[#70675F] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#D96A45]" />
                    Recently Visited Albums
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {recentEvents.map(evt => (
                      <button
                        key={evt.id}
                        onClick={() => {
                          setPinCode(evt.accessCode);
                          setSelectedRole('guest');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF7F2] hover:bg-white border border-[#E8E2D8] text-xs font-medium text-[#221C19] hover:border-[#D96A45] transition-all"
                      >
                        <span className="font-serif font-semibold">{evt.name}</span>
                        <span className="text-[10px] text-[#70675F] font-mono">({evt.accessCode})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Demo Preview Card */}
            <div className="rounded-2xl bg-white border border-[#E8E2D8] p-4 flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#D96A45]/10 text-[#D96A45] flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#221C19]">Quick Demo Event</p>
                  <p className="text-[11px] text-[#70675F]">
                    Access the live sample event "Kafue Sunset Gathering"
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPinCode('SONKHA-2026');
                  setSelectedRole('guest');
                }}
                className="px-3.5 py-1.5 rounded-xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-semibold shadow-sm transition-all"
              >
                Join Demo
              </button>
            </div>
          </div>
        )}

        {/* ==================================================================== */}
        {/* STEP 1: GUEST ENTRY FLOW                                            */}
        {/* ==================================================================== */}
        {selectedRole === 'guest' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Top Navigation: Back to Role Selection */}
            <button
              type="button"
              onClick={() => setSelectedRole('unselected')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#70675F] hover:text-[#D96A45] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to role selection</span>
            </button>

            {/* Guest Form Card */}
            <div className="rounded-3xl bg-white border border-[#E8E2D8] p-6 sm:p-7 shadow-bento-card">
              <div className="mb-5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45] font-sans-ui">
                  <Camera className="w-3.5 h-3.5 text-[#D96A45]" />
                  Guest Entry
                </span>
                <h2 className="text-2xl font-serif font-bold text-[#221C19] tracking-tight mt-1">
                  Enter Your Event Album
                </h2>
                <p className="text-xs text-[#70675F] mt-1">
                  Type the 4-8 character PIN provided by your host or printed on event tables.
                </p>
              </div>

              <form onSubmit={handlePinSubmit} className="space-y-4">
                {/* Event PIN Input */}
                <div>
                  <label className="block text-xs font-semibold text-[#221C19] mb-1.5 uppercase tracking-wide">
                    Event Access PIN / Code
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={pinCode}
                      onChange={e => setPinCode(e.target.value.toUpperCase())}
                      placeholder="e.g. SONKHA-2026 or WED-1049"
                      maxLength={18}
                      className="w-full pl-10 pr-4 py-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl text-base font-mono font-semibold tracking-wider text-[#221C19] placeholder:text-[#A89F95] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/40 focus:border-[#D96A45] transition-all uppercase"
                      autoFocus
                    />
                    <KeyRound className="w-4 h-4 text-[#70675F] absolute left-3.5 top-3.5" />
                  </div>

                  {/* Sample Quick PINs */}
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    <span className="text-[10px] text-[#70675F]">Try sample code:</span>
                    {['SONKHA-2026', 'KAFUE', '2026'].map(code => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setPinCode(code)}
                        className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#D96A45] text-[#221C19] hover:text-[#D96A45] transition-colors"
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional Guest Name */}
                <div>
                  <label className="block text-xs font-semibold text-[#221C19] mb-1.5 uppercase tracking-wide">
                    Your Name / Nickname <span className="text-[#70675F] font-normal lowercase">(optional)</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={guestName}
                      onChange={e => setGuestName(e.target.value)}
                      placeholder="e.g. Chileshe or Auntie Mwape"
                      maxLength={32}
                      className="w-full pl-10 pr-4 py-2.5 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl text-sm text-[#221C19] placeholder:text-[#A89F95] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/40 focus:border-[#D96A45] transition-all"
                    />
                    <User className="w-4 h-4 text-[#70675F] absolute left-3.5 top-3" />
                  </div>
                  <p className="text-[10px] text-[#70675F] mt-1">
                    Appears alongside memories and photos you contribute to the album.
                  </p>
                </div>

                {/* Submit Join Button */}
                <button
                  type="submit"
                  disabled={loading || !pinCode.trim()}
                  className="w-full py-3 px-4 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] disabled:opacity-50 text-white font-semibold text-sm shadow-md shadow-[#D96A45]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {loading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Verifying PIN...</span>
                    </>
                  ) : (
                    <>
                      <span>Join Album Now</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              {/* QR Code Scan Help */}
              <div className="mt-5 pt-4 border-t border-[#E8E2D8] flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => setShowQrInfo(!showQrInfo)}
                  className="text-[#D96A45] hover:underline flex items-center gap-1.5 font-medium"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>How to scan QR code?</span>
                </button>
                <span className="text-[11px] text-[#70675F]">No app install needed</span>
              </div>

              {showQrInfo && (
                <div className="mt-3 p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] text-xs text-[#4A423C] space-y-1.5 animate-fadeIn">
                  <p className="font-semibold text-[#221C19] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2D4A3E]" />
                    Scanning with your phone camera:
                  </p>
                  <p className="text-[11px] text-[#70675F]">
                    Open your iPhone or Android camera app and point it at the table placard QR code. Tap the pop-up link to join directly without typing a code.
                  </p>
                </div>
              )}
            </div>

            {/* Quick 1-Tap Join for Active Public Events */}
            {featuredEvents.length > 0 && (
              <div className="rounded-3xl bg-white border border-[#E8E2D8] p-5 shadow-bento-card space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#221C19]">
                    Live Events Happening Now
                  </h3>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#2D4A3E]/10 text-[#2D4A3E] font-medium font-mono">
                    {featuredEvents.length} active
                  </span>
                </div>

                <div className="space-y-2">
                  {featuredEvents.slice(0, 2).map(evt => (
                    <div
                      key={evt.id}
                      className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] flex items-center justify-between hover:border-[#D96A45] transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0 pr-2">
                        <img
                          src={evt.coverImageUrl}
                          alt={evt.name}
                          className="w-10 h-10 rounded-xl object-cover shrink-0 border border-[#E8E2D8]"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-serif font-bold text-[#221C19] truncate">{evt.name}</p>
                          <p className="text-[10px] text-[#70675F] font-mono">PIN: {evt.accessCode}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleFeaturedJoin(evt)}
                        disabled={loading}
                        className="px-3 py-1.5 rounded-xl bg-[#D96A45] text-white text-xs font-semibold hover:bg-[#C55A36] shrink-0 transition-colors"
                      >
                        Join
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================================================================== */}
        {/* STEP 2: HOST ENTRY FLOW (Create Event with 14 Types & Custom Covers) */}
        {/* ==================================================================== */}
        {selectedRole === 'host' && (
          <div className="space-y-4 animate-fadeIn">
            {/* Top Navigation: Back to Role Selection */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSelectedRole('unselected')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#70675F] hover:text-[#D96A45] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to role selection</span>
              </button>

              {/* Sub-Tabs: Create New vs Manage Existing */}
              <div className="flex bg-white border border-[#E8E2D8] rounded-full p-1 shadow-sm">
                <button
                  type="button"
                  onClick={() => setHostMode('create')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                    hostMode === 'create'
                      ? 'bg-[#D96A45] text-white shadow-sm'
                      : 'text-[#70675F] hover:text-[#221C19]'
                  }`}
                >
                  Create Event
                </button>
                <button
                  type="button"
                  onClick={() => setHostMode('manage')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                    hostMode === 'manage'
                      ? 'bg-[#2D4A3E] text-white shadow-sm'
                      : 'text-[#70675F] hover:text-[#221C19]'
                  }`}
                >
                  Manage Existing
                </button>
              </div>
            </div>

            {/* ---------------------------------------------------------------- */}
            {/* HOST SUB-FLOW A: CREATE NEW EVENT ALBUM                           */}
            {/* ---------------------------------------------------------------- */}
            {hostMode === 'create' && (
              <div className="rounded-3xl bg-white border border-[#E8E2D8] p-6 sm:p-7 shadow-bento-card space-y-6">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45] font-sans-ui">
                    <Sparkles className="w-3.5 h-3.5 text-[#D96A45]" />
                    Host Album Studio
                  </span>
                  <h2 className="text-2xl font-serif font-bold text-[#221C19] tracking-tight mt-1">
                    Create Your Event Album
                  </h2>
                  <p className="text-xs text-[#70675F] mt-1">
                    Select what type of event you are making the album for, then customize your title, cover image, and guest settings.
                  </p>
                </div>

                <form onSubmit={handleCreateEventSubmit} className="space-y-6">
                  {/* Event Type Grid (14 options as explicitly requested) */}
                  <div>
                    <label className="block text-xs font-bold text-[#221C19] uppercase tracking-wider mb-2">
                      1. What type of event are you making the album for?
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {EVENT_TYPES.map(type => {
                        const Icon = type.icon;
                        const isSelected = selectedEventType === type.key;
                        return (
                          <button
                            key={type.key}
                            type="button"
                            onClick={() => handleSelectEventType(type.key)}
                            className={`flex flex-col items-start p-2.5 rounded-2xl border text-left transition-all duration-150 cursor-pointer ${
                              isSelected
                                ? 'bg-[#D96A45]/10 border-[#D96A45] text-[#221C19] shadow-sm ring-1 ring-[#D96A45]'
                                : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#D96A45]/60 text-[#4A423C]'
                            }`}
                          >
                            <div className="flex items-center justify-between w-full mb-1">
                              <div
                                className={`w-7 h-7 rounded-xl flex items-center justify-center ${
                                  isSelected ? 'bg-[#D96A45] text-white' : 'bg-white text-[#70675F] border border-[#E8E2D8]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              {isSelected && <CheckCircle2 className="w-4 h-4 text-[#D96A45]" />}
                            </div>
                            <span className="text-xs font-semibold leading-snug">{type.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Album Title (Default provided, but host can customize) */}
                  <div className="pt-2 border-t border-[#E8E2D8]/80">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-[#221C19] uppercase tracking-wider">
                        2. Album Title
                      </label>
                      <button
                        type="button"
                        onClick={handleResetDefaultTitle}
                        className="text-[11px] text-[#D96A45] hover:underline flex items-center gap-1 font-medium"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset to default</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={albumTitle}
                      onChange={e => setAlbumTitle(e.target.value)}
                      placeholder="e.g. Kondwani's Milestone Birthday Gala"
                      required
                      maxLength={80}
                      className="w-full px-4 py-2.5 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl text-sm font-medium text-[#221C19] placeholder:text-[#A89F95] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/40 focus:border-[#D96A45] transition-all"
                    />
                    <p className="text-[10px] text-[#70675F] mt-1">
                      Pre-filled with default for <strong>{activeConfig.label}</strong>, or enter your personal title.
                    </p>
                  </div>

                  {/* Album Cover (Default provided, plus upload your own) */}
                  <div className="pt-2 border-t border-[#E8E2D8]/80">
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-bold text-[#221C19] uppercase tracking-wider">
                        3. Album Cover Photo
                      </label>
                      {isCustomCover && (
                        <button
                          type="button"
                          onClick={handleResetDefaultCover}
                          className="text-[11px] text-[#D96A45] hover:underline flex items-center gap-1 font-medium"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset to default cover</span>
                        </button>
                      )}
                    </div>

                    {/* Cover Preview Bento Container */}
                    <div className="relative rounded-2xl overflow-hidden border border-[#E8E2D8] bg-[#FAF7F2] aspect-video sm:aspect-21/9 max-h-56">
                      <img
                        src={coverImageUrl}
                        alt="Album Cover Preview"
                        className="w-full h-full object-cover transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent flex flex-col justify-end p-4 text-white">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="px-2 py-0.5 rounded-full bg-[#D96A45] text-white text-[10px] font-bold tracking-wider uppercase">
                            {activeConfig.label}
                          </span>
                          {isCustomCover ? (
                            <span className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-sm text-white text-[10px] font-semibold">
                              Custom Uploaded Cover
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-sm text-white text-[10px] font-semibold">
                              Default Curated Cover
                            </span>
                          )}
                        </div>
                        <h4 className="font-serif font-bold text-base sm:text-lg text-white truncate drop-shadow-sm">
                          {albumTitle || activeConfig.defaultTitle}
                        </h4>
                      </div>
                    </div>

                    {/* Upload Actions */}
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        className="hidden"
                        id="host-cover-file"
                      />
                      <label
                        htmlFor="host-cover-file"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45] text-xs font-semibold text-[#221C19] hover:text-[#D96A45] transition-all cursor-pointer shadow-sm"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#D96A45]" />
                        <span>Upload Your Own Cover</span>
                      </label>

                      <span className="text-[11px] text-[#70675F]">
                        Supports JPG, PNG, WebP from your phone or computer.
                      </span>
                    </div>
                  </div>

                  {/* Host Credentials & PIN Configuration */}
                  <div className="pt-2 border-t border-[#E8E2D8]/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Host Name */}
                    <div>
                      <label className="block text-xs font-semibold text-[#221C19] mb-1 uppercase tracking-wide">
                        Host / Organizer Name
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={hostName}
                          onChange={e => setHostName(e.target.value)}
                          placeholder="e.g. Mrs. Tembo or Planning Team"
                          maxLength={32}
                          className="w-full pl-9 pr-3 py-2 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-xs font-medium text-[#221C19] focus:outline-none focus:ring-1 focus:ring-[#D96A45] focus:border-[#D96A45]"
                        />
                        <User className="w-3.5 h-3.5 text-[#70675F] absolute left-3 top-2.5" />
                      </div>
                    </div>

                    {/* Custom PIN / Access Code */}
                    <div>
                      <label className="block text-xs font-semibold text-[#221C19] mb-1 uppercase tracking-wide">
                        Event PIN / Access Code
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={customAccessCode}
                          onChange={e => setCustomAccessCode(e.target.value.toUpperCase())}
                          placeholder="e.g. WED-2026"
                          maxLength={12}
                          className="w-full pl-9 pr-3 py-2 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-xs font-mono font-semibold text-[#221C19] focus:outline-none focus:ring-1 focus:ring-[#D96A45] focus:border-[#D96A45] uppercase"
                        />
                        <KeyRound className="w-3.5 h-3.5 text-[#70675F] absolute left-3 top-2.5" />
                      </div>
                    </div>
                  </div>

                  {/* Guest Upload Quota */}
                  <div className="pt-1">
                    <label className="block text-xs font-semibold text-[#221C19] mb-1.5 uppercase tracking-wide">
                      Photo Quota Per Guest
                    </label>
                    <div className="flex items-center gap-2">
                      {[10, 20, 30, 50].map(quota => (
                        <button
                          key={quota}
                          type="button"
                          onClick={() => setMaxPhotosPerGuest(quota)}
                          className={`flex-1 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                            maxPhotosPerGuest === quota
                              ? 'bg-[#D96A45] text-white border-[#D96A45]'
                              : 'bg-[#FAF7F2] text-[#4A423C] border-[#E8E2D8] hover:border-[#D96A45]/50'
                          }`}
                        >
                          {quota} photos
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Submit Button to Create Album */}
                  <button
                    type="submit"
                    disabled={loading || !albumTitle.trim()}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] disabled:opacity-50 text-white font-semibold text-sm shadow-md shadow-[#D96A45]/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Creating Event Album & Placards...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Create & Launch {activeConfig.label} Album</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* ---------------------------------------------------------------- */}
            {/* HOST SUB-FLOW B: MANAGE EXISTING EVENT                           */}
            {/* ---------------------------------------------------------------- */}
            {hostMode === 'manage' && (
              <div className="rounded-3xl bg-white border border-[#E8E2D8] p-6 sm:p-7 shadow-bento-card space-y-5">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#2D4A3E] font-sans-ui">
                    <Shield className="w-3.5 h-3.5 text-[#2D4A3E]" />
                    Host Access
                  </span>
                  <h2 className="text-2xl font-serif font-bold text-[#221C19] tracking-tight mt-1">
                    Manage an Existing Album
                  </h2>
                  <p className="text-xs text-[#70675F] mt-1">
                    Enter the access PIN of your event to view the host dashboard, manage guest uploads, and print QR table placards.
                  </p>
                </div>

                <form onSubmit={handleManageEventSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#221C19] mb-1.5 uppercase tracking-wide">
                      Event Access PIN / Code
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={manageCode}
                        onChange={e => setManageCode(e.target.value.toUpperCase())}
                        placeholder="e.g. SONKHA-2026 or HOST-2026"
                        className="w-full pl-10 pr-4 py-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl text-base font-mono font-semibold tracking-wider text-[#221C19] placeholder:text-[#A89F95] focus:outline-none focus:ring-2 focus:ring-[#2D4A3E]/40 focus:border-[#2D4A3E] uppercase"
                        autoFocus
                      />
                      <KeyRound className="w-4 h-4 text-[#70675F] absolute left-3.5 top-3.5" />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 px-4 rounded-2xl bg-[#2D4A3E] hover:bg-[#233B31] disabled:opacity-50 text-white font-semibold text-sm shadow-md shadow-[#2D4A3E]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Opening Host Dashboard...</span>
                      </>
                    ) : (
                      <>
                        <Shield className="w-4 h-4" />
                        <span>Open Host Dashboard</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Quick 1-tap demo host access */}
                <div className="pt-4 border-t border-[#E8E2D8]">
                  <p className="text-[11px] text-[#70675F] mb-2">Or manage the default demo event:</p>
                  <button
                    type="button"
                    onClick={() => {
                      setManageCode('SONKHA-2026');
                    }}
                    className="w-full p-3 rounded-2xl bg-[#FAF7F2] border border-[#E8E2D8] hover:border-[#2D4A3E] flex items-center justify-between text-left transition-all"
                  >
                    <div>
                      <p className="text-xs font-serif font-bold text-[#221C19]">Kafue Sunset Gathering</p>
                      <p className="text-[10px] text-[#70675F] font-mono">Code: SONKHA-2026</p>
                    </div>
                    <span className="text-xs font-semibold text-[#2D4A3E]">Load Code →</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer System Info */}
      <div className="max-w-xl w-full mx-auto text-center mt-6 pt-4 border-t border-[#E8E2D8]/60 text-[11px] text-[#70675F] font-sans-ui flex flex-col sm:flex-row items-center justify-between gap-2">
        <p>© 2026 Sonkha • Private Event Album Cloud</p>
        <p className="flex items-center gap-1.5">
          <span>Lusaka & Global Events</span>
          <span>•</span>
          <span>No Guest Downloads Needed</span>
        </p>
      </div>
    </div>
  );
};
