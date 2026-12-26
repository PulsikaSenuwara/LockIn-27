import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkIsAppAdmin,
  createUserWidgetToken,
  getSupabaseClient,
  isSupabaseConfigured,
  listUserWidgetTokens,
  revokeUserWidgetToken,
} from '../lib/supabase';
import {
  ANDROID_HOME_WIDGET_LABEL,
  clearNativeWidgetConfig,
  clearSyncedWidgetTokenUserId,
  ensureNativeWidgetTokenProvisioned,
  getSyncedWidgetTokenUserId,
  isNativeCapacitorPlatform,
  pushNativeWidgetSummary,
  widgetBridge,
} from '../lib/widgetBridge';
import type { WidgetSummaryResponse } from '../lib/widgetSummary';

import {
  extractUserDisplayName,
  normalizeDisplayName,
  validateDisplayName,
} from '../lib/authValidation';

const LOCAL_DISPLAY_NAME_KEY = 'lockin27_v1_local_display_name';

function readLocalDisplayName(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return normalizeDisplayName(window.localStorage.getItem(LOCAL_DISPLAY_NAME_KEY));
  } catch {
    return null;
  }
}

function writeLocalDisplayName(name: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LOCAL_DISPLAY_NAME_KEY, name);
  } catch {
    // ignore storage quota / private mode failures
  }
}

export interface SupabaseUserInfo {
  id: string;
  email: string;
  displayName: string | null;
}

export interface UseSupabaseAuthResult {
  configured: boolean;
  loading: boolean;
  user: SupabaseUserInfo | null;
  /** Resolved display name (auth user_metadata when signed in; local fallback when offline/signed out). */
  displayName: string | null;
  isAdmin: boolean;
  isNativeWidgetHost: boolean;
  widgetConnected: boolean;
  widgetSyncing: boolean;
  signIn: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<
    { ok: true; needsEmailConfirmation: boolean } | { ok: false; error: string }
  >;
  updateDisplayName: (
    rawName: string,
  ) => Promise<{ ok: true; displayName: string } | { ok: false; error: string }>;
  resetPassword: (email: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signOut: () => Promise<void>;
  refreshAndroidWidget: () => Promise<boolean>;
  resetAndroidWidgetToken: () => Promise<boolean>;
}

export function useSupabaseAuth(
  onUserSignedIn?: (userId: string) => Promise<void> | void,
  getLiveWidgetSummary?: () => WidgetSummaryResponse,
): UseSupabaseAuthResult {
  const configured = isSupabaseConfigured();
  const isNativeWidgetHost = isNativeCapacitorPlatform();
  const [loading, setLoading] = useState<boolean>(configured);
  const [user, setUser] = useState<SupabaseUserInfo | null>(null);
  const [localDisplayName, setLocalDisplayName] = useState<string | null>(() =>
    readLocalDisplayName(),
  );
  const [isAdmin, setIsAdmin] = useState(false);
  const [widgetConnected, setWidgetConnected] = useState(false);
  const [widgetSyncing, setWidgetSyncing] = useState(false);

  const syncedUserIdRef = useRef<string | null>(null);
  const provisioningUserIdRef = useRef<string | null>(null);
  const onSignedInRef = useRef(onUserSignedIn);
  onSignedInRef.current = onUserSignedIn;
  const getLiveWidgetSummaryRef = useRef(getLiveWidgetSummary);
  getLiveWidgetSummaryRef.current = getLiveWidgetSummary;

  const pushCurrentSummaryNow = useCallback(async (): Promise<boolean> => {
    if (!isNativeWidgetHost || !getLiveWidgetSummaryRef.current) return false;
    try {
      return await pushNativeWidgetSummary(getLiveWidgetSummaryRef.current());
    } catch {
      return false;
    }
  }, [isNativeWidgetHost]);

  const provisionNativeWidgetSilently = useCallback(
    async (userId: string): Promise<boolean> => {
      if (!isNativeWidgetHost || !userId) return false;
      // Push live summary immediately so the widget never waits on a remote fetch
      void pushCurrentSummaryNow();

      if (getSyncedWidgetTokenUserId() === userId) {
        setWidgetConnected(true);
        return true;
      }
      if (provisioningUserIdRef.current === userId) {
        return false;
      }

      provisioningUserIdRef.current = userId;
      setWidgetSyncing(true);
      try {
        const result = await ensureNativeWidgetTokenProvisioned({
          userId,
          createToken: createUserWidgetToken,
        });
        const connected =
          result.status === 'provisioned' || result.status === 'already_synced';
        setWidgetConnected(connected);
        return connected;
      } finally {
        if (provisioningUserIdRef.current === userId) {
          provisioningUserIdRef.current = null;
        }
        setWidgetSyncing(false);
      }
    },
    [isNativeWidgetHost, pushCurrentSummaryNow],
  );

  const hydrateUserMeta = useCallback(
    async (u: SupabaseUserInfo | null) => {
      if (!u) {
        setIsAdmin(false);
        setWidgetConnected(false);
        syncedUserIdRef.current = null;
        provisioningUserIdRef.current = null;
        return;
      }

      const adminFlag = await checkIsAppAdmin(u.id);
      setIsAdmin(adminFlag);

      if (syncedUserIdRef.current !== u.id) {
        syncedUserIdRef.current = u.id;
        await onSignedInRef.current?.(u.id);
      }

      if (isNativeWidgetHost) {
        void provisionNativeWidgetSilently(u.id);
      }
    },
    [isNativeWidgetHost, provisionNativeWidgetSilently],
  );

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }

