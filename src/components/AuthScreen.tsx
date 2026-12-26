import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { KeyRound, Loader2, Mail, ShieldCheck, User } from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { MODAL_VARIANTS, TRANSITION_PANEL } from '../lib/motion';
import {
  validateForgotPasswordForm,
  validateSignInForm,
  validateSignUpForm,
} from '../lib/authValidation';
import type { UseSupabaseAuthResult } from '../hooks/useSupabaseAuth';

type AuthScreenMode = 'signin' | 'signup' | 'forgot';

interface AuthScreenProps {
  auth: UseSupabaseAuthResult;
  initialMode?: 'signin' | 'signup';
  onAuthSuccess?: () => void;
  onEnterDemo?: () => void;
}

export function AuthScreen({
  auth,
  initialMode = 'signin',
  onAuthSuccess,
  onEnterDemo,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthScreenMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setNotice(null);
    setConfirmPassword('');
  }, [initialMode]);

  const switchMode = (next: AuthScreenMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setConfirmPassword('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'forgot') {
      const check = validateForgotPasswordForm(email);
      if (!check.valid) {
        setError(check.error);
        return;
      }
      if (!auth.configured) {
        setError(
          'Authentication service is not configured in this environment. Sign-in is required to access LockIn 27.',
        );
        return;
      }
      setSubmitting(true);
      try {
        const res = await auth.resetPassword(check.email);
        if (res.ok) {
          setNotice('Password reset link sent. Check your email to choose a new password.');
        } else {
          setError(res.error);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signin') {
      const check = validateSignInForm(email, password);
      if (!check.valid) {
        setError(check.error);
        return;
      }
      if (!auth.configured) {
        setError(
          'Authentication service is not configured in this environment. Sign-in is required to access LockIn 27.',
        );
        return;
      }
      setSubmitting(true);
      try {
        const res = await auth.signIn(check.email, password);
        if (res.ok) {
          setPassword('');
          onAuthSuccess?.();
        } else {
          setError(res.error);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Create Account (signup)
    const check = validateSignUpForm(name, email, password, confirmPassword);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    if (!auth.configured) {
      setError(
        'Authentication service is not configured in this environment. Sign-in is required to access LockIn 27.',
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await auth.signUp(check.email, password, check.name);
      if (res.ok) {
        setName('');
        setPassword('');
        setConfirmPassword('');
        if (res.needsEmailConfirmation) {
          setNotice('Check your email to verify your account');
        } else {
          onAuthSuccess?.();
        }
      } else {
        setError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      aria-label="LockIn 27 Authentication"
      data-testid="auth-screen"
      className="safe-auth-shell relative z-20 flex min-h-dvh w-full flex-col items-center justify-center"
    >
      <motion.section
        variants={MODAL_VARIANTS}
        initial="hidden"
        animate="visible"
        transition={TRANSITION_PANEL}
        className="obsidian-glass w-full max-w-[400px] rounded-[28px] p-6 sm:p-8 will-change-transform"
      >
        {/* Top Wordmark */}
        <div className="text-center">
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#A1A1AA]">
            2027 G.C.E. A/L Bio Science
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white">LockIn 27</h1>
        </div>

        {/* Segmented Pill Toggle: Sign In | Create Account */}
        {mode !== 'forgot' ? (
          <div className="mt-6 flex justify-center">
            <MonochromeTabs
              aria-label="Authentication mode"
              value={mode}
              onValueChange={(v) => switchMode(v as AuthScreenMode)}
              size="sm"
              options={[
                { value: 'signin', label: 'Sign In' },
                { value: 'signup', label: 'Create Account' },
              ]}
            />
          </div>
        ) : (
          <div className="mt-6 text-center">
            <h2 className="text-sm font-semibold text-white">Reset Password</h2>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Enter your account email to receive a password reset link.
            </p>
          </div>
        )}

        {!auth.configured && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-center text-[11px] leading-relaxed text-[#A1A1AA]"
          >
            Authentication service is not configured in this environment. An account is required to
            access LockIn 27.
          </p>
        )}

        {/* Auth Form */}
        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-screen-name" className="block text-xs font-medium text-[#D4D4D8]">
                Name
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
                <input
                  id="auth-screen-name"
                  data-testid="auth-signup-name-input"
                  type="text"
                  required
                  maxLength={60}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Your name"
                  className="h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] pl-10 pr-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="auth-screen-email" className="block text-xs font-medium text-[#D4D4D8]">
              Email
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
              <input
                id="auth-screen-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="you@example.com"
                className="h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] pl-10 pr-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="auth-screen-password"
                  className="block text-xs font-medium text-[#D4D4D8]"
                >
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-[11px] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
                  >
                    Forgot Password
                  </button>
                )}
              </div>
              <div className="relative mt-1.5">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
                <input
                  id="auth-screen-password"
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Minimum 6 characters"
                  className="h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] pl-10 pr-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                />
              </div>
            </div>
          )}

          {mode === 'signup' && (
            <div>
              <label
                htmlFor="auth-screen-confirm-password"
                className="block text-xs font-medium text-[#D4D4D8]"
              >
                Confirm Password
              </label>
              <div className="relative mt-1.5">
                <ShieldCheck className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
                <input
                  id="auth-screen-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Re-enter your password"
                  className="h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] pl-10 pr-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Subtle monochrome inline error message */}
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2.5 text-xs leading-relaxed text-[#E4E4E7]"
            >
              {error}
            </p>
          )}

          {/* Neutral monochrome confirmation notice */}
          {notice && (
            <p
              role="status"
              className="rounded-xl border border-white/22 bg-white/[0.08] px-3.5 py-2.5 text-xs leading-relaxed text-white"
            >
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>
              {submitting
                ? mode === 'signin'
                  ? 'Signing In…'
                  : mode === 'signup'
                    ? 'Creating Account…'
                    : 'Sending Link…'
                : mode === 'signin'
                  ? 'Sign In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : 'Send Reset Link'}
            </span>
          </button>

          {mode === 'forgot' && (
            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="text-xs text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
              >
                ← Back to Sign In
              </button>
            </div>
          )}
        </form>

        {mode !== 'forgot' && onEnterDemo && (
          <div className="mt-4">
            <button
              type="button"
              data-testid="auth-see-demo-btn"
              onClick={onEnterDemo}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] px-4 text-sm font-medium text-[#E4E4E7] transition-colors duration-[180ms] hover:border-white/35 hover:bg-white/[0.07] hover:text-white"
            >
              See Demo
            </button>
            <p className="mt-2 text-center text-[11px] text-[#71717A]">
              Explore with sample data — no account needed
            </p>
          </div>
        )}

        <p className="mt-5 border-t border-white/[0.08] pt-4 text-center text-[11px] text-[#71717A]">
          Sign in or create an account to sync your progress across devices.
        </p>
      </motion.section>
    </main>
  );
}
