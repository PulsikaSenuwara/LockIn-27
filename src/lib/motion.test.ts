import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DURATION_MICRO,
  DURATION_PANEL,
  DURATION_SWEEP,
  EASE_OUT,
  SPRING_UI,
  SWEEP_MIDPOINT_MS,
  SWEEP_REVEAL_MS,
  SWEEP_TINT_PRESETS,
  SWEEP_TOTAL_MS,
} from './motion';
import {
  createSweepController,
  resolveSweepOrigin,
  subscribeSweepState,
  type ResolvedSweepOrigin,
} from './monochromeSweep';
import { DEFAULT_APP_SETTINGS } from './storage';

function createFakeTimers() {
  let nextId = 1;
  let now = 0;
  const pending = new Map<number, { fn: () => void; at: number }>();

  return {
    schedule: (fn: () => void, ms: number) => {
      const id = nextId++;
      pending.set(id, { fn, at: now + ms });
      return id;
    },
    clearSchedule: (id: number) => {
      pending.delete(id);
    },
    advanceBy: (ms: number) => {
      const target = now + ms;
      while (true) {
        let nextEntry: [number, { fn: () => void; at: number }] | null = null;
        for (const entry of pending.entries()) {
          if (entry[1].at <= target && (!nextEntry || entry[1].at < nextEntry[1].at)) {
            nextEntry = entry;
          }
        }
        if (!nextEntry) break;
        const [id, task] = nextEntry;
        pending.delete(id);
        now = task.at;
        task.fn();
      }
      now = target;
    },
  };
}

test('single motion token system matches GPU-only radial sweep specification', () => {
  assert.deepEqual([...EASE_OUT], [0.22, 1, 0.36, 1]);
  assert.deepEqual(SPRING_UI, {
    type: 'spring',
    stiffness: 360,
    damping: 32,
    mass: 0.9,
  });
  assert.equal(DURATION_MICRO, 0.18);
  assert.equal(DURATION_PANEL, 0.28);
  assert.equal(DURATION_SWEEP, 0.52);
  assert.equal(SWEEP_MIDPOINT_MS, 220);
  assert.equal(SWEEP_REVEAL_MS, 300);
  assert.equal(SWEEP_TOTAL_MS, 520);
});

test('sweep tint presets define Monochrome default and Blue Lens palette', () => {
  assert.equal(DEFAULT_APP_SETTINGS.sweepTint, 'monochrome');
  assert.equal(SWEEP_TINT_PRESETS.monochrome.primary, '#FFFFFF');
  assert.equal(SWEEP_TINT_PRESETS.monochrome.secondary, '#A1A1AA');
  assert.equal(SWEEP_TINT_PRESETS.blue.primary, '#38BDF8');
  assert.equal(SWEEP_TINT_PRESETS.blue.secondary, '#0EA5E9');
  assert.equal(SWEEP_TINT_PRESETS.blue.core, '#FFFFFF');
});

test('resolveSweepOrigin computes exact center and farthest-corner diameter from rect, event, or viewport center', () => {
  const viewport = { width: 1440, height: 900 };

  // Bottom-right subject button rect
  const fromRect = resolveSweepOrigin(
    { left: 960, top: 640, width: 360, height: 164 },
    viewport,
  );
  assert.equal(fromRect.originX, 1140);
  assert.equal(fromRect.originY, 722);
  assert.equal(fromRect.diameter, Math.ceil(Math.hypot(1140, 722) * 2));

  // Top-left navigation button via click event currentTarget
  const fakeEvent = {
    currentTarget: {
      getBoundingClientRect: () => ({ left: 48, top: 28, width: 132, height: 40 }),
    } as unknown as Element,
  };
  const fromEvent = resolveSweepOrigin(fakeEvent, viewport);
  assert.equal(fromEvent.originX, 114);
  assert.equal(fromEvent.originY, 48);
  assert.equal(
    fromEvent.diameter,
    Math.ceil(Math.hypot(1440 - 114, 900 - 48) * 2),
  );

  // Null/undefined origin (e.g., Esc keyboard shortcut) defaults gracefully to viewport center
  const fallback = resolveSweepOrigin(null, viewport);
  assert.equal(fallback.originX, 720);
  assert.equal(fallback.originY, 450);
  assert.equal(fallback.diameter, Math.ceil(Math.hypot(720, 450) * 2));
});

