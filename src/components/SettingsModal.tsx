import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  Cloud,
  Download,
  ExternalLink,
  LayoutGrid,
  LogOut,
  Music2,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AdminAccessSection } from './AdminAccessSection';
import { InstallAppModal } from './InstallAppModal';
import { MonochromeTabs } from './MonochromeTabs';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { UseSpotifyAuthResult } from '../hooks/useSpotify';
import type { UseSupabaseAuthResult } from '../hooks/useSupabaseAuth';
import { shouldShowAdminAccessSection } from '../lib/adminAccess';
import { validateDisplayName } from '../lib/authValidation';
import {
  BACKDROP_VARIANTS,
  MODAL_VARIANTS,
  TRANSITION_PANEL,
} from '../lib/motion';
import {
  formatSpotifyDiagnostic,
  launchSpotifyPlaylistDeepLink,
  parseSpotifyPlaylistInput,
} from '../lib/spotify';
import {
  DEFAULT_HOME_CARD_ORDER,
  reorderHomeCardSection,
  sanitizeHomeCardOrder,
} from '../lib/storage';
import type {
  AppSettings,
  HomeCardSectionId,
  PinnedPlaylist,
  TopicMedium,
} from '../types/lockin';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  pinnedPlaylists: PinnedPlaylist[];
  spotify: UseSpotifyAuthResult;
  supabaseAuth: UseSupabaseAuthResult;
  onOpenAuthModal: () => void;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddPinnedPlaylist: (name: string, playlistId: string) => void;
  onRemovePinnedPlaylist: (id: string) => void;
  onReorderPinnedPlaylist: (id: string, direction: 'up' | 'down') => void;
  onExportJson: () => void;
  onImportJson: (rawJson: string) => { valid: boolean; error?: string };
}

