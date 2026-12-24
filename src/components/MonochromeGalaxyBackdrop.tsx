import { useEffect, useRef } from 'react';
import {
  createGalaxyStars,
  GALAXY_NEBULA_CLOUDS,
  GALAXY_STAR_COUNT,
  stepGalaxyStars,
  stepParallaxInPlace,
  type ParallaxState,
} from '../lib/spaceAmbient';

interface MonochromeGalaxyBackdropProps {
  /** Automatically pauses and dims to near-invisible in Study Mode */
  paused: boolean;
  /** Automatically pauses animation during sweep transitions so GPU stays at 60fps */
  sweeping?: boolean;
}

/**
 * Lightweight full-screen HTML5 2D <canvas> monochrome deep-space galaxy over #0A0A0C.
 * - Fixed 140 slowly drifting silver/white stars mutated strictly in place (zero per-frame allocations)
 * - 2 faint charcoal radial nebula dust clouds rendered as static CSS layers (zero per-frame CanvasGradient allocations)
 * - Capped DPR (<= 1.25) and 30fps starfield cadence to keep GPU/RAM minimal
 * - Actively cancels requestAnimationFrame during Study Mode, view sweeps, and hidden tabs
 */
export function MonochromeGalaxyBackdrop({
  paused,
  sweeping = false,
}: MonochromeGalaxyBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  const sweepingRef = useRef(sweeping);
  const syncLoopRef = useRef<(() => void) | null>(null);
  pausedRef.current = paused;
  sweepingRef.current = sweeping;

  useEffect(() => {
    syncLoopRef.current?.();
  }, [paused, sweeping]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const stars = createGalaxyStars(GALAXY_STAR_COUNT);
    let finePointer = false;
    let reducedMotion = false;
    try {
      finePointer = window.matchMedia('(pointer: fine)').matches;
      reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      finePointer = false;
      reducedMotion = false;
    }

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    const resize = () => {
      if (!ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const targetParallax: ParallaxState = { x: 0, y: 0 };
    const currentParallax: ParallaxState = { x: 0, y: 0 };

    const handlePointerMove = (e: PointerEvent) => {
      if (!finePointer || e.pointerType === 'touch') return;
      if (width <= 0 || height <= 0) return;
      targetParallax.x = (e.clientX / width - 0.5) * 2;
      targetParallax.y = (e.clientY / height - 0.5) * 2;
    };

    const handlePointerLeave = () => {
      targetParallax.x = 0;
      targetParallax.y = 0;
    };

    const renderFrame = () => {
      ctx.clearRect(0, 0, width, height);

      // Fixed 140 monochrome silver/white stars with subtle depth parallax & twinkle
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        const pxOffset = -currentParallax.x * (18 * s.depth);
        const pyOffset = -currentParallax.y * (14 * s.depth);

        let sx = s.x * width + pxOffset;
        let sy = s.y * height + pyOffset;

        if (sx < -24) sx += width + 48;
        else if (sx > width + 24) sx -= width + 48;
        if (sy < -24) sy += height + 48;
        else if (sy > height + 24) sy -= height + 48;

        const twinkle = reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(s.twinklePhase);
        ctx.globalAlpha = Math.max(0.08, Math.min(0.92, s.baseAlpha * twinkle));
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(sx, sy, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    resize();
    renderFrame();

    window.addEventListener('resize', resize);
    if (finePointer && !reducedMotion) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerleave', handlePointerLeave);
    }

    let raf = 0;
    let lastDraw = performance.now();

    const tick = (now: number) => {
      if (pausedRef.current || sweepingRef.current || document.hidden) {
        raf = 0;
        return;
      }
      raf = window.requestAnimationFrame(tick);

      // Throttle subtle star drift to ~30fps to cut GPU fill work in half
      const elapsedMs = now - lastDraw;
      if (elapsedMs < 33) return;
      const dtSec = Math.min(Math.max(elapsedMs / 1000, 0.001), 0.06);
      lastDraw = now;

      stepGalaxyStars(stars, dtSec);
      if (finePointer) {
        stepParallaxInPlace(currentParallax, targetParallax, dtSec);
      }
      renderFrame();
    };

    const syncLoop = () => {
      if (reducedMotion) return;
      const shouldRun = !pausedRef.current && !sweepingRef.current && !document.hidden;
      if (shouldRun && !raf) {
        lastDraw = performance.now();
        raf = window.requestAnimationFrame(tick);
      } else if (!shouldRun && raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    syncLoopRef.current = syncLoop;
    document.addEventListener('visibilitychange', syncLoop);
    syncLoop();

    return () => {
      syncLoopRef.current = null;
      document.removeEventListener('visibilitychange', syncLoop);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  const cloudA = GALAXY_NEBULA_CLOUDS[0];
  const cloudB = GALAXY_NEBULA_CLOUDS[1];

  return (
    <div
      aria-hidden="true"
      data-testid="monochrome-galaxy-backdrop"
      data-paused={paused ? 'true' : 'false'}
      data-sweeping={sweeping ? 'true' : 'false'}
      className={`pointer-events-none fixed inset-0 z-0 transition-opacity duration-[280ms] ${
        paused ? 'opacity-10' : 'opacity-100'
      }`}
      style={{
        backgroundColor: paused ? '#050507' : '#0A0A0C',
        backgroundImage: `radial-gradient(circle at ${cloudA.x * 100}% ${cloudA.y * 100}%, ${cloudA.innerColor} 0%, ${cloudA.midColor} 32%, ${cloudA.outerColor} 64%), radial-gradient(circle at ${cloudB.x * 100}% ${cloudB.y * 100}%, ${cloudB.innerColor} 0%, ${cloudB.midColor} 34%, ${cloudB.outerColor} 66%)`,
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="monochrome-galaxy-canvas"
        className="block h-full w-full"
      />
      {/* Subtle monochrome vignette so foreground obsidian cards & typography stay razor sharp */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 85% 65% at 50% 40%, transparent 45%, rgba(10,10,12,0.52) 100%)',
        }}
      />
    </div>
  );
}
