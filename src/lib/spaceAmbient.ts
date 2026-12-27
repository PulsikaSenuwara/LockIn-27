/**
 * Pure deterministic math and rules for LockIn 27 ambient space visuals:
 * 1. Monochrome deep-space galaxy starfield & charcoal dust clouds
 * 2. Desktop-only monochrome wireframe cursor spaceship & fading silver dust trail
 *
 * Strictly pure monochrome (#FFFFFF, #A1A1AA, #52525B, #0A0A0C) — zero color chroma.
 */

export const GALAXY_STAR_COUNT = 140;

export const GALAXY_NEBULA_CLOUDS = [
  {
    x: 0.26,
    y: 0.32,
    radiusFactor: 0.42,
    parallax: 14,
    innerColor: 'rgba(161, 161, 170, 0.045)',
    midColor: 'rgba(82, 82, 91, 0.022)',
    outerColor: 'rgba(10, 10, 12, 0)',
  },
  {
    x: 0.76,
    y: 0.68,
    radiusFactor: 0.48,
    parallax: 18,
    innerColor: 'rgba(140, 140, 150, 0.038)',
    midColor: 'rgba(63, 63, 70, 0.018)',
    outerColor: 'rgba(10, 10, 12, 0)',
  },
] as const;

export interface GalaxyStar {
  x: number;
  y: number;
  depth: number;
  radius: number;
  baseAlpha: number;
  color: '#FFFFFF' | '#A1A1AA';
  vx: number;
  vy: number;
  twinklePhase: number;
  twinkleSpeed: number;
}

export interface ParallaxState {
  x: number;
  y: number;
}

/** Deterministic PRNG (Mulberry32) for evenly distributed, crisp monochrome stars */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGalaxyStars(count = GALAXY_STAR_COUNT, seed = 20270809): GalaxyStar[] {
  const rand = createSeededRandom(seed);
  const stars: GalaxyStar[] = [];

  for (let i = 0; i < count; i += 1) {
    const depth = 0.2 + rand() * 0.8; // 0.20 (far) .. 1.00 (near)
    const bright = rand() > 0.48;
    const speedScale = 0.0022 + depth * 0.0048;
    const driftAngle = -0.35 + (rand() - 0.5) * 0.45; // gentle cohesive cosmic drift

    stars.push({
      x: rand(),
      y: rand(),
      depth,
      radius: 0.55 + depth * 1.15,
      baseAlpha: bright ? 0.34 + depth * 0.48 : 0.16 + depth * 0.34,
      color: bright ? '#FFFFFF' : '#A1A1AA',
      vx: Math.cos(driftAngle) * speedScale,
      vy: Math.sin(driftAngle) * speedScale * 0.55,
      twinklePhase: rand() * Math.PI * 2,
      twinkleSpeed: 0.45 + rand() * 1.05,
    });
  }

  return stars;
}

export function wrapUnit(value: number): number {
  let v = value % 1;
  if (v < 0) v += 1;
  return v;
}

export function stepGalaxyStars(stars: GalaxyStar[], dtSec: number): void {
  const clampedDt = Math.min(Math.max(dtSec, 0), 0.1);
  for (let i = 0; i < stars.length; i += 1) {
    const s = stars[i];
    s.x = wrapUnit(s.x + s.vx * clampedDt);
    s.y = wrapUnit(s.y + s.vy * clampedDt);
    s.twinklePhase += s.twinkleSpeed * clampedDt;
  }
}

export function stepParallax(
  current: ParallaxState,
  target: ParallaxState,
  dtSec: number,
  smoothing = 4.5,
): ParallaxState {
  const clampedDt = Math.min(Math.max(dtSec, 0), 0.1);
  const alpha = 1 - Math.exp(-smoothing * clampedDt);
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
  };
}

/** Mutates `current` in place — zero per-frame object allocations inside rAF loops. */
export function stepParallaxInPlace(
  current: ParallaxState,
  target: ParallaxState,
  dtSec: number,
  smoothing = 4.5,
): void {
  const clampedDt = Math.min(Math.max(dtSec, 0), 0.1);
  const alpha = 1 - Math.exp(-smoothing * clampedDt);
  current.x += (target.x - current.x) * alpha;
  current.y += (target.y - current.y) * alpha;
}

