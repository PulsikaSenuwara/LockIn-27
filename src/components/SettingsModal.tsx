import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  LogOut,
  Music2,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { UseSpotifyAuthResult } from '../hooks/useSpotify';
import type { UseSupabaseAuthResult } from '../hooks/useSupabaseAuth';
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
import type {
  AppSettings,
  BackgroundMode,
  PinnedPlaylist,
  SweepTint,
  TopicMedium,
} from '../types/lockin';

interface SettingsModalProps {
  open: boolean;
  focusSection?: 'homeCards' | null;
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
  focusSection = null,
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
  const homeCardsSectionRef = useRef<HTMLDivElement | null>(null);
  const deepLinkCleanupRef = useRef<(() => void) | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [playlistInput, setPlaylistInput] = useState('');
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [widgetLabel, setWidgetLabel] = useState('Android Home Widget');
  const [widgetBusy, setWidgetBusy] = useState(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const [freshRawToken, setFreshRawToken] = useState<string | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    return () => {
      deepLinkCleanupRef.current?.();
      deepLinkCleanupRef.current = null;
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open || focusSection !== 'homeCards') return;
    const timerId = window.setTimeout(() => {
      homeCardsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timerId);
  }, [open, focusSection]);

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
            className="obsidian-glass max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] p-6 sm:p-7 will-change-transform"
          >
            <div className="flex items-center justify-between gap-4">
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

            <div className="mt-6 space-y-5">
              {/* 1. Syllabus unit medium */}
              <div className="flex items-center justify-between gap-4">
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

              {/* 2. Sweep Transition Tint */}
              <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
                <div>
                  <p className="text-sm font-medium text-white">Sweep Transition Tint</p>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">
                    Optical wave &amp; flare tint for page sweeps.
                  </p>
                </div>
                <MonochromeTabs
                  aria-label="Sweep transition tint"
                  value={settings.sweepTint}
                  onValueChange={(v) =>
                    onUpdateSettings({ sweepTint: v as SweepTint })
                  }
                  size="sm"
                  options={[
                    { value: 'monochrome', label: 'Monochrome' },
                    { value: 'blue', label: 'Blue Lens' },
                  ]}
                />
              </div>

              {/* 3. Background Mode */}
              <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
                <div>
                  <p className="text-sm font-medium text-white">Background Mode</p>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">
                    Fluid monochrome waves or deep-space starfield.
                  </p>
                </div>
                <MonochromeTabs
                  aria-label="Background mode"
                  value={settings.bgMode}
                  onValueChange={(v) =>
                    onUpdateSettings({ bgMode: v as BackgroundMode })
                  }
                  size="sm"
                  options={[
                    { value: 'fluid', label: 'Fluid' },
                    { value: 'galaxy', label: 'Galaxy' },
                  ]}
                />
              </div>

              {/* 4. Cursor Spaceship (desktop pointer only) */}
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

