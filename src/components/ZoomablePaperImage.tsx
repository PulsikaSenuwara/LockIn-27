import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  IDENTITY_ZOOM_TRANSFORM,
  ZOOM_ACTIVE_THRESHOLD,
  clampZoomTransform,
  clampZoomTranslation,
  computeDoubleTapTransform,
  computePinchTransform,
  formatZoomScaleLabel,
  resolveZoomTouchAction,
  shouldShowResetZoomPill,
  type Point2D,
  type ZoomBounds,
  type ZoomTransform,
} from '../lib/imageZoom';

interface ZoomablePaperImageProps {
  src: string;
  alt: string;
  /** Resets zoom back to 1x whenever this key or `src` changes (e.g. question number / path) */
  resetKey: string | number;
  imageStyle?: CSSProperties;
  imageClassName?: string;
  containerClassName?: string;
  hidden?: boolean;
  onLoad?: () => void;
  onError?: () => void;
  testId?: string;
}

const DOUBLE_TAP_MAX_DELAY_MS = 300;
const DOUBLE_TAP_MAX_DISTANCE_PX = 36;
const TAP_MAX_MOVE_PX = 12;

function getTouchDistance(t1: Touch, t2: Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function getTouchMidpointOffset(t1: Touch, t2: Touch, rect: DOMRect): Point2D {
  const midX = (t1.clientX + t2.clientX) / 2;
  const midY = (t1.clientY + t2.clientY) / 2;
  return {
    x: midX - (rect.left + rect.width / 2),
    y: midY - (rect.top + rect.height / 2),
  };
}

function getPointOffsetFromCenter(clientX: number, clientY: number, rect: DOMRect): Point2D {
  return {
    x: clientX - (rect.left + rect.width / 2),
    y: clientY - (rect.top + rect.height / 2),
  };
}

/**
 * Lightweight, zero-dependency pinch-to-zoom, double-tap zoom, and 1-finger pan wrapper
 * for MCQ question images and Physics-only Wiwarana images on touch devices.
 *
 * Scroll-safety guarantee:
 * - At 1x (scale <= 1.02) without an active 2-finger pinch, `touch-action: pan-y` is active
 *   and single-finger touch events are NEVER preventDefault()'d, so vertical scrolling works natively.
 * - Switches to `touch-action: none` ONLY while pinching (2 touches) or while zoomed in (scale > 1.02).
 * - Overflow is clipped cleanly inside `overflow-hidden rounded-xl`.
 */
export function ZoomablePaperImage({
  src,
  alt,
  resetKey,
  imageStyle,
  imageClassName = '',
  containerClassName = '',
  hidden = false,
  onLoad,
  onError,
  testId,
}: ZoomablePaperImageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [transform, setTransform] = useState<ZoomTransform>(IDENTITY_ZOOM_TRANSFORM);
  const [isPinching, setIsPinching] = useState(false);
  const [animateTransition, setAnimateTransition] = useState(false);

  // Mirror transform in a ref so native non-passive touch listeners read the latest values without rebinding
  const transformRef = useRef<ZoomTransform>(IDENTITY_ZOOM_TRANSFORM);
  transformRef.current = transform;

  const gestureRef = useRef<{
    mode: 'idle' | 'pinch' | 'pan';
    startTransform: ZoomTransform;
    startDistance: number;
    startMidpointOffset: Point2D;
    panStartClient: Point2D;
    singleTouchStartClient: Point2D | null;
    singleTouchMoved: boolean;
    hadMultiTouch: boolean;
    lastTapTime: number;
    lastTapClient: Point2D | null;
  }>({
    mode: 'idle',
    startTransform: IDENTITY_ZOOM_TRANSFORM,
    startDistance: 0,
    startMidpointOffset: { x: 0, y: 0 },
    panStartClient: { x: 0, y: 0 },
    singleTouchStartClient: null,
    singleTouchMoved: false,
    hadMultiTouch: false,
    lastTapTime: 0,
    lastTapClient: null,
  });

  const applyTransform = useCallback((next: ZoomTransform, animate: boolean) => {
    transformRef.current = next;
    setAnimateTransition(animate);
    setTransform(next);
  }, []);

  const resetZoom = useCallback(
    (animate = true) => {
      gestureRef.current.mode = 'idle';
      setIsPinching(false);
      applyTransform(IDENTITY_ZOOM_TRANSFORM, animate);
    },
    [applyTransform],
  );

  // Auto-reset zoom back to 1x whenever switching question or image src
  useEffect(() => {
    gestureRef.current.mode = 'idle';
    gestureRef.current.lastTapTime = 0;
    gestureRef.current.lastTapClient = null;
    setIsPinching(false);
    applyTransform(IDENTITY_ZOOM_TRANSFORM, false);
  }, [resetKey, src, applyTransform]);

  // Attach native non-passive touch listeners so 2-finger pinch & zoomed pan can prevent page zoom/scroll
  // while leaving 1-finger vertical scroll at 1x completely untouched.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const getBounds = (): ZoomBounds => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    };

    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      return target instanceof Element && Boolean(target.closest('button, a, input'));
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isInteractiveTarget(e.target)) return;

      const g = gestureRef.current;

      if (e.touches.length >= 2) {
        // Prevent browser page-level pinch zoom
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        g.mode = 'pinch';
        g.hadMultiTouch = true;
        g.singleTouchStartClient = null;
        g.startTransform = transformRef.current;
        g.startDistance = getTouchDistance(t1, t2);
        g.startMidpointOffset = getTouchMidpointOffset(t1, t2, rect);
        setIsPinching(true);
        setAnimateTransition(false);
        return;
      }

      if (e.touches.length === 1) {
        const t = e.touches[0];
        g.hadMultiTouch = false;
        g.singleTouchMoved = false;
        g.singleTouchStartClient = { x: t.clientX, y: t.clientY };

        if (transformRef.current.scale > ZOOM_ACTIVE_THRESHOLD) {
          g.mode = 'pan';
          g.startTransform = transformRef.current;
          g.panStartClient = { x: t.clientX, y: t.clientY };
          setAnimateTransition(false);
        } else {
          g.mode = 'idle';
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isInteractiveTarget(e.target)) return;

      const g = gestureRef.current;

      if (e.touches.length >= 2) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const t1 = e.touches[0];
        const t2 = e.touches[1];

        if (g.mode !== 'pinch') {
          g.mode = 'pinch';
          g.hadMultiTouch = true;
          g.startTransform = transformRef.current;
          g.startDistance = getTouchDistance(t1, t2);
          g.startMidpointOffset = getTouchMidpointOffset(t1, t2, rect);
          setIsPinching(true);
        }

        const next = computePinchTransform({
          startTransform: g.startTransform,
          startDistance: g.startDistance,
          currentDistance: getTouchDistance(t1, t2),
          startMidpointOffset: g.startMidpointOffset,
          currentMidpointOffset: getTouchMidpointOffset(t1, t2, rect),
          bounds: { width: rect.width, height: rect.height },
        });
        applyTransform(next, false);
        return;
      }

      if (e.touches.length === 1) {
        const t = e.touches[0];
        if (g.singleTouchStartClient) {
          const moved = Math.hypot(
            t.clientX - g.singleTouchStartClient.x,
            t.clientY - g.singleTouchStartClient.y,
          );
          if (moved > TAP_MAX_MOVE_PX) {
            g.singleTouchMoved = true;
          }
        }

        // Pan ONLY when zoomed in (scale > 1.02). At 1x, DO NOT preventDefault so vertical scroll stays smooth.
        if (g.mode === 'pan' && transformRef.current.scale > ZOOM_ACTIVE_THRESHOLD) {
          e.preventDefault();
          const dx = t.clientX - g.panStartClient.x;
          const dy = t.clientY - g.panStartClient.y;
          const clamped = clampZoomTranslation(
            g.startTransform.x + dx,
            g.startTransform.y + dy,
            g.startTransform.scale,
            getBounds(),
          );
          applyTransform(
            {
              scale: g.startTransform.scale,
              x: clamped.x,
              y: clamped.y,
            },
            false,
          );
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (isInteractiveTarget(e.target)) return;

      const g = gestureRef.current;

      // Transition cleanly from 2-finger pinch to 1-finger pan if one finger remains while zoomed in
      if (e.touches.length === 1) {
        setIsPinching(false);
        if (transformRef.current.scale > ZOOM_ACTIVE_THRESHOLD) {
          const t = e.touches[0];
          g.mode = 'pan';
          g.startTransform = transformRef.current;
          g.panStartClient = { x: t.clientX, y: t.clientY };
        } else {
          g.mode = 'idle';
        }
        return;
      }

      if (e.touches.length === 0) {
        setIsPinching(false);

        // Snap cleanly back to 1x if released near 1x
        if (transformRef.current.scale <= ZOOM_ACTIVE_THRESHOLD) {
          if (
            transformRef.current.scale !== 1 ||
            transformRef.current.x !== 0 ||
            transformRef.current.y !== 0
          ) {
            applyTransform(IDENTITY_ZOOM_TRANSFORM, true);
          }
        } else {
          const clamped = clampZoomTransform(transformRef.current, getBounds());
          if (clamped.x !== transformRef.current.x || clamped.y !== transformRef.current.y) {
            applyTransform(clamped, true);
          }
        }

        // Detect touch double-tap (single finger, minimal movement, no pinch)
        if (!g.hadMultiTouch && !g.singleTouchMoved && e.changedTouches.length === 1) {
          const touch = e.changedTouches[0];
          const now = Date.now();
          const isDoubleTap =
            g.lastTapClient !== null &&
            now - g.lastTapTime <= DOUBLE_TAP_MAX_DELAY_MS &&
            Math.hypot(
              touch.clientX - g.lastTapClient.x,
              touch.clientY - g.lastTapClient.y,
            ) <= DOUBLE_TAP_MAX_DISTANCE_PX;

          if (isDoubleTap) {
            e.preventDefault();
            g.lastTapTime = 0;
            g.lastTapClient = null;
            const rect = el.getBoundingClientRect();
            const next = computeDoubleTapTransform({
              currentScale: transformRef.current.scale,
              tapOffsetFromCenter: getPointOffsetFromCenter(touch.clientX, touch.clientY, rect),
              bounds: { width: rect.width, height: rect.height },
            });
            applyTransform(next, true);
          } else {
            g.lastTapTime = now;
            g.lastTapClient = { x: touch.clientX, y: touch.clientY };
          }
        }

        g.mode = 'idle';
        g.singleTouchStartClient = null;
        g.hadMultiTouch = false;
      }
    };

    const onTouchCancel = () => {
      gestureRef.current.mode = 'idle';
      gestureRef.current.singleTouchStartClient = null;
      gestureRef.current.hadMultiTouch = false;
      setIsPinching(false);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [applyTransform]);

  const touchAction = resolveZoomTouchAction(transform.scale, isPinching);
  const showResetPill = !hidden && shouldShowResetZoomPill(transform.scale);

  return (
    <div
      ref={viewportRef}
      data-testid={testId}
      data-zoom-scale={transform.scale.toFixed(2)}
      style={{ touchAction }}
      className={`relative w-full overflow-hidden rounded-xl ${containerClassName} ${
        hidden ? 'hidden' : 'block'
      }`}
    >
      <div
        style={{
          transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          transformOrigin: 'center center',
          transition: animateTransition
            ? 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)'
            : 'none',
          willChange: transform.scale > ZOOM_ACTIVE_THRESHOLD || isPinching ? 'transform' : 'auto',
        }}
        className="w-full"
      >
        <img
          key={src}
          src={src}
          alt={alt}
          decoding="async"
          draggable={false}
          onLoad={onLoad}
          onError={onError}
          style={imageStyle}
          className={`mx-auto block h-auto select-none rounded-lg ${imageClassName}`}
        />
      </div>

      {showResetPill && (
        <button
          type="button"
          data-testid={testId ? `${testId}-reset-pill` : 'zoom-reset-pill'}
          onClick={(e) => {
            e.stopPropagation();
            resetZoom(true);
          }}
          aria-label="Reset image zoom to 1x"
          className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full border border-white/20 bg-[#0A0A0E]/88 px-2.5 py-1 font-mono text-[11px] font-medium text-white tabular-nums shadow-[0_6px_18px_-6px_rgba(0,0,0,0.85)] backdrop-blur-md transition-colors duration-150 hover:border-white/35 hover:bg-[#14141C]"
        >
          <span>{formatZoomScaleLabel(transform.scale)}</span>
          <span className="text-white/40" aria-hidden="true">
            ·
          </span>
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}
