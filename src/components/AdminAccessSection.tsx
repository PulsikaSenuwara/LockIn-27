import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Shield, UserPlus } from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import {
  type AppAdminEntry,
  canRevokeAdmin,
  shouldShowAdminAccessSection,
  validateGrantAdminEmail,
} from '../lib/adminAccess';
import {
  grantAdminByEmail,
  listAppAdmins,
  revokeAppAdmin,
} from '../lib/supabase';

interface AdminAccessSectionProps {
  open: boolean;
  currentUserId: string;
  isAdmin: boolean;
  supabaseConfigured: boolean;
  adminMode: boolean;
  onToggleAdminMode: (enabled: boolean) => void;
}

export function AdminAccessSection({
  open,
  currentUserId,
  isAdmin,
  supabaseConfigured,
  adminMode,
  onToggleAdminMode,
}: AdminAccessSectionProps) {
  const visible = shouldShowAdminAccessSection({
    supabaseConfigured,
    isAuthenticated: Boolean(currentUserId),
    isAdmin,
  });

  const [admins, setAdmins] = useState<AppAdminEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [granting, setGranting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadAdmins = useCallback(async () => {
    if (!visible || !adminMode || !currentUserId) return;
    setLoading(true);
    setLoadError(null);
    const res = await listAppAdmins(currentUserId);
    setLoading(false);
    if (res.error) {
      setLoadError(res.error);
      return;
    }
    setAdmins(res.admins);
  }, [adminMode, currentUserId, visible]);

  useEffect(() => {
    if (!open || !visible || !adminMode) {
      setConfirmRevokeId(null);
      setActionError(null);
      setActionFeedback(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void listAppAdmins(currentUserId).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.error) {
        setLoadError(res.error);
        return;
      }
      setAdmins(res.admins);
    });
    return () => {
      cancelled = true;
    };
  }, [open, visible, adminMode, currentUserId]);

  if (!visible) return null;

  const handleGrantSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminMode) return;
    setActionError(null);
    setActionFeedback(null);

    const check = validateGrantAdminEmail(emailInput);
    if (!check.valid) {
      setActionError(check.error);
      return;
    }

    setGranting(true);
    try {
      const res = await grantAdminByEmail(check.email, currentUserId);
      if ('error' in res) {
        setActionError(res.error);
        return;
      }
      setEmailInput('');
      setActionFeedback(
        res.admin?.email
          ? `Admin access granted to ${res.admin.email}.`
          : 'Admin access granted.',
      );
      await loadAdmins();
    } finally {
      setGranting(false);
    }
  };

  const handleConfirmRevoke = async (entry: AppAdminEntry) => {
    if (!adminMode || !canRevokeAdmin(currentUserId, entry.userId)) return;
    setActionError(null);
    setActionFeedback(null);
    setRevokingId(entry.userId);
    try {
      const res = await revokeAppAdmin(entry.userId, currentUserId);
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      setConfirmRevokeId(null);
      setActionFeedback(`Removed admin access for ${entry.email}.`);
      await loadAdmins();
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      data-testid="settings-admin-mode-section"
      className="border-t border-white/[0.18] pt-6"
    >
      {/* Admin Mode Toggle (strictly visible to verified public.app_admins only) */}
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
            <p className="truncate text-sm font-medium text-white">Admin Mode</p>
          </div>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Show upload and management tools
          </p>
        </div>
        <MonochromeTabs
          aria-label="Admin Mode"
          value={adminMode ? 'on' : 'off'}
          onValueChange={(v) => onToggleAdminMode(v === 'on')}
          size="sm"
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
      </div>

      {/* Admin Access User Management (only shown when Admin Mode is ON) */}
      {adminMode && (
        <div
          data-testid="settings-admin-access-section"
          className="mt-4 border-t border-white/[0.14] pt-4"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="truncate text-xs font-medium text-white">Admin Access</p>
            <button
              type="button"
              onClick={() => void loadAdmins()}
              disabled={loading}
              aria-label="Refresh admin list"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2 text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>

          <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
            Grant or revoke admin permissions for registered accounts.
          </p>

          {/* Grant Admin by Email */}
          <form onSubmit={handleGrantSubmit} noValidate className="mt-3 flex gap-2">
            <input
              type="email"
              inputMode="email"
              autoComplete="off"
              data-testid="admin-grant-email-input"
              value={emailInput}
              onChange={(e) => {
                setEmailInput(e.target.value);
                if (actionError) setActionError(null);
                if (actionFeedback) setActionFeedback(null);
              }}
              placeholder="Registered user email"
              aria-label="Registered user email to grant admin access"
              className="h-10 min-w-0 flex-1 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="admin-grant-submit-btn"
              disabled={granting}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{granting ? 'Adding…' : 'Add Admin'}</span>
            </button>
          </form>

          {actionError && (
            <p role="alert" data-testid="admin-access-error" className="mt-2 text-xs text-[#E4E4E7]">
              {actionError}
            </p>
          )}
          {actionFeedback && (
            <p
              role="status"
              data-testid="admin-access-feedback"
              className="mt-2 text-xs text-[#A1A1AA]"
            >
              {actionFeedback}
            </p>
          )}

          {/* Current Admins List */}
          <div className="mt-3">
            {loading && admins.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5 text-xs text-[#A1A1AA]">
                Loading admins…
              </p>
            ) : loadError ? (
              <p
                role="alert"
                className="rounded-xl border border-white/12 bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-[#D4D4D8]"
              >
                {loadError}
              </p>
            ) : admins.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-3 py-2.5 text-xs text-[#71717A]">
                No admins found.
              </p>
            ) : (
              <ul
                className="space-y-1.5"
                aria-label="Current admins"
                data-testid="admin-access-list"
              >
                {admins.map((entry) => {
                  const isConfirming = confirmRevokeId === entry.userId;
                  const isRevoking = revokingId === entry.userId;
                  const allowRemove = !entry.isSelf && canRevokeAdmin(currentUserId, entry.userId);

                  return (
                    <li
                      key={entry.userId}
                      data-testid={entry.isSelf ? 'admin-row-self' : 'admin-row-other'}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <p className="truncate text-xs font-medium text-white">
                            {entry.displayName || entry.email}
                          </p>
                          {entry.isSelf && (
                            <span
                              data-testid="admin-self-badge"
                              className="inline-flex h-4 shrink-0 items-center rounded-full border border-white/25 bg-white/10 px-1.5 text-[10px] font-medium text-white"
                            >
                              You
                            </span>
                          )}
                        </div>
                        {entry.displayName && (
                          <p className="truncate text-[11px] text-[#A1A1AA]">{entry.email}</p>
                        )}
                      </div>

                      {allowRemove && (
                        <div className="flex shrink-0 items-center gap-1">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => void handleConfirmRevoke(entry)}
                                className="inline-flex h-7 items-center rounded-lg border border-rose-500/40 bg-rose-600 px-2 text-[11px] font-semibold text-white transition-colors duration-[180ms] hover:bg-rose-500 disabled:opacity-50"
                              >
                                {isRevoking ? 'Removing…' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                                className="inline-flex h-7 items-center rounded-lg border border-white/12 bg-white/[0.04] px-2 text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={revokingId !== null}
                              onClick={() => {
                                setActionError(null);
                                setActionFeedback(null);
                                setConfirmRevokeId(entry.userId);
                              }}
                              className="inline-flex h-7 items-center rounded-lg border border-white/12 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#D4D4D8] transition-colors duration-[180ms] hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
