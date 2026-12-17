// The mobile photo viewer (#231): where a zoomed photo sits in its frame. UI Kit reports no drags and
// can't set a scroll position, so people tap the spot they want to see and the photo moves there.

/** Sizes, as multiples of the whole photo: all of it, filling the frame, then closer. */
export function zoomLevels(whole, frame) {
  const fill = Math.max(frame.w / whole.w, frame.h / whole.h, 1.5);
  return [1, fill, fill * 1.6, fill * 2.5];
}

const clamp = (v, max) => Math.min(Math.max(v, 0), Math.max(max, 0));
const even = (n) => Math.round(n / 2) * 2;

/**
 * The photo's size and place at `scale`, looking at `at` (0 to 1 across and down the photo). `x` and `y`
 * are how far it is moved left and up; `padX` and `padY` centre it where it is smaller than the frame.
 */
export function placeZoom(whole, frame, scale, at) {
  const w = even(whole.w * scale);
  const h = even(whole.h * scale);
  return {
    w,
    h,
    x: even(clamp(at.x * w - frame.w / 2, w - frame.w)),
    y: even(clamp(at.y * h - frame.h / 2, h - frame.h)),
    padX: Math.max(0, Math.floor((frame.w - w) / 2)),
    padY: Math.max(0, Math.floor((frame.h - h) / 2)),
  };
}

/** The spot on the photo under a point of the frame (0 to 1 across and down the frame). */
export function spotAt(place, frame, point) {
  const to01 = (v) => Math.min(1, Math.max(0, v));
  return {
    x: to01((place.x - place.padX + point.x * frame.w) / place.w),
    y: to01((place.y - place.padY + point.y * frame.h) / place.h),
  };
}