/**
 * Depth-layered vertical scroll parallax factor:
 * far stars (depth ~0.2) move ~0.03x, mid (~0.6) ~0.065x, near (depth ~1.0) ~0.10x.
 */
export function getScrollParallaxFactor(depth: number): number {
  const normalizedDepth = Math.min(1, Math.max(0, (depth - 0.2) / 0.8));
  return 0.03 + normalizedDepth * 0.07;
}

/**
 * Wraps any canvas coordinate smoothly into [-margin, span + margin) using true modulo
 * so long-page scroll offsets never deplete stars at viewport edges.
 */
export function wrapCanvasCoord(coord: number, span: number, margin = 24): number {
  const total = span + margin * 2;
  if (total <= 0) return 0;
  const shifted = (coord + margin) % total;
  return (shifted < 0 ? shifted + total : shifted) - margin;
}

/**
 * Normalizes a pointer or touch coordinate within the viewport to [-1, 1] on both axes
 * and writes into `out` in place (zero per-event allocations when `out` is provided).
 */
export function normalizeParallaxPoint(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  out?: ParallaxState,
): ParallaxState {
  const nx = width > 0 ? Math.min(1, Math.max(-1, (clientX / width - 0.5) * 2)) : 0;
  const ny = height > 0 ? Math.min(1, Math.max(-1, (clientY / height - 0.5) * 2)) : 0;
  if (out) {
    out.x = nx;
    out.y = ny;
    return out;
  }
  return { x: nx, y: ny };
}

// ============================================================================
// Staggered Individual Star Twinkle Pool (2–4 spaced-out soft glints at a time)
// ============================================================================

export const MAX_ACTIVE_TWINKLES = 4;
export const TWINKLE_SPAWN_MIN_SEC = 0.8;
export const TWINKLE_SPAWN_MAX_SEC = 1.8;
export const TWINKLE_DURATION_MIN_SEC = 2.0;
export const TWINKLE_DURATION_MAX_SEC = 2.8;
export const TWINKLE_SPARKLE_MIN_RADIUS = 6.0;
export const TWINKLE_SPARKLE_MAX_RADIUS = 9.0;
export const MIN_TWINKLE_SEPARATION = 0.22;

export interface StarTwinkleSlot {
  /** Index into the stars array, or -1 when slot is inactive */
  starIndex: number;
  elapsed: number;
  duration: number;
  /** Current 0..1 smooth ease-in-out intensity */
  intensity: number;
  /** Half-width of the 4-point star glint in px (6.0..9.0 => 12..18px tip-to-tip) */
  sparkleRadius: number;
}

export interface StarTwinklePool {
  /** Fixed pre-allocated slot array mutated strictly in place (zero per-frame allocations) */
  slots: StarTwinkleSlot[];
  /** Countdown (seconds) until the next random star glint triggers */
  nextSpawnIn: number;
  /** Active count of currently twinkling stars (0..MAX_ACTIVE_TWINKLES) */
  activeCount: number;
  /** Last star index that completed a twinkle so it is not immediately re-picked */
  lastCompletedIndex: number;
}

/** Toroidal distance on wrapped [0, 1) x [0, 1) starfield coordinates */
export function toroidalDistance(ax: number, ay: number, bx: number, by: number): number {
  let dx = Math.abs(ax - bx);
  let dy = Math.abs(ay - by);
  if (dx > 0.5) dx = 1 - dx;
  if (dy > 0.5) dy = 1 - dy;
  return Math.hypot(dx, dy);
}

/** Smooth C-infinity ease-in-out bell curve: 0 at t=0, 1 at t=0.5, 0 at t=1 */
export function computeTwinkleEnvelope(progress: number): number {
  if (progress <= 0 || progress >= 1) return 0;
  const s = Math.sin(Math.PI * progress);
  return s * s;
}

export function createStarTwinklePool(rand: () => number = Math.random): StarTwinklePool {
  const slots: StarTwinkleSlot[] = new Array(MAX_ACTIVE_TWINKLES);
  for (let i = 0; i < MAX_ACTIVE_TWINKLES; i += 1) {
    slots[i] = {
      starIndex: -1,
      elapsed: 0,
      duration: TWINKLE_DURATION_MIN_SEC,
      intensity: 0,
      sparkleRadius: TWINKLE_SPARKLE_MIN_RADIUS,
    };
  }
  return {
    slots,
    nextSpawnIn: 0.35 + rand() * 0.55,
    activeCount: 0,
    lastCompletedIndex: -1,
  };
}

