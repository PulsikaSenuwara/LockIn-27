import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTwinkleEnvelope,
  createGalaxyStars,
  createInitialCursorShipState,
  createStarTwinklePool,
  GALAXY_NEBULA_CLOUDS,
  GALAXY_STAR_COUNT,
  getScrollParallaxFactor,
  MAX_ACTIVE_TWINKLES,
  MAX_DUST_PARTICLES,
  MIN_TWINKLE_SEPARATION,
  normalizeAngleDelta,
  normalizeParallaxPoint,
  shouldShowCursorShip,
  stepCursorShip,
  stepGalaxyStars,
  stepParallax,
  stepParallaxInPlace,
  stepStarTwinklePool,
  toroidalDistance,
  TWINKLE_DURATION_MAX_SEC,
  TWINKLE_DURATION_MIN_SEC,
  TWINKLE_SPARKLE_MAX_RADIUS,
  TWINKLE_SPARKLE_MIN_RADIUS,
  wrapCanvasCoord,
} from './spaceAmbient';
import { DEFAULT_APP_SETTINGS } from './storage';

test('app_settings locks background to galaxy (no bgMode option) and enables cursorShip permanently', () => {
  assert.equal('bgMode' in DEFAULT_APP_SETTINGS, false);
  assert.equal(DEFAULT_APP_SETTINGS.cursorShip, true);
});

test('galaxy generator produces ~140 strictly monochrome stars and 2 faint charcoal dust clouds', () => {
  const stars = createGalaxyStars();
  assert.equal(stars.length, GALAXY_STAR_COUNT);
  assert.equal(GALAXY_STAR_COUNT, 140);
  assert.equal(GALAXY_NEBULA_CLOUDS.length, 2);

  for (const star of stars) {
    assert.ok(star.x >= 0 && star.x < 1);
    assert.ok(star.y >= 0 && star.y < 1);
    assert.ok(star.color === '#FFFFFF' || star.color === '#A1A1AA');
    assert.ok(star.baseAlpha > 0 && star.baseAlpha <= 1);
  }

  // Ensure nebula clouds remain neutral low-opacity charcoal/slate (no saturated RGB channels)
  for (const cloud of GALAXY_NEBULA_CLOUDS) {
    assert.match(cloud.innerColor, /^rgba\((\d+),\s*\1,\s*\d+,\s*0\.0[1-6]\d*\)$/);
  }
});

test('galaxy star drift wraps cleanly across [0, 1) and parallax damps smoothly', () => {
  const stars = createGalaxyStars(10, 42);
  const initialX = stars[0].x;
  stepGalaxyStars(stars, 0.05);
  assert.notEqual(stars[0].x, initialX);
  for (const star of stars) {
    assert.ok(star.x >= 0 && star.x < 1);
    assert.ok(star.y >= 0 && star.y < 1);
  }

  const next = stepParallax({ x: 0, y: 0 }, { x: 1, y: -1 }, 0.05);
  assert.ok(next.x > 0 && next.x < 1);
  assert.ok(next.y < 0 && next.y > -1);
});

test('scroll parallax scales by star depth (0.03x far to 0.10x near) and wraps smoothly across long scrolls', () => {
  assert.ok(Math.abs(getScrollParallaxFactor(0.2) - 0.03) < 1e-9);
  assert.ok(Math.abs(getScrollParallaxFactor(0.6) - 0.065) < 1e-9);
  assert.ok(Math.abs(getScrollParallaxFactor(1.0) - 0.1) < 1e-9);
  // Clamps gracefully outside [0.2, 1.0]
  assert.ok(Math.abs(getScrollParallaxFactor(0) - 0.03) < 1e-9);
  assert.ok(Math.abs(getScrollParallaxFactor(2) - 0.1) < 1e-9);

  // Even after scrolling 25,000px down a long page, coordinates stay strictly within [-24, height + 24)
  const height = 844;
  for (const rawY of [-25000, -1800, -25, 0, 420, 868, 15000]) {
    const wrapped = wrapCanvasCoord(rawY, height, 24);
    assert.ok(wrapped >= -24 && wrapped < height + 24, `wrapped=${wrapped}`);
  }
});

