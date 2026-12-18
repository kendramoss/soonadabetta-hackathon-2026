// Plant configuration: these are the defaults. Each site can override the time zone, project,
// Confluence space and lines from the board's Plant settings (stored in Forge storage).
export const CONFIG = {
  projectKey: 'PLANT',

  // IANA time zone of the plant; shift times follow it, daylight saving included.
  timeZone: 'Asia/Kuala_Lumpur',
  // Fallback when no timeZone is set.
  utcOffsetMinutes: 8 * 60,
  timezoneLabel: 'MYT',

  // Shift pattern, set in Plant settings: three 8-hour shifts or two 12-hour shifts, starting at
  // firstShiftStart (plant time). `shifts` is built from these; a shift whose endHour <= startHour
  // runs past midnight.
  shiftPattern: '3x8',
  firstShiftStart: 7,
  shifts: [
    { id: 'A', name: 'Morning', startHour: 7, endHour: 15 },
    { id: 'B', name: 'Afternoon', startHour: 15, endHour: 23 },
    { id: 'C', name: 'Night', startHour: 23, endHour: 7 },
  ],

  // A plant's own labels for each category, added to the built-in ones (safety, line-down,
  // quality-hold, breakdown). Text, e.g. "safety: hse, near-miss; line-down: stoppage".
  categoryLabels: '',

  // Production lines are Jira components. Lines listed here always show on the board.
  lines: ['Line 1', 'Line 2', 'Line 3'],

  // How far back the handover search looks for touched issues (open issues are always included).
  lookbackHours: 48,

  // Generate the brief this long after a shift ends at the latest (the scheduler runs every 5 minutes, so it gets many tries).
  generateWindowHours: 3,

  // Confluence: publishes each handover as a page and lets Vicis link plant-memory pages
  // (fixes, SOPs) labelled with a machine or line. Needs the Confluence scopes in manifest.yml.
  publishToConfluence: true,
  confluenceSpaceKey: 'PLANT',

  // Built-in AI calls per site per day (#130). Forge's LLM is billed to the app developer with no
  // free quota; past this the fixed rules do the work. 0 turns the built-in AI off.
  aiDailyLimit: 20,

  // What goes to Must know (#127), set in Plant settings. Fixed rules: the same answer every time.
  // The top N by rank, plus every open item in these categories (safety always), plus any item
  // open for at least this many shifts (0 = off).
  mustKnowTop: 3,
  mustKnowAlways: ['safety', 'line-down'],
  mustKnowAfterShifts: 0,
};

// Owner's switch (#170): Forge bills every built-in AI token to the app's developer and nothing is
// free, so it is off on every site, no Plant setting can turn it on, and manifest.yml has no `llm` module. The fixed rules do the work,
// and Ask Vicis or a plant's own agent writes and translates with its own AI.
export const FEATURES = { builtInAi: false };

// What a site may override from Plant settings, and the defaults to fall back to.
export const SETTING_KEYS = ['timeZone', 'projectKey', 'confluenceSpaceKey', 'lines', 'shiftPattern', 'firstShiftStart', 'categoryLabels', 'aiDailyLimit', 'mustKnowTop', 'mustKnowAlways', 'mustKnowAfterShifts'];
const DEFAULTS = Object.freeze(Object.fromEntries(SETTING_KEYS.map((k) => [k, CONFIG[k]])));

/**
 * Apply a site's saved settings to CONFIG for this invocation. Always starts from the defaults,
 * so one site's settings never leak into another invocation.
 */
export function applySettings(saved = {}) {
  for (const k of SETTING_KEYS) CONFIG[k] = saved?.[k] ?? DEFAULTS[k];
  CONFIG.shifts = buildShifts(CONFIG.shiftPattern, CONFIG.firstShiftStart);
  return currentSettings();
}

export const SHIFT_PATTERNS = { '3x8': 'Three 8-hour shifts', '2x12': 'Two 12-hour shifts' };

/** The shifts of a pattern, starting at `start` (0–23, plant time). Ids A, B, C in day order. */
export function buildShifts(pattern = '3x8', start = 7) {
  const length = pattern === '2x12' ? 12 : 8;
  const count = 24 / length;
  return Array.from({ length: count }, (_, i) => {
    const startHour = (start + i * length) % 24;
    const endHour = (startHour + length) % 24;
    return { id: 'ABC'[i], name: shiftName(startHour, length), startHour, endHour };
  });
}

function shiftName(startHour, length) {
  if (length === 12) return startHour >= 4 && startHour < 16 ? 'Day' : 'Night';
  if (startHour >= 4 && startHour < 12) return 'Morning';
  if (startHour >= 12 && startHour < 20) return 'Afternoon';
  return 'Night';
}

export const CATEGORIES = ['safety', 'line-down', 'quality-hold', 'breakdown'];

/** "safety: hse, near-miss; line-down: stoppage" → { hse: 'safety', 'near-miss': 'safety', stoppage: 'line-down' }. Throws on a bad entry. */
export function parseCategoryLabels(text = '') {
  const map = {};
  for (const part of String(text).split(';').map((p) => p.trim()).filter(Boolean)) {
    const [cat, list = ''] = part.split(':');
    const category = cat.trim().toLowerCase();
    if (!CATEGORIES.includes(category)) {
      throw new Error(`"${cat.trim()}" is not a category. Use ${CATEGORIES.join(', ')}, e.g. "safety: hse, near-miss".`);
    }
    for (const label of list.split(',').map((l) => l.trim().toLowerCase()).filter(Boolean)) {
      // Under two categories, the most serious one counts (CATEGORIES is in that order): never hide a hazard.
      if (!(label in map) || CATEGORIES.indexOf(category) < CATEGORIES.indexOf(map[label])) map[label] = category;
    }
  }
  return map;
}

export function currentSettings() {
  return Object.fromEntries(SETTING_KEYS.map((k) => [k, CONFIG[k]]));
}

export { DEFAULTS as DEFAULT_SETTINGS };