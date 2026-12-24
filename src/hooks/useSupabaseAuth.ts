import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkIsAppAdmin,
  createUserWidgetToken,
  getSupabaseClient,
  isSupabaseConfigured,
  listUserWidgetTokens,
  revokeUserWidgetToken,
  type WidgetTokenSummary,
} from '../lib/supabase';
import { clearNativeWidgetConfig, syncNativeWidgetConfig } from '../lib/widgetBridge';

export interface SupabaseUserInfo {
  id: string;
  email: string;
}

export interface UseSupabaseAuthResult {
  configured: boolean;
  loading: boolean;
  user: SupabaseUserInfo | null;
  isAdmin: boolean;
  widgetTokens: WidgetTokenSummary[];
  signIn: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signUp: (
    email: string,
    password: string,
  ) => Promise<
    { ok: true; needsEmailConfirmation: boolean } | { ok: false; error: string }
  >;
  resetPassword: (email: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  signOut: () => Promise<void>;
  refreshWidgetTokens: () => Promise<void>;
  generateWidgetToken: (
    label: string,
  ) => Promise<{ rawToken: string; summary: WidgetTokenSummary } | { error: string }>;
  revokeWidgetToken: (tokenId: string) => Promise<boolean>;
}

export function useSupabaseAuth(
  onUserSignedIn?: (userId: string) => Promise<void> | void,
): UseSupabaseAuthResult {
  const configured = isSupabaseConfigured();
  const [loading, setLoading] = useState<boolean>(configured);
  const [user, setUser] = useState<SupabaseUserInfo | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [widgetTokens, setWidgetTokens] = useState<WidgetTokenSummary[]>([]);

  const syncedUserIdRef = useRef<string | null>(null);
  const onSignedInRef = useRef(onUserSignedIn);
  onSignedInRef.current = onUserSignedIn;

  const hydrateUserMeta = useCallback(async (u: SupabaseUserInfo | null) => {
    if (!u) {
      setIsAdmin(false);
      setWidgetTokens([]);
      syncedUserIdRef.current = null;
      return;
    }
    const [adminFlag, tokens] = await Promise.all([
      checkIsAppAdmin(u.id),
      listUserWidgetTokens(u.id),
    ]);
    setIsAdmin(adminFlag);
    setWidgetTokens(tokens);

    if (syncedUserIdRef.current !== u.id) {
      syncedUserIdRef.current = u.id;
      await onSignedInRef.current?.(u.id);
    }
  }, []);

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
    await clearNativeWidgetConfig();
    setUser(null);
    setIsAdmin(false);
    setWidgetTokens([]);
    syncedUserIdRef.current = null;
  }, []);

  const refreshWidgetTokens = useCallback(async () => {
    if (!user) return;
    const tokens = await listUserWidgetTokens(user.id);
    setWidgetTokens(tokens);
  }, [user]);

  const generateWidgetToken = useCallback(
    async (label: string) => {
      if (!user) return { error: 'Sign in first to generate a Widget API token.' };
      const res = await createUserWidgetToken(user.id, label);
      if ('rawToken' in res) {
        setWidgetTokens((prev) => [res.summary, ...prev]);
        // Automatically push token into native Android widget if running inside Capacitor
        await syncNativeWidgetConfig(res.rawToken);
      }
      return res;
    },
    [user],
  );

  const revokeWidgetToken = useCallback(
    async (tokenId: string) => {
      if (!user) return false;
      const res = await revokeUserWidgetToken(user.id, tokenId);
      if (res.ok) {
        setWidgetTokens((prev) =>
          prev.map((t) =>
            t.id === tokenId ? { ...t, revokedAt: new Date().toISOString() } : t,
          ),
        );
        await clearNativeWidgetConfig();
        return true;
      }
      return false;
    },
    [user],
  );

  return {
    configured,
    loading,
    user,
    isAdmin,
    widgetTokens,
    signIn,
    signUp,
    resetPassword,
    signOut,
    refreshWidgetTokens,
    generateWidgetToken,
    revokeWidgetToken,
  };
}
