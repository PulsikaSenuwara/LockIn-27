interface MonochromeBackdropProps {
  /** Automatically dims to near-invisible in Study Mode */
  paused: boolean;
  /** Preserved prop for consistent backdrop contract across modes */
  sweeping?: boolean;
}

/**
 * 0% idle GPU static CSS layered radial-gradient matte-obsidian backdrop.
 * Zero WebGL, zero <canvas>, zero infinite full-screen @keyframes animations.
 */
export function MonochromeBackdrop({ paused, sweeping = false }: MonochromeBackdropProps) {
  return (
    <div
      aria-hidden="true"
      data-testid="monochrome-backdrop"
      data-paused={paused ? 'true' : 'false'}
      data-sweeping={sweeping ? 'true' : 'false'}
      className={`pointer-events-none fixed inset-0 z-0 transition-opacity duration-[280ms] ${
        paused ? 'opacity-10' : 'opacity-100'
      }`}
      style={{
        backgroundColor: paused ? '#050507' : '#0A0A0C',
        backgroundImage: [
          'radial-gradient(ellipse 85% 65% at 50% 40%, transparent 45%, rgba(10, 10, 12, 0.56) 100%)',
          'radial-gradient(48% 44% at 22% 24%, rgba(161, 161, 170, 0.085) 0%, rgba(82, 82, 91, 0.032) 48%, rgba(10, 10, 12, 0) 76%)',
          'radial-gradient(52% 46% at 78% 74%, rgba(255, 255, 255, 0.055) 0%, rgba(113, 113, 122, 0.025) 50%, rgba(10, 10, 12, 0) 78%)',
        ].join(', '),
      }}
    />
  );
}
