import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOUBLE_TAP_ZOOM_SCALE,
  IDENTITY_ZOOM_TRANSFORM,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  clampZoomScale,
  clampZoomTransform,
  clampZoomTranslation,
  computeDoubleTapTransform,
  computePinchTransform,
  formatZoomScaleLabel,
  resolveZoomTouchAction,
  shouldShowResetZoomPill,
} from './imageZoom';

test('clampZoomScale enforces 1x..4x bounds safely', () => {
  assert.equal(clampZoomScale(0.4), MIN_ZOOM_SCALE);
  assert.equal(clampZoomScale(1), 1);
  assert.equal(clampZoomScale(2.35), 2.35);
  assert.equal(clampZoomScale(6.2), MAX_ZOOM_SCALE);
  assert.equal(clampZoomScale(Number.NaN), MIN_ZOOM_SCALE);
});

test('clampZoomTranslation prevents dragging image outside frame bounds and zeroes at 1x', () => {
  const bounds = { width: 400, height: 300 };

  assert.deepEqual(clampZoomTranslation(120, -90, 1, bounds), { x: 0, y: 0 });
  assert.deepEqual(clampZoomTranslation(120, -90, 1.01, bounds), { x: 0, y: 0 });

  // At 2x on 400x300, max pan is ±200 horizontally and ±150 vertically
  assert.deepEqual(clampZoomTranslation(500, -400, 2, bounds), { x: 200, y: -150 });
  assert.deepEqual(clampZoomTranslation(-80, 60, 2, bounds), { x: -80, y: 60 });
});

test('computePinchTransform anchors zoom around pinch midpoint and clamps to 1x..4x', () => {
  const bounds = { width: 400, height: 300 };

  // Pinching out 2x at center keeps translation centered
  const centered = computePinchTransform({
    startTransform: IDENTITY_ZOOM_TRANSFORM,
    startDistance: 100,
    currentDistance: 200,
    startMidpointOffset: { x: 0, y: 0 },
    currentMidpointOffset: { x: 0, y: 0 },
    bounds,
  });
  assert.equal(centered.scale, 2);
  assert.equal(centered.x, 0);
  assert.equal(centered.y, 0);

  // Pinching out 2x near right-bottom keeps point under fingers anchored
  const offCenter = computePinchTransform({
    startTransform: IDENTITY_ZOOM_TRANSFORM,
    startDistance: 100,
    currentDistance: 200,
    startMidpointOffset: { x: 80, y: 50 },
    currentMidpointOffset: { x: 80, y: 50 },
    bounds,
  });
  assert.equal(offCenter.scale, 2);
  assert.equal(offCenter.x, -80);
  assert.equal(offCenter.y, -50);

  // Over-pinching clamps at 4x
  const capped = computePinchTransform({
    startTransform: { scale: 2, x: 0, y: 0 },
    startDistance: 100,
    currentDistance: 350,
    startMidpointOffset: { x: 0, y: 0 },
    currentMidpointOffset: { x: 0, y: 0 },
    bounds,
  });
  assert.equal(capped.scale, 4);

  // Pinching back down below 1.02 snaps cleanly to identity 1x
  const reset = computePinchTransform({
    startTransform: { scale: 2, x: -50, y: 40 },
    startDistance: 200,
    currentDistance: 90,
    startMidpointOffset: { x: 0, y: 0 },
    currentMidpointOffset: { x: 0, y: 0 },
    bounds,
  });
  assert.deepEqual(reset, IDENTITY_ZOOM_TRANSFORM);
});

test('computeDoubleTapTransform toggles cleanly between 1x and 2x near tap point', () => {
  const bounds = { width: 400, height: 300 };

  const zoomedIn = computeDoubleTapTransform({
    currentScale: 1,
    tapOffsetFromCenter: { x: 75, y: -40 },
    bounds,
  });
  assert.equal(zoomedIn.scale, DOUBLE_TAP_ZOOM_SCALE);
  assert.equal(zoomedIn.x, -75);
  assert.equal(zoomedIn.y, 40);

  const zoomedOut = computeDoubleTapTransform({
    currentScale: 2,
    tapOffsetFromCenter: { x: 75, y: -40 },
    bounds,
  });
  assert.deepEqual(zoomedOut, IDENTITY_ZOOM_TRANSFORM);
});

test('resolveZoomTouchAction preserves vertical scroll at 1x and locks only when pinching or zoomed', () => {
  assert.equal(resolveZoomTouchAction(1, false), 'pan-y');
  assert.equal(resolveZoomTouchAction(1.02, false), 'pan-y');
  assert.equal(resolveZoomTouchAction(1, true), 'none');
  assert.equal(resolveZoomTouchAction(1.05, false), 'none');
  assert.equal(resolveZoomTouchAction(2.4, false), 'none');
});

test('reset pill threshold and formatting match spec (> 1.05x)', () => {
  assert.equal(shouldShowResetZoomPill(1), false);
  assert.equal(shouldShowResetZoomPill(1.05), false);
  assert.equal(shouldShowResetZoomPill(1.06), true);
  assert.equal(formatZoomScaleLabel(2.14), '2.1x');
  assert.deepEqual(clampZoomTransform({ scale: 1.01, x: 25, y: -15 }, { width: 300, height: 200 }), {
    scale: 1,
    x: 0,
    y: 0,
  });
});
