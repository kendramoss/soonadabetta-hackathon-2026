// Plant configuration. Kept in code for the hackathon; a settings page can come later.
export const CONFIG = {
  projectKey: 'PLANT',

  // Asia/Kuala_Lumpur is UTC+8 with no daylight saving, so a fixed offset is exact.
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
