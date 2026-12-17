// The phone layout (#231). UI Kit has no media queries, and the app's code runs in a hidden frame, so
// the window's size says nothing about the page. The device's own screen size is right in there too.

/** A phone held either way: the short side of its screen is under 600 px. Tablets and computers are not. */
export function isPhone(screen) {
  const short = Math.min(screen?.width ?? 0, screen?.height ?? 0);
  return short > 0 && short < 600;
}

// The page's margin and the photo box's padding and border, on both sides.
const AROUND_PHOTO = 72;

/** How wide the photo can be on this phone, upright. */
export function phonePhotoWidth(screen) {
  return Math.min(440, Math.max(220, Math.min(screen.width, screen.height) - AROUND_PHOTO));
}

/** Split a list into rows of `n`. */
export function rowsOf(list, n) {
  const rows = [];
  for (let i = 0; i < list.length; i += n) rows.push(list.slice(i, i + n));
  return rows;
}
