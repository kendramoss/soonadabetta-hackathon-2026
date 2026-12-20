import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/lib/config.js';
import { getPreviousShift, getShiftAt, getShiftByKey, isValidTimeZone, offsetAt, shiftLabel, zoneLabel } from '../src/lib/shifts.js';

const cfgIn = (timeZone) => ({ ...CONFIG, timeZone });

test('offsets follow the plant time zone, daylight saving included', () => {
  const chicago = cfgIn('America/Chicago');
  assert.equal(offsetAt(Date.parse('2026-12-08T12:00:00Z'), chicago) / 3.6e6, -6); // CST
  assert.equal(offsetAt(Date.parse('2026-07-08T12:00:00Z'), chicago) / 3.6e6, -5); // CDT
  assert.equal(offsetAt(Date.parse('2026-12-08T12:00:00Z'), CONFIG) / 3.6e6, 8); // default MYT
});

test('shifts are in plant time: 08:00 in Chicago is the morning shift, after the night shift', () => {
  const chicago = cfgIn('America/Chicago');
  const at = new Date('2026-12-08T14:00:00Z'); // 08:00 CST
  assert.equal(getShiftAt(at, chicago).key, '2026-12-08-A');
  const prev = getPreviousShift(at, chicago);
  assert.equal(prev.key, '2026-12-07-C');
  assert.equal(prev.start.toISOString(), '2026-12-08T05:00:00.000Z'); // 23:00 CST on 7 Dec
  assert.equal(shiftLabel(prev, chicago), 'Night shift · Mon 7 Dec, 11:00 PM–7:00 AM');
});

test('a shift key round-trips in another time zone', () => {
  const berlin = cfgIn('Europe/Berlin');
  const s = getShiftByKey('2026-12-07-B', berlin);
  assert.equal(s.start.toISOString(), '2026-12-07T14:00:00.000Z'); // 15:00 CET
});

test('time zone names are checked and labelled', () => {
  assert.ok(isValidTimeZone('Europe/Berlin'));
  assert.ok(!isValidTimeZone('Mars/Olympus'));
  assert.ok(!isValidTimeZone(''));
  assert.match(zoneLabel(cfgIn('Asia/Kuala_Lumpur')), /GMT\+8/);
});

test('shift patterns: two 12-hour shifts from 06:00, and three 8-hour shifts from 22:00', async () => {
  const { buildShifts } = await import('../src/lib/config.js');
  assert.deepEqual(
    buildShifts('2x12', 6).map((s) => [s.id, s.name, s.startHour, s.endHour]),
    [['A', 'Day', 6, 18], ['B', 'Night', 18, 6]],
  );
  assert.deepEqual(
    buildShifts('3x8', 22).map((s) => [s.name, s.startHour, s.endHour]),
    [['Night', 22, 6], ['Morning', 6, 14], ['Afternoon', 14, 22]],
  );
  const { getShiftAt } = await import('../src/lib/shifts.js');
  const cfg = { timeZone: 'Asia/Kuala_Lumpur', shifts: buildShifts('2x12', 6) };
  const s = getShiftAt(new Date('2026-12-08T13:00:00Z'), cfg); // 21:00 MYT
  assert.equal(s.name, 'Night');
  assert.equal(s.key, '2026-12-08-B');
});
