import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';

interface SlideToConfirmProps {
  children: ReactNode;
  onConfirm: () => void;
  successLabel?: string;
  className?: string;
  'aria-label'?: string;
}

/**
 * Ultra-lightweight pure-CSS + pointer-events monochrome slide-to-confirm track.
 * Zero WebGL, zero ResizeObserver/MutationObserver, zero third-party UI SDK overhead.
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
  const maxTravelRef = useRef(0);
  const startXRef = useRef(0);
  const progressRef = useRef(0);
  const confirmedRef = useRef(false);

  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [translateX, setTranslateX] = useState(0);
  const [progress, setProgress] = useState(0);

  const commitConfirm = () => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    setConfirmed(true);
    setDragging(false);
    setProgress(1);
    onConfirm();
  };

  useEffect(() => {
    return () => {
      draggingRef.current = false;
      pointerIdRef.current = null;
    };
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (confirmedRef.current) return;
    const track = trackRef.current;
    const knob = knobRef.current;
    if (!track || !knob) return;

    const maxTravel = Math.max(1, track.clientWidth - knob.clientWidth - 8);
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

    if (progressRef.current >= 0.82) {
      setTranslateX(maxTravelRef.current);
      commitConfirm();
    } else {
      progressRef.current = 0;
      setTranslateX(0);
      setProgress(0);
    }
  };

  return (
    <div
      ref={trackRef}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          commitConfirm();
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      className={`relative flex h-12 w-full select-none items-center overflow-hidden rounded-full border border-white/15 bg-white/[0.04] p-1 touch-none cursor-grab active:cursor-grabbing ${className}`}
    >
      {/* Subtle monochrome fill track */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 bg-white/15"
        style={{
          width: confirmed ? '100%' : `${Math.round(progress * 100)}%`,
          transition: dragging ? 'none' : 'width 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />

      {/* Centered prompt label */}
      <span
        className="pointer-events-none relative z-10 w-full pl-9 pr-4 text-center text-xs font-medium tracking-wide text-[#A1A1AA]"
        style={{ opacity: confirmed ? 1 : Math.max(0.25, 1 - progress * 0.9) }}
      >
        {confirmed ? (
          <span className="inline-flex items-center gap-1.5 text-white">
            <Check className="h-3.5 w-3.5" />
            <span>{successLabel}</span>
          </span>
        ) : (
          children
        )}
      </span>

      {/* Monochrome thumb knob */}
      <div
        ref={knobRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-1 top-1 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#0A0A0C] shadow-sm"
        style={{
          transform: `translate3d(${confirmed ? 0 : translateX}px, 0, 0)`,
          opacity: confirmed ? 0 : 1,
          transition: dragging
            ? 'none'
            : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
        }}
      >
        <ChevronRight className="h-4 w-4" />
      </div>
    </div>
  );
}
