import React, { useState, useRef, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  Heart,
  Sparkles,
  Cake,
  GraduationCap,
  Layers,
  Briefcase,
  Users,
  Music,
  Trophy,
  Compass,
  Star,
  Calendar,
  Globe,
  Lock,
  Upload,
  RotateCcw,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Clock,
  Camera,
  Shield,
  Eye,
  Settings,
  HelpCircle,
  QrCode,
  Copy,
  Check,
} from 'lucide-react';
import { devStorage, SonkhaDevEvent } from '../../services/devStorage';
import { api } from '../../services/api';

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

export interface EventTypeConfig {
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

const COMMON_TIMEZONES = [
  { value: 'Africa/Lusaka', label: 'Africa/Lusaka (CAT, UTC+2)' },
  { value: 'Africa/Johannesburg', label: 'Africa/Johannesburg (SAST, UTC+2)' },
  { value: 'Africa/Nairobi', label: 'Africa/Nairobi (EAT, UTC+3)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'America/New_York', label: 'America/New York (EST/EDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los Angeles (PST/PDT)' },
  { value: 'UTC', label: 'Coordinated Universal Time (UTC)' },
];

export interface WizardFormData {
  // Step 1
  eventType: EventTypeKey;
  name: string;
  description: string;
  eventDate: string;
  endDate: string;
  timeZone: string;
  coverImageUrl: string;
  isCustomCover: boolean;
  // Step 2
  visibility: 'public' | 'private';
  hardCapacity: number;
  maxContributionsPerGuest: number;
  albumDurationDays: number;
  openingMode: 'manual' | 'open_now' | 'scheduled';
  customAccessCode: string;
}

interface EventCreationWizardProps {
  onComplete: (createdEvent: SonkhaDevEvent) => void;
  onCancel: () => void;
}

export const EventCreationWizard: React.FC<EventCreationWizardProps> = ({
  onComplete,
  onCancel,
}) => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form State Preserved Across Steps
  const [formData, setFormData] = useState<WizardFormData>(() => {
    const today = new Date().toISOString().split('T')[0];
    const initialType = EVENT_TYPES[0];
    return {
      eventType: 'wedding',
      name: initialType.defaultTitle,
      description: '',
      eventDate: today,
      endDate: '',
      timeZone: 'Africa/Lusaka',
      coverImageUrl: initialType.defaultCover,
      isCustomCover: false,
      // Sensible defaults requested
      visibility: 'public',
      hardCapacity: 5000,
      maxContributionsPerGuest: 20,
      albumDurationDays: 90,
      openingMode: 'manual',
      customAccessCode: 'WED-2026',
    };
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper to get active category configuration
  const activeConfig =
    EVENT_TYPES.find(t => t.key === formData.eventType) || EVENT_TYPES[0];

  // Step 3 QR Code & Unique Code state
  const [step3QrUrl, setStep3QrUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Compute preview credentials for Step 3
  const previewCode = formData.customAccessCode.trim().toUpperCase() || `${activeConfig.defaultPrefix}-2026`;
  const previewOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://sonkha.app';
  const previewShareUrl = `${previewOrigin}/?code=${previewCode}`;

  useEffect(() => {
    if (currentStep === 3) {
      QRCode.toDataURL(previewShareUrl, {
        width: 320,
        margin: 2,
        color: {
          dark: '#221C19',
          light: '#FFFFFF',
        },
      })
        .then(setStep3QrUrl)
        .catch(err => console.error('Failed to generate Step 3 QR:', err));
    }
  }, [currentStep, previewShareUrl]);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(previewCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(previewShareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Step 1 Handlers
  const handleSelectEventType = (typeKey: EventTypeKey) => {
    const config = EVENT_TYPES.find(t => t.key === typeKey) || EVENT_TYPES[0];
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);

    setFormData(prev => ({
      ...prev,
      eventType: typeKey,
      name: config.defaultTitle,
      coverImageUrl: prev.isCustomCover ? prev.coverImageUrl : config.defaultCover,
      customAccessCode: `${config.defaultPrefix}-${randomSuffix}`,
    }));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (JPG, PNG, WebP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormData(prev => ({
          ...prev,
          coverImageUrl: reader.result as string,
          isCustomCover: true,
        }));
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetCover = () => {
    setFormData(prev => ({
      ...prev,
      coverImageUrl: activeConfig.defaultCover,
      isCustomCover: false,
    }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleResetTitle = () => {
    setFormData(prev => ({
      ...prev,
      name: activeConfig.defaultTitle,
    }));
  };

  // Step Transitions & Validations
  const validateStep1 = (): boolean => {
    if (!formData.name.trim()) {
      setError('Event album title is required.');
      return false;
    }
    if (!formData.eventDate) {
      setError('Event start date is required.');
      return false;
    }
    setError(null);
    return true;
  };

  const validateStep2 = (): boolean => {
    if (formData.hardCapacity < 100) {
      setError('Album capacity must be at least 100 contributions.');
      return false;
    }
    if (formData.maxContributionsPerGuest < 1) {
      setError('Maximum contributions per guest must be at least 1.');
      return false;
    }
    setError(null);
    return true;
  };

  const handleNext = () => {
    if (currentStep === 1) {
      if (validateStep1()) setCurrentStep(2);
    } else if (currentStep === 2) {
      if (validateStep2()) setCurrentStep(3);
    }
  };

  const handleBack = () => {
    setError(null);
    if (currentStep === 3) setCurrentStep(2);
    else if (currentStep === 2) setCurrentStep(1);
    else onCancel();
  };

  // Step 3: Final Creation Execution
  const handleFinalCreate = () => {
    if (!validateStep1() || !validateStep2()) return;

    setIsSubmitting(true);
    setError(null);

    try {
      // Save to frontend development data layer
      const created = devStorage.saveEvent({
        name: formData.name.trim(),
        eventType: activeConfig.label,
        description: formData.description.trim() || undefined,
        eventDate: new Date(formData.eventDate).toISOString(),
        endDate: formData.endDate ? new Date(formData.endDate).toISOString() : undefined,
        timeZone: formData.timeZone,
        coverImageUrl: formData.coverImageUrl,
        isCustomCover: formData.isCustomCover,
        visibility: formData.visibility,
        hardCapacity: formData.hardCapacity,
        maxContributionsPerGuest: formData.maxContributionsPerGuest,
        albumDurationDays: formData.albumDurationDays,
        openingMode: formData.openingMode,
        customAccessCode: formData.customAccessCode.trim().toUpperCase() || undefined,
      });

      // Register with backend server in-memory store if accessible
      api.createEvent({
        id: created.id,
        name: created.name,
        description: created.description,
        eventDate: created.eventDate,
        endDate: created.endDate,
        timeZone: created.timeZone,
        visibility: created.visibility,
        albumDurationDays: created.albumDurationDays,
        openingMode: created.openingMode,
        hardCapacity: created.hardCapacity,
        maxContributionsPerGuest: created.maxContributionsPerGuest,
        accessCode: created.accessCode,
        coverImageUrl: created.coverImageUrl,
      }).catch(() => {});

      onComplete(created);
    } catch (err: any) {
      setError(err?.message || 'Failed to initialize development event.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto space-y-5 animate-fadeIn">
      {/* Top Header & Breadcrumb Navigation */}
      <div className="flex items-center justify-between pb-2 border-b border-[#E8E2D8]">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#70675F] hover:text-[#D96A45] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{currentStep === 1 ? 'Cancel' : 'Previous Step'}</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono font-medium text-[#70675F]">
            Step {currentStep} of 3
          </span>
          <span className="text-xs font-bold text-[#D96A45]">
            {currentStep === 1 && 'Your Event'}
            {currentStep === 2 && 'Album Settings'}
            {currentStep === 3 && 'Review & Create'}
          </span>
        </div>
      </div>

      {/* Wizard Progress Bar */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setCurrentStep(1)}
          className={`h-2 rounded-full transition-all ${
            currentStep >= 1 ? 'bg-[#D96A45]' : 'bg-[#E8E2D8]'
          }`}
          title="Step 1: Your Event"
        />
        <button
          type="button"
          onClick={() => {
            if (validateStep1()) setCurrentStep(2);
          }}
          className={`h-2 rounded-full transition-all ${
            currentStep >= 2 ? 'bg-[#D96A45]' : 'bg-[#E8E2D8]'
          }`}
          title="Step 2: Album Settings"
        />
        <button
          type="button"
          onClick={() => {
            if (validateStep1() && validateStep2()) setCurrentStep(3);
          }}
          className={`h-2 rounded-full transition-all ${
            currentStep === 3 ? 'bg-[#D96A45]' : 'bg-[#E8E2D8]'
          }`}
          title="Step 3: Review & Create"
        />
      </div>

      {/* Error alert if any */}
      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-2xl flex items-center justify-between animate-fadeIn">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => setError(null)}
            className="text-rose-600 hover:text-rose-900 font-bold ml-2 text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 1: YOUR EVENT                                                   */}
      {/* ==================================================================== */}
      {currentStep === 1 && (
        <div className="bg-white border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-card space-y-6">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45]">
              <Sparkles className="w-3.5 h-3.5 text-[#D96A45]" />
              Step 1 of 3
            </span>
            <h2 className="text-2xl font-serif font-bold text-[#221C19] mt-1">
              Your Event Details
            </h2>
            <p className="text-xs text-[#70675F] mt-1 leading-relaxed">
              Choose the category of your celebration. We'll pre-load matching titles and cover photography.
            </p>
          </div>

          {/* Event Type Grid (14 categories) */}
          <div>
            <label className="block text-xs font-bold text-[#221C19] uppercase tracking-wide mb-2.5">
              Event Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {EVENT_TYPES.map(type => {
                const Icon = type.icon;
                const isSelected = formData.eventType === type.key;
                return (
                  <button
                    key={type.key}
                    type="button"
                    onClick={() => handleSelectEventType(type.key)}
                    className={`flex flex-col items-start p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#D96A45]/10 border-[#D96A45] ring-1 ring-[#D96A45] text-[#221C19]'
                        : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#D96A45]/50 text-[#4A423C]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <div
                        className={`w-7 h-7 rounded-xl flex items-center justify-center ${
                          isSelected
                            ? 'bg-[#D96A45] text-white'
                            : 'bg-white text-[#70675F] border border-[#E8E2D8]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      {isSelected && (
                        <CheckCircle2 className="w-4 h-4 text-[#D96A45]" />
                      )}
                    </div>
                    <span className="text-xs font-semibold leading-snug">{type.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Album Title */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#221C19] uppercase tracking-wide">
                Album Title *
              </label>
              <button
                type="button"
                onClick={handleResetTitle}
                className="text-[11px] text-[#D96A45] hover:underline flex items-center gap-1 font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Suggested Title</span>
              </button>
            </div>
            <input
              type="text"
              value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Kondwani & Mutinta's Wedding"
              maxLength={90}
              required
              className="w-full px-4 py-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl text-sm font-medium text-[#221C19] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/40 focus:border-[#D96A45] transition-all"
            />
          </div>

          {/* Optional Description */}
          <div>
            <label className="text-xs font-bold text-[#221C19] uppercase tracking-wide block mb-1.5">
              Description / Welcome Note <span className="text-[#70675F] font-normal lowercase">(optional)</span>
            </label>
            <textarea
              value={formData.description}
              onChange={e => setFormData({ ...formData, description: e.target.value })}
              placeholder="A welcome message shown to guests when they scan the QR code at your tables."
              rows={2}
              maxLength={250}
              className="w-full px-4 py-2.5 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl text-xs text-[#221C19] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/40 focus:border-[#D96A45] transition-all leading-relaxed"
            />
          </div>

          {/* Dates & Time Zone */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#E8E2D8]/80">
            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                Event Date *
              </label>
              <input
                type="date"
                value={formData.eventDate}
                onChange={e => setFormData({ ...formData, eventDate: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-xs text-[#221C19] focus:outline-none focus:border-[#D96A45]"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                End Date <span className="text-[#70675F] font-normal">(optional)</span>
              </label>
              <input
                type="date"
                value={formData.endDate}
                onChange={e => setFormData({ ...formData, endDate: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-xs text-[#221C19] focus:outline-none focus:border-[#D96A45]"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#221C19] block mb-1">
                Time Zone
              </label>
              <select
                value={formData.timeZone}
                onChange={e => setFormData({ ...formData, timeZone: e.target.value })}
                className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-xs text-[#221C19] focus:outline-none focus:border-[#D96A45]"
              >
                {COMMON_TIMEZONES.map(tz => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Album Cover Preview & Upload */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-[#221C19] uppercase tracking-wide">
                Album Cover Photo
              </label>
              {formData.isCustomCover && (
                <button
                  type="button"
                  onClick={handleResetCover}
                  className="text-[11px] text-[#D96A45] hover:underline flex items-center gap-1 font-medium"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore Default Photo</span>
                </button>
              )}
            </div>

            {/* Visual Cover Preview Card */}
            <div className="relative rounded-2xl overflow-hidden border border-[#E8E2D8] bg-[#FAF7F2] aspect-video max-h-52">
              <img
                src={formData.coverImageUrl}
                alt="Album Cover"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex flex-col justify-end p-4 text-white">
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded-full bg-[#D96A45] text-white text-[10px] font-bold tracking-wider uppercase">
                    {activeConfig.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-sm text-[10px] font-semibold text-white">
                    {formData.isCustomCover ? 'Custom Uploaded Cover' : 'Curated Photographic Default'}
                  </span>
                </div>
                <h4 className="font-serif font-bold text-base sm:text-lg text-white truncate drop-shadow">
                  {formData.name || activeConfig.defaultTitle}
                </h4>
              </div>
            </div>

            {/* Custom Upload Actions */}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
                id="wizard-cover-upload"
              />
              <label
                htmlFor="wizard-cover-upload"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E8E2D8] hover:border-[#D96A45] text-xs font-semibold text-[#221C19] hover:text-[#D96A45] transition-all cursor-pointer shadow-sm"
              >
                <Upload className="w-3.5 h-3.5 text-[#D96A45]" />
                <span>Upload Custom Image</span>
              </label>
              <span className="text-[11px] text-[#70675F]">
                PNG, JPG or WebP from your device.
              </span>
            </div>
          </div>

          {/* Action: Next Step */}
          <div className="pt-4 border-t border-[#E8E2D8] flex items-center justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="px-6 py-3 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center gap-2 transition-all cursor-pointer"
            >
              <span>Continue to Step 2: Album Settings</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 2: ALBUM SETTINGS                                               */}
      {/* ==================================================================== */}
      {currentStep === 2 && (
        <div className="bg-white border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-card space-y-6">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45]">
              <Settings className="w-3.5 h-3.5 text-[#D96A45]" />
              Step 2 of 3
            </span>
            <h2 className="text-2xl font-serif font-bold text-[#221C19] mt-1">
              Album Capacity & Rules
            </h2>
            <p className="text-xs text-[#70675F] mt-1 leading-relaxed">
              Configure contribution limits, guest quotas, visibility, and opening schedule. All values use sensible development defaults.
            </p>
          </div>

          {/* Public vs Private Album */}
          <div>
            <label className="block text-xs font-bold text-[#221C19] uppercase tracking-wide mb-2">
              Album Access & Visibility
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, visibility: 'public' })}
                className={`p-4 rounded-2xl border text-left transition-all ${
                  formData.visibility === 'public'
                    ? 'bg-[#D96A45]/10 border-[#D96A45] ring-1 ring-[#D96A45]'
                    : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#D96A45]/50'
                }`}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                      formData.visibility === 'public' ? 'bg-[#D96A45] text-white' : 'bg-white text-[#70675F]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold text-[#221C19]">Public Event Album</span>
                </div>
                <p className="text-[11px] text-[#70675F] leading-relaxed">
                  Anyone with the event code or table QR code can view and contribute photos directly without accounts.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setFormData({ ...formData, visibility: 'private' })}
                className={`p-4 rounded-2xl border text-left transition-all ${
                  formData.visibility === 'private'
                    ? 'bg-[#2D4A3E]/10 border-[#2D4A3E] ring-1 ring-[#2D4A3E]'
                    : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#2D4A3E]/50'
                }`}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                      formData.visibility === 'private' ? 'bg-[#2D4A3E] text-white' : 'bg-white text-[#70675F]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold text-[#221C19]">Private Album</span>
                </div>
                <p className="text-[11px] text-[#70675F] leading-relaxed">
                  Restricted event access requiring specific host invite validation and moderation.
                </p>
              </button>
            </div>
          </div>

          {/* Album Contribution Capacity */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#221C19] uppercase tracking-wide">
                Total Album Contribution Capacity
              </label>
              <span className="text-xs font-mono font-bold text-[#D96A45]">
                {formData.hardCapacity.toLocaleString()} contributions
              </span>
            </div>
            <p className="text-[11px] text-[#70675F] mb-3">
              Total number of photos allowed in the album. Default is 5,000 photos for large celebrations.
            </p>
            <div className="grid grid-cols-4 gap-2">
              {[1000, 2500, 5000, 10000].map(cap => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => setFormData({ ...formData, hardCapacity: cap })}
                  className={`py-2 px-2 rounded-xl border text-xs font-semibold text-center transition-all ${
                    formData.hardCapacity === cap
                      ? 'bg-[#D96A45] text-white border-[#D96A45] shadow-sm'
                      : 'bg-[#FAF7F2] text-[#4A423C] border-[#E8E2D8] hover:border-[#D96A45]/50'
                  }`}
                >
                  {cap.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Maximum Contributions Per Guest */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#221C19] uppercase tracking-wide">
                Max Contributions Per Guest
              </label>
              <span className="text-xs font-mono font-bold text-[#D96A45]">
                {formData.maxContributionsPerGuest} photos / guest
              </span>
            </div>
            <p className="text-[11px] text-[#70675F] mb-3">
              Default is 20 photos per guest to ensure everyone at the event gets a chance to share memories.
            </p>
            <div className="grid grid-cols-4 gap-2">
              {[10, 20, 30, 50].map(quota => (
                <button
                  key={quota}
                  type="button"
                  onClick={() => setFormData({ ...formData, maxContributionsPerGuest: quota })}
                  className={`py-2 px-2 rounded-xl border text-xs font-semibold text-center transition-all ${
                    formData.maxContributionsPerGuest === quota
                      ? 'bg-[#D96A45] text-white border-[#D96A45] shadow-sm'
                      : 'bg-[#FAF7F2] text-[#4A423C] border-[#E8E2D8] hover:border-[#D96A45]/50'
                  }`}
                >
                  {quota} photos
                </button>
              ))}
            </div>
          </div>

          {/* Album Duration */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#221C19] uppercase tracking-wide">
                Album Duration
              </label>
              <span className="text-xs font-mono font-bold text-[#D96A45]">
                {formData.albumDurationDays} days active
              </span>
            </div>
            <p className="text-[11px] text-[#70675F] mb-3">
              How long guests can view and download full-resolution album memories before archive.
            </p>
            <div className="grid grid-cols-4 gap-2">
              {[30, 90, 180, 365].map(days => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setFormData({ ...formData, albumDurationDays: days })}
                  className={`py-2 px-2 rounded-xl border text-xs font-semibold text-center transition-all ${
                    formData.albumDurationDays === days
                      ? 'bg-[#D96A45] text-white border-[#D96A45] shadow-sm'
                      : 'bg-[#FAF7F2] text-[#4A423C] border-[#E8E2D8] hover:border-[#D96A45]/50'
                  }`}
                >
                  {days} days
                </button>
              ))}
            </div>
          </div>

          {/* Opening Behaviour */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <label className="block text-xs font-bold text-[#221C19] uppercase tracking-wide mb-2">
              Opening Behaviour
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, openingMode: 'manual' })}
                className={`p-3 rounded-2xl border text-left transition-all ${
                  formData.openingMode === 'manual'
                    ? 'bg-[#D96A45]/10 border-[#D96A45] ring-1 ring-[#D96A45]'
                    : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#D96A45]/50'
                }`}
              >
                <div className="text-xs font-bold text-[#221C19] mb-1">Manual Opening</div>
                <p className="text-[10px] text-[#70675F] leading-snug">
                  Host manually opens the album when event commences. (Sensible Default)
                </p>
              </button>

              <button
                type="button"
                onClick={() => setFormData({ ...formData, openingMode: 'open_now' })}
                className={`p-3 rounded-2xl border text-left transition-all ${
                  formData.openingMode === 'open_now'
                    ? 'bg-[#D96A45]/10 border-[#D96A45] ring-1 ring-[#D96A45]'
                    : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#D96A45]/50'
                }`}
              >
                <div className="text-xs font-bold text-[#221C19] mb-1">Open Now</div>
                <p className="text-[10px] text-[#70675F] leading-snug">
                  Immediately accepts guest photos upon creation.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setFormData({ ...formData, openingMode: 'scheduled' })}
                className={`p-3 rounded-2xl border text-left transition-all ${
                  formData.openingMode === 'scheduled'
                    ? 'bg-[#D96A45]/10 border-[#D96A45] ring-1 ring-[#D96A45]'
                    : 'bg-[#FAF7F2] border-[#E8E2D8] hover:border-[#D96A45]/50'
                }`}
              >
                <div className="text-xs font-bold text-[#221C19] mb-1">Schedule Opening</div>
                <p className="text-[10px] text-[#70675F] leading-snug">
                  Automatically opens on the designated event date.
                </p>
              </button>
            </div>
          </div>

          {/* Custom Event Access Code */}
          <div className="pt-2 border-t border-[#E8E2D8]/80">
            <label className="block text-xs font-bold text-[#221C19] uppercase tracking-wide mb-1">
              Custom Event PIN / Code <span className="text-[#70675F] font-normal lowercase">(optional)</span>
            </label>
            <input
              type="text"
              value={formData.customAccessCode}
              onChange={e => setFormData({ ...formData, customAccessCode: e.target.value.toUpperCase() })}
              placeholder="e.g. WED-2026"
              maxLength={14}
              className="w-full sm:w-64 px-4 py-2.5 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-sm font-mono font-bold text-[#221C19] uppercase focus:outline-none focus:ring-1 focus:ring-[#D96A45]"
            />
            <p className="text-[10px] text-[#70675F] mt-1">
              Guests enter this code to access the album directly.
            </p>
          </div>

          {/* Navigation Buttons */}
          <div className="pt-4 border-t border-[#E8E2D8] flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCurrentStep(1)}
              className="px-5 py-2.5 rounded-xl border border-[#E8E2D8] text-xs font-semibold text-[#4A423C] hover:bg-[#FAF7F2] transition-colors"
            >
              Back to Step 1
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="px-6 py-3 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider shadow-md shadow-[#D96A45]/20 flex items-center gap-2 transition-all cursor-pointer"
            >
              <span>Continue to Step 3: Review</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 3: REVIEW AND CREATE                                            */}
      {/* ==================================================================== */}
      {currentStep === 3 && (
        <div className="bg-white border border-[#E8E2D8] rounded-3xl p-6 sm:p-8 shadow-bento-card space-y-6">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-widest uppercase text-[#D96A45]">
              <Eye className="w-3.5 h-3.5 text-[#D96A45]" />
              Step 3 of 3
            </span>
            <h2 className="text-2xl font-serif font-bold text-[#221C19] mt-1">
              Review and Create Event
            </h2>
            <p className="text-xs text-[#70675F] mt-1 leading-relaxed">
              Verify all your selections before finalizing. You can jump back to edit any section.
            </p>
          </div>

          {/* Comprehensive Summary Bento Card */}
          <div className="rounded-2xl border border-[#E8E2D8] overflow-hidden bg-[#FAF7F2]">
            {/* Header Preview Banner */}
            <div className="relative h-44 w-full overflow-hidden">
              <img
                src={formData.coverImageUrl}
                alt="Cover"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-5 flex flex-col justify-end text-white">
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#D96A45] text-white text-[10px] font-bold tracking-wider uppercase">
                    {activeConfig.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-sm text-[10px] font-semibold">
                    {formData.visibility === 'public' ? 'Public Album' : 'Private Album'}
                  </span>
                </div>
                <h3 className="font-serif font-bold text-xl text-white drop-shadow">
                  {formData.name}
                </h3>
              </div>
            </div>

            {/* Structured Specifications Grid */}
            <div className="p-5 space-y-4 text-xs">
              {formData.description && (
                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-1">
                    Welcome Note
                  </span>
                  <p className="text-[#221C19] italic">{formData.description}</p>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
                    Event Date
                  </span>
                  <span className="font-semibold text-[#221C19]">{formData.eventDate}</span>
                </div>

                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
                    Time Zone
                  </span>
                  <span className="font-semibold text-[#221C19] truncate block">
                    {formData.timeZone}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
                    Opening Mode
                  </span>
                  <span className="font-semibold text-[#221C19] capitalize">
                    {formData.openingMode.replace('_', ' ')}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
                    Max Capacity
                  </span>
                  <span className="font-semibold text-[#221C19]">
                    {formData.hardCapacity.toLocaleString()} photos
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
                    Quota Per Guest
                  </span>
                  <span className="font-semibold text-[#221C19]">
                    {formData.maxContributionsPerGuest} photos
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-white border border-[#E8E2D8]">
                  <span className="text-[10px] uppercase font-bold text-[#70675F] block mb-0.5">
                    Album Duration
                  </span>
                  <span className="font-semibold text-[#221C19]">
                    {formData.albumDurationDays} days
                  </span>
                </div>
              </div>

              {/* Quick Jump Buttons to Earlier Steps */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="text-[11px] font-semibold text-[#D96A45] hover:underline"
                >
                  ← Edit Step 1 (Event Details)
                </button>
                <span className="text-[#E8E2D8]">•</span>
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="text-[11px] font-semibold text-[#D96A45] hover:underline"
                >
                  ← Edit Step 2 (Album Settings)
                </button>
              </div>
            </div>
          </div>

          {/* Guest Access Credentials: QR Code alongside Unique Code */}
          <div className="rounded-2xl border border-[#E8E2D8] bg-[#FAF7F2] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#D96A45]/10 flex items-center justify-center text-[#D96A45]">
                  <QrCode className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#221C19]">
                    Guest Access Credentials
                  </h4>
                  <p className="text-[11px] text-[#70675F]">
                    QR code and unique event PIN are shown together for easy guest sharing
                  </p>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2D4A3E]/10 text-[#2D4A3E] text-[10px] font-bold uppercase tracking-wider">
                <Sparkles className="w-3 h-3 text-[#2D4A3E]" />
                Ready to Share
              </span>
            </div>

            {/* Side-by-side: QR Code alongside Unique Code */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
              {/* Left Column: The QR Code */}
              <div className="bg-white border border-[#E8E2D8] rounded-2xl p-4 flex flex-col items-center justify-center text-center shadow-sm">
                <div className="p-2.5 bg-white rounded-xl border border-[#E8E2D8]/80 shadow-inner">
                  {step3QrUrl ? (
                    <img
                      src={step3QrUrl}
                      alt="Event QR Code"
                      className="w-36 h-36 object-contain rounded-lg"
                    />
                  ) : (
                    <div className="w-36 h-36 flex flex-col items-center justify-center text-[#70675F] gap-2">
                      <QrCode className="w-10 h-10 text-[#D96A45] animate-pulse" />
                      <span className="text-[10px]">Generating QR...</span>
                    </div>
                  )}
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-xs font-bold text-[#221C19]">
                  <Camera className="w-3.5 h-3.5 text-[#D96A45]" />
                  <span>Scan with Phone Camera</span>
                </div>
                <p className="text-[10px] text-[#70675F] mt-0.5">
                  Direct table access without downloading an app
                </p>
              </div>

              {/* Right Column: Unique Code alongside QR Code */}
              <div className="bg-white border border-[#E8E2D8] rounded-2xl p-4 flex flex-col justify-between shadow-sm space-y-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#70675F] block mb-1">
                    Unique Event PIN / Code
                  </span>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAF7F2] border border-[#E8E2D8]">
                    <span className="font-mono text-xl font-bold tracking-widest text-[#D96A45]">
                      {previewCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E8E2D8] hover:border-[#D96A45]/50 text-xs font-medium text-[#221C19] flex items-center gap-1 transition-colors cursor-pointer"
                      title="Copy Event PIN"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-[10px] text-emerald-600 font-bold">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#70675F]" />
                          <span className="text-[10px]">Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#70675F] block mb-1">
                    Direct Album Link
                  </span>
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#FAF7F2] border border-[#E8E2D8] text-xs">
                    <span className="font-mono text-[11px] text-[#4A423C] truncate pr-2">
                      {previewShareUrl}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="p-1.5 rounded-lg bg-white border border-[#E8E2D8] hover:border-[#D96A45]/50 text-[#4A423C] shrink-0 transition-colors cursor-pointer"
                      title="Copy Direct Link"
                    >
                      {copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#70675F]" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="text-[11px] text-[#70675F] bg-[#FAF7F2] p-2.5 rounded-xl border border-[#E8E2D8]/80 leading-relaxed">
                  Guests enter this code at <span className="font-semibold text-[#221C19]">sonkha.app</span> or scan the QR code at venue tables. Both grant instant access to upload photos.
                </div>
              </div>
            </div>
          </div>

          {/* Development Mode Notice */}
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-bold">Phase 1 Development Mode Notice</span>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                This event will be created in your browser development data layer. Backend database persistence, authenticated owner accounts, and live cloud storage will be connected in Phase 2 with Supabase.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-4 border-t border-[#E8E2D8] flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCurrentStep(2)}
              className="px-5 py-2.5 rounded-xl border border-[#E8E2D8] text-xs font-semibold text-[#4A423C] hover:bg-[#FAF7F2] transition-colors"
            >
              Back to Settings
            </button>

            <button
              type="button"
              onClick={handleFinalCreate}
              disabled={isSubmitting}
              className="px-7 py-3.5 rounded-2xl bg-[#D96A45] hover:bg-[#C55A36] disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider shadow-lg shadow-[#D96A45]/25 flex items-center gap-2 transition-all cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Creating Event Album...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Create Event Album</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