test('touch/pointer parallax normalizes coordinates to [-1, 1] and eases smoothly back to center on release', () => {
  const target = { x: 0, y: 0 };
  const ref = normalizeParallaxPoint(390, 0, 390, 844, target);
  assert.strictEqual(ref, target);
  assert.equal(target.x, 1);
  assert.equal(target.y, -1);

  // Clamps out-of-viewport touch coordinates cleanly
  normalizeParallaxPoint(-50, 1200, 390, 844, target);
  assert.equal(target.x, -1);
  assert.equal(target.y, 1);

  // Smooth ease-back toward (0, 0) instead of snapping sharply
  const current = { x: 0.9, y: -0.8 };
  const center = { x: 0, y: 0 };
  stepParallaxInPlace(current, center, 0.033, 2.4);
  assert.ok(current.x > 0 && current.x < 0.9);
  assert.ok(current.y < 0 && current.y > -0.8);

  for (let i = 0; i < 90; i += 1) {
    stepParallaxInPlace(current, center, 0.033, 2.4);
  }
  assert.ok(Math.abs(current.x) < 0.01);
  assert.ok(Math.abs(current.y) < 0.01);
});

test('staggered star twinkle pool glints only 2-4 well-spaced random stars at a time with smooth ease-in-out and zero allocations', () => {
  // Smooth bell curve: 0 at edges, 1 at midpoint, symmetric
  assert.equal(computeTwinkleEnvelope(0), 0);
  assert.equal(computeTwinkleEnvelope(1), 0);
  assert.ok(Math.abs(computeTwinkleEnvelope(0.5) - 1) < 1e-9);
  assert.ok(Math.abs(computeTwinkleEnvelope(0.25) - computeTwinkleEnvelope(0.75)) < 1e-9);

  // Toroidal distance wraps across edges cleanly
  assert.ok(Math.abs(toroidalDistance(0.02, 0.5, 0.98, 0.5) - 0.04) < 1e-9);

  const stars = createGalaxyStars(GALAXY_STAR_COUNT, 999);
  let seed = 1234567;
  const deterministicRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const pool = createStarTwinklePool(deterministicRand);
  const initialSlotRefs = pool.slots.slice();
  let maxSimultaneous = 0;
  let observedMultiActive = false;

  // Simulate 20 seconds at ~30fps
  for (let frame = 0; frame < 600; frame += 1) {
    stepStarTwinklePool(pool, stars, 1 / 30, deterministicRand);
    assert.ok(pool.activeCount >= 0 && pool.activeCount <= MAX_ACTIVE_TWINKLES);
    if (pool.activeCount > maxSimultaneous) maxSimultaneous = pool.activeCount;
    if (pool.activeCount >= 2) observedMultiActive = true;

    // Verify all simultaneously active twinkling stars stay well separated and within spec bounds
    const activeSlots = pool.slots.filter((s) => s.starIndex >= 0);
    assert.equal(activeSlots.length, pool.activeCount);
    for (let i = 0; i < activeSlots.length; i += 1) {
      const a = activeSlots[i];
      assert.ok(a.duration >= TWINKLE_DURATION_MIN_SEC && a.duration <= TWINKLE_DURATION_MAX_SEC);
      assert.ok(
        a.sparkleRadius >= TWINKLE_SPARKLE_MIN_RADIUS &&
          a.sparkleRadius <= TWINKLE_SPARKLE_MAX_RADIUS,
      );
      for (let j = i + 1; j < activeSlots.length; j += 1) {
        const b = activeSlots[j];
        assert.notEqual(a.starIndex, b.starIndex);
        const dist = toroidalDistance(
          stars[a.starIndex].x,
          stars[a.starIndex].y,
          stars[b.starIndex].x,
          stars[b.starIndex].y,
        );
        assert.ok(
          dist >= MIN_TWINKLE_SEPARATION,
          `simultaneous twinkles too close: ${dist} < ${MIN_TWINKLE_SEPARATION}`,
        );
      }
    }
  }

  assert.equal(observedMultiActive, true, 'should reach 2+ staggered active glints');
  assert.ok(maxSimultaneous >= 2 && maxSimultaneous <= MAX_ACTIVE_TWINKLES);

  // Confirm zero new slot objects were allocated
  for (let i = 0; i < MAX_ACTIVE_TWINKLES; i += 1) {
    assert.strictEqual(pool.slots[i], initialSlotRefs[i]);
  }
});

