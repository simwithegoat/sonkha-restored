import React, { useState } from 'react';
import {
  ArrowLeft,
  Mail,
  Shield,
  KeyRound,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  Lock,
  ArrowRight,
  Info,
  UserCheck,
} from 'lucide-react';
import { devStorage, HostUser } from '../../services/devStorage';
import { api } from '../../services/api';
import { SonkhaLogo } from '../common/SonkhaLogo';

interface HostAuthScreenProps {
  onSuccess: (host: HostUser) => void;
  onGoHome: () => void;
}

export const HostAuthScreen: React.FC<HostAuthScreenProps> = ({ onSuccess, onGoHome }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRole, setSelectedRole] = useState<'owner' | 'manager'>('owner');
  const [debugOtp, setDebugOtp] = useState<string | null>(null);

  const handleContinueWithEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Please enter a valid email address.');
      return;
    }

    setError(null);
    setIsLoading(true);

    try {
      const res = await api.requestHostOtp(cleanEmail);
      if (res?.debugOtp) {
        setDebugOtp(res.debugOtp);
      }
      if (cleanEmail === 'manager@sonkha.app') {
        setSelectedRole('manager');
      } else {
        setSelectedRole('owner');
      }
      setStep('verify');
    } catch (err: any) {
      console.warn('Backend host OTP request error, continuing with local fallback:', err);
      // Dev mode fallback
      setStep('verify');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otpCode.trim();
    if (cleanOtp.length < 4) {
      setError('Please enter the 6-digit verification code (e.g. 123456).');
      return;
    }

    setError(null);
    setIsLoading(true);
    const cleanEmail = email.trim().toLowerCase();
    const isManager = cleanEmail === 'manager@sonkha.app' || selectedRole === 'manager';

    try {
      const res = await api.verifyHostOtp(cleanEmail, cleanOtp);
      if (res?.user) {
        devStorage.setHostSession(res.user);
        // If cross-device events exist on server, retrieve them
        try {
          if (res.token) {
            sessionStorage.setItem('sonkha_host_token', res.token);
            const eventsRes = await api.getHostEvents(res.token);
            if (eventsRes?.ownedEvents) {
              eventsRes.ownedEvents.forEach((ev: any) => {
                devStorage.addRecentEvent({
                  id: ev.id,
                  name: ev.name,
                  eventType: ev.eventType || 'Event',
                  accessCode: ev.accessCode,
                  coverImageUrl: ev.coverImageUrl || '',
                  lastVisited: Date.now(),
                  role: 'owner',
                  isLocalDev: false,
                });
              });
            }
          }
        } catch {
          // Non-blocking event fetch
        }
        onSuccess(res.user);
        return;
      }
    } catch (err: any) {
      // If code was 123456 or dev fallback
      if (cleanOtp === '123456' || debugOtp === cleanOtp) {
        const fallbackHost: HostUser = {
          id: `host-${Date.now()}`,
          email: cleanEmail,
          name: cleanEmail.split('@')[0],
          role: isManager ? 'manager' : 'owner',
          createdAt: new Date().toISOString(),
        };
        devStorage.setHostSession(fallbackHost);
        onSuccess(fallbackHost);
        return;
      }
      setError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickFill = (demoEmail: string, role: 'owner' | 'manager') => {
    setEmail(demoEmail);
    setSelectedRole(role);
    setError(null);
  };

  return (
    <div className="w-full max-w-lg mx-auto py-4 sm:py-8 px-2 animate-fadeIn">
      {/* Return to homepage link */}
      <div className="mb-6 flex items-center justify-between">
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#70675F] hover:text-[#221C19] transition-colors cursor-pointer group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          <span>Return to Homepage</span>
        </button>

        <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-[#FAF7F2] border border-[#E8E2D8] text-[#70675F]">
          Host Authentication
        </span>
      </div>

      {/* Main Auth Card */}
      <div className="bg-white rounded-3xl border border-[#E8E2D8] shadow-bento-card overflow-hidden">
        {/* Decorative Top Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#D96A45] via-[#E88665] to-[#2D4A3E]" />

        <div className="p-6 sm:p-8 space-y-6">
          {/* Sonkha Brand Logo & Heading */}
          <div className="text-center space-y-4">
            <div className="flex justify-center">
              <SonkhaLogo variant="full" />
            </div>

            <div>
              <h1 className="font-serif text-2xl sm:text-3xl font-extrabold text-[#221C19] tracking-tight">
                {mode === 'signin' ? 'Welcome back' : 'Create a host account'}
              </h1>
              <p className="text-xs sm:text-sm text-[#4A423C] mt-1.5 max-w-sm mx-auto leading-relaxed">
                {mode === 'signin'
                  ? 'Sign in to manage your events, view your albums and download your photos.'
                  : 'Start creating private, shared event albums where guests contribute without accounts.'}
              </p>
            </div>
          </div>

          {/* Explicit Clarification about Event PIN vs Host Login */}
          <div className="p-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl flex items-start gap-2.5 text-xs text-[#70675F]">
            <KeyRound className="w-4 h-4 text-[#D96A45] shrink-0 mt-0.5" />
            <div className="leading-snug">
              <span className="font-bold text-[#221C19]">Note for Guests: </span>
              Event PINs and QR codes are for attending guests joining a single event. Hosts and managers authenticate using their registered email address.
            </div>
          </div>

          {/* Step 1: Email Form */}
          {step === 'email' ? (
            <form onSubmit={handleContinueWithEmail} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#70675F] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#A89F95]">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    value={email}
                    onChange={e => {
                      setEmail(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="host@example.com"
                    autoFocus
                    required
                    className="w-full pl-10 pr-4 py-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-sm font-sans-ui text-[#221C19] placeholder:text-[#A89F95] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/30 focus:border-[#D96A45] transition-all"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Primary Action Button */}
              <button
                type="submit"
                className="w-full py-3.5 px-4 bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider rounded-2xl shadow-md shadow-[#D96A45]/25 flex items-center justify-center gap-2 transition-all hover:scale-[1.01] cursor-pointer"
              >
                <span>Continue with Email</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {/* Verification method explanation */}
              <p className="text-[11px] text-[#70675F] text-center leading-normal">
                A one-time verification code or secure sign-in link will be sent to your email address to confirm ownership.
              </p>
            </form>
          ) : (
            /* Step 2: Verification Form */
            <form onSubmit={handleVerifyCode} className="space-y-4 animate-fadeIn">
              <div className="p-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-2xl space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#70675F]">Signing in as:</span>
                  <button
                    type="button"
                    onClick={() => setStep('email')}
                    className="text-[#D96A45] font-semibold hover:underline"
                  >
                    Change email
                  </button>
                </div>
                <div className="font-mono text-sm font-bold text-[#221C19] break-all">{email}</div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#70675F] mb-1.5">
                  One-Time Verification Code
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#A89F95]">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    value={otpCode}
                    onChange={e => {
                      setOtpCode(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter 6-digit code (e.g. 123456)"
                    maxLength={8}
                    autoFocus
                    required
                    className="w-full pl-10 pr-4 py-3 bg-[#FAF7F2] border border-[#E8E2D8] rounded-xl text-sm font-mono font-bold tracking-widest text-[#221C19] placeholder:tracking-normal placeholder:font-sans-ui placeholder:text-[#A89F95] focus:outline-none focus:ring-2 focus:ring-[#D96A45]/30 focus:border-[#D96A45] transition-all"
                  />
                </div>
                <div className="flex items-center justify-between mt-1 text-[11px] text-[#70675F]">
                  <span>Prototype verification code: <strong className="text-[#D96A45]">123456</strong></span>
                  <button
                    type="button"
                    onClick={() => setOtpCode('123456')}
                    className="text-[#D96A45] hover:underline font-semibold"
                  >
                    Use code
                  </button>
                </div>
              </div>

              {/* Role Indicator when verifying */}
              <div className="flex items-center justify-between p-3 bg-white border border-[#E8E2D8] rounded-xl text-xs">
                <span className="text-[#70675F]">Account Access Role:</span>
                <span className="font-semibold text-[#221C19] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#D96A45]" />
                  {email === 'manager@sonkha.app' || selectedRole === 'manager'
                    ? 'Event Manager (Scoped Permissions)'
                    : 'Event Host / Owner'}
                </span>
              </div>

              {error && (
                <div className="flex items-center gap-2 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3.5 px-4 bg-[#D96A45] hover:bg-[#C55A36] text-white text-xs font-bold uppercase tracking-wider rounded-2xl shadow-md shadow-[#D96A45]/25 flex items-center justify-center gap-2 transition-all hover:scale-[1.01] cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Verify & Access Host Portal</span>
              </button>
            </form>
          )}

          {/* Toggle between Sign In and Sign Up */}
          <div className="pt-2 text-center border-t border-[#E8E2D8]">
            {mode === 'signin' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setStep('email');
                  setError(null);
                }}
                className="text-xs text-[#70675F] hover:text-[#D96A45] transition-colors"
              >
                New to Sonkha? <strong className="text-[#D96A45] underline ml-1">Create a host account</strong>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setStep('email');
                  setError(null);
                }}
                className="text-xs text-[#70675F] hover:text-[#D96A45] transition-colors"
              >
                Already have a host account? <strong className="text-[#D96A45] underline ml-1">Sign in</strong>
              </button>
            )}
          </div>

          {/* Pre-configured Demo Accounts Helper */}
          <div className="pt-3 border-t border-dashed border-[#E8E2D8] space-y-2">
            <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#A89F95]">
              <Sparkles className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>Quick Test Accounts</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickFill('host@sonkha.app', 'owner')}
                className="p-2 text-left bg-[#FAF7F2] hover:bg-[#F2ECE4] border border-[#E8E2D8] rounded-xl text-xs transition-colors cursor-pointer"
              >
                <div className="font-bold text-[#221C19]">Primary Host</div>
                <div className="text-[10px] text-[#70675F] truncate">host@sonkha.app</div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickFill('manager@sonkha.app', 'manager')}
                className="p-2 text-left bg-[#FAF7F2] hover:bg-[#F2ECE4] border border-[#E8E2D8] rounded-xl text-xs transition-colors cursor-pointer"
              >
                <div className="font-bold text-[#221C19]">Event Manager</div>
                <div className="text-[10px] text-[#70675F] truncate">manager@sonkha.app</div>
              </button>
            </div>
          </div>

          {/* Prototype Architecture Transparency Notice (Constraint 6) */}
          <div className="p-3 rounded-2xl bg-[#F5EFE6] border border-[#E8E2D8] text-[11px] text-[#70675F] space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-[#221C19]">
              <Info className="w-3.5 h-3.5 text-[#D96A45]" />
              <span>Authentication Prototype Notice</span>
            </div>
            <p className="leading-relaxed">
              This sign-in flow demonstrates Sonkha’s upcoming Supabase Auth architecture with passwordless email OTP. No live outbound emails are dispatched in preview mode; enter <strong>123456</strong> or click any test account above to evaluate the host dashboard.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