export function SettingsModal({
  open,
  settings,
  pinnedPlaylists,
  spotify,
  supabaseAuth,
  onOpenAuthModal,
  onClose,
  onUpdateSettings,
  onAddPinnedPlaylist,
  onRemovePinnedPlaylist,
  onReorderPinnedPlaylist,
  onExportJson,
  onImportJson,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const deepLinkCleanupRef = useRef<(() => void) | null>(null);
  const widgetNoticeTimerRef = useRef<number | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [playlistInput, setPlaylistInput] = useState('');
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [widgetAction, setWidgetAction] = useState<'refresh' | 'reset' | null>(null);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState<string>(supabaseAuth.displayName ?? '');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (!open) {
      setInstallModalOpen(false);
      setNameFeedback(null);
      setNameError(null);
    } else {
      setNameInput(supabaseAuth.displayName ?? '');
    }
  }, [open, supabaseAuth.displayName]);

  const handleSaveDisplayName = async (e: FormEvent) => {
    e.preventDefault();
    setNameFeedback(null);
    setNameError(null);
    const check = validateDisplayName(nameInput);
    if (!check.valid) {
      setNameError(check.error);
      return;
    }
    setNameSaving(true);
    try {
      const res = await supabaseAuth.updateDisplayName(check.name);
      if (res.ok) {
        setNameInput(res.displayName);
        setNameFeedback('Name saved.');
      } else {
        setNameError(res.error);
      }
    } finally {
      setNameSaving(false);
    }
  };

  useEffect(() => {
    return () => {
      deepLinkCleanupRef.current?.();
      deepLinkCleanupRef.current = null;
      if (widgetNoticeTimerRef.current !== null) {
        window.clearTimeout(widgetNoticeTimerRef.current);
      }
    };
  }, []);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportJson(text);
      setImportFeedback(
        res.valid ? 'Backup imported successfully.' : res.error || 'Import failed.',
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleAddPlaylistSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = playlistName.trim();
    const parsedId = parseSpotifyPlaylistInput(playlistInput);
    if (!cleanedName) {
      setPlaylistError('Enter a short playlist label.');
      return;
    }
    if (!parsedId) {
      setPlaylistError(
        'Enter a valid Spotify playlist URL (open.spotify.com/playlist/...), URI (spotify:playlist:...), or 22-character ID.',
      );
      return;
    }
    if (pinnedPlaylists.some((p) => p.playlistId === parsedId)) {
      setPlaylistError('This playlist is already pinned.');
      return;
    }
    onAddPinnedPlaylist(cleanedName, parsedId);
    setPlaylistName('');
    setPlaylistInput('');
    setPlaylistError(null);
  };

  const tierLabel =
    spotify.tier === 'premium'
      ? 'Premium'
      : spotify.tier === 'free'
        ? 'Free'
        : 'Not connected';

  return (
    <>
      <AnimatePresence>
      {open && (
        <motion.div
          key="settings-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          variants={BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="hidden"
          transition={TRANSITION_PANEL}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="settings-modal-panel"
            variants={MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            transition={TRANSITION_PANEL}
            className="obsidian-glass flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-[28px] will-change-transform"
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4 sm:px-7 sm:py-5">
              <h2 id="settings-modal-title" className="text-xl font-bold tracking-tight text-white">
                Settings
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Settings"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 sm:px-7 sm:py-6">
              {/* 1. Syllabus unit medium */}
              {/* 0. Display Name (shown in Dashboard greeting) */}
              <div data-testid="settings-display-name-section">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-[#A1A1AA]" />
                  <label htmlFor="settings-display-name" className="text-sm font-medium text-white">
                    Display Name
                  </label>
                </div>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Shown in your Dashboard greeting above the countdown.
                </p>
                <form onSubmit={handleSaveDisplayName} noValidate className="mt-2.5 flex gap-2">
                  <input
                    id="settings-display-name"
                    data-testid="settings-display-name-input"
                    type="text"
                    maxLength={60}
                    autoComplete="name"
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (nameError) setNameError(null);
                      if (nameFeedback) setNameFeedback(null);
                    }}
                    placeholder="Enter your name"
                    className="h-10 min-w-0 flex-1 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="settings-save-name-btn"
                    disabled={nameSaving}
                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
                  >
                    {nameSaving ? 'Saving…' : 'Save'}
                  </button>
                </form>
                {nameError && (
                  <p role="alert" className="mt-2 text-xs text-[#E4E4E7]">
                    {nameError}
                  </p>
                )}
                {nameFeedback && (
                  <p role="status" className="mt-2 text-xs text-[#A1A1AA]">
                    {nameFeedback}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
                <div>
                  <p className="text-sm font-medium text-white">Syllabus Unit Medium</p>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">
                    Applies only to the 35 official unit titles.
                  </p>
                </div>
                <MonochromeTabs
                  aria-label="Syllabus unit medium"
                  value={settings.topicMedium}
                  onValueChange={(v) =>
                    onUpdateSettings({ topicMedium: v as TopicMedium, hasSelectedMedium: true })
                  }
                  size="sm"
                  options={[
                    { value: 'en', label: 'English' },
                    { value: 'si', label: 'Sinhala' },
                  ]}
                />
              </div>

              {/* 2. Cursor Spaceship (desktop pointer only) */}
              <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
                <div>
                  <p className="text-sm font-medium text-white">Cursor Spaceship</p>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">
                    Subtle monochrome pointer craft (desktop only).
                  </p>
                </div>
                <MonochromeTabs
                  aria-label="Cursor spaceship"
                  value={settings.cursorShip ? 'on' : 'off'}
                  onValueChange={(v) =>
                    onUpdateSettings({ cursorShip: v === 'on' })
                  }
                  size="sm"
                  options={[
                    { value: 'off', label: 'Off' },
                    { value: 'on', label: 'On' },
                  ]}
                />
              </div>

              {/* 3. Home Dashboard Cards (Reorderable below pinned Subjects) */}
              <div
                data-testid="settings-home-cards-section"
                className="border-t border-white/[0.08] pt-5"
              >
                {(() => {
                  const orderedCards = sanitizeHomeCardOrder(settings.homeCardOrder);
                  const isDefaultOrder = orderedCards.every(
                    (id, idx) => id === DEFAULT_HOME_CARD_ORDER[idx],
                  );
                  const moveCard = (id: HomeCardSectionId, dir: 'up' | 'down') => {
                    const nextOrder = reorderHomeCardSection(orderedCards, id, dir);
                    onUpdateSettings({ homeCardOrder: nextOrder });
                  };

                  return (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <LayoutGrid className="h-4 w-4 text-[#A1A1AA]" />
                          <p className="text-sm font-medium text-white">Home Dashboard Cards</p>
                        </div>
                        <button
                          type="button"
                          data-testid="reset-home-card-order-btn"
                          disabled={isDefaultOrder}
                          onClick={() =>
                            onUpdateSettings({ homeCardOrder: [...DEFAULT_HOME_CARD_ORDER] })
                          }
                          className="text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white disabled:cursor-default disabled:opacity-35"
                        >
                          Reset Order
                        </button>
                      </div>
                      <p className="mt-0.5 text-xs text-[#A1A1AA]">
                        Countdown and Subjects stay pinned at the top. Reorder or toggle the cards
                        below.
                      </p>

                      {/* Pinned Countdown visibility toggle (fixed above Subjects) */}
                      <div
                        data-testid="settings-card-row-countdown"
                        className="mt-3.5 flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-xs font-medium text-[#E4E4E7]">
                            Exam Countdown
                          </span>
                          <span className="text-[10px] font-medium tracking-[0.04em] text-[#71717A] uppercase">
                            Pinned
                          </span>
                        </div>
                        <MonochromeTabs
                          aria-label="Show Exam Countdown on Home Dashboard"
                          value={settings.homeCards.countdown ? 'on' : 'off'}
                          onValueChange={(v) =>
                            onUpdateSettings({
                              homeCards: { ...settings.homeCards, countdown: v === 'on' },
                            })
                          }
                          size="sm"
                          options={[
                            { value: 'off', label: 'Off' },
                            { value: 'on', label: 'On' },
                          ]}
                        />
                      </div>

                      <div className="mt-2.5 space-y-2.5" data-testid="settings-home-card-order-list">
                        {orderedCards.map((sectionId, idx) => {
                          const canMoveUp = idx > 0;
                          const canMoveDown = idx < orderedCards.length - 1;

                          if (sectionId === 'analytics') {
                            return (
                              <div
                                key="analytics"
                                data-testid="settings-card-row-analytics"
                                className="rounded-xl border border-white/[0.08] bg-white/[0.025] px-2.5 py-2"
                              >
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <div className="flex shrink-0 items-center gap-0.5">
                                      <button
                                        type="button"
                                        disabled={!canMoveUp}
                                        onClick={() => moveCard('analytics', 'up')}
                                        aria-label="Move Analytics Row up"
                                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white disabled:opacity-25"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canMoveDown}
                                        onClick={() => moveCard('analytics', 'down')}
                                        aria-label="Move Analytics Row down"
                                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white disabled:opacity-25"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                    <span className="truncate text-xs font-medium text-[#E4E4E7]">
                                      Analytics Row
                                    </span>
                                  </div>
                                  <span className="text-[11px] text-[#71717A]">Side-by-side</span>
                                </div>

                                <div className="mt-2 space-y-2 border-t border-white/[0.06] pt-2 pl-2">
                                  <div className="flex items-center justify-between gap-3">
                                    <span className="text-xs text-[#A1A1AA]">
                                      Worked Hours Graph
                                    </span>
                                    <MonochromeTabs
                                      aria-label="Show Worked Hours Graph on Home Dashboard"
                                      value={settings.homeCards.workedHours ? 'on' : 'off'}
                                      onValueChange={(v) =>
                                        onUpdateSettings({
                                          homeCards: {
                                            ...settings.homeCards,
                                            workedHours: v === 'on',
                                          },
                                        })
                                      }
                                      size="sm"
                                      options={[
                                        { value: 'off', label: 'Off' },
                                        { value: 'on', label: 'On' },
                                      ]}
                                    />
                                  </div>

                                  <div className="flex items-center justify-between gap-3">
                                    <span className="text-xs text-[#A1A1AA]">
                                      Consistency Heatmap
                                    </span>
                                    <MonochromeTabs
                                      aria-label="Show Consistency Heatmap on Home Dashboard"
                                      value={settings.homeCards.heatmap ? 'on' : 'off'}
                                      onValueChange={(v) =>
                                        onUpdateSettings({
                                          homeCards: {
                                            ...settings.homeCards,
                                            heatmap: v === 'on',
                                          },
                                        })
                                      }
                                      size="sm"
                                      options={[
                                        { value: 'off', label: 'Off' },
                                        { value: 'on', label: 'On' },
                                      ]}
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div
                              key="todos"
                              data-testid="settings-card-row-todos"
                              className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.025] px-2.5 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <div className="flex shrink-0 items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={!canMoveUp}
                                    onClick={() => moveCard('todos', 'up')}
                                    aria-label="Move To-Do List up"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white disabled:opacity-25"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!canMoveDown}
                                    onClick={() => moveCard('todos', 'down')}
                                    aria-label="Move To-Do List down"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white disabled:opacity-25"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <span className="truncate text-xs font-medium text-[#E4E4E7]">
                                  To-Do List
                                </span>
                              </div>
                              <MonochromeTabs
                                aria-label="Show To-Do List on Home Dashboard"
                                value={settings.homeCards.todos ? 'on' : 'off'}
                                onValueChange={(v) =>
                                  onUpdateSettings({
                                    homeCards: { ...settings.homeCards, todos: v === 'on' },
                                  })
                                }
                                size="sm"
                                options={[
                                  { value: 'off', label: 'Off' },
                                  { value: 'on', label: 'On' },
                                ]}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* 5. Audio & Spotify */}
              <div
                data-testid="settings-spotify-section"
                className="border-t border-white/[0.08] pt-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Music2 className="h-4 w-4 text-[#A1A1AA]" />
                    <p className="text-sm font-medium text-white">Audio &amp; Spotify</p>
                  </div>
                  <span
                    data-testid="spotify-tier-badge"
                    className={`inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium ${
                      spotify.tier === 'premium'
                        ? 'border-white/30 bg-white/12 text-white'
                        : spotify.tier === 'free'
                          ? 'border-white/15 bg-white/[0.05] text-[#D4D4D8]'
                          : 'border-white/10 bg-white/[0.03] text-[#A1A1AA]'
                    }`}
                  >
                    {tierLabel}
                  </span>
                </div>

                {!spotify.configured && spotify.tier === 'disconnected' ? (
                  <p className="mt-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-[#A1A1AA]">
                    Spotify Client ID not configured yet — offline ambient &amp; deep-link launchers
                    still work.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 truncate text-xs text-[#A1A1AA]">
                        {spotify.tier === 'disconnected'
                          ? 'Control your installed Spotify app directly from Study Mode.'
                          : spotify.profile?.displayName
                            ? `Connected as ${spotify.profile.displayName}`
                            : 'Connected via Spotify PKCE'}
                      </p>
                      {spotify.tier === 'disconnected' ? (
                        <button
                          type="button"
                          disabled={spotify.connecting}
                          onClick={() => void spotify.connect()}
                          className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-white px-3.5 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
                        >
                          {spotify.connecting ? 'Connecting…' : 'Connect Spotify'}
                        </button>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={spotify.checking}
                            onClick={() => void spotify.recheckTier()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#D4D4D8] transition-colors duration-[180ms] hover:border-white/25 hover:text-white disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${spotify.checking ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            <span>{spotify.checking ? 'Checking…' : 'Re-check Tier'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={spotify.disconnect}
                            className="inline-flex h-8 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
                          >
                            Disconnect
                          </button>
                        </div>
                      )}
                    </div>

                    {spotify.tier !== 'disconnected' && (
                      <p
                        data-testid="spotify-diagnostic-status"
                        className="truncate font-mono text-[11px] text-[#71717A]"
                        title={formatSpotifyDiagnostic(spotify.lastCheck)}
                      >
                        {formatSpotifyDiagnostic(spotify.lastCheck)}
                      </p>
                    )}

                    {spotify.error && (
                      <p role="alert" className="text-xs text-[#D4D4D8]">
                        {spotify.error}
                      </p>
                    )}

                    {/* Premium-only Auto-sync with Study Timer */}
                    {spotify.tier === 'premium' && (
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <div>
                          <p className="text-xs font-medium text-white">
                            Auto-sync with Study Timer
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                            Pause/resume Spotify with your focus timer.
                          </p>
                        </div>
                        <MonochromeTabs
                          aria-label="Auto-sync playback with Study Timer"
                          value={settings.spotifyAutoSync ? 'on' : 'off'}
                          onValueChange={(v) =>
                            onUpdateSettings({ spotifyAutoSync: v === 'on' })
                          }
                          size="sm"
                          options={[
                            { value: 'off', label: 'Off' },
                            { value: 'on', label: 'On' },
                          ]}
                        />
                      </div>
                    )}

                    {/* Optional desaturated monochrome art toggle when connected */}
                    {spotify.tier !== 'disconnected' && (
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <div>
                          <p className="text-xs font-medium text-white">Album Art Style</p>
                          <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                            Keep Study Mode pure monochrome or muted color.
                          </p>
                        </div>
                        <MonochromeTabs
                          aria-label="Spotify album art style"
                          value={settings.spotifyMonochromeArt ? 'mono' : 'color'}
                          onValueChange={(v) =>
                            onUpdateSettings({ spotifyMonochromeArt: v === 'mono' })
                          }
                          size="sm"
                          options={[
                            { value: 'mono', label: 'Mono' },
                            { value: 'color', label: 'Color' },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Pinned Study Playlists Manager */}
                <div className="mt-4">
                  <p className="text-xs font-medium text-white">Pinned Study Playlists</p>
                  <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                    Launch in one tap from Study Mode (remote play on Premium, app deep link on
                    Free).
                  </p>

                  <form onSubmit={handleAddPlaylistSubmit} className="mt-2.5 space-y-2">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={playlistName}
                        onChange={(e) => {
                          setPlaylistName(e.target.value);
                          if (playlistError) setPlaylistError(null);
                        }}
                        placeholder="Playlist name"
                        aria-label="Pinned playlist name"
                        maxLength={80}
                        className="h-9 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={playlistInput}
                        onChange={(e) => {
                          setPlaylistInput(e.target.value);
                          if (playlistError) setPlaylistError(null);
                        }}
                        placeholder="open.spotify.com/playlist/... or URI"
                        aria-label="Spotify playlist URL, URI, or ID"
                        className="h-9 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/16"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Pin Playlist</span>
                    </button>
                  </form>

                  {playlistError && (
                    <p role="alert" className="mt-2 text-[11px] text-[#D4D4D8]">
                      {playlistError}
                    </p>
                  )}

                  {pinnedPlaylists.length === 0 ? (
                    <p className="mt-2.5 rounded-xl border border-dashed border-white/10 px-3 py-2.5 text-[11px] leading-relaxed text-[#71717A]">
                      No pinned playlists yet. Paste any Spotify playlist link, URI, or ID above.
                    </p>
                  ) : (
                    <ul className="mt-2.5 space-y-1.5" aria-label="Pinned study playlists">
                      {pinnedPlaylists.map((pl, index) => (
                        <li
                          key={pl.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-white">{pl.name}</p>
                            <p className="truncate font-mono text-[10px] text-[#71717A]">
                              spotify:playlist:{pl.playlistId}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => onReorderPinnedPlaylist(pl.id, 'up')}
                              aria-label={`Move ${pl.name} up`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={index === pinnedPlaylists.length - 1}
                              onClick={() => onReorderPinnedPlaylist(pl.id, 'down')}
                              aria-label={`Move ${pl.name} down`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deepLinkCleanupRef.current?.();
                                deepLinkCleanupRef.current = launchSpotifyPlaylistDeepLink(
                                  pl.playlistId,
                                );
                              }}
                              aria-label={`Open ${pl.name} in Spotify`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemovePinnedPlaylist(pl.id)}
                              aria-label={`Remove ${pl.name}`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* 6. Cloud Account (Supabase Open Registration) */}
              <div
                data-testid="settings-supabase-section"
                className="border-t border-white/[0.08] pt-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-[#A1A1AA]" />
                    <p className="text-sm font-medium text-white">Cloud Sync &amp; Account</p>
                  </div>
                  <span
                    data-testid="supabase-status-badge"
                    className={`inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium ${
                      supabaseAuth.user
                        ? 'border-white/30 bg-white/12 text-white'
                        : 'border-white/10 bg-white/[0.03] text-[#A1A1AA]'
                    }`}
                  >
                    {supabaseAuth.user
                      ? supabaseAuth.isAdmin
                        ? 'Synced · Admin'
                        : 'Synced'
                      : 'Local-only'}
                  </span>
                </div>

                {supabaseAuth.user ? (
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white">
                        {supabaseAuth.user.email}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                        Private progress synced with strict row-level security.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        void supabaseAuth.signOut();
                      }}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-xs font-medium text-[#D4D4D8] transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-[#A1A1AA]">
                      {supabaseAuth.configured
                        ? 'Browsing offline in local-only mode. Sign in or create an account to sync across devices and access shared Wiwarana PDFs.'
                        : 'Supabase credentials not configured yet — running safely in local-only mode using browser storage.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuthModal();
                      }}
                      className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                    >
                      Sign In / Create Account
                    </button>
                  </div>
                )}
              </div>

              {/* 6b. Admin Access Management (Strictly visible to verified public.app_admins only) */}
              {shouldShowAdminAccessSection({
                supabaseConfigured: supabaseAuth.configured,
                isAuthenticated: Boolean(supabaseAuth.user),
                isAdmin: supabaseAuth.isAdmin,
              }) &&
                supabaseAuth.user && (
                  <AdminAccessSection
                    open={open}
                    currentUserId={supabaseAuth.user.id}
                    isAdmin={supabaseAuth.isAdmin}
                    supabaseConfigured={supabaseAuth.configured}
                  />
                )}

              {/* 7. Native Android Home Widget Status (Capacitor Android APK only) */}
              {supabaseAuth.isNativeWidgetHost && (
                <div
                  data-testid="settings-android-widget-row"
                  className="border-t border-white/[0.08] pt-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          supabaseAuth.user && supabaseAuth.widgetConnected
                            ? 'bg-white'
                            : 'bg-[#52525B]'
                        }`}
                      />
                      <p className="truncate text-xs font-medium text-white">
                        Android Widget ·{' '}
                        <span className="font-normal text-[#A1A1AA]">
                          {!supabaseAuth.user
                            ? 'Sign in to connect'
                            : supabaseAuth.widgetSyncing || widgetAction === 'reset'
                              ? 'Syncing…'
                              : widgetNotice
                                ? widgetNotice
                                : supabaseAuth.widgetConnected
                                  ? 'Connected'
                                  : 'Pending sync'}
                        </span>
                      </p>
                    </div>

                    {supabaseAuth.user && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={widgetAction !== null || supabaseAuth.widgetSyncing}
                          onClick={async () => {
                            setWidgetAction('refresh');
                            const ok = await supabaseAuth.refreshAndroidWidget();
                            setWidgetAction(null);
                            if (ok) {
                              setWidgetNotice('Refreshed');
                              if (widgetNoticeTimerRef.current !== null) {
                                window.clearTimeout(widgetNoticeTimerRef.current);
                              }
                              widgetNoticeTimerRef.current = window.setTimeout(() => {
                                widgetNoticeTimerRef.current = null;
                                setWidgetNotice(null);
                              }, 2000);
                            }
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#D4D4D8] transition-colors duration-[180ms] hover:border-white/25 hover:text-white disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${widgetAction === 'refresh' ? 'animate-spin' : ''}`}
                          />
                          <span>Refresh Widget</span>
                        </button>
                        <button
                          type="button"
                          disabled={widgetAction !== null || supabaseAuth.widgetSyncing}
                          onClick={async () => {
                            setWidgetAction('reset');
                            const ok = await supabaseAuth.resetAndroidWidgetToken();
                            setWidgetAction(null);
                            setWidgetNotice(ok ? 'Token rotated' : 'Retry when online');
                            if (widgetNoticeTimerRef.current !== null) {
                              window.clearTimeout(widgetNoticeTimerRef.current);
                            }
                            widgetNoticeTimerRef.current = window.setTimeout(() => {
                              widgetNoticeTimerRef.current = null;
                              setWidgetNotice(null);
                            }, 2500);
                          }}
                          className="inline-flex h-7 items-center rounded-lg border border-white/12 px-2.5 text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white disabled:opacity-50"
                        >
                          Reset Widget Token
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 8. Export / Import JSON backup */}
              <div className="border-t border-white/[0.08] pt-5">
                <p className="text-sm font-medium text-white">Local Data Backup</p>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Export or restore sessions, tasks, syllabus states, MCQs, logs, resources,
                  Wiwarana mappings, pinned playlists, and audio preferences as JSON.
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={onExportJson}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/18"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/12"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import JSON</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileChange}
                    className="hidden"
                    aria-label="Import backup JSON file"
                  />
                </div>

                {importFeedback && (
                  <p className="mt-2.5 text-xs text-[#D4D4D8]" role="status">
                    {importFeedback}
                  </p>
                )}
              </div>

              {/* 9. Install LockIn 27 App (PWA / Android APK chooser — hidden inside native APK) */}
              {!supabaseAuth.isNativeWidgetHost && (
                <div className="border-t border-white/[0.08] pt-5">
                  <button
                    type="button"
                    data-testid="settings-install-app-btn"
                    onClick={() => setInstallModalOpen(true)}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Install LockIn 27 App</span>
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
      <InstallAppModal
        open={open && installModalOpen}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallPwa={install}
        onClose={() => setInstallModalOpen(false)}
      />
    </>
  );
}
