import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Disc3,
  ExternalLink,
  ListMusic,
  MonitorSpeaker,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SPRING_UI } from '../lib/motion';
import {
  fetchSpotifyDevices,
  fetchSpotifyPlayback,
  launchSpotifyPlaylistDeepLink,
  spotifyNext,
  spotifyPause,
  spotifyPlay,
  spotifyPrevious,
  spotifySetVolume,
  spotifyTransferDevice,
} from '../lib/spotify';
import type {
  AmbientPresetId,
  AudioSourceMode,
  PinnedPlaylist,
  SpotifyDevice,
  SpotifyPlaybackState,
  SpotifyTier,
} from '../types/lockin';

const AMBIENT_OPTIONS: readonly { value: AmbientPresetId; label: string }[] = [
  { value: 'off', label: 'Silent' },
  { value: 'rain', label: 'Soft Rain' },
  { value: 'brown', label: 'Brown Noise' },
  { value: 'hum', label: 'Quiet Hum' },
];

const POLL_INTERVAL_MS = 5000;

interface StudyAudioPillProps {
  audioSource: AudioSourceMode;
  onChangeAudioSource: (source: AudioSourceMode) => void;
  ambientPreset: AmbientPresetId;
  ambientVolume: number;
  onUpdateAmbient: (preset: AmbientPresetId, volume: number) => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onUnmute: () => void;
  spotifyTier: SpotifyTier;
  spotifyAutoSync: boolean;
  spotifyMonochromeArt: boolean;
  pinnedPlaylists: PinnedPlaylist[];
  isTimerRunning: boolean;
  sessionEndingSignal: number;
  onPopoverOpenChange?: (open: boolean) => void;
  closePopoverSignal?: number;
}

