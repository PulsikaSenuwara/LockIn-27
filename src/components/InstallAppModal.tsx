import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownToLine, Globe, Smartphone, X } from 'lucide-react';
import { resolveApkDownloadUrl } from '../lib/installApp';
import { BACKDROP_VARIANTS, MODAL_VARIANTS, TRANSITION_PANEL } from '../lib/motion';

interface InstallAppModalProps {
  open: boolean;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPwa: () => Promise<boolean>;
  onClose: () => void;
}

export function InstallAppModal({
  open,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPwa,
  onClose,
}: InstallAppModalProps) {
  const [showBrowserTip, setShowBrowserTip] = useState(false);
  const [installingPwa, setInstallingPwa] = useState(false);
  const apkUrl = resolveApkDownloadUrl();

  useEffect(() => {
    if (!open) {
      setShowBrowserTip(false);
      setInstallingPwa(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const handlePwaClick = async () => {
    if (isInstallable) {
      setInstallingPwa(true);
      setShowBrowserTip(false);
      try {
        const accepted = await onInstallPwa();
        if (accepted) {
          onClose();
        }
      } finally {
        setInstallingPwa(false);
      }
      return;
    }
    setShowBrowserTip(true);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="install-app-modal-backdrop"
          variants={BACKDROP_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={TRANSITION_PANEL}
          className="safe-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/82"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-app-modal-title"
          data-testid="install-app-modal"
        >
          <motion.div
            variants={MODAL_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={TRANSITION_PANEL}
            onClick={(e) => e.stopPropagation()}
            className="obsidian-glass max-h-full w-full max-w-[440px] overflow-y-auto rounded-3xl !bg-[#111115] p-6 text-white shadow-[0_24px_80px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="install-app-modal-title"
                  className="text-lg font-semibold tracking-tight text-white"
                >
                  Install LockIn 27
                </h2>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  Choose how you want to install on this device.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close install options"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Vertically stacked install options */}
            <div className="mt-5 space-y-3">
              {/* Option 1: Web App (PWA) */}
              <div>
                <button
                  type="button"
                  disabled={installingPwa}
                  onClick={() => void handlePwaClick()}
                  data-testid="install-option-pwa"
                  className="group w-full rounded-2xl border border-white/12 bg-white/[0.04] p-4 text-left transition-colors duration-[180ms] hover:border-white/25 hover:bg-white/[0.07] disabled:opacity-60"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-white">
                        <Globe className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-semibold text-white">
                        Install Web App (PWA)
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] group-hover:text-white">
                      {installingPwa
                        ? 'Opening…'
                        : isInstalled
                          ? 'Installed'
                          : isInstallable
                            ? 'Install'
                            : 'How to'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                    Fastest setup · Works on Android, iOS &amp; Desktop · No widget
                  </p>
                </button>

                {showBrowserTip && (
                  <p
                    role="status"
                    data-testid="install-pwa-browser-tip"
                    className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] leading-relaxed text-[#D4D4D8]"
                  >
                    {isIOS
                      ? 'Use Safari Share menu → Add to Home Screen.'
                      : 'Use your browser menu → Add to Home screen / Install app.'}
                  </p>
                )}
              </div>

              {/* Option 2: Direct Android APK Download (Primary White Card) */}
              <a
                href={apkUrl}
                download="LockIn27.apk"
                rel="noopener noreferrer"
                data-testid="install-option-apk"
                className="group block w-full rounded-2xl bg-white p-4 text-left text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0A0A0C]/10 text-[#0A0A0C]">
                      <Smartphone className="h-4 w-4" />
                    </span>
                    <span className="text-sm font-semibold text-[#0A0A0C]">
                      Download Android APK
                    </span>
                  </div>
                  <ArrowDownToLine className="h-4 w-4 shrink-0 text-[#0A0A0C]/75 transition-transform duration-[180ms] group-hover:translate-y-0.5" />
                </div>
                <p className="mt-2 text-xs font-medium leading-relaxed text-[#3F3F46]">
                  Includes native home-screen widget access (Android only).
                </p>
              </a>
            </div>

            {/* Footer sync note */}
            <p className="mt-4 text-center text-[11px] leading-relaxed text-[#71717A]">
              Both versions sync automatically with your account and update live.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