              {/* 5. Home Dashboard Cards */}
              <div
                ref={homeCardsSectionRef}
                data-testid="settings-home-cards-section"
                className={`border-t border-white/[0.08] pt-5 ${
                  focusSection === 'homeCards'
                    ? 'rounded-2xl bg-white/[0.03] px-3.5 pb-3.5 -mx-3.5 border border-white/14'
                    : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <LayoutGrid className="h-4 w-4 text-[#A1A1AA]" />
                  <p className="text-sm font-medium text-white">Home Dashboard Cards</p>
                </div>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Choose which cards appear below the countdown and subject buttons.
                </p>

                <div className="mt-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-[#E4E4E7]">Worked Hours Graph</span>
                    <MonochromeTabs
                      aria-label="Show Worked Hours Graph on Home Dashboard"
                      value={settings.homeCards.workedHours ? 'on' : 'off'}
                      onValueChange={(v) =>
                        onUpdateSettings({
                          homeCards: { ...settings.homeCards, workedHours: v === 'on' },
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
                    <span className="text-xs font-medium text-[#E4E4E7]">Consistency Heatmap</span>
                    <MonochromeTabs
                      aria-label="Show Consistency Heatmap on Home Dashboard"
                      value={settings.homeCards.heatmap ? 'on' : 'off'}
                      onValueChange={(v) =>
                        onUpdateSettings({
                          homeCards: { ...settings.homeCards, heatmap: v === 'on' },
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
                    <span className="text-xs font-medium text-[#E4E4E7]">To-Do List</span>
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
                </div>
              </div>

              {/* 6. Editable 2027 A/L Exam Date */}
              <div className="border-t border-white/[0.08] pt-5">
                <label htmlFor="settings-exam-date" className="block text-sm font-medium text-white">
                  2027 A/L Exam Date
                </label>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Countdown calculated in Asia/Colombo (+05:30).
                </p>
                <input
                  id="settings-exam-date"
                  type="date"
                  value={settings.examDate}
                  onChange={(e) => {
                    if (e.target.value) onUpdateSettings({ examDate: e.target.value });
                  }}
                  className="mt-2.5 h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white tabular-nums transition-colors duration-[180ms] focus:border-white/30 focus:outline-none"
                />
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

              {/* 7. Android Home Widget API Token (SHA-256 Hash Only) */}
              <div
                data-testid="settings-widget-token-section"
                className="border-t border-white/[0.08] pt-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#A1A1AA]" />
                    <p className="text-sm font-medium text-white">Android Widget API Token</p>
                  </div>
                  <span className="font-mono text-[10px] text-[#71717A]">/api/widget-summary</span>
                </div>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  Generates a 1-time secret token for the native Capacitor Android widget. Only its
                  SHA-256 hash is stored in Supabase.
                </p>

                {!supabaseAuth.configured || !supabaseAuth.user ? (
                  <p className="mt-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-[#A1A1AA]">
                    {supabaseAuth.configured
                      ? 'Sign in above to generate and manage Android Widget API tokens.'
                      : 'Configure Supabase and sign in to enable cloud Android Widget API tokens.'}
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setWidgetBusy(true);
                        setWidgetError(null);
                        setFreshRawToken(null);
                        const res = await supabaseAuth.generateWidgetToken(widgetLabel);
                        setWidgetBusy(false);
                        if ('rawToken' in res) {
                          setFreshRawToken(res.rawToken);
                          setWidgetLabel('Android Home Widget');
                        } else {
                          setWidgetError(res.error);
                        }
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={widgetLabel}
                        onChange={(e) => setWidgetLabel(e.target.value)}
                        placeholder="Device label (e.g. Pixel 9)"
                        aria-label="Widget token label"
                        maxLength={60}
                        className="h-9 min-w-0 flex-1 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs text-white placeholder:text-[#52525B] focus:border-white/30 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={widgetBusy}
                        className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-white px-3.5 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
                      >
                        {widgetBusy ? 'Creating…' : 'Generate'}
                      </button>
                    </form>

                    {widgetError && (
                      <p role="alert" className="text-xs text-[#D4D4D8]">
                        {widgetError}
                      </p>
                    )}

                    {freshRawToken && (
                      <div className="rounded-xl border border-white/25 bg-white/[0.07] p-3">
                        <p className="text-[11px] font-semibold text-white">
                          Copy token now — shown once only
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <code className="min-w-0 flex-1 truncate rounded-lg bg-[#0A0A0C] px-2.5 py-1.5 font-mono text-[11px] text-white">
                            {freshRawToken}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(freshRawToken).catch(() => {});
                              setTokenCopied(true);
                              if (copiedTimerRef.current !== null) {
                                window.clearTimeout(copiedTimerRef.current);
                              }
                              copiedTimerRef.current = window.setTimeout(() => {
                                copiedTimerRef.current = null;
                                setTokenCopied(false);
                              }, 2000);
                            }}
                            aria-label="Copy generated widget token"
                            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-[11px] font-medium text-white hover:bg-white/18"
                          >
                            {tokenCopied ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{tokenCopied ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {supabaseAuth.widgetTokens.length > 0 && (
                      <ul className="space-y-1.5" aria-label="Widget API tokens">
                        {supabaseAuth.widgetTokens.map((tok) => {
                          const revoked = Boolean(tok.revokedAt);
                          return (
                            <li
                              key={tok.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p
                                  className={`truncate text-xs font-medium ${
                                    revoked ? 'text-[#71717A] line-through' : 'text-white'
                                  }`}
                                >
                                  {tok.label}
                                </p>
                                <p className="text-[10px] text-[#71717A] tabular-nums">
                                  {revoked ? 'Revoked' : 'Active'} ·{' '}
                                  {tok.createdAt.slice(0, 10)}
                                </p>
                              </div>
                              {!revoked && (
                                <button
                                  type="button"
                                  onClick={() => void supabaseAuth.revokeWidgetToken(tok.id)}
                                  className="inline-flex h-7 items-center rounded-lg border border-white/12 px-2.5 text-[11px] text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
                                >
                                  Revoke
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>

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

              {/* 5. Hosted PWA Install Prompt (auto-hidden in standalone mode) */}
              {!isInstalled && (isInstallable || isIOS) && (
                <div className="border-t border-white/[0.08] pt-5">
                  {isInstallable ? (
                    <button
                      type="button"
                      onClick={() => void install()}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                    >
                      <Smartphone className="h-4 w-4" />
                      <span>Install LockIn 27 App</span>
                    </button>
                  ) : (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowIosGuide((v) => !v)}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/12"
                      >
                        <Smartphone className="h-4 w-4" />
                        <span>Install on iOS Safari</span>
                      </button>
                      {showIosGuide && (
                        <p className="mt-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs leading-relaxed text-[#A1A1AA]">
                          1. Tap the Share button in Safari.
                          <br />
                          2. Scroll down and tap Add to Home Screen.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
