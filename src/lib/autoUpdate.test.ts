import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_RELOAD_COOLDOWN_MS,
  RELOADED_FOR_BUILD_KEY,
  VISIBILITY_THROTTLE_MS,
  clearReloadLockIfUpdated,
  evaluateAutoReloadGuards,
  parseRemoteBuildId,
  shouldEnableAutoUpdate,
  shouldThrottleVisibilityCheck,
  type StorageLike,
} from './autoUpdate';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('shouldEnableAutoUpdate disables in dev and local Capacitor bundles but enables for live Vercel URL', () => {
  // Dev mode -> disabled
  assert.equal(
    shouldEnableAutoUpdate({
      isDev: true,
      isNativeCapacitor: false,
      protocol: 'https:',
      hostname: 'lockin27.vercel.app',
      currentBuildId: 'abc1234',
    }),
    false,
  );

  // Capacitor loading bundled capacitor:// asset -> disabled
  assert.equal(
    shouldEnableAutoUpdate({
      isDev: false,
      isNativeCapacitor: true,
      protocol: 'capacitor:',
      hostname: 'localhost',
      currentBuildId: 'abc1234',
    }),
    false,
  );

  // Capacitor loading http://localhost bundled assets -> disabled
  assert.equal(
    shouldEnableAutoUpdate({
      isDev: false,
      isNativeCapacitor: true,
      protocol: 'https:',
      hostname: 'localhost',
      currentBuildId: 'abc1234',
    }),
    false,
  );

  // Capacitor loading live Vercel URL -> enabled!
  assert.equal(
    shouldEnableAutoUpdate({
      isDev: false,
      isNativeCapacitor: true,
      protocol: 'https:',
      hostname: 'lockin27.vercel.app',
      currentBuildId: 'abc1234',
    }),
    true,
  );

  // Production web / PWA -> enabled!
  assert.equal(
    shouldEnableAutoUpdate({
      isDev: false,
      isNativeCapacitor: false,
      protocol: 'https:',
      hostname: 'lockin27.vercel.app',
      currentBuildId: 'abc1234',
    }),
    true,
  );
});

test('parseRemoteBuildId strictly validates non-empty strings of length >= 6', () => {
  assert.equal(parseRemoteBuildId(null), null);
  assert.equal(parseRemoteBuildId({}), null);
  assert.equal(parseRemoteBuildId({ buildId: 1234567 }), null);
  assert.equal(parseRemoteBuildId({ buildId: 'short' }), null);
  assert.equal(parseRemoteBuildId({ buildId: '   12345  ' }), null);
  assert.equal(parseRemoteBuildId({ buildId: 'a1b2c3d4' }), 'a1b2c3d4');
  assert.equal(parseRemoteBuildId({ buildId: ' 1766771234567 ' }), '1766771234567');
});

test('evaluateAutoReloadGuards enforces same-build lock and 5-minute cooldown lock', () => {
  const now = 1_766_771_500_000;

  // Same build -> up-to-date
  assert.deepEqual(
    evaluateAutoReloadGuards({
      currentBuildId: 'build_v1',
      remoteBuildId: 'build_v1',
      reloadedForBuild: null,
      lastAutoReloadAtRaw: null,
      nowMs: now,
    }),
    { allowed: false, reason: 'up-to-date' },
  );

  // Guard 1: already reloaded for remoteBuildId in this session -> blocked
  assert.deepEqual(
    evaluateAutoReloadGuards({
      currentBuildId: 'build_v1',
      remoteBuildId: 'build_v2',
      reloadedForBuild: 'build_v2',
      lastAutoReloadAtRaw: null,
      nowMs: now,
    }),
    { allowed: false, reason: 'same-build-lock' },
  );

  // Guard 2: reloaded less than 5 minutes ago -> blocked
  assert.deepEqual(
    evaluateAutoReloadGuards({
      currentBuildId: 'build_v1',
      remoteBuildId: 'build_v3',
      reloadedForBuild: null,
      lastAutoReloadAtRaw: String(now - (AUTO_RELOAD_COOLDOWN_MS - 1_000)),
      nowMs: now,
    }),
    { allowed: false, reason: 'cooldown-lock' },
  );

  // Guard 2 expired (>= 5 minutes ago) & no same-build lock -> allowed
  assert.deepEqual(
    evaluateAutoReloadGuards({
      currentBuildId: 'build_v1',
      remoteBuildId: 'build_v3',
      reloadedForBuild: 'build_v2',
      lastAutoReloadAtRaw: String(now - AUTO_RELOAD_COOLDOWN_MS),
      nowMs: now,
    }),
    { allowed: true, reason: 'ready' },
  );
});

test('clearReloadLockIfUpdated removes sessionStorage lock only when running build matches', () => {
  const storage = createMemoryStorage({ [RELOADED_FOR_BUILD_KEY]: 'build_v2' });

  // Stale bundle still running -> keep lock in place to prevent infinite reload loop
  assert.equal(clearReloadLockIfUpdated('build_v1', storage), false);
  assert.equal(storage.getItem(RELOADED_FOR_BUILD_KEY), 'build_v2');

  // Updated bundle running -> clear lock cleanly for future deployments
  assert.equal(clearReloadLockIfUpdated('build_v2', storage), true);
  assert.equal(storage.getItem(RELOADED_FOR_BUILD_KEY), null);
});

test('shouldThrottleVisibilityCheck enforces 60-second visibility throttle', () => {
  const base = 1_766_771_000_000;
  assert.equal(shouldThrottleVisibilityCheck(0, base), false);
  assert.equal(shouldThrottleVisibilityCheck(base, base + VISIBILITY_THROTTLE_MS - 1), true);
  assert.equal(shouldThrottleVisibilityCheck(base, base + VISIBILITY_THROTTLE_MS), false);
});
