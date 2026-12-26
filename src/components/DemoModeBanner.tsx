interface DemoModeBannerProps {
  onSignUp: () => void;
  onExitDemo: () => void;
}

/**
 * High-visibility sticky top banner displayed whenever Demo Mode is active.
 * Respects env(safe-area-inset-top) on Android and wraps cleanly on narrow screens
 * without hiding or shrinking the primary solid white "Sign Up" button.
 */
export function DemoModeBanner({ onSignUp, onExitDemo }: DemoModeBannerProps) {
  return (
    <div
      role="region"
      aria-label="Demo Mode"
      data-testid="demo-mode-banner"
      className="sticky top-0 z-40 w-full border-b border-white/20 bg-[#121218] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.9)]"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.5rem)',
        paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 1rem)',
        paddingRight: 'calc(env(safe-area-inset-right, 0px) + 1rem)',
      }}
    >
      <div className="mx-auto flex w-full max-w-[1380px] flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-white/90"
          />
          <p className="text-xs font-medium leading-snug text-[#F4F4F5] sm:text-[13px]">
            Demo Mode · Changes won&apos;t be saved
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            data-testid="demo-banner-signup-btn"
            onClick={onSignUp}
            className="inline-flex shrink-0 items-center justify-center rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black transition-colors duration-[180ms] hover:bg-[#E4E4E7] whitespace-nowrap"
          >
            Sign Up
          </button>
          <button
            type="button"
            data-testid="demo-banner-exit-btn"
            onClick={onExitDemo}
            className="inline-flex shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] transition-colors duration-[180ms] hover:border-white/35 hover:text-white whitespace-nowrap"
          >
            Exit Demo
          </button>
        </div>
      </div>
    </div>
  );
}
