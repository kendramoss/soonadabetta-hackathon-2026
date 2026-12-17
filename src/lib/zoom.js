// Where a photo sits in the viewer (#231), worked out apart from the page so it can be tested.
// `zoom` 1 is the whole photo; the view scrolls by x and y inside the zoomed photo.

export const MAX_ZOOM = 8;
export const clampZoom = (z) => Math.min(MAX_ZOOM, Math.max(1, z));

/** The zoomed photo's size and, where it is smaller than the view, the space that centres it. */
export function placeAt(photo, view, zoom) {
  const fit = Math.min(view.w / photo.w, view.h / photo.h);
  const w = photo.w * fit * zoom;
  const h = photo.h * fit * zoom;
  return { w, h, left: Math.max(0, (view.w - w) / 2), top: Math.max(0, (view.h - h) / 2) };
}

/** The scroll position after zooming from one level to another: what is under `point` stays under it. */
export function scrollFor(photo, view, from, to, scroll, point) {
  const a = placeAt(photo, view, from);
  const b = placeAt(photo, view, to);
  const keep = (at, pad, size, pad2, size2, p, room) => Math.min(Math.max(0, size2 - room), Math.max(0, ((at + p - pad) / size) * size2 + pad2 - p));
  return {
    x: keep(scroll.x, a.left, a.w, b.left, b.w, point.x, view.w),
    y: keep(scroll.y, a.top, a.h, b.top, b.h, point.y, view.h),
  };
}

/** A finger's sideways move on a whole photo: 1 for the next one, -1 for the one before, or 0. */
export function swipeOf(dx, dy) {
  return Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? 1 : -1) : 0;
}
