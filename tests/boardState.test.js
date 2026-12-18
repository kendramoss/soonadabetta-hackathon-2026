import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginCall, busyWith, endCall, handoverIsOld, stepIn } from '../src/lib/boardState.js';

test('a background read that ends does not free a button that is still working (#261)', () => {
  let calls = beginCall([], 'draftHandover');
  calls = beginCall(calls, 'currentShift');
  assert.equal(busyWith(calls), 'draftHandover');
  calls = endCall(calls, 'currentShift');
  assert.equal(busyWith(calls), 'draftHandover');
  calls = endCall(calls, 'draftHandover');
  assert.equal(busyWith(calls), null);
  // Started the other way round, the button still shows its own spinner.
  assert.equal(busyWith(['currentShift', 'draftHandover']), 'draftHandover');
  assert.equal(busyWith(['currentShift']), 'currentShift');
  // Two of the same: one ending leaves the other.
  assert.deepEqual(endCall(['markRead', 'markRead'], 'markRead'), ['markRead']);
  assert.deepEqual(endCall(['markRead'], 'other'), ['markRead']);
});

test("a handover is old once the plant's next shift has ended (#261)", () => {
  const plant = { timeZone: 'Asia/Kuala_Lumpur', shiftPattern: '3x8', firstShiftStart: 7 };
  const at = (iso) => new Date(`${iso}+08:00`);
  // The night shift of 17 Dec ends at 07:00 on the 18th; the morning shift ends at 15:00.
  assert.equal(handoverIsOld('2026-12-17-C', plant, at('2026-12-18T07:00:00')), false);
  assert.equal(handoverIsOld('2026-12-17-C', plant, at('2026-12-18T14:59:00')), false);
  assert.equal(handoverIsOld('2026-12-17-C', plant, at('2026-12-18T15:00:00')), true);
  assert.equal(handoverIsOld('2026-12-18-A', plant, at('2026-12-18T15:00:00')), false);
  // Two 12-hour shifts change at other times.
  const long = { ...plant, shiftPattern: '2x12' };
  assert.equal(handoverIsOld('2026-12-17-B', long, at('2026-12-18T15:00:00')), false);
  assert.equal(handoverIsOld('2026-12-17-B', long, at('2026-12-18T19:00:00')), true);
  // Not enough to tell: leave the board as it is.
  assert.equal(handoverIsOld(undefined, plant), false);
  assert.equal(handoverIsOld('2026-12-17-C', undefined), false);
  assert.equal(handoverIsOld('2026-12-17-C', { timeZone: 'Not/AZone' }), false);
});

test('arrows stay inside the list, also when it got shorter', () => {
  assert.equal(stepIn(0, -1, 5), 0);
  assert.equal(stepIn(stepIn(0, 1, 5), 1, 5), 2);
  assert.equal(stepIn(4, 1, 5), 4);
  assert.equal(stepIn(9, -1, 3), 1);
});