test('sweep controller locks against double-taps, emits exact origin, swaps at 220ms, and unlocks at 520ms', () => {
  const timers = createFakeTimers();
  const events: Array<{
    active: boolean;
    tint: string;
    originX: number;
    originY: number;
    diameter: number;
  }> = [];
  const unsub = subscribeSweepState((s) =>
    events.push({
      active: s.active,
      tint: s.tint,
      originX: s.originX,
      originY: s.originY,
      diameter: s.diameter,
    }),
  );

  const controller = createSweepController({
    schedule: timers.schedule,
    clearSchedule: timers.clearSchedule,
    reducedMotion: () => false,
    getViewport: () => ({ width: 1440, height: 900 }),
  });

  let swapCount = 0;
  let swappedOrigin: ResolvedSweepOrigin | null = null;
  let secondSwapCount = 0;

  assert.equal(controller.isTransitioning(), false);

  const started = controller.navigateWithSweep({
    origin: { left: 960, top: 640, width: 360, height: 164 },
    tint: 'blue',
    onSwap: (resolved) => {
      swapCount += 1;
      swappedOrigin = resolved;
    },
  });
  assert.equal(started, true);
  assert.equal(controller.isTransitioning(), true);
  assert.equal(swapCount, 0, 'view state must not snap before 220ms midpoint');
  assert.equal(events.at(-1)?.active, true);
  assert.equal(events.at(-1)?.originX, 1140);
  assert.equal(events.at(-1)?.originY, 722);
  assert.equal(events.at(-1)?.tint, 'blue');

  // Double-tap immediately during active sweep must be ignored
  const blocked = controller.navigateWithSweep({
    origin: { left: 40, top: 20, width: 120, height: 40 },
    tint: 'monochrome',
    onSwap: () => {
      secondSwapCount += 1;
    },
  });
  assert.equal(blocked, false);
  assert.equal(secondSwapCount, 0);

  // Just before midpoint (219ms) — still not swapped
  timers.advanceBy(219);
  assert.equal(swapCount, 0);
  assert.equal(controller.isTransitioning(), true);

  // At midpoint (220ms) — state swaps cleanly while lens expands
  timers.advanceBy(1);
  assert.equal(swapCount, 1);
  assert.deepEqual(swappedOrigin, {
    originX: 1140,
    originY: 722,
    diameter: Math.ceil(Math.hypot(1140, 722) * 2),
  });
  assert.equal(controller.isTransitioning(), true);

  // At 519ms — still finishing radial ring fade-out
  timers.advanceBy(299);
  assert.equal(controller.isTransitioning(), true);

  // At 520ms — lock released cleanly and sweep deactivated
  timers.advanceBy(1);
  assert.equal(controller.isTransitioning(), false);
  assert.equal(swapCount, 1);
  assert.equal(events.at(-1)?.active, false);
  assert.equal(events.at(-1)?.tint, 'blue');

  // Next navigation works cleanly once unlocked (defaults to center when origin omitted)
  const fallbackOrigins: ResolvedSweepOrigin[] = [];
  const nextStarted = controller.navigateWithSweep({
    tint: 'monochrome',
    onSwap: (resolved) => {
      secondSwapCount += 1;
      fallbackOrigins.push(resolved);
    },
  });
  assert.equal(nextStarted, true);
  timers.advanceBy(SWEEP_TOTAL_MS);
  assert.equal(secondSwapCount, 1);
  assert.equal(fallbackOrigins[0]?.originX, 720);
  assert.equal(fallbackOrigins[0]?.originY, 450);
  assert.equal(controller.isTransitioning(), false);

  controller.dispose();
  unsub();
});

test('sweep controller swaps immediately when prefers-reduced-motion is enabled', () => {
  const timers = createFakeTimers();
  const controller = createSweepController({
    schedule: timers.schedule,
    clearSchedule: timers.clearSchedule,
    reducedMotion: () => true,
    getViewport: () => ({ width: 1440, height: 900 }),
  });

  let swapped = false;
  const receivedOrigins: ResolvedSweepOrigin[] = [];
  const started = controller.navigateWithSweep({
    origin: { left: 100, top: 200, width: 100, height: 50 },
    onSwap: (resolved) => {
      swapped = true;
      receivedOrigins.push(resolved);
    },
  });

  assert.equal(started, true);
  assert.equal(swapped, true);
  assert.equal(receivedOrigins[0]?.originX, 150);
  assert.equal(receivedOrigins[0]?.originY, 225);
  assert.equal(controller.isTransitioning(), false);
});

