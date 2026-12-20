// Per-site plant settings (time zone, project, Confluence space, lines), kept in Forge storage.
import { kvs } from '@forge/kvs';
import { CATEGORIES, SHIFT_PATTERNS, applySettings, currentSettings, parseCategoryLabels } from '../lib/config.js';
import { isValidTimeZone } from '../lib/shifts.js';

const KEY = 'settings';

/** Load this site's settings into CONFIG. Call at the start of every entry point. */
export async function loadSettings() {
  return applySettings((await kvs.get(KEY)) ?? {});
}

export async function hasSavedSettings() {
  return !!(await kvs.get(KEY));
}

/** Check and save settings; returns the settings now in force. Throws a readable error. */
export async function saveSettings(input = {}) {
  const saved = (await kvs.get(KEY)) ?? {};
  const next = { ...saved };
  if (input.timeZone !== undefined) {
    const tz = String(input.timeZone).trim();
    if (!isValidTimeZone(tz)) throw new Error(`"${tz}" is not a time zone. Use a name like America/Chicago or Europe/Berlin.`);
    next.timeZone = tz;
  }
  if (input.projectKey !== undefined) {
    const key = String(input.projectKey).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(key)) throw new Error(`"${key}" is not a Jira project key (2–10 letters or digits, starting with a letter).`);
    next.projectKey = key;
  }
  if (input.confluenceSpaceKey !== undefined) {
    const key = String(input.confluenceSpaceKey).trim().toUpperCase();
    if (!/^[A-Z0-9]{1,255}$/.test(key)) throw new Error(`"${key}" is not a Confluence space key (letters and digits only).`);
    next.confluenceSpaceKey = key;
  }
  if (input.lines !== undefined) {
    const lines = (Array.isArray(input.lines) ? input.lines : String(input.lines).split(','))
      .map((l) => String(l).trim())
      .filter(Boolean);
    if (!lines.length) throw new Error('List at least one production line, e.g. Line 1, Line 2.');
    next.lines = [...new Set(lines)].slice(0, 20);
  }
  if (input.shiftPattern !== undefined) {
    if (!SHIFT_PATTERNS[input.shiftPattern]) throw new Error('Pick three 8-hour shifts or two 12-hour shifts.');
    next.shiftPattern = input.shiftPattern;
  }
  if (input.firstShiftStart !== undefined) {
    const h = Number(input.firstShiftStart);
    if (!Number.isInteger(h) || h < 0 || h > 23) throw new Error('The first shift must start on the hour, 12:00 AM to 11:00 PM.');
    next.firstShiftStart = h;
  }
  if (input.categoryLabels !== undefined) {
    const text = String(input.categoryLabels).trim().slice(0, 500);
    parseCategoryLabels(text); // throws a readable error on a bad entry
    next.categoryLabels = text;
  }
  if (input.aiDailyLimit !== undefined) {
    const n = Number(input.aiDailyLimit);
    if (!Number.isInteger(n) || n < 0 || n > 500) throw new Error('AI uses per day must be a whole number from 0 to 500.');
    next.aiDailyLimit = n;
  }
  if (input.mustKnowTop !== undefined) {
    const n = Number(input.mustKnowTop);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new Error('Must know: the top items must be a whole number from 1 to 10.');
    next.mustKnowTop = n;
  }
  if (input.mustKnowAlways !== undefined) {
    const list = (Array.isArray(input.mustKnowAlways) ? input.mustKnowAlways : String(input.mustKnowAlways).split(','))
      .map((c) => String(c).trim())
      .filter(Boolean);
    const bad = list.find((c) => !CATEGORIES.includes(c));
    if (bad) throw new Error(`"${bad}" is not a category. Use ${CATEGORIES.join(', ')}.`);
    next.mustKnowAlways = [...new Set(['safety', ...list])];
  }
  if (input.mustKnowAfterShifts !== undefined) {
    const n = Number(input.mustKnowAfterShifts);
    if (!Number.isInteger(n) || n < 0 || n > 30) throw new Error('Must know: the number of shifts must be from 0 (off) to 30.');
    next.mustKnowAfterShifts = n;
  }
  await kvs.set(KEY, next);
  applySettings(next);
  return currentSettings();
}
