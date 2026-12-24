import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';

interface SlideToConfirmProps {
  children: ReactNode;
  onConfirm: () => void;
  successLabel?: string;
  className?: string;
  'aria-label'?: string;
}

const CONFIRM_THRESHOLD = 0.85;
const THUMB_SIZE_PX = 44;
const TRACK_INSET_PX = 4;
const CONFIRM_SNAP_DELAY_MS = 180;

/**
 * Tactile monochrome liquid-silver SlideToConfirm pill (pure GPU CSS + pointer events).
 * - Zero WebGL, zero SVG filters, zero backdrop-filter, zero ResizeObserver.
 * - Recessed matte-obsidian capsule track with subtle top/bottom depth shadow.
 * - Animated metallic-silver shimmer across label that fades out cleanly while dragging.
 * - Luminous silver/white progress trail expanding behind the thumb via compositor transform.
 * - Sculpted glossy white thumb with springy snap-back (< 85%) and crisp completion snap (>= 85%).
 */
export function SlideToConfirm({
  children,
  onConfirm,
  successLabel = 'Session Logged',
  className = '',
  'aria-label': ariaLabel = 'Slide to confirm',
}: SlideToConfirmProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const maxTravelRef = useRef(216);
  const startXRef = useRef(0);
  const progressRef = useRef(0);
  const confirmedRef = useRef(false);
  const confirmTimerRef = useRef<number | null>(null);

  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [translateX, setTranslateX] = useState(0);
  const [progress, setProgress] = useState(0);

  const triggerHaptic = () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
    } catch {
      // Ignore unsupported vibration environments
    }
  };

  const commitConfirm = (immediate = false) => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    const track = trackRef.current;
    const knob = knobRef.current;
    if (track && knob) {
      maxTravelRef.current = Math.max(
        1,
        track.clientWidth - knob.clientWidth - TRACK_INSET_PX * 2,
      );
    }
    setConfirmed(true);
    setDragging(false);
    setTranslateX(maxTravelRef.current);
    setProgress(1);
    triggerHaptic();

    if (immediate) {
      onConfirm();
      return;
    }

    confirmTimerRef.current = window.setTimeout(() => {
      confirmTimerRef.current = null;
      onConfirm();
    }, CONFIRM_SNAP_DELAY_MS);
  };

  useEffect(() => {
    return () => {
      draggingRef.current = false;
      pointerIdRef.current = null;
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    };
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (confirmedRef.current) return;
    const track = trackRef.current;
    const knob = knobRef.current;
    if (!track || !knob) return;

    const maxTravel = Math.max(
      1,
      track.clientWidth - knob.clientWidth - TRACK_INSET_PX * 2,
    );
    maxTravelRef.current = maxTravel;
    startXRef.current = e.clientX;
    draggingRef.current = true;
    pointerIdRef.current = e.pointerId;
    setDragging(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback if synthetic pointer event
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    const maxTravel = maxTravelRef.current;
    const dx = Math.min(maxTravel, Math.max(0, e.clientX - startXRef.current));
    const ratio = dx / maxTravel;
    progressRef.current = ratio;
    setTranslateX(dx);
    setProgress(ratio);
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    draggingRef.current = false;
    pointerIdRef.current = null;
    setDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Safe fallback
    }

    if (progressRef.current >= CONFIRM_THRESHOLD) {
      commitConfirm(false);
    } else {
      progressRef.current = 0;
      setTranslateX(0);
      setProgress(0);
    }
  };

  const atThreshold = confirmed || progress >= CONFIRM_THRESHOLD;
  const labelOpacity = confirmed ? 1 : Math.max(0, 1 - progress * 1.45);
  const trailActive = confirmed || progress > 0.01;
  // Expand trail smoothly behind the thumb using GPU-only translate3d
  const trailTranslatePx = confirmed
    ? 0
    : -(maxTravelRef.current - translateX);

  return (
    <div
      ref={trackRef}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      data-testid="slide-to-confirm"
      data-confirmed={confirmed ? 'true' : 'false'}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          commitConfirm(true);
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      className={`slide-confirm-track relative flex h-[54px] w-full select-none items-center overflow-hidden rounded-full p-1 touch-none cursor-grab active:cursor-grabbing transition-[border-color] duration-[180ms] ${
        atThreshold ? 'border-white/35' : ''
      } ${className}`}
    >
      {/* Luminous liquid-silver progress trail expanding behind the thumb (compositor-only transform + opacity) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[3px] overflow-hidden rounded-full"
      >
        <div
          className="slide-confirm-trail h-full w-full rounded-full will-change-transform"
          style={{
            opacity: confirmed ? 0.92 : trailActive ? 0.35 + progress * 0.65 : 0,
            transform: `translate3d(${trailTranslatePx}px, 0, 0)`,
            transition: dragging
              ? 'none'
              : confirmed
                ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease'
                : 'transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 220ms ease',
          }}
        />
      </div>

      {/* Centered metallic-silver shimmer label (fades smoothly while dragging) */}
      <span
        className="pointer-events-none relative z-10 w-full pl-11 pr-4 text-center text-xs font-semibold tracking-[0.03em] whitespace-nowrap"
        style={{
          opacity: labelOpacity,
          transition: dragging ? 'none' : 'opacity 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {confirmed ? (
          <span className="inline-flex items-center justify-center gap-1.5 text-white">
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            <span>{successLabel}</span>
          </span>
        ) : (
          <span className="slide-confirm-shimmer">{children}</span>
        )}
      </span>

      {/* Sculpted glossy monochrome thumb */}
      <div
        ref={knobRef}
        aria-hidden="true"
        data-testid="slide-to-confirm-thumb"
        className="slide-confirm-thumb pointer-events-none absolute left-1 top-1 z-20 flex items-center justify-center rounded-full text-[#0A0A0C] will-change-transform"
        style={{
          width: `${THUMB_SIZE_PX}px`,
          height: `${THUMB_SIZE_PX}px`,
          transform: `translate3d(${translateX}px, 0, 0) scale(${
            confirmed ? 0.96 : dragging ? 1.06 : 1
          })`,
          transition: dragging
            ? 'none'
            : confirmed
              ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1)',
        }}
      >
        {atThreshold ? (
          <Check className="h-4 w-4 text-[#0A0A0C]" strokeWidth={2.6} />
        ) : (
          <ChevronRight
            className="h-4 w-4 text-[#0A0A0C] transition-transform duration-150"
            strokeWidth={2.4}
            style={{
              transform: `translate3d(${Math.min(2.5, progress * 3)}px, 0, 0)`,
            }}
          />
        )}
      </div>
    </div>
  );
}
