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
  assert.equal(shiftLabel(prev, chicago), 'Night shift · Mon 7 Dec, 23:00–07:00');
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
