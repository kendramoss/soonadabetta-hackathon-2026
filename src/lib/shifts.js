// Pure shift-time logic. No Forge imports, so tests and the seed script can use it.
import { CONFIG } from './config.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Plant UTC offset (ms) at instant ms. With cfg.timeZone (IANA, e.g. "America/Chicago") it
 * follows daylight saving; without it, the fixed cfg.utcOffsetMinutes is used.
 */
export function offsetAt(ms, cfg = CONFIG) {
  if (!cfg.timeZone) return cfg.utcOffsetMinutes * 60 * 1000;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: cfg.timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return asUtc - Math.floor(ms / 60000) * 60000;
}

/** True if 	z is a time zone this runtime knows. */
export function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return typeof tz === 'string' && tz.length > 0;
  } catch {
    return false;
  }
}

/** Short zone name for labels, e.g. "GMT+8" or "CST". */
export function zoneLabel(cfg = CONFIG, at = new Date()) {
  if (!cfg.timeZone) return cfg.timezoneLabel ?? 'plant time';
  const part = new Intl.DateTimeFormat('en-US', { timeZone: cfg.timeZone, timeZoneName: 'short' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? cfg.timeZone;
}

/** Local midnight of the plant's day containing `ms`, as wall-clock time (UTC numbers, no offset). */
const localDay = (ms, cfg) => Math.floor((ms + offsetAt(ms, cfg)) / DAY) * DAY;

/**
 * The UTC timestamp at which the plant's clocks show `wall`. Worked out for each boundary, because a
 * night the clocks change is an hour shorter or longer: the next shift still starts at 07:00.
 */
function wallToUtc(wall, cfg) {
  const guess = wall - offsetAt(wall, cfg);
  return wall - offsetAt(guess, cfg);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** Local calendar date (YYYY-MM-DD) for a UTC timestamp. */
export function localDateString(ms, cfg = CONFIG) {
  const d = new Date(ms + offsetAt(ms, cfg));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function instance(shift, day, cfg) {
  const start = wallToUtc(day + shift.startHour * HOUR, cfg);
  const crossesMidnight = shift.endHour <= shift.startHour;
  const end = wallToUtc(day + (crossesMidnight ? DAY : 0) + shift.endHour * HOUR, cfg);
  return {
    id: shift.id,
    name: shift.name,
    key: `${localDateString(start, cfg)}-${shift.id}`,
    start: new Date(start),
    end: new Date(end),
  };
}

/** The shift in progress at `date`. */
export function getShiftAt(date = new Date(), cfg = CONFIG) {
  const t = date.getTime();
  const today = localDay(t, cfg);
  for (const day of [today, today - DAY]) {
    for (const shift of cfg.shifts) {
      const inst = instance(shift, day, cfg);
      if (inst.start.getTime() <= t && t < inst.end.getTime()) return inst;
    }
  }
  throw new Error('Shift configuration does not cover the whole day');
}

/** The most recently finished shift at `date`. */
export function getPreviousShift(date = new Date(), cfg = CONFIG) {
  const current = getShiftAt(date, cfg);
  return getShiftAt(new Date(current.start.getTime() - 1), cfg);
}

/** The shift that starts when the shift at `date` ends. */
export function getNextShift(date = new Date(), cfg = CONFIG) {
  const current = getShiftAt(date, cfg);
  return getShiftAt(new Date(current.end.getTime()), cfg);
}

/** Parse a shift key like "2026-12-07-C" back into a shift instance. */
export function getShiftByKey(key, cfg = CONFIG) {
  const match = /^(\d{4})-(\d{2})-(\d{2})-([A-Za-z0-9]+)$/.exec(key ?? '');
  if (!match) return null;
  const [, y, m, d, id] = match;
  const shift = cfg.shifts.find((s) => s.id === id);
  if (!shift) return null;
  return instance(shift, Date.UTC(+y, +m - 1, +d), cfg);
}

/**
 * Whether two records mean the same shift. A key alone doesn't say: after a change of shift pattern or
 * time zone in Plant settings, "2026-12-18-A" has other hours (#262). One without times is not compared.
 */
export function sameShift(a, b) {
  if (!a?.start || !a.end || !b?.start || !b.end) return true;
  const ms = (t) => new Date(t).getTime();
  return ms(a.start) === ms(b.start) && ms(a.end) === ms(b.end);
}

/** Resolve "latest" | "current" | "<shift key>" to a shift instance. */
export function resolveShift(selector, now = new Date(), cfg = CONFIG) {
  const s = (selector ?? '').toString().trim().toLowerCase();
  if (!s || s === 'latest' || s === 'last' || s === 'previous') return getPreviousShift(now, cfg);
  if (s === 'current' || s === 'now') return getShiftAt(now, cfg);
  return getShiftByKey(selector.trim(), cfg);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A clock time with AM or PM: (23, 0) → "11:00 PM", (0, 5) → "12:05 AM". With h24: "23:00". */
export function clockTime(h, m, { h24 = false } = {}) {
  if (h24) return `${pad(h)}:${pad(m)}`;
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Mon 7 Dec, 11:00 PM" in plant-local time. h24 gives "Mon 7 Dec, 23:00", as page titles had before. */
export function formatLocal(date, cfg = CONFIG, opts = {}) {
  const t = new Date(date).getTime();
  const d = new Date(t + offsetAt(t, cfg));
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${clockTime(d.getUTCHours(), d.getUTCMinutes(), opts)}`;
}

/** "Night shift · Mon 7 Dec, 11:00 PM–7:00 AM" */
export function shiftLabel(inst, cfg = CONFIG, opts = {}) {
  const end = formatLocal(inst.end, cfg, opts).split(', ')[1];
  return `${inst.name} shift · ${formatLocal(inst.start, cfg, opts)}–${end}`;
}

export const SHIFT_LENGTH_MS = 8 * HOUR;
