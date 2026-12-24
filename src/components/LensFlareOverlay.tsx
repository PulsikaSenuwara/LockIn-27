import { useEffect, useState, type CSSProperties } from 'react';
import { subscribeSweepState, type SweepVisualState } from '../lib/monochromeSweep';

/**
 * Single 60fps GPU-only radial liquid-lens sweep overlay anchored directly at
 * (--origin-x, --origin-y) from the clicked button's bounding rect.
 *
 * - Animates ONLY compositor properties: transform: translate3d(-50%, -50%, 0) scale(0.05 -> 1) and opacity.
 * - Zero second WebGL2 pass, zero filter: blur, zero box-shadow animation, zero backdrop-filter.
 * - Respects sweepTint ("monochrome" default silver/white | "blue" icy-blue) via CSS vars.
 */
export function LensFlareOverlay() {
  const [sweep, setSweep] = useState<SweepVisualState>({
    active: false,
    originX: 0,
    originY: 0,
    diameter: 0,
    tint: 'monochrome',
    seq: 0,
  });

  useEffect(() => subscribeSweepState(setSweep), []);

  if (!sweep.active || sweep.diameter <= 0) return null;

  const rootVars = {
    '--origin-x': `${sweep.originX}px`,
    '--origin-y': `${sweep.originY}px`,
    '--sweep-diameter': `${sweep.diameter}px`,
  } as CSSProperties;

  return (
    <div
      key={sweep.seq}
      aria-hidden="true"
      data-testid="sweep-lens-overlay"
      data-sweep-tint={sweep.tint}
      data-origin-x={String(sweep.originX)}
      data-origin-y={String(sweep.originY)}
      data-diameter={String(sweep.diameter)}
      style={rootVars}
      className="pointer-events-none fixed inset-0 z-[95] overflow-hidden"
    >
      {/* Subtle radial optical veil peaking around 220ms view swap (opacity only) */}
      <div
        className="animate-radial-veil absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at var(--origin-x) var(--origin-y), var(--sweep-veil) 0%, rgba(10, 10, 12, 0.56) 46%, rgba(10, 10, 12, 0.72) 100%)',
        }}
      />

      {/* Crisp expanding radial liquid ring sized to cover the farthest corner (pure transform + opacity) */}
      <div
        data-testid="sweep-lens-ring"
        className="animate-radial-ring absolute"
        style={{
          left: 'var(--origin-x)',
          top: 'var(--origin-y)',
          width: 'var(--sweep-diameter)',
          height: 'var(--sweep-diameter)',
        }}
      >
        <svg
          viewBox="0 0 1000 1000"
          className="h-full w-full overflow-visible"
          preserveAspectRatio="none"
        >
          <defs>
            <radialGradient id={`lens-ring-fill-${sweep.seq}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--sweep-primary)" stopOpacity="0" />
              <stop offset="72%" stopColor="var(--sweep-secondary)" stopOpacity="0" />
              <stop offset="88%" stopColor="var(--sweep-secondary)" stopOpacity="0.16" />
              <stop offset="96%" stopColor="var(--sweep-primary)" stopOpacity="0.32" />
              <stop offset="99.2%" stopColor="var(--sweep-core)" stopOpacity="0.88" />
              <stop offset="100%" stopColor="var(--sweep-primary)" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Soft optical rim body */}
          <circle
            cx="500"
            cy="500"
            r="496"
            fill={`url(#lens-ring-fill-${sweep.seq})`}
          />
          {/* Crisp luminous leading hairline rim */}
          <circle
            cx="500"
            cy="500"
            r="495"
            fill="none"
            stroke="var(--sweep-primary)"
            strokeWidth="2.4"
            strokeOpacity="0.92"
          />
          {/* Subtle inner secondary optical echo */}
          <circle
            cx="500"
            cy="500"
            r="476"
            fill="none"
            stroke="var(--sweep-secondary)"
            strokeWidth="1.2"
            strokeOpacity="0.52"
          />
        </svg>
      </div>
    </div>
  );
}
