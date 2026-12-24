import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  createInitialCursorShipState,
  shouldShowCursorShip,
  stepCursorShip,
  type AmbientRouteView,
} from '../lib/spaceAmbient';

interface CursorSpaceshipProps {
  enabled: boolean;
  routeView: AmbientRouteView;
  sweeping?: boolean;
}

/**
 * Desktop/pointer-only monochrome white wireframe spaceship silhouette (~22px)
 * that glides smoothly behind UI glass cards (z-[5], pointer-events-none),
 * rotates gently along its travel heading, and leaves a short fading trail
 * of faint silver dust particles.
 *
 * Automatically hides in Study Mode, Past Paper Runner, touch devices,
 * and whenever prefers-reduced-motion is enabled.
 */
export function CursorSpaceship({
  enabled,
  routeView,
  sweeping = false,
}: CursorSpaceshipProps) {
  const [isFinePointer, setIsFinePointer] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' ? window.matchMedia('(pointer: fine)').matches : false;
    } catch {
      return false;
    }
  });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const pointerQuery = window.matchMedia('(pointer: fine)');
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

      const sync = () => {
        setIsFinePointer(pointerQuery.matches);
        setPrefersReducedMotion(motionQuery.matches);
      };
      sync();

      pointerQuery.addEventListener('change', sync);
      motionQuery.addEventListener('change', sync);
      return () => {
        pointerQuery.removeEventListener('change', sync);
        motionQuery.removeEventListener('change', sync);
      };
    } catch {
      return;
    }
  }, []);

  const active = shouldShowCursorShip({
    enabled,
    routeView,
    isFinePointer,
    prefersReducedMotion,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sweepingRef = useRef(sweeping);
  const syncLoopRef = useRef<(() => void) | null>(null);
  sweepingRef.current = sweeping;

  useLayoutEffect(() => {
    syncLoopRef.current?.();
  }, [sweeping]);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ship = createInitialCursorShipState();
    let targetX = width * 0.5;
    let targetY = height * 0.5;
    let hasPointer = false;
    let pointerInside = false;
    let visibilityAlpha = 0;
    let raf = 0;
    let lastTime = performance.now();

    const wakeLoop = () => {
      if (sweepingRef.current || document.hidden || raf) return;
      lastTime = performance.now();
      raf = window.requestAnimationFrame(tick);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      targetX = e.clientX;
      targetY = e.clientY;
      hasPointer = true;
      pointerInside = true;
      wakeLoop();
    };

    const handlePointerLeave = () => {
      pointerInside = false;
      wakeLoop();
    };

    const drawWireframeShip = (x: number, y: number, angle: number, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Delicate ~22px monochrome white wireframe delta-wing silhouette
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-9, -8);
      ctx.lineTo(-5.5, 0);
      ctx.lineTo(-9, 8);
      ctx.closePath();
      ctx.stroke();

      // Subtle inner spine & canopy wireframe detail (#A1A1AA)
      ctx.strokeStyle = 'rgba(161, 161, 170, 0.65)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(6.5, 0);
      ctx.lineTo(-5.5, 0);
      ctx.moveTo(1.5, -2.4);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(1.5, 2.4);
      ctx.stroke();

      ctx.restore();
    };

    const tick = (now: number) => {
      raf = 0;
      if (sweepingRef.current || document.hidden) {
        return;
      }

      const dtSec = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.05);
      lastTime = now;

      const targetAlpha = hasPointer && pointerInside ? 0.82 : 0;
      const fadeRate = 1 - Math.exp(-8 * dtSec);
      visibilityAlpha += (targetAlpha - visibilityAlpha) * fadeRate;

      ctx.clearRect(0, 0, width, height);

      if (!hasPointer && visibilityAlpha < 0.01) {
        return;
      }

      if (hasPointer) {
        stepCursorShip(ship, targetX, targetY, dtSec);
      }

      // Draw active silver dust trail particles from fixed 12-slot pool (zero allocations)
      const particles = ship.particles;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (p.life <= 0) continue;
        const lifeRatio = p.life / p.maxLife;
        ctx.globalAlpha = lifeRatio * 0.42 * visibilityAlpha;
        ctx.fillStyle = lifeRatio > 0.5 ? '#E4E4E7' : '#A1A1AA';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * (0.5 + 0.5 * lifeRatio), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (visibilityAlpha > 0.01 && ship.initialized) {
        drawWireframeShip(ship.x, ship.y, ship.angle, visibilityAlpha);
      }

      // Auto-idle rAF when settled on target & all trail particles have decayed (0% idle GPU)
      const distToTarget = Math.hypot(targetX - ship.x, targetY - ship.y);
      const alphaSettled = Math.abs(targetAlpha - visibilityAlpha) < 0.008;
      const stillAnimating =
        ship.activeParticles > 0 || !alphaSettled || (pointerInside && distToTarget > 0.4);

      if (stillAnimating) {
        raf = window.requestAnimationFrame(tick);
      }
    };

    const syncLoop = () => {
      const shouldRun = !sweepingRef.current && !document.hidden;
      if (shouldRun && hasPointer && !raf) {
        lastTime = performance.now();
        raf = window.requestAnimationFrame(tick);
      } else if (!shouldRun) {
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
        ctx.clearRect(0, 0, width, height);
      }
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    syncLoopRef.current = syncLoop;
    document.addEventListener('visibilitychange', syncLoop);
    syncLoop();

    return () => {
      syncLoopRef.current = null;
      document.removeEventListener('visibilitychange', syncLoop);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="cursor-spaceship-canvas"
      data-active={sweeping ? 'paused' : 'true'}
      className={`pointer-events-none fixed inset-0 z-[5] block h-full w-full ${
        sweeping
          ? 'invisible opacity-0'
          : 'visible opacity-100 transition-opacity duration-[180ms]'
      }`}
    />
  );
}
