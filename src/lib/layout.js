// The board's layout for the space it really has (#231). UI Kit has no media queries, and the app's
// code runs in a hidden frame. Jira keeps that frame exactly as wide as its content area, so the
// frame's width is the board's width: it follows the window, Jira's sidebar and the Rovo panel.

const PAGE_MAX = 1240; // the page's widest
const PAGE_SIDES = 32; // its left and right padding
const PANEL_GAP = 24; // between the two panels
const PHOTO_SIDES = 34; // the photo box's padding and border
const STEP = 4; // photo sizes move in steps, so dragging a window edge doesn't redraw at every pixel

// Content widths where the layout changes. Each is the narrowest that still fits, not a device.
const TWO_PANELS = 800;
const WIDE_PART = 1000;
const SIDEWAYS_PHOTO = 400;
const FIELDS_IN_A_ROW = 560;
const PREVIEWS = 480;

/** A phone held either way: the short side of its screen is under 600 px. Tablets and computers are not. */
export function isPhone(screen) {
  const short = Math.min(screen?.width ?? 0, screen?.height ?? 0);
  return short > 0 && short < 600;
}

/** How many cells at least `min` wide fit across `width`, from 1 to `max`. */
export function across(width, min, max, gap = 8) {
  return Math.max(1, Math.min(max, Math.floor((width + gap) / (min + gap))));
}

/**
 * Everything about the layout that depends on width. `frame` is the width Jira gives the board; before
 * the frame has one, the screen's stands in. A phone always gets one column, even where the browser
 * shows Jira zoomed out at a computer's width.
 */
export function layoutFor(frame, screen) {
  const given = frame > 0 ? frame : (screen?.width ?? 0) || PAGE_MAX;
  const content = Math.max(200, Math.min(PAGE_MAX, given) - PAGE_SIDES);
  const twoPanels = content >= TWO_PANELS && !isPhone(screen);
  const part = twoPanels ? (content >= WIDE_PART ? 360 : 300) : content;
  const mobile = isPhone(screen) || content < FIELDS_IN_A_ROW;
  const read = twoPanels ? content - part - PANEL_GAP : content;
  // Held sideways, a phone is wide but short: a full-width photo would be taller than the screen.
  const sideways = isPhone(screen) && given > Math.min(screen.width, screen.height) && given <= Math.max(screen.width, screen.height);
  const photo = Math.min(sideways ? SIDEWAYS_PHOTO : Infinity, Math.floor((read - PHOTO_SIDES) / STEP) * STEP);
  return {
    twoPanels,
    mobile, // a phone, or a window about as narrow
    lane: Math.min(300, Math.round((content * 0.82) / STEP) * STEP), // one line's column in the sideways row: the next one peeks in
    part: twoPanels ? part : null, // the right panel's width, or null for the full width
    photo, // the photo box's inside width
    previews: photo >= PREVIEWS, // room for the column of previews beside the main photo
    columns: across(read, 196, 4), // production lines side by side
    cards: across(read, 196, 3), // cards side by side in a search
    fields: read >= FIELDS_IN_A_ROW ? 'row' : read >= 420 ? 'pairs' : 'stack',
    header: content >= FIELDS_IN_A_ROW ? 'row' : 'stack',
    shortTabs: content < 520,
    help: Math.min(380, content - 40),
    viewer: Math.min(600, Math.floor((given - 56) / 2) * 2), // the photo viewer's width, inside the popup's own edges
  };
}

/** Lines per row: up to four side by side where they fit; a plant with more gets rows of three at most. */
export function columnsPerRow(lines, fit) {
  return Math.max(1, Math.min(fit, lines > 4 ? 3 : lines));
}

/** Split a list into rows of `n`. */
export function rowsOf(list, n) {
  const rows = [];
  for (let i = 0; i < list.length; i += n) rows.push(list.slice(i, i + n));
  return rows;
}
