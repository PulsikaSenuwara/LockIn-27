import { normalizeDisplayName, validateEmailAddress } from './authValidation';

export interface AppAdminEntry {
  userId: string;
  email: string;
  displayName: string | null;
  createdAt: string;
  isSelf: boolean;
}

export interface AdminAccessVisibilityInput {
  supabaseConfigured: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ADMIN_MODE_STORAGE_KEY = 'lockin27_admin_mode';

/**
 * Admin-only area in Settings (the Admin Mode toggle itself) is strictly visible
 * ONLY when Supabase is configured, the user is signed in, and the user is verified
 * in `public.app_admins`.
 */
export function shouldShowAdminAccessSection(input: AdminAccessVisibilityInput): boolean {
  return Boolean(input.supabaseConfigured && input.isAuthenticated && input.isAdmin);
}

/**
 * Effective UI gate for all admin tools across the app (Admin Pack Upload, paper pack
 * replace/delete controls, and the Admin Access user list). Requires both verified
 * `public.app_admins` status AND the local Admin Mode UI toggle to be ON.
 */
export function isAdminToolsActive(
  input: AdminAccessVisibilityInput & { adminModeEnabled: boolean },
): boolean {
  return shouldShowAdminAccessSection(input) && Boolean(input.adminModeEnabled);
}

/**
 * Reads the persisted Admin Mode UI toggle from localStorage (defaults strictly to OFF).
 */
export function readAdminModePreference(
  storage?: Pick<Storage, 'getItem'> | null,
): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return false;
    return store.getItem(ADMIN_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Persists the Admin Mode UI toggle state in localStorage.
 */
export function writeAdminModePreference(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.setItem(ADMIN_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

/**
 * Validates and normalizes an email address before calling `grant_admin_by_email`.
 */
export function validateGrantAdminEmail(
  rawEmail: string,
): { valid: true; email: string } | { valid: false; error: string } {
  const check = validateEmailAddress(rawEmail);
  if (!check.valid) return check;
  return { valid: true, email: check.email.toLowerCase() };
}

/**
 * Prevents an admin from revoking their own admin access or passing an invalid UUID.
 */
export function canRevokeAdmin(
  currentUserId: string | null | undefined,
  targetUserId: string | null | undefined,
): boolean {
  if (!currentUserId || !targetUserId) return false;
  const current = currentUserId.trim().toLowerCase();
  const target = targetUserId.trim().toLowerCase();
  if (!UUID_RE.test(target)) return false;
  return current !== target;
}

/**
 * Normalizes rows returned by `public.list_app_admins()` and sorts the current user first,
 * followed by remaining admins alphabetically by email.
 */
export function normalizeAdminEntries(
  rawRows: unknown,
  currentUserId: string | null | undefined,
): AppAdminEntry[] {
  if (!Array.isArray(rawRows)) return [];
  const selfId = currentUserId ? currentUserId.trim().toLowerCase() : null;
  const seen = new Set<string>();
  const entries: AppAdminEntry[] = [];

  for (const item of rawRows) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const userId = typeof row.user_id === 'string' ? row.user_id.trim() : '';
    const email = typeof row.email === 'string' ? row.email.trim() : '';
    if (!userId || !email) continue;

    const dedupeKey = userId.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const displayName = normalizeDisplayName(row.display_name);
    const createdAt =
      typeof row.created_at === 'string' && row.created_at.trim()
        ? row.created_at.trim()
        : '';

    entries.push({
      userId,
      email,
      displayName,
      createdAt,
      isSelf: selfId !== null && dedupeKey === selfId,
    });
  }

  entries.sort((a, b) => {
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    return a.email.localeCompare(b.email, undefined, { sensitivity: 'base' });
  });

  return entries;
}

/**
 * Maps Postgres RPC error messages to concise user-facing feedback.
 */
export function mapAdminRpcError(rawMessage: string | null | undefined): string {
  const msg = (rawMessage ?? '').trim();
  if (!msg) return 'Unable to complete admin update. Please try again.';
  if (/USER_NOT_FOUND/i.test(msg)) {
    return 'No registered account found for that email.';
  }
  if (/CANNOT_REVOKE_SELF/i.test(msg)) {
    return 'You cannot remove your own admin access.';
  }
  if (/NOT_AUTHORIZED/i.test(msg) || /permission denied/i.test(msg)) {
    return 'Admin permission required for this action.';
  }
  if (/INVALID_EMAIL/i.test(msg)) {
    return 'Enter a valid email address.';
  }
  if (/could not find the function|schema cache/i.test(msg)) {
    return 'Admin RPC functions are not installed in Supabase yet. Run the SQL migration first.';
  }
  return msg;
}
