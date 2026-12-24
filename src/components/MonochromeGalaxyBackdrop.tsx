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

const FRAME_INTERVAL_MS = 50; // ~20fps cap for ultra-low WebRender GPU cost
const IDLE_STOP_DELAY_MS = 1200; // Pause rAF completely once pointer is idle & parallax settles

/**
 * Lightweight full-screen HTML5 2D <canvas> monochrome deep-space galaxy over #0A0A0C.
 * - Strictly capped at DPR = 1 and ~20fps
 * - Pauses requestAnimationFrame completely whenever the mouse is idle, tab is hidden,
 *   Study Mode is active, or a radial view sweep is running (0% idle GPU)
 * - 2 faint charcoal radial nebula clouds rendered as static CSS gradients (zero CanvasGradient allocations)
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

    const targetParallax: ParallaxState = { x: 0, y: 0 };
    const currentParallax: ParallaxState = { x: 0, y: 0 };

    let raf = 0;
    let lastDraw = performance.now();
    let lastPointerActivityAt = 0;

    const renderFrame = () => {
      ctx.clearRect(0, 0, width, height);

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

    const resize = () => {
      if (!ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      // Strict DPR = 1 cap to avoid WebRender 4x retina backing-store overhead
      canvas.width = Math.max(1, Math.floor(width));
      canvas.height = Math.max(1, Math.floor(height));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      renderFrame();
    };

    const tick = (now: number) => {
      raf = 0;
      if (pausedRef.current || sweepingRef.current || document.hidden) {
        return;
      }

      const elapsedMs = now - lastDraw;
      if (elapsedMs >= FRAME_INTERVAL_MS) {
        const dtSec = Math.min(Math.max(elapsedMs / 1000, 0.001), 0.08);
        lastDraw = now;

        stepGalaxyStars(stars, dtSec);
        if (finePointer) {
          stepParallaxInPlace(currentParallax, targetParallax, dtSec);
        }
        renderFrame();
      }

      // Stop rAF completely once mouse has been idle and parallax has settled (0% idle GPU)
      const pointerRecentlyActive = now - lastPointerActivityAt < IDLE_STOP_DELAY_MS;
      const parallaxSettled =
        Math.abs(targetParallax.x - currentParallax.x) < 0.004 &&
        Math.abs(targetParallax.y - currentParallax.y) < 0.004;

      if (pointerRecentlyActive || !parallaxSettled) {
        raf = window.requestAnimationFrame(tick);
      }
    };

    const wakeLoop = () => {
      if (reducedMotion || pausedRef.current || sweepingRef.current || document.hidden || raf) {
        return;
      }
      lastDraw = performance.now();
      raf = window.requestAnimationFrame(tick);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!finePointer || e.pointerType === 'touch') return;
      if (width <= 0 || height <= 0) return;
      targetParallax.x = (e.clientX / width - 0.5) * 2;
      targetParallax.y = (e.clientY / height - 0.5) * 2;
      lastPointerActivityAt = performance.now();
      wakeLoop();
    };

    const handlePointerLeave = () => {
      targetParallax.x = 0;
      targetParallax.y = 0;
      lastPointerActivityAt = performance.now();
      wakeLoop();
    };

    const syncLoop = () => {
      const blocked = pausedRef.current || sweepingRef.current || document.hidden || reducedMotion;
      if (blocked && raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    resize();

    window.addEventListener('resize', resize);
    if (finePointer && !reducedMotion) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerleave', handlePointerLeave);
    }

    syncLoopRef.current = syncLoop;
    document.addEventListener('visibilitychange', syncLoop);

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
