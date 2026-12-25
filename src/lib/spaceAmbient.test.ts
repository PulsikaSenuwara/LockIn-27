import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGalaxyStars,
  createInitialCursorShipState,
  GALAXY_NEBULA_CLOUDS,
  GALAXY_STAR_COUNT,
  MAX_DUST_PARTICLES,
  normalizeAngleDelta,
  shouldShowCursorShip,
  stepCursorShip,
  stepGalaxyStars,
  stepParallax,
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
