export interface ZoomTransform {
  scale: number;
  x: number;
  y: number;
}

export interface ZoomBounds {
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 4;
export const DOUBLE_TAP_ZOOM_SCALE = 2;
export const ZOOM_ACTIVE_THRESHOLD = 1.02;
export const RESET_PILL_THRESHOLD = 1.05;

export const IDENTITY_ZOOM_TRANSFORM: ZoomTransform = {
  scale: 1,
  x: 0,
  y: 0,
};

export function clampZoomScale(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_ZOOM_SCALE;
  return Math.min(MAX_ZOOM_SCALE, Math.max(MIN_ZOOM_SCALE, scale));
}

/**
 * Clamps pan offsets (x, y) for `transform: translate3d(x, y, 0) scale(s)`
 * with `transform-origin: center center` so the zoomed image stays flush within
 * its frame and can never be dragged off-screen.
 */
export function clampZoomTranslation(
  x: number,
  y: number,
  scale: number,
  bounds: ZoomBounds,
): Point2D {
  const safeScale = clampZoomScale(scale);
  if (safeScale <= ZOOM_ACTIVE_THRESHOLD || bounds.width <= 0 || bounds.height <= 0) {
    return { x: 0, y: 0 };
  }

  const maxX = Math.max(0, (bounds.width * (safeScale - 1)) / 2);
  const maxY = Math.max(0, (bounds.height * (safeScale - 1)) / 2);

  return {
    x: Math.min(maxX, Math.max(-maxX, Number.isFinite(x) ? x : 0)),
    y: Math.min(maxY, Math.max(-maxY, Number.isFinite(y) ? y : 0)),
  };
}

export function clampZoomTransform(
  transform: ZoomTransform,
  bounds: ZoomBounds,
): ZoomTransform {
  const scale = clampZoomScale(transform.scale);
  if (scale <= ZOOM_ACTIVE_THRESHOLD) {
    return { scale: MIN_ZOOM_SCALE, x: 0, y: 0 };
  }
  const { x, y } = clampZoomTranslation(transform.x, transform.y, scale, bounds);
  return { scale, x, y };
}

/**
 * Computes the next zoom transform during a 2-finger pinch gesture so the content
 * under the initial pinch midpoint stays anchored beneath the current midpoint.
 * `startMidpointOffset` and `currentMidpointOffset` are relative to the frame center.
 */
export function computePinchTransform(params: {
  startTransform: ZoomTransform;
  startDistance: number;
  currentDistance: number;
  startMidpointOffset: Point2D;
  currentMidpointOffset: Point2D;
  bounds: ZoomBounds;
}): ZoomTransform {
  const {
    startTransform,
    startDistance,
    currentDistance,
    startMidpointOffset,
    currentMidpointOffset,
    bounds,
  } = params;

  if (startDistance <= 0 || currentDistance <= 0) {
    return clampZoomTransform(startTransform, bounds);
  }

  const ratio = currentDistance / startDistance;
  const nextScale = clampZoomScale(startTransform.scale * ratio);

  if (nextScale <= ZOOM_ACTIVE_THRESHOLD) {
    return { scale: MIN_ZOOM_SCALE, x: 0, y: 0 };
  }

  const safeStartScale = Math.max(MIN_ZOOM_SCALE, startTransform.scale);
  const contentX = (startMidpointOffset.x - startTransform.x) / safeStartScale;
  const contentY = (startMidpointOffset.y - startTransform.y) / safeStartScale;

  const rawX = currentMidpointOffset.x - contentX * nextScale;
  const rawY = currentMidpointOffset.y - contentY * nextScale;

  const clamped = clampZoomTranslation(rawX, rawY, nextScale, bounds);
  return {
    scale: nextScale,
    x: clamped.x,
    y: clamped.y,
  };
}

/**
 * Toggles double-tap zoom smoothly between 1x and 2x centered near the tap point.
 * `tapOffsetFromCenter` is relative to the image frame center.
 */
export function computeDoubleTapTransform(params: {
  currentScale: number;
  tapOffsetFromCenter: Point2D;
  bounds: ZoomBounds;
}): ZoomTransform {
  const { currentScale, tapOffsetFromCenter, bounds } = params;

  if (currentScale > ZOOM_ACTIVE_THRESHOLD) {
    return { ...IDENTITY_ZOOM_TRANSFORM };
  }

  const targetScale = DOUBLE_TAP_ZOOM_SCALE;
  const rawX = tapOffsetFromCenter.x * (1 - targetScale);
  const rawY = tapOffsetFromCenter.y * (1 - targetScale);
  const clamped = clampZoomTranslation(rawX, rawY, targetScale, bounds);

  return {
    scale: targetScale,
    x: clamped.x,
    y: clamped.y,
  };
}

/**
 * Scroll-safety rule: keep `pan-y` at 1x so vertical scrolling works effortlessly,
 * and switch to `none` ONLY while pinching (2+ touches) or while zoomed in (scale > 1.02).
 */
export function resolveZoomTouchAction(scale: number, isPinching: boolean): 'pan-y' | 'none' {
  if (isPinching || scale > ZOOM_ACTIVE_THRESHOLD) {
    return 'none';
  }
  return 'pan-y';
}

export function shouldShowResetZoomPill(scale: number): boolean {
  return scale > RESET_PILL_THRESHOLD;
}

export function formatZoomScaleLabel(scale: number): string {
  return `${clampZoomScale(scale).toFixed(1)}x`;
}
