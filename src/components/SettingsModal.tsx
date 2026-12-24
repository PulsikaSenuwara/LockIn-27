import { useRef, useState, type ChangeEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Smartphone, Upload, X } from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  BACKDROP_VARIANTS,
  MODAL_VARIANTS,
  TRANSITION_PANEL,
} from '../lib/motion';
import type { AppSettings, BackgroundMode, SweepTint, TopicMedium } from '../types/lockin';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onExportJson: () => void;
  onImportJson: (rawJson: string) => { valid: boolean; error?: string };
}

export function SettingsModal({
  open,
  settings,
  onClose,
  onUpdateSettings,
  onExportJson,
  onImportJson,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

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

              {/* 3. Editable 2027 A/L Exam Date */}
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

              {/* 4. Export / Import JSON backup */}
              <div className="border-t border-white/[0.08] pt-5">
                <p className="text-sm font-medium text-white">Local Data Backup</p>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Export or restore sessions, tasks, syllabus states, MCQs, logs, resources, and
                  Wiwarana page mappings as JSON.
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
