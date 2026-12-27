import { useEffect, useRef } from 'react';
import {
  createGalaxyStars,
  createStarTwinklePool,
  GALAXY_NEBULA_CLOUDS,
  GALAXY_STAR_COUNT,
  getScrollParallaxFactor,
  normalizeParallaxPoint,
  stepGalaxyStars,
  stepParallaxInPlace,
  stepStarTwinklePool,
  wrapCanvasCoord,
  type ParallaxState,
} from '../lib/spaceAmbient';

interface MonochromeGalaxyBackdropProps {
  /** Automatically pauses and dims to near-invisible in Study Mode */
  paused: boolean;
  /** Automatically pauses animation during sweep transitions so GPU stays at 60fps */
  sweeping?: boolean;
}

const FRAME_INTERVAL_MS = 33; // ~30fps cap for silky motion with low battery/GPU draw
const ACTIVE_PARALLAX_SMOOTHING = 4.5;
const TOUCH_RETURN_SMOOTHING = 2.4;
const SCROLL_SMOOTHING = 12;

/**
 * Lightweight full-screen HTML5 2D <canvas> monochrome deep-space galaxy over #0A0A0C.
 * - Calm, steady starfield (~95%+ of stars steady) with a staggered pool of 2–4 spaced-out
 *   stars gently glinting one by one (~2.2–3.2s smooth ease-in-out with a tiny crisp 4-point hairline sparkle)
 * - Continuous subtle ambient drift across depth layers on both mobile and desktop
 * - Depth-layered passive scroll parallax (0.03x far .. 0.10x near) with seamless edge wrapping
 * - Passive touchstart/touchmove parallax with gentle ease-back to center on touchend/touchcancel
 * - Desktop mouse pointer parallax preserved identically
 * - Pauses automatically when tab/app is hidden (document.visibilityState !== 'visible'),
 *   during Study Mode / MCQ Mode, during view sweeps, or under prefers-reduced-motion: reduce
 * - Strictly capped at DPR = 1, pointer-events: none, zero React re-renders on scroll/touch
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
    const twinklePool = createStarTwinklePool();
    let motionQuery: MediaQueryList | null = null;
    let reducedMotion = false;
    try {
      motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotion = motionQuery.matches;
    } catch {
      motionQuery = null;
      reducedMotion = false;
    }

    let width = window.innerWidth;
    let height = window.innerHeight;

    const readScrollY = () => window.scrollY || document.documentElement.scrollTop || 0;

    const targetParallax: ParallaxState = { x: 0, y: 0 };
    const currentParallax: ParallaxState = { x: 0, y: 0 };
    let targetScrollY = readScrollY();
    let currentScrollY = targetScrollY;
    let easingTouchReturn = false;

    let raf = 0;
    let lastDraw = performance.now();

    const isAnimationAllowed = () =>
      !pausedRef.current &&
      !sweepingRef.current &&
      document.visibilityState === 'visible' &&
      !reducedMotion;

    const drawHairlineSparkle = (x: number, y: number, radius: number, intensity: number) => {
      if (!ctx || intensity <= 0.02) return;
      // Arm half-length scales smoothly up to 6..9px (12..18px tip-to-tip at peak)
      const arm = radius * (0.32 + 0.68 * intensity);
      const diag = arm * 0.36;
      // Soft white core halo: ~6..8px radius (12..16px diameter) fading cleanly to transparent
      const sizeRatio = Math.min(1, Math.max(0, (radius - 6) / 3));
      const haloRadius = (6 + sizeRatio * 2) * (0.45 + 0.55 * intensity);

      ctx.save();
      ctx.globalAlpha = 1;

      // 1. Crisp soft white radial halo around the core (~12px–16px fading smoothly to transparent)
      const haloGrad = ctx.createRadialGradient(x, y, 0, x, y, haloRadius);
      haloGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.72 * intensity).toFixed(3)})`);
      haloGrad.addColorStop(0.26, `rgba(255, 255, 255, ${(0.3 * intensity).toFixed(3)})`);
      haloGrad.addColorStop(0.62, `rgba(228, 228, 231, ${(0.09 * intensity).toFixed(3)})`);
      haloGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(x, y, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // 2. Crisp 4-point tapered star glint (~12px–18px tip-to-tip, brightest at center, transparent tips)
      const rayHalfWidth = 0.85 + 0.45 * intensity;
      const starGrad = ctx.createRadialGradient(x, y, 0, x, y, arm);
      starGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * intensity).toFixed(3)})`);
      starGrad.addColorStop(0.28, `rgba(255, 255, 255, ${(0.72 * intensity).toFixed(3)})`);
      starGrad.addColorStop(0.65, `rgba(228, 228, 231, ${(0.24 * intensity).toFixed(3)})`);
      starGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

      ctx.fillStyle = starGrad;
      ctx.beginPath();
      // Horizontal tapered needle
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x, y - rayHalfWidth);
      ctx.lineTo(x + arm, y);
      ctx.lineTo(x, y + rayHalfWidth);
      ctx.closePath();
      // Vertical tapered needle
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x + rayHalfWidth, y);
      ctx.lineTo(x, y + arm);
      ctx.lineTo(x - rayHalfWidth, y);
      ctx.closePath();
      ctx.fill();

      // 3. Delicate monochrome silver inner diagonal cross-rays tapering to transparent
      const diagGrad = ctx.createRadialGradient(x, y, 0, x, y, diag);
      diagGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.52 * intensity).toFixed(3)})`);
      diagGrad.addColorStop(0.55, `rgba(212, 212, 216, ${(0.18 * intensity).toFixed(3)})`);
      diagGrad.addColorStop(1, 'rgba(212, 212, 216, 0)');
      ctx.strokeStyle = diagGrad;
      ctx.lineWidth = 0.75;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - diag, y - diag);
      ctx.lineTo(x + diag, y + diag);
      ctx.moveTo(x + diag, y - diag);
      ctx.lineTo(x - diag, y + diag);
      ctx.stroke();

      ctx.restore();
    };

    const renderFrame = () => {
      ctx.clearRect(0, 0, width, height);

      // 1. Render calm, steady baseline starfield (~95%+ of stars steady at baseAlpha)
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        const pxOffset = reducedMotion ? 0 : -currentParallax.x * (18 * s.depth);
        const pyOffset = reducedMotion ? 0 : -currentParallax.y * (14 * s.depth);
        const scrollOffset = reducedMotion
          ? 0
          : -currentScrollY * getScrollParallaxFactor(s.depth);

        const sx = wrapCanvasCoord(s.x * width + pxOffset, width, 24);
        const sy = wrapCanvasCoord(s.y * height + pyOffset + scrollOffset, height, 24);

        ctx.globalAlpha = Math.max(0.08, Math.min(0.84, s.baseAlpha));
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(sx, sy, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Overlay the 2–4 active spaced-out individual star glints (pure monochrome white/silver)
      if (!reducedMotion && twinklePool.activeCount > 0) {
        const slots = twinklePool.slots;
        for (let i = 0; i < slots.length; i += 1) {
          const slot = slots[i];
          if (slot.starIndex < 0 || slot.intensity <= 0.01) continue;
          const s = stars[slot.starIndex];
          if (!s) continue;

          const pxOffset = -currentParallax.x * (18 * s.depth);
          const pyOffset = -currentParallax.y * (14 * s.depth);
          const scrollOffset = -currentScrollY * getScrollParallaxFactor(s.depth);
          const sx = wrapCanvasCoord(s.x * width + pxOffset, width, 24);
          const sy = wrapCanvasCoord(s.y * height + pyOffset + scrollOffset, height, 24);

          drawHairlineSparkle(sx, sy, slot.sparkleRadius, slot.intensity);

          // Brighten the star pinpoint all the way to 1.0 pure white (#FFFFFF) at peak
          ctx.globalAlpha = Math.min(1, s.baseAlpha + (1 - s.baseAlpha) * slot.intensity);
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(sx, sy, s.radius + 0.55 * slot.intensity, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
    };

    const resize = () => {
      if (!ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      // Strict DPR = 1 cap to avoid retina backing-store overhead
      canvas.width = Math.max(1, Math.floor(width));
      canvas.height = Math.max(1, Math.floor(height));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      renderFrame();
    };

    const tick = (now: number) => {
      raf = 0;
      if (!isAnimationAllowed()) {
        return;
      }

      const elapsedMs = now - lastDraw;
      if (elapsedMs >= FRAME_INTERVAL_MS) {
        const dtSec = Math.min(Math.max(elapsedMs / 1000, 0.001), 0.08);
        lastDraw = now;

        stepGalaxyStars(stars, dtSec);
        stepStarTwinklePool(twinklePool, stars, dtSec);

        const parallaxSmoothing = easingTouchReturn
          ? TOUCH_RETURN_SMOOTHING
          : ACTIVE_PARALLAX_SMOOTHING;
        stepParallaxInPlace(currentParallax, targetParallax, dtSec, parallaxSmoothing);
        if (
          easingTouchReturn &&
          Math.abs(currentParallax.x) < 0.002 &&
          Math.abs(currentParallax.y) < 0.002
        ) {
          currentParallax.x = 0;
          currentParallax.y = 0;
          easingTouchReturn = false;
        }

        const scrollAlpha = 1 - Math.exp(-SCROLL_SMOOTHING * dtSec);
        currentScrollY += (targetScrollY - currentScrollY) * scrollAlpha;

        renderFrame();
      }

      if (isAnimationAllowed()) {
        raf = window.requestAnimationFrame(tick);
      }
    };

    const syncLoop = () => {
      if (isAnimationAllowed()) {
        if (!raf) {
          lastDraw = performance.now();
          raf = window.requestAnimationFrame(tick);
        }
      } else {
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
        if (reducedMotion) {
          renderFrame();
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || reducedMotion) return;
      easingTouchReturn = false;
      normalizeParallaxPoint(e.clientX, e.clientY, width, height, targetParallax);
    };

    const handlePointerLeave = () => {
      if (reducedMotion) return;
      targetParallax.x = 0;
      targetParallax.y = 0;
    };

    const handleTouchPoint = (e: TouchEvent) => {
      if (reducedMotion) return;
      const touch = e.touches[0];
      if (!touch) return;
      easingTouchReturn = false;
      normalizeParallaxPoint(touch.clientX, touch.clientY, width, height, targetParallax);
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (reducedMotion) return;
      if (e.touches.length === 0) {
        targetParallax.x = 0;
        targetParallax.y = 0;
        easingTouchReturn = true;
      } else {
        const touch = e.touches[0];
        if (touch) {
          normalizeParallaxPoint(touch.clientX, touch.clientY, width, height, targetParallax);
        }
      }
    };

    const handleTouchCancel = () => {
      if (reducedMotion) return;
      targetParallax.x = 0;
      targetParallax.y = 0;
      easingTouchReturn = true;
    };

    const handleScroll = () => {
      targetScrollY = readScrollY();
    };

    const handleReducedMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        targetParallax.x = 0;
        targetParallax.y = 0;
        currentParallax.x = 0;
        currentParallax.y = 0;
        easingTouchReturn = false;
      }
      syncLoop();
    };

    resize();

    window.addEventListener('resize', resize);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('touchstart', handleTouchPoint, { passive: true });
    window.addEventListener('touchmove', handleTouchPoint, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    try {
      motionQuery?.addEventListener('change', handleReducedMotionChange);
    } catch {
      // Ignore browsers without MediaQueryList.addEventListener
    }

    syncLoopRef.current = syncLoop;
    document.addEventListener('visibilitychange', syncLoop);
    syncLoop();

    return () => {
      syncLoopRef.current = null;
      document.removeEventListener('visibilitychange', syncLoop);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('touchstart', handleTouchPoint);
      window.removeEventListener('touchmove', handleTouchPoint);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchCancel);
      try {
        motionQuery?.removeEventListener('change', handleReducedMotionChange);
      } catch {
        // Ignore
      }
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
        backgroundColor: paused ? '#050507' : '#0A0A0E',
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
            'radial-gradient(ellipse 85% 65% at 50% 40%, transparent 45%, rgba(10,10,14,0.52) 100%)',
        }}
      />
    </div>
  );
}