export function StudyAudioPill({
  audioSource,
  onChangeAudioSource,
  ambientPreset,
  ambientVolume,
  onUpdateAmbient,
  isMuted,
  onToggleMute,
  onUnmute,
  spotifyTier,
  spotifyAutoSync,
  spotifyMonochromeArt,
  pinnedPlaylists,
  isTimerRunning,
  sessionEndingSignal,
  onPopoverOpenChange,
  closePopoverSignal = 0,
}: StudyAudioPillProps) {
  const isSpotifyConnected = spotifyTier === 'premium' || spotifyTier === 'free';
  const isPremium = spotifyTier === 'premium';

  const [playback, setPlayback] = useState<SpotifyPlaybackState | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [activePopover, setActivePopover] = useState<'devices' | 'playlists' | null>(null);
  const [spotifyVolume, setSpotifyVolume] = useState<number>(60);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const pillContainerRef = useRef<HTMLDivElement | null>(null);
  const prevVolumeBeforeMuteRef = useRef<number>(60);
  const prevTimerRunningRef = useRef<boolean>(isTimerRunning);
  const prevEndingSignalRef = useRef<number>(sessionEndingSignal);
  const noticeTimerRef = useRef<number | null>(null);
  const volumeDebounceRef = useRef<number | null>(null);
  const refreshTimersRef = useRef<Set<number>>(new Set());
  const deepLinkCleanupRef = useRef<(() => void) | null>(null);

  const scheduleRefresh = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      refreshTimersRef.current.delete(id);
      fn();
    }, ms);
    refreshTimersRef.current.add(id);
  }, []);

  const showTransientNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setStatusNotice(null);
    }, 2600);
  }, []);

  // Notify parent when popover opens/closes (keeps idle fade paused while picking device/playlist)
  useEffect(() => {
    onPopoverOpenChange?.(activePopover !== null);
  }, [activePopover, onPopoverOpenChange]);

  // Close popover when parent handles an Android/browser back press
  useEffect(() => {
    if (closePopoverSignal > 0) {
      setActivePopover(null);
    }
  }, [closePopoverSignal]);

  // Cleanup all transient timers & deep link fallback listeners on unmount
  useEffect(() => {
    const refreshTimers = refreshTimersRef.current;
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      if (volumeDebounceRef.current !== null) window.clearTimeout(volumeDebounceRef.current);
      refreshTimers.forEach((id) => window.clearTimeout(id));
      refreshTimers.clear();
      deepLinkCleanupRef.current?.();
      deepLinkCleanupRef.current = null;
    };
  }, []);

  // Close popovers on outside pointerdown
  useEffect(() => {
    if (!activePopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (pillContainerRef.current && target && !pillContainerRef.current.contains(target)) {
        setActivePopover(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [activePopover]);

  // Close device popover automatically if tier downgrades to free/disconnected
  useEffect(() => {
    if (!isPremium && activePopover === 'devices') {
      setActivePopover(null);
    }
  }, [isPremium, activePopover]);

  const pollNowPlaying = useCallback(async () => {
    if (!isSpotifyConnected || (typeof document !== 'undefined' && document.hidden)) return;
    const res = await fetchSpotifyPlayback();
    if (res.ok) {
      setPlayback(res.data);
      if (res.data?.volumePercent !== null && res.data?.volumePercent !== undefined) {
        setSpotifyVolume(res.data.volumePercent);
        if (res.data.volumePercent > 0) {
          prevVolumeBeforeMuteRef.current = res.data.volumePercent;
        }
      }
    }
  }, [isSpotifyConnected]);

  // Gentle 5000ms polling ONLY while Study Mode is mounted, Spotify is connected, and tab is visible
  useEffect(() => {
    if (!isSpotifyConnected) {
      setPlayback(null);
      return;
    }

    let intervalId: number | null = null;
    const startPolling = () => {
      if (intervalId !== null || document.hidden) return;
      void pollNowPlaying();
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          void pollNowPlaying();
        }
      }, POLL_INTERVAL_MS);
    };

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        startPolling();
      }
    };

    startPolling();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isSpotifyConnected, pollNowPlaying]);

  // Premium auto-sync with Study Mode timer (pause on timer pause, resume on start/resume; fail silently if no device)
  useEffect(() => {
    const prev = prevTimerRunningRef.current;
    prevTimerRunningRef.current = isTimerRunning;
    if (!isPremium || !spotifyAutoSync || audioSource !== 'spotify') return;
    if (prev === isTimerRunning) return;

    if (isTimerRunning) {
      void spotifyPlay(playback?.deviceId).then((res) => {
        if (res.ok) void pollNowPlaying();
      });
    } else {
      void spotifyPause(playback?.deviceId).then((res) => {
        if (res.ok) void pollNowPlaying();
      });
    }
  }, [audioSource, isPremium, isTimerRunning, playback?.deviceId, pollNowPlaying, spotifyAutoSync]);

  // Pause Spotify cleanly on Finish Session when auto-sync is enabled
  useEffect(() => {
    if (sessionEndingSignal === prevEndingSignalRef.current) return;
    prevEndingSignalRef.current = sessionEndingSignal;
    if (isPremium && spotifyAutoSync && audioSource === 'spotify') {
      void spotifyPause(playback?.deviceId);
    }
  }, [audioSource, isPremium, playback?.deviceId, sessionEndingSignal, spotifyAutoSync]);

  // Sync M mute toggle with Spotify Connect volume when in Spotify Premium mode
  useEffect(() => {
    if (audioSource !== 'spotify' || !isPremium) return;
    if (isMuted) {
      if (spotifyVolume > 0) prevVolumeBeforeMuteRef.current = spotifyVolume;
      void spotifySetVolume(0, playback?.deviceId);
    } else {
      const restore = Math.max(10, prevVolumeBeforeMuteRef.current || 60);
      void spotifySetVolume(restore, playback?.deviceId);
    }
    // Intentionally trigger only when mute state or active source changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMuted, audioSource, isPremium]);

  const handleTogglePlayPause = async () => {
    if (!isPremium) return;
    const nextAction = playback?.isPlaying
      ? spotifyPause(playback.deviceId)
      : spotifyPlay(playback?.deviceId);
    const res = await nextAction;
    if (res.ok) {
      setPlayback((prev) => (prev ? { ...prev, isPlaying: !prev.isPlaying } : prev));
      scheduleRefresh(() => void pollNowPlaying(), 350);
    } else if (res.reason === 'no_device') {
      showTransientNotice('Open Spotify on a device first');
    }
  };

  const handleTrackStep = async (direction: 'prev' | 'next') => {
    if (!isPremium) return;
    const res =
      direction === 'next'
        ? await spotifyNext(playback?.deviceId)
        : await spotifyPrevious(playback?.deviceId);
    if (res.ok) {
      scheduleRefresh(() => void pollNowPlaying(), 400);
    } else if (res.reason === 'no_device') {
      showTransientNotice('Open Spotify on a device first');
    }
  };

  const handleSpotifyVolumeChange = (nextVal: number) => {
    setSpotifyVolume(nextVal);
    if (nextVal > 0) {
      prevVolumeBeforeMuteRef.current = nextVal;
      if (isMuted) onUnmute();
    }
    if (volumeDebounceRef.current !== null) {
      window.clearTimeout(volumeDebounceRef.current);
    }
    volumeDebounceRef.current = window.setTimeout(() => {
      volumeDebounceRef.current = null;
      void spotifySetVolume(nextVal, playback?.deviceId);
    }, 180);
  };

  const handleOpenDevices = async () => {
    if (!isPremium) return;
    const nextOpen = activePopover === 'devices' ? null : 'devices';
    setActivePopover(nextOpen);
    if (nextOpen === 'devices') {
      setDevicesLoading(true);
      const res = await fetchSpotifyDevices();
      setDevicesLoading(false);
      if (res.ok) setDevices(res.data);
    }
  };

  const handleSelectDevice = async (device: SpotifyDevice) => {
    setActivePopover(null);
    const res = await spotifyTransferDevice(device.id, true);
    if (res.ok) {
      showTransientNotice(`Switched to ${device.name}`);
      scheduleRefresh(() => void pollNowPlaying(), 450);
    } else if (res.reason === 'no_device') {
      showTransientNotice('Device unavailable');
    }
  };

  const handleLaunchPlaylist = async (playlist: PinnedPlaylist) => {
    setActivePopover(null);
    if (isPremium) {
      const res = await spotifyPlay(playback?.deviceId, `spotify:playlist:${playlist.playlistId}`);
      if (res.ok) {
        showTransientNotice(`Playing ${playlist.name}`);
        scheduleRefresh(() => void pollNowPlaying(), 450);
        return;
      }
      if (res.reason === 'premium_required') {
        // Tier auto-downgraded to Free; seamlessly fall through to deep link
      } else if (res.reason !== 'no_device') {
        showTransientNotice('Opening in Spotify app');
      }
    }
    deepLinkCleanupRef.current?.();
    deepLinkCleanupRef.current = launchSpotifyPlaylistDeepLink(playlist.playlistId);
  };

  const ambientPct = Math.round(((ambientVolume - 0.05) / 0.95) * 100);
  const spotifyVolPct = isMuted ? 0 : spotifyVolume;

  return (
    <div ref={pillContainerRef} className="relative mx-auto w-fit max-w-full">
      {/* Popover: Active Devices (Spotify Premium only) */}
      {activePopover === 'devices' && isPremium && (
        <div
          role="dialog"
          aria-label="Spotify Connect devices"
          className="obsidian-glass absolute bottom-full right-0 z-40 mb-2.5 w-64 rounded-2xl p-2.5"
        >
          <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
            Spotify Connect Devices
          </p>
          {devicesLoading ? (
            <p className="px-2 py-2 text-xs text-[#A1A1AA]">Scanning devices…</p>
          ) : devices.length === 0 ? (
            <p className="px-2 py-2 text-xs leading-relaxed text-[#A1A1AA]">
              No active Spotify devices found. Open your Spotify app on desktop or mobile.
            </p>
          ) : (
            <ul className="space-y-1">
              {devices.map((device) => (
                <li key={device.id}>
                  <button
                    type="button"
                    disabled={device.isRestricted}
                    onClick={() => void handleSelectDevice(device)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors duration-[180ms] ${
                      device.isActive
                        ? 'bg-white text-[#0A0A0C] font-semibold'
                        : 'text-[#D4D4D8] hover:bg-white/[0.08] hover:text-white'
                    } disabled:opacity-40`}
                  >
                    <span className="truncate">{device.name}</span>
                    <span
                      className={`shrink-0 text-[10px] ${
                        device.isActive ? 'text-[#0A0A0C]/70' : 'text-[#A1A1AA]'
                      }`}
                    >
                      {device.isActive ? 'Active' : device.type}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Popover: Pinned Playlists Quick Launcher */}
      {activePopover === 'playlists' && (
        <div
          role="dialog"
          aria-label="Pinned Spotify playlists"
          className="obsidian-glass absolute bottom-full right-0 z-40 mb-2.5 w-64 rounded-2xl p-2.5"
        >
          <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
            {isPremium ? 'Play on Spotify' : 'Open in Spotify App'}
          </p>
          {pinnedPlaylists.length === 0 ? (
            <p className="px-2 py-2 text-xs leading-relaxed text-[#A1A1AA]">
              No pinned playlists yet. Add your study playlists in Settings.
            </p>
          ) : (
            <ul className="max-h-52 space-y-1 overflow-y-auto">
              {pinnedPlaylists.map((pl) => (
                <li key={pl.id}>
                  <button
                    type="button"
                    onClick={() => void handleLaunchPlaylist(pl)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[#E4E4E7] transition-colors duration-[180ms] hover:bg-white/[0.08] hover:text-white"
                  >
                    <span className="truncate font-medium">{pl.name}</span>
                    {isPremium ? (
                      <Play className="h-3 w-3 shrink-0 text-[#A1A1AA]" />
                    ) : (
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#A1A1AA]" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Sleek Single-Row Monochrome Audio Pill on Desktop/Tablet; Balanced 2-Row Rounded-2xl Stack on <640px */}
      <div
        data-testid="study-audio-pill"
        className="obsidian-glass mx-auto flex w-fit max-w-full flex-col items-stretch gap-2.5 rounded-2xl px-3.5 py-2.5 sm:flex-row sm:flex-nowrap sm:items-center sm:gap-3 sm:rounded-full sm:py-2"
      >
        {/* Left: Compact Ambient | Spotify Segmented Toggle */}
        <div
          role="radiogroup"
          aria-label="Study audio source"
          className="flex w-fit shrink-0 items-center self-center rounded-full border border-white/10 bg-white/[0.03] p-0.5 sm:self-auto"
        >
          {(['ambient', 'spotify'] as const).map((src) => {
            const active = audioSource === src;
            return (
              <button
                key={src}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeAudioSource(src)}
                className={`relative h-7 rounded-full px-2.5 text-[11px] font-medium transition-colors duration-[180ms] whitespace-nowrap ${
                  active ? 'text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="study-audio-source-pill"
                    transition={SPRING_UI}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">{src === 'ambient' ? 'Ambient' : 'Spotify'}</span>
              </button>
            );
          })}
        </div>

        {/* Subtle 1px Vertical Divider (Desktop/Tablet) */}
        <span className="hidden h-5 w-px shrink-0 bg-white/10 sm:block" aria-hidden="true" />

        {audioSource === 'ambient' ? (
          /* Offline Web Audio Ambient Controls */
          <div className="flex flex-wrap items-center justify-center gap-2 sm:flex-nowrap sm:gap-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute ambient audio (M)' : 'Mute ambient audio (M)'}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white"
            >
              {isMuted || ambientPreset === 'off' ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-white" />
              )}
            </button>

            <div
              className="flex items-center gap-0.5"
              role="group"
              aria-label="Ambient soundscape"
            >
              {AMBIENT_OPTIONS.map((opt) => {
                const active = ambientPreset === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      if (isMuted && opt.value !== 'off') onUnmute();
                      onUpdateAmbient(opt.value, ambientVolume);
                    }}
                    aria-pressed={active}
                    className={`relative h-7 rounded-full px-2.5 text-xs transition-colors duration-[180ms] whitespace-nowrap ${
                      active ? 'text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="study-ambient-active-pill"
                        transition={SPRING_UI}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full bg-white"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {ambientPreset !== 'off' && (
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={ambientVolume}
                onChange={(e) => onUpdateAmbient(ambientPreset, Number(e.target.value))}
                aria-label="Ambient audio volume"
                style={{
                  background: `linear-gradient(to right, rgba(255,255,255,0.85) ${ambientPct}%, rgba(255,255,255,0.16) ${ambientPct}%)`,
                }}
                className="obsidian-range h-1 w-16 shrink-0"
              />
            )}
          </div>
        ) : isPremium ? (
          /* Spotify Premium Connect Remote — Single Row on Desktop/Tablet, Clean 2-Row on <640px */
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-center sm:gap-3">
            {/* Track Info: Thumbnail + Stacked Title/Artist */}
            <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-start">
              <div className="flex min-w-0 items-center gap-2.5">
                {playback?.albumArtUrl ? (
                  <img
                    src={playback.albumArtUrl}
                    alt=""
                    className={`h-8 w-8 shrink-0 rounded-full border border-white/15 object-cover ${
                      spotifyMonochromeArt ? 'grayscale contrast-110' : ''
                    }`}
                  />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA]">
                    <Disc3 className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0 max-w-[160px] text-left leading-tight">
                  <p className="truncate text-xs font-medium text-white">
                    {statusNotice ?? (playback ? playback.trackName : 'Spotify Ready')}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">
                    {playback ? playback.artistName : 'Open Spotify app'}
                  </p>
                </div>
              </div>

              {/* Tight Transport Controls */}
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleTrackStep('prev')}
                  aria-label="Previous track"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePlayPause()}
                  aria-label={playback?.isPlaying ? 'Pause Spotify' : 'Play Spotify'}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                >
                  {playback?.isPlaying ? (
                    <Pause className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTrackStep('next')}
                  aria-label="Next track"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Right Controls: Volume + Device + Playlists */}
            <div className="flex shrink-0 items-center justify-between gap-2.5 border-t border-white/[0.08] pt-2 sm:border-t-0 sm:pt-0">
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Unmute Spotify (M)' : 'Mute Spotify (M)'}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/10 hover:text-white"
                >
                  {isMuted || spotifyVolume === 0 ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-white" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={spotifyVolPct}
                  onChange={(e) => handleSpotifyVolumeChange(Number(e.target.value))}
                  aria-label="Spotify playback volume"
                  style={{
                    background: `linear-gradient(to right, rgba(255,255,255,0.85) ${spotifyVolPct}%, rgba(255,255,255,0.16) ${spotifyVolPct}%)`,
                  }}
                  className="obsidian-range h-1 w-16 shrink-0"
                />
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleOpenDevices()}
                  aria-label="Choose Spotify Connect device"
                  aria-expanded={activePopover === 'devices'}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors duration-[180ms] ${
                    activePopover === 'devices'
                      ? 'bg-white text-[#0A0A0C]'
                      : 'text-[#A1A1AA] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <MonitorSpeaker className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setActivePopover((prev) => (prev === 'playlists' ? null : 'playlists'))
                  }
                  aria-label="Pinned Spotify playlists"
                  aria-expanded={activePopover === 'playlists'}
                  className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-[180ms] ${
                    activePopover === 'playlists'
                      ? 'bg-white text-[#0A0A0C]'
                      : 'text-[#A1A1AA] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <ListMusic className="h-3.5 w-3.5 shrink-0" />
                  <span>Playlists</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Spotify Free (read-only Now Playing + Deep-Link Launchers) OR Disconnected Deep Links */
          <div className="flex flex-wrap items-center justify-center gap-2 sm:flex-nowrap sm:justify-start">
            {isSpotifyConnected && playback && (
              <div className="flex min-w-0 items-center gap-2 pr-1">
                {playback.albumArtUrl ? (
                  <img
                    src={playback.albumArtUrl}
                    alt=""
                    className={`h-8 w-8 shrink-0 rounded-full border border-white/15 object-cover ${
                      spotifyMonochromeArt ? 'grayscale contrast-110' : ''
                    }`}
                  />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA]">
                    <Disc3 className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0 max-w-[160px] text-left leading-tight">
                  <p className="truncate text-xs font-medium text-white">{playback.trackName}</p>
                  <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">
                    {playback.artistName}
                  </p>
                </div>
              </div>
            )}

            {pinnedPlaylists.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                {pinnedPlaylists.slice(0, 2).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void handleLaunchPlaylist(pl)}
                    className="inline-flex h-7 max-w-[130px] shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#D4D4D8] whitespace-nowrap transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
                  >
                    <span className="truncate">{pl.name}</span>
                    <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[#A1A1AA]" />
                  </button>
                ))}
                {pinnedPlaylists.length > 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((prev) => (prev === 'playlists' ? null : 'playlists'))
                    }
                    aria-label="More pinned playlists"
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-[11px] text-[#A1A1AA] whitespace-nowrap transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
                  >
                    <ListMusic className="h-3 w-3" />
                    <span>+{pinnedPlaylists.length - 2}</span>
                  </button>
                )}
              </div>
            ) : (
              <span className="whitespace-nowrap px-1 text-xs text-[#A1A1AA]">
                {isSpotifyConnected
                  ? 'Free tier · Pin playlists in Settings'
                  : 'Connect Spotify or pin playlists in Settings'}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
