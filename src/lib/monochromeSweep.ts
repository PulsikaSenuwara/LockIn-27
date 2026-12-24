import { SWEEP_MIDPOINT_MS, SWEEP_TOTAL_MS } from './motion';

export interface SweepRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SweepEventLike {
  currentTarget?: Element | null;
  target?: EventTarget | null;
}

export type SweepOriginInput =
  | Element
  | SweepRectLike
  | SweepEventLike
  | null
  | undefined;

export interface ResolvedSweepOrigin {
  originX: number;
  originY: number;
  diameter: number;
}

export interface SweepVisualState {
  active: boolean;
  originX: number;
  originY: number;
  diameter: number;
  seq: number;
}

type SweepListener = (state: SweepVisualState) => void;

const listeners = new Set<SweepListener>();
let currentState: SweepVisualState = {
  active: false,
  originX: 0,
  originY: 0,
  diameter: 0,
  seq: 0,
};

function notify(next: SweepVisualState): void {
  currentState = next;
  listeners.forEach((fn) => fn(next));
}

export function subscribeSweepState(listener: SweepListener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

function isRectLike(value: unknown): value is SweepRectLike {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.left === 'number' &&
    typeof v.top === 'number' &&
    typeof v.width === 'number' &&
    typeof v.height === 'number'
  );
}

function isElementLike(value: unknown): value is Element {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as Element).getBoundingClientRect === 'function'
  );
}

function isEventLike(value: unknown): value is SweepEventLike {
  if (!value || typeof value !== 'object') return false;
  return 'currentTarget' in value || 'target' in value;
}

/**
 * Resolves the exact center coordinates (originX, originY) from a clicked element,
 * click event, or DOMRect, plus the exact circle diameter required to cover the
 * farthest viewport corner:
 *   Math.hypot(Math.max(originX, w - originX), Math.max(originY, h - originY)) * 2
 *
 * Defaults gracefully to viewport center when no origin is supplied (e.g. Esc shortcut).
 */
export function resolveSweepOrigin(
  origin?: SweepOriginInput,
  viewport?: { width: number; height: number },
): ResolvedSweepOrigin {
  const w =
    viewport?.width ??
    (typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1440);
  const h =
    viewport?.height ??
    (typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 900);

  let rect: SweepRectLike | null = null;

  try {
    if (isElementLike(origin)) {
      rect = origin.getBoundingClientRect();
    } else if (isRectLike(origin)) {
      rect = origin;
    } else if (isEventLike(origin)) {
      if (isElementLike(origin.currentTarget)) {
        rect = origin.currentTarget.getBoundingClientRect();
      } else if (isElementLike(origin.target)) {
        rect = origin.target.getBoundingClientRect();
      }
    }
  } catch {
    rect = null;
  }

  let originX = w / 2;
  let originY = h / 2;

  if (
    rect &&
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    (rect.width > 0 || rect.height > 0)
  ) {
    originX = Math.min(w, Math.max(0, rect.left + rect.width / 2));
    originY = Math.min(h, Math.max(0, rect.top + rect.height / 2));
  }

  const maxRadius = Math.hypot(
    Math.max(originX, w - originX),
    Math.max(originY, h - originY),
  );
  const diameter = Math.ceil(maxRadius * 2);

  return {
    originX: Math.round(originX * 10) / 10,
    originY: Math.round(originY * 10) / 10,
    diameter,
  };
}

export interface SweepControllerOptions {
  schedule?: (fn: () => void, ms: number) => number;
  clearSchedule?: (id: number) => void;
  reducedMotion?: () => boolean;
  getViewport?: () => { width: number; height: number };
}

export interface NavigateWithSweepRequest {
  origin?: SweepOriginInput;
  onSwap: (resolvedOrigin: ResolvedSweepOrigin) => void;
}

/**
 * Pure GPU-only monochrome radial view-transition controller (zero WebGL2 refraction pass,
 * zero DOM snapshotting, zero layout thrash).
 *
 * - Locks against double-taps via isTransitioning.
 * - Resolves exact button center (originX, originY) & farthest-corner diameter.
 * - Expands pure monochrome silver/white radial liquid lens ring smoothly over 520ms.
 * - Swaps React view cleanly at ~220ms and unlocks at 520ms.
 */
export function createSweepController(opts: SweepControllerOptions = {}) {
  const schedule =
    opts.schedule ?? ((fn: () => void, ms: number) => window.setTimeout(fn, ms));
  const clearSchedule =
    opts.clearSchedule ?? ((id: number) => window.clearTimeout(id));
  const isReducedMotion =
    opts.reducedMotion ??
    (() => {
      try {
        return (
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
      } catch {
        return false;
      }
    });

  let isTransitioning = false;
  let midpointTimer: number | null = null;
  let finishTimer: number | null = null;
  let seq = 0;

  const cancelTimers = () => {
    if (midpointTimer !== null) {
      clearSchedule(midpointTimer);
      midpointTimer = null;
    }
    if (finishTimer !== null) {
      clearSchedule(finishTimer);
      finishTimer = null;
    }
  };

  const navigateWithSweep = (req: NavigateWithSweepRequest): boolean => {
    if (isTransitioning) return false;

    const resolved = resolveSweepOrigin(req.origin, opts.getViewport?.());

    if ((typeof window === 'undefined' && !opts.schedule) || isReducedMotion()) {
      req.onSwap(resolved);
      return true;
    }

    isTransitioning = true;
    seq += 1;
    notify({
      active: true,
      originX: resolved.originX,
      originY: resolved.originY,
      diameter: resolved.diameter,
      seq,
    });

    let swapped = false;
    const performSwap = () => {
      if (swapped) return;
      swapped = true;
      req.onSwap(resolved);
    };

    midpointTimer = schedule(() => {
      midpointTimer = null;
      performSwap();
    }, SWEEP_MIDPOINT_MS);

    finishTimer = schedule(() => {
      finishTimer = null;
      performSwap();
      isTransitioning = false;
      notify({
        active: false,
        originX: resolved.originX,
        originY: resolved.originY,
        diameter: resolved.diameter,
        seq,
      });
    }, SWEEP_TOTAL_MS);

    return true;
  };

  return {
    navigateWithSweep,
    isTransitioning: () => isTransitioning,
    dispose: () => {
      cancelTimers();
      isTransitioning = false;
      notify({
        active: false,
        originX: 0,
        originY: 0,
        diameter: 0,
        seq,
      });
    },
  };
}

const sharedController = createSweepController();

export function navigateWithSweep(req: NavigateWithSweepRequest): boolean {
  return sharedController.navigateWithSweep(req);
}

export function isSweepTransitioning(): boolean {
  return sharedController.isTransitioning();
}
