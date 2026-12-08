// Plant configuration: these are the defaults. Each site can override the time zone, project,
// Confluence space and lines from the board's Plant settings (stored in Forge storage).
export const CONFIG = {
  projectKey: 'PLANT',

  // IANA time zone of the plant; shift times follow it, daylight saving included.
  timeZone: 'Asia/Kuala_Lumpur',
  // Fallback when no timeZone is set.
  utcOffsetMinutes: 8 * 60,
  timezoneLabel: 'MYT',

  // Three 8-hour shifts. A shift whose endHour <= startHour runs past midnight.
  shifts: [
    { id: 'A', name: 'Morning', startHour: 7, endHour: 15 },
    { id: 'B', name: 'Afternoon', startHour: 15, endHour: 23 },
    { id: 'C', name: 'Night', startHour: 23, endHour: 7 },
  ],

  // Production lines are Jira components. Lines listed here always show on the board.
  lines: ['Line 1', 'Line 2', 'Line 3'],

  // How far back the handover search looks for touched issues (open issues are always included).
  lookbackHours: 48,

  // Generate the brief this long after a shift ends at the latest (scheduler runs hourly).
  generateWindowHours: 3,

  // Confluence: publishes each handover as a page and lets Vicis link plant-memory pages
  // (fixes, SOPs) labelled with a machine or line. Needs the Confluence scopes in manifest.yml.
  publishToConfluence: true,
  confluenceSpaceKey: 'PLANT',
};

// What a site may override from Plant settings, and the defaults to fall back to.
export const SETTING_KEYS = ['timeZone', 'projectKey', 'confluenceSpaceKey', 'lines'];
const DEFAULTS = Object.freeze(Object.fromEntries(SETTING_KEYS.map((k) => [k, CONFIG[k]])));

/**
 * Apply a site's saved settings to CONFIG for this invocation. Always starts from the defaults,
 * so one site's settings never leak into another invocation.
 */
export function applySettings(saved = {}) {
  for (const k of SETTING_KEYS) CONFIG[k] = saved?.[k] ?? DEFAULTS[k];
  return currentSettings();
}

export function currentSettings() {
  return Object.fromEntries(SETTING_KEYS.map((k) => [k, CONFIG[k]]));
}

export { DEFAULTS as DEFAULT_SETTINGS };