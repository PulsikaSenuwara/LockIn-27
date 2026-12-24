interface MonochromeBackdropProps {
  /** Automatically pauses and dims to near-invisible in Study Mode */
  paused: boolean;
  /** Automatically pauses motion during radial sweep transitions */
  sweeping?: boolean;
}

/**
 * Zero-WebGL, zero-canvas pure-CSS matte-obsidian monochrome fluid backdrop.
 * Uses two subtle compositor-only radial graphite clouds drifting slowly over #0A0A0C.
 * Pauses cleanly via CSS animation-play-state in Study Mode and during view transitions.
 */
export function MonochromeBackdrop({ paused, sweeping = false }: MonochromeBackdropProps) {
  const halted = paused || sweeping;

  return (
    <div
      aria-hidden="true"
      data-testid="monochrome-backdrop"
      data-paused={paused ? 'true' : 'false'}
      data-sweeping={sweeping ? 'true' : 'false'}
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-[280ms] ${
        paused ? 'opacity-10' : 'opacity-100'
      }`}
      style={{ backgroundColor: paused ? '#050507' : '#0A0A0C' }}
    >
      {/* Slow compositor-only matte-obsidian fluid gradient layer 1 */}
      <div
        className="animate-obsidian-drift-a absolute -inset-[18%] will-change-transform"
        style={{
          animationPlayState: halted ? 'paused' : 'running',
          background:
            'radial-gradient(46% 42% at 24% 26%, rgba(161, 161, 170, 0.085) 0%, rgba(82, 82, 91, 0.032) 48%, rgba(10, 10, 12, 0) 76%)',
        }}
      />

      {/* Slow compositor-only matte-obsidian fluid gradient layer 2 */}
      <div
        className="animate-obsidian-drift-b absolute -inset-[18%] will-change-transform"
        style={{
          animationPlayState: halted ? 'paused' : 'running',
          background:
            'radial-gradient(50% 44% at 76% 72%, rgba(255, 255, 255, 0.055) 0%, rgba(113, 113, 122, 0.025) 50%, rgba(10, 10, 12, 0) 78%)',
        }}
      />

      {/* Subtle static vignette to keep foreground obsidian cards & typography crisp */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 85% 65% at 50% 40%, transparent 45%, rgba(10, 10, 12, 0.56) 100%)',
        }}
      />
    </div>
  );
}