/**
 * Advances active star twinkle envelopes and spawns a new spaced-out random glint
 * every ~0.8–1.8s (up to 4 simultaneous glints, never clustered next to each other).
 * Mutates `pool` strictly in place (zero per-frame allocations).
 */
export function stepStarTwinklePool(
  pool: StarTwinklePool,
  stars: readonly GalaxyStar[],
  dtSec: number,
  rand: () => number = Math.random,
): void {
  const clampedDt = Math.min(Math.max(dtSec, 0), 0.1);
  const slots = pool.slots;
  let activeCount = 0;
  let freeSlotIndex = -1;

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    if (slot.starIndex < 0) {
      if (freeSlotIndex === -1) freeSlotIndex = i;
      continue;
    }

    slot.elapsed += clampedDt;
    if (slot.elapsed >= slot.duration) {
      pool.lastCompletedIndex = slot.starIndex;
      slot.starIndex = -1;
      slot.elapsed = 0;
      slot.intensity = 0;
      if (freeSlotIndex === -1) freeSlotIndex = i;
      continue;
    }

    slot.intensity = computeTwinkleEnvelope(slot.elapsed / slot.duration);
    activeCount += 1;
  }

  pool.nextSpawnIn -= clampedDt;
  if (pool.nextSpawnIn <= 0 && freeSlotIndex !== -1 && stars.length > 0) {
    // Pick a random star that is not already twinkling and well-separated from all active glints
    const maxAttempts = 24;
    let chosenIndex = -1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const candidateIdx = Math.floor(rand() * stars.length) % stars.length;
      if (candidateIdx === pool.lastCompletedIndex && stars.length > 8) continue;

      const candidate = stars[candidateIdx];
      let tooClose = false;
      for (let j = 0; j < slots.length; j += 1) {
        const otherIdx = slots[j].starIndex;
        if (otherIdx < 0) continue;
        if (otherIdx === candidateIdx) {
          tooClose = true;
          break;
        }
        const other = stars[otherIdx];
        if (
          other &&
          toroidalDistance(candidate.x, candidate.y, other.x, other.y) < MIN_TWINKLE_SEPARATION
        ) {
          tooClose = true;
          break;
        }
      }

      if (!tooClose) {
        chosenIndex = candidateIdx;
        break;
      }
    }

    if (chosenIndex !== -1) {
      const slot = slots[freeSlotIndex];
      slot.starIndex = chosenIndex;
      slot.elapsed = 0;
      slot.duration =
        TWINKLE_DURATION_MIN_SEC +
        rand() * (TWINKLE_DURATION_MAX_SEC - TWINKLE_DURATION_MIN_SEC);
      slot.intensity = 0;
      // Total glint width ~12px..18px tip-to-tip (half-arm radius 6.0..9.0px)
      slot.sparkleRadius =
        TWINKLE_SPARKLE_MIN_RADIUS +
        rand() * (TWINKLE_SPARKLE_MAX_RADIUS - TWINKLE_SPARKLE_MIN_RADIUS);
      activeCount += 1;
    }

    pool.nextSpawnIn =
      TWINKLE_SPAWN_MIN_SEC + rand() * (TWINKLE_SPAWN_MAX_SEC - TWINKLE_SPAWN_MIN_SEC);
  } else if (pool.nextSpawnIn <= 0) {
    // Pool is full — re-check briefly once a slot frees up
    pool.nextSpawnIn = 0.25;
  }

  pool.activeCount = activeCount;
}

// ============================================================================
// Cursor Spaceship Visibility & Kinematics
// ============================================================================

export type AmbientRouteView = 'home' | 'subject' | 'study' | 'papers' | 'mcq' | 'mcq-session';

export interface CursorShipVisibilityInput {
  enabled: boolean;
  routeView: AmbientRouteView;
  isFinePointer: boolean;
  prefersReducedMotion: boolean;
}

/**
 * Cursor spaceship is desktop/pointer-only, opt-in via Settings, and strictly
 * hidden in Study Mode, Fullscreen MCQ Mode, and under prefers-reduced-motion.
 */
