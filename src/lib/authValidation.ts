export interface AuthGateInput {
  configured: boolean;
  loading: boolean;
  hasUser: boolean;
  continuedOffline: boolean;
  manualOpen: boolean;
}

/**
 * Determines whether the centered AuthScreen should be displayed.
 * - Opens automatically when Supabase env vars are configured, session check finished,
 *   no user is signed in, and the user has not chosen "Continue Offline (Local Only)".
 * - Never blocks startup when env vars are missing (AI Studio preview stays local-only).
 * - Always opens when explicitly triggered from Settings ("Sign In / Create Account").
 */
export function shouldShowAuthGate(input: AuthGateInput): boolean {
  if (input.manualOpen) return true;
  if (!input.configured) return false;
  if (input.loading) return false;
  if (input.hasUser) return false;
  if (input.continuedOffline) return false;
  return true;
}

export interface FirstLoginMediumInput {
  splashDone: boolean;
  authGateOpen: boolean;
  authLoading: boolean;
  cloudSettingsLoading?: boolean;
  hasSelectedMedium: boolean;
  isAutostart: boolean;
}

/**
 * Determines whether to show the one-time topicMedium (English / Sinhala) picker.
 * Ensures it never overlaps the splash screen or AuthScreen, and waits until the
 * authenticated user's cloud app_settings row finishes loading from Supabase so
 * returning users never see a modal flash or re-prompt on Sign Out -> Sign In.
 */
export function shouldPromptFirstLoginMedium(input: FirstLoginMediumInput): boolean {
  if (!input.splashDone) return false;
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
