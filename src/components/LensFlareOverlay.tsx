import { useEffect, useState, type CSSProperties } from 'react';
import { subscribeSweepState, type SweepVisualState } from '../lib/monochromeSweep';

/**
 * Subtle 60fps GPU-only radial click/tap ripple overlay anchored directly at
 * (--origin-x, --origin-y) from the clicked button's bounding rect.
 *
 * - Compact 108px max diameter soft feathered radial glow (peak opacity ~0.16, 420ms ease-out).
 * - Animates ONLY compositor properties: transform: translate3d(-50%, -50%, 0) scale(...) and opacity.
 * - Zero hard border ring, zero full-screen flash/veil, zero layout shift, pointer-events: none.
 */
export function LensFlareOverlay() {
  const [sweep, setSweep] = useState<SweepVisualState>({
    active: false,
    originX: 0,
    originY: 0,
    diameter: 0,
    seq: 0,
  });

  useEffect(() => subscribeSweepState(setSweep), []);

  if (!sweep.active || sweep.diameter <= 0) return null;

  const rootVars = {
    '--origin-x': `${sweep.originX}px`,
    '--origin-y': `${sweep.originY}px`,
  } as CSSProperties;

  return (
    <div
      key={sweep.seq}
      aria-hidden="true"
      data-testid="sweep-lens-overlay"
      data-sweep-tint="monochrome"
      data-origin-x={String(sweep.originX)}
      data-origin-y={String(sweep.originY)}
      data-diameter="108"
      style={rootVars}
      className="pointer-events-none fixed inset-0 z-[95] overflow-hidden"
    >
      {/* Compact soft feathered radial ripple (108px max diameter, pure transform + opacity) */}
      <div
        data-testid="sweep-lens-ring"
        className="animate-radial-ring pointer-events-none absolute left-[var(--origin-x)] top-[var(--origin-y)] h-[108px] w-[108px] rounded-full"
      />
    </div>
  );
}
