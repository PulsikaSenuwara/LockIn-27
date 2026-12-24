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
  widgetBridge,
} from '../lib/widgetBridge';

export interface SupabaseUserInfo {
  id: string;
  email: string;
}

export interface UseSupabaseAuthResult {
  configured: boolean;
  loading: boolean;
  user: SupabaseUserInfo | null;
  isAdmin: boolean;
  isNativeWidgetHost: boolean;
  widgetConnected: boolean;
  widgetSyncing: boolean;
  signIn: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signUp: (
    email: string,
    password: string,
  ) => Promise<
    { ok: true; needsEmailConfirmation: boolean } | { ok: false; error: string }
  >;
  resetPassword: (email: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signOut: () => Promise<void>;
  refreshAndroidWidget: () => Promise<boolean>;
  resetAndroidWidgetToken: () => Promise<boolean>;
}

export function useSupabaseAuth(
  onUserSignedIn?: (userId: string) => Promise<void> | void,
): UseSupabaseAuthResult {
  const configured = isSupabaseConfigured();
  const isNativeWidgetHost = isNativeCapacitorPlatform();
  const [loading, setLoading] = useState<boolean>(configured);
  const [user, setUser] = useState<SupabaseUserInfo | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [widgetConnected, setWidgetConnected] = useState(false);
  const [widgetSyncing, setWidgetSyncing] = useState(false);

  const syncedUserIdRef = useRef<string | null>(null);
  const provisioningUserIdRef = useRef<string | null>(null);
  const onSignedInRef = useRef(onUserSignedIn);
  onSignedInRef.current = onUserSignedIn;

  const provisionNativeWidgetSilently = useCallback(
    async (userId: string): Promise<boolean> => {
      if (!isNativeWidgetHost || !userId) return false;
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
    [isNativeWidgetHost],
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
        ? { id: sessionUser.id, email: sessionUser.email ?? 'Member' }
        : null;
      setUser(mapped);
      setLoading(false);
      void hydrateUserMeta(mapped);
    });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const sessionUser = session?.user;
      const mapped = sessionUser
        ? { id: sessionUser.id, email: sessionUser.email ?? 'Member' }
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
    ): Promise<
      { ok: true; needsEmailConfirmation: boolean } | { ok: false; error: string }
    > => {
      const client = getSupabaseClient();
      if (!client) return { ok: false, error: 'Supabase is not configured.' };
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : undefined,
        },
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true, needsEmailConfirmation: !data.session };
    },
    [],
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
    return widgetBridge.refreshWidget();
  }, [isNativeWidgetHost]);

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
      const connected = result.status === 'provisioned';
      setWidgetConnected(connected);
      return connected;
    } catch {
      return false;
    } finally {
      setWidgetSyncing(false);
    }
  }, [isNativeWidgetHost, user]);

  return {
    configured,
    loading,
    user,
    isAdmin,
    isNativeWidgetHost,
    widgetConnected,
    widgetSyncing,
    signIn,
    signUp,
    resetPassword,
    signOut,
    refreshAndroidWidget,
    resetAndroidWidgetToken,
  };
}
