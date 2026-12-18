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
    sideways, // a phone held sideways
    // The screen's real height. iPhones keep the upright numbers when they are turned (#237).
    tall: sideways ? Math.min(screen.width, screen.height) : screen?.height || 700,
    mobile, // a phone, or a window about as narrow
    content, // the width inside the page's padding
    read, // the left panel's width, when the right one is open
    part: twoPanels ? part : null, // the right panel's width, or null for the full width
    photo, // the photo box's inside width
    previews: photo >= PREVIEWS, // room for the column of previews beside the main photo
    header: content >= FIELDS_IN_A_ROW ? 'row' : 'stack',
    shortTabs: content < 520,
    help: Math.min(380, content - 40),
  };
}

/** The layout for the photo panel on an issue: one column the panel's full width, with no page padding. */
export function issueLayoutFor(frame, screen) {
  const layout = layoutFor(frame, screen);
  const width = frame > 0 ? frame : layout.content;
  const photo = Math.min(layout.sideways ? SIDEWAYS_PHOTO : Infinity, Math.max(160, Math.floor((width - PHOTO_SIDES) / STEP) * STEP));
  return { ...layout, twoPanels: false, part: null, content: width, read: width, photo, previews: photo >= PREVIEWS };
}

const LANE_GAP = 8;
const NEW_REPORT = 130; // the New report button and the space before it
const BACK = 100; // the Back button and the space after it

/**
 * The Problems board in `width`, one column per line. Where every line fits, they share the row. Where
 * they don't, a phone gets a row to swipe, with columns `lane` wide, so part of the next line shows at
 * the edge; a wider window gets `across` whole columns, moved with the arrows under them.
 */
export function boardFor(width, lines, mobile = false, back = false) {
  const whole = mobile ? 1 : Math.max(1, Math.floor((width + LANE_GAP) / (250 + LANE_GAP)));
  const room = mobile ? width : width - NEW_REPORT - (back ? BACK : 0); // for the search and filters
  const fit = lines <= whole;
  return {
    lane: !fit && mobile ? Math.min(300, Math.round((width * 0.82) / STEP) * STEP) : null,
    across: !fit && !mobile ? whole : null,
    cards: across(width, 196, width >= 1000 ? 4 : 3), // cards side by side in a search
    fields: room >= 520 ? 'row' : room >= (mobile ? 420 : 340) ? 'pairs' : 'stack',
  };
}

/**
 * Put a list into `n` columns, each item in the column that is shortest so far (#248). The first `n`
 * stay in order across the top, and adding to the end of the list never moves what is already placed.
 */
export function columnsOf(list, n, heightOf, gap = LANE_GAP) {
  const columns = Array.from({ length: n }, () => []);
  const tall = new Array(n).fill(0);
  for (const item of list) {
    const at = tall.indexOf(Math.min(...tall));
    columns[at].push(item);
    tall[at] += heightOf(item) + gap;
  }
  return columns;
}

/**
 * About how tall a problem's card is, in px. UI Kit can't measure one, so this counts its lines: the
 * sizes are from the cards in Jira. `width` is the card's, with its padding.
 */
export function cardHeight({ title = '', detail = '', photo = false, before = false, also = [] }, width) {
  const inside = Math.max(120, width - 26);
  const lines = (text, px) => Math.max(1, Math.ceil((text.length * px) / inside));
  return 82 + lines(title, 6.4) * 20 + lines(detail, 5.8) * 16 + (photo ? inside * 0.75 + 45 : 0) + (before ? 22 : 0) + also.reduce((sum, t) => sum + 8 + lines(`May be the same problem: PLANT-000 ${t}`, 5.8) * 16, 0);
}