export function shouldShowCursorShip(input: CursorShipVisibilityInput): boolean {
  if (!input.enabled) return false;
  if (!input.isFinePointer) return false;
  if (input.prefersReducedMotion) return false;
  if (
    input.routeView === 'study' ||
    input.routeView === 'mcq' ||
    input.routeView === 'mcq-session'
  ) {
    return false;
  }
  return true;
}

export interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
}

export const MAX_DUST_PARTICLES = 12;

export interface CursorShipState {
  x: number;
  y: number;
  angle: number;
  initialized: boolean;
  spawnAccumulator: number;
  /** Fixed pre-allocated pool of MAX_DUST_PARTICLES slots mutated strictly in place */
  particles: DustParticle[];
  /** Number of currently alive particles (life > 0) */
  activeParticles: number;
  /** Ring-buffer write cursor for zero-allocation slot reuse */
  nextParticleIndex: number;
}

export function createInitialCursorShipState(): CursorShipState {
  const particles: DustParticle[] = new Array(MAX_DUST_PARTICLES);
  for (let i = 0; i < MAX_DUST_PARTICLES; i += 1) {
    particles[i] = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.44,
      radius: 1,
    };
  }
  return {
    x: 0,
    y: 0,
    angle: -Math.PI / 4,
    initialized: false,
    spawnAccumulator: 0,
    particles,
    activeParticles: 0,
    nextParticleIndex: 0,
  };
}

/** Shortest angular difference in [-PI, PI] */
export function normalizeAngleDelta(targetAngle: number, currentAngle: number): number {
  let diff = (targetAngle - currentAngle) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function stepCursorShip(
  state: CursorShipState,
  targetX: number,
  targetY: number,
  dtSec: number,
): void {
  const clampedDt = Math.min(Math.max(dtSec, 0.001), 0.05);

  if (!state.initialized) {
    state.x = targetX;
    state.y = targetY;
    state.initialized = true;
    return;
  }

  // Smooth frame-rate-independent lerp toward cursor
  const posAlpha = 1 - Math.exp(-9.5 * clampedDt);
  const nextX = state.x + (targetX - state.x) * posAlpha;
  const nextY = state.y + (targetY - state.y) * posAlpha;

  const dx = nextX - state.x;
  const dy = nextY - state.y;
  const stepDist = Math.hypot(dx, dy);

  state.x = nextX;
  state.y = nextY;

  // Rotate gently along travel direction when moving past a subtle deadzone
  if (stepDist > 0.35) {
    const desiredAngle = Math.atan2(dy, dx);
    const angleDelta = normalizeAngleDelta(desiredAngle, state.angle);
    const rotAlpha = 1 - Math.exp(-12 * clampedDt);
    state.angle += angleDelta * rotAlpha;
  }

  // Emit delicate silver dust particle into fixed ring-buffer pool (ZERO allocations)
  state.spawnAccumulator += stepDist;
  if (state.spawnAccumulator >= 8 && stepDist > 0.45) {
    state.spawnAccumulator = 0;
    const idx = state.nextParticleIndex;
    state.nextParticleIndex = (idx + 1) % MAX_DUST_PARTICLES;

    const tailOffset = 10;
    const cosA = Math.cos(state.angle);
    const sinA = Math.sin(state.angle);
    const tailX = state.x - cosA * tailOffset;
    const tailY = state.y - sinA * tailOffset;
    const spread = ((idx % 5) - 2) * 0.9;
    const perpX = -sinA * spread;
    const perpY = cosA * spread;

    const slot = state.particles[idx];
    slot.x = tailX + perpX;
    slot.y = tailY + perpY;
    slot.vx = -cosA * 14 + perpX * 3;
    slot.vy = -sinA * 14 + perpY * 3;
    slot.life = 0.44;
    slot.maxLife = 0.44;
    slot.radius = 0.9 + (idx % 3) * 0.35;
  }

  // Update & decay existing silver dust particles strictly in place
  let alive = 0;
  for (let i = 0; i < MAX_DUST_PARTICLES; i += 1) {
    const p = state.particles[i];
    if (p.life <= 0) continue;
    p.life -= clampedDt;
    if (p.life <= 0) {
      p.life = 0;
      continue;
    }
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
    p.vx *= 0.94;
    p.vy *= 0.94;
    alive += 1;
  }
  state.activeParticles = alive;
}