    let active = true;
    void client.auth.getSession().then(({ data }) => {
      if (!active) return;
      const sessionUser = data.session?.user;
      const mapped = sessionUser
        ? {
            id: sessionUser.id,
            email: sessionUser.email ?? 'Member',
            displayName: extractUserDisplayName(
              sessionUser.user_metadata as Record<string, unknown> | undefined,
            ),
          }
        : null;
      setUser(mapped);
      setLoading(false);
      void hydrateUserMeta(mapped);
    });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const sessionUser = session?.user;
      const mapped = sessionUser
        ? {
            id: sessionUser.id,
            email: sessionUser.email ?? 'Member',
            displayName: extractUserDisplayName(
              sessionUser.user_metadata as Record<string, unknown> | undefined,
            ),
          }
        : null;
      setUser(mapped);
      setLoading(false);
      void hydrateUserMeta(mapped);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [hydrateUserMeta]);

  // If the Android APK launched offline during login, silently retry when network returns.
  useEffect(() => {
    if (!isNativeWidgetHost || !user || widgetConnected) return;
    const handleOnline = () => {
      void provisionNativeWidgetSilently(user.id);
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [isNativeWidgetHost, user, widgetConnected, provisionNativeWidgetSilently]);

  const signIn = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const client = getSupabaseClient();
      if (!client) return { ok: false, error: 'Supabase is not configured.' };
      const { error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    },
    [],
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
    ): Promise<
      { ok: true; needsEmailConfirmation: boolean } | { ok: false; error: string }
    > => {
      const nameCheck = validateDisplayName(displayName);
      if (!nameCheck.valid) return { ok: false, error: nameCheck.error };
      const client = getSupabaseClient();
      if (!client) return { ok: false, error: 'Supabase is not configured.' };
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : undefined,
          data: {
            display_name: nameCheck.name,
            full_name: nameCheck.name,
          },
        },
      });
      if (error) return { ok: false, error: error.message };
      if (data.session?.user) {
        const sessionUser = data.session.user;
        setUser({
          id: sessionUser.id,
          email: sessionUser.email ?? email.trim(),
          displayName:
            extractUserDisplayName(
              sessionUser.user_metadata as Record<string, unknown> | undefined,
            ) ?? nameCheck.name,
        });
      }
      return { ok: true, needsEmailConfirmation: !data.session };
    },
    [],
  );

  const updateDisplayName = useCallback(
    async (
      rawName: string,
    ): Promise<{ ok: true; displayName: string } | { ok: false; error: string }> => {
      const check = validateDisplayName(rawName);
      if (!check.valid) return { ok: false, error: check.error };

      const client = getSupabaseClient();
      if (client && user) {
        const { data, error } = await client.auth.updateUser({
          data: {
            display_name: check.name,
            full_name: check.name,
          },
        });
        if (error) return { ok: false, error: error.message };
        const nextName =
          extractUserDisplayName(
            data.user?.user_metadata as Record<string, unknown> | undefined,
          ) ?? check.name;
        setUser((prev) => (prev ? { ...prev, displayName: nextName } : prev));
        return { ok: true, displayName: nextName };
      }

      // Signed-out / local-only preview fallback
      writeLocalDisplayName(check.name);
      setLocalDisplayName(check.name);
      return { ok: true, displayName: check.name };
    },
    [user],
  );

  const resetPassword = useCallback(
    async (email: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const client = getSupabaseClient();
      if (!client) return { ok: false, error: 'Supabase is not configured.' };
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : undefined,
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    },
    [],
  );

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    clearSyncedWidgetTokenUserId();
    await clearNativeWidgetConfig();
    setUser(null);
    setIsAdmin(false);
    setWidgetConnected(false);
    syncedUserIdRef.current = null;
    provisioningUserIdRef.current = null;
  }, []);

  const refreshAndroidWidget = useCallback(async (): Promise<boolean> => {
    if (!isNativeWidgetHost) return false;
    const pushed = await pushCurrentSummaryNow();
    const refreshed = await widgetBridge.refreshWidget();
    return pushed || refreshed;
  }, [isNativeWidgetHost, pushCurrentSummaryNow]);

  const resetAndroidWidgetToken = useCallback(async (): Promise<boolean> => {
    if (!isNativeWidgetHost || !user) return false;
    setWidgetSyncing(true);
    try {
      const existing = await listUserWidgetTokens(user.id);
      const activeAndroidTokens = existing.filter(
        (t) => !t.revokedAt && t.label === ANDROID_HOME_WIDGET_LABEL,
      );
      await Promise.all(
        activeAndroidTokens.map((t) => revokeUserWidgetToken(user.id, t.id).catch(() => null)),
      );
      clearSyncedWidgetTokenUserId();
      await clearNativeWidgetConfig();
      const result = await ensureNativeWidgetTokenProvisioned({
        userId: user.id,
        createToken: createUserWidgetToken,
      });
      await pushCurrentSummaryNow();
      const connected = result.status === 'provisioned';
      setWidgetConnected(connected);
      return connected;
    } catch {
      return false;
    } finally {
      setWidgetSyncing(false);
    }
  }, [isNativeWidgetHost, pushCurrentSummaryNow, user]);

  // When signed in, strictly reflect auth user_metadata (never leak an offline name into an older account).
  const displayName = user ? user.displayName : localDisplayName;

  return {
    configured,
    loading,
    user,
    displayName,
    isAdmin,
    isNativeWidgetHost,
    widgetConnected,
    widgetSyncing,
    signIn,
    signUp,
    updateDisplayName,
    resetPassword,
    signOut,
    refreshAndroidWidget,
    resetAndroidWidgetToken,
  };
}