test('cursor spaceship visibility enforces desktop fine pointer, route exclusions, and reduced motion', () => {
  assert.equal(
    shouldShowCursorShip({
      enabled: true,
      routeView: 'home',
      isFinePointer: true,
      prefersReducedMotion: false,
    }),
    true,
  );
  assert.equal(
    shouldShowCursorShip({
      enabled: true,
      routeView: 'subject',
      isFinePointer: true,
      prefersReducedMotion: false,
    }),
    true,
  );
  // Disabled in Settings
  assert.equal(
    shouldShowCursorShip({
      enabled: false,
      routeView: 'home',
      isFinePointer: true,
      prefersReducedMotion: false,
    }),
    false,
  );
  // Hidden in Study Mode
  assert.equal(
    shouldShowCursorShip({
      enabled: true,
      routeView: 'study',
      isFinePointer: true,
      prefersReducedMotion: false,
    }),
    false,
  );
  // Hidden in Fullscreen MCQ Mode
  assert.equal(
    shouldShowCursorShip({
      enabled: true,
      routeView: 'mcq-session',
      isFinePointer: true,
      prefersReducedMotion: false,
    }),
    false,
  );
  // Hidden on touch / coarse pointer devices
  assert.equal(
    shouldShowCursorShip({
      enabled: true,
      routeView: 'home',
      isFinePointer: false,
      prefersReducedMotion: false,
    }),
    false,
  );
  // Hidden when prefers-reduced-motion is enabled
  assert.equal(
    shouldShowCursorShip({
      enabled: true,
      routeView: 'home',
      isFinePointer: true,
      prefersReducedMotion: true,
    }),
    false,
  );
});

test('cursor spaceship lerps smoothly, rotates along heading, and uses fixed 12-particle in-place pool', () => {
  assert.equal(MAX_DUST_PARTICLES, 12);
  const ship = createInitialCursorShipState();
  const initialSlotRefs = ship.particles.slice();
  assert.equal(ship.particles.length, MAX_DUST_PARTICLES);
  assert.equal(ship.activeParticles, 0);

  // First step snaps cleanly to initial cursor without teleport trail
  stepCursorShip(ship, 100, 100, 0.016);
  assert.equal(ship.x, 100);
  assert.equal(ship.y, 100);
  assert.equal(ship.activeParticles, 0);

  // Move cursor to the right -> ship lerps smoothly and spawns fading dust particles in place
  for (let i = 0; i < 20; i += 1) {
    stepCursorShip(ship, 420, 100, 0.016);
  }
  assert.ok(ship.x > 300 && ship.x <= 420);
  assert.ok(Math.abs(normalizeAngleDelta(0, ship.angle)) < 0.25);
  assert.equal(ship.particles.length, MAX_DUST_PARTICLES);
  assert.ok(ship.activeParticles > 0 && ship.activeParticles <= MAX_DUST_PARTICLES);

  // Confirm ZERO new DustParticle objects were allocated
  for (let i = 0; i < MAX_DUST_PARTICLES; i += 1) {
    assert.strictEqual(ship.particles[i], initialSlotRefs[i]);
  }

  // Hold cursor still for 1 second -> active dust count decays completely to 0
  for (let i = 0; i < 40; i += 1) {
    stepCursorShip(ship, 420, 100, 0.03);
  }
  assert.equal(ship.activeParticles, 0);
  assert.equal(ship.particles.length, MAX_DUST_PARTICLES);
});
