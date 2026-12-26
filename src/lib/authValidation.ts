export type AuthGateState = 'loading' | 'auth' | 'authenticated';

export interface AuthGateInput {
  loading: boolean;
  hasUser: boolean;
}

/**
 * Resolves the strict authentication gate state for LockIn 27.
 * Authentication is mandatory: there is no guest, preview, or offline bypass.
 * - 'loading': initial Supabase session check in progress (show pure-monochrome #050507 loading screen).
 * - 'auth': no authenticated Supabase user (show ONLY AuthScreen; block all app views/modals).
 * - 'authenticated': verified Supabase session active (allow app access).
 */
export function resolveAuthGateState(input: AuthGateInput): AuthGateState {
  if (input.loading) return 'loading';
  if (!input.hasUser) return 'auth';
  return 'authenticated';
}

/**
 * Convenience predicate returning true when the mandatory AuthScreen must be shown.
 */
export function shouldShowAuthGate(input: AuthGateInput): boolean {
  return resolveAuthGateState(input) === 'auth';
}

export interface FirstLoginMediumInput {
  splashDone: boolean;
  isAuthenticated?: boolean;
  authGateOpen: boolean;
  authLoading: boolean;
  cloudSettingsLoading?: boolean;
  hasSelectedMedium: boolean;
  isAutostart: boolean;
}

/**
 * Determines whether to show the one-time topicMedium (English / Sinhala) picker.
 * Ensures it never overlaps the splash screen or AuthScreen, requires an active
 * authenticated session, and waits until the user's cloud app_settings row finishes
 * loading from Supabase so returning users never see a modal flash on Sign Out -> Sign In.
 */
export function shouldPromptFirstLoginMedium(input: FirstLoginMediumInput): boolean {
  if (!input.splashDone) return false;
  if (input.isAuthenticated === false) return false;
  if (input.authLoading || input.authGateOpen || input.cloudSettingsLoading) return false;
  if (input.isAutostart) return false;
  return !input.hasSelectedMedium;
}

export type ValidationResult =
  | { valid: true; email: string }
  | { valid: false; error: string };

export type DisplayNameValidationResult =
  | { valid: true; name: string }
  | { valid: false; error: string };

export type SignUpValidationResult =
  | { valid: true; name: string; email: string }
  | { valid: false; error: string };

export const MAX_DISPLAY_NAME_LENGTH = 60;

const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_DISPLAY_NAME_LENGTH).trim() || null;
}

export function validateDisplayName(rawName: string): DisplayNameValidationResult {
  const name = normalizeDisplayName(rawName);
  if (!name) {
    return { valid: false, error: 'Enter your name.' };
  }
  return { valid: true, name };
}

/**
 * Extracts a user's saved display name from Supabase Auth `user_metadata`.
 * Never falls back to email address or placeholder strings.
 */
export function extractUserDisplayName(
  userMetadata: Record<string, unknown> | null | undefined,
): string | null {
  if (!userMetadata || typeof userMetadata !== 'object') return null;
  return (
    normalizeDisplayName(userMetadata.display_name) ??
    normalizeDisplayName(userMetadata.full_name) ??
    normalizeDisplayName(userMetadata.name) ??
    null
  );
}

/**
 * Minimal monochrome Dashboard greeting rendered above the exam countdown.
 * Falls back cleanly to "Hi" when no name has been saved yet.
 */
export function formatDashboardGreeting(displayName: string | null | undefined): string {
  const clean = normalizeDisplayName(displayName);
  return clean ? `Hi ${clean}!` : 'Hi';
}

export function validateEmailAddress(rawEmail: string): ValidationResult {
  const email = rawEmail.trim();
  if (!email) {
    return { valid: false, error: 'Enter your email address.' };
  }
  if (!BASIC_EMAIL_RE.test(email)) {
    return { valid: false, error: 'Enter a valid email address.' };
  }
  return { valid: true, email };
}

export function validateSignInForm(rawEmail: string, password: string): ValidationResult {
  const emailCheck = validateEmailAddress(rawEmail);
  if (!emailCheck.valid) return emailCheck;
  if (!password) {
    return { valid: false, error: 'Enter your password.' };
  }
  if (password.length < 6) {
    return { valid: false, error: 'Password must be at least 6 characters.' };
  }
  return { valid: true, email: emailCheck.email };
}

export function validateSignUpForm(
  rawName: string,
  rawEmail: string,
  password: string,
  confirmPassword: string,
): SignUpValidationResult {
  const nameCheck = validateDisplayName(rawName);
  if (!nameCheck.valid) return nameCheck;
  const emailCheck = validateEmailAddress(rawEmail);
  if (!emailCheck.valid) return emailCheck;
  if (password.length < 6) {
    return { valid: false, error: 'Password must be at least 6 characters.' };
  }
  if (password !== confirmPassword) {
    return { valid: false, error: 'Passwords do not match.' };
  }
  return { valid: true, name: nameCheck.name, email: emailCheck.email };
}

export function validateForgotPasswordForm(rawEmail: string): ValidationResult {
  return validateEmailAddress(rawEmail);
}
