import assert from 'node:assert/strict';
import { test } from 'node:test';
import { across, boardFor, isPhone, issueLayoutFor, layoutFor, cardHeight, columnsOf } from '../src/lib/layout.js';
import { createKept } from '../src/lib/kept.js';

const PC = { width: 1920, height: 1080 };
const PHONE = { width: 375, height: 812 };

test('a phone is told from a tablet or computer by the short side of its screen', () => {
  assert.equal(isPhone(PHONE), true);
  assert.equal(isPhone({ width: 932, height: 430 }), true); // held sideways
  assert.equal(isPhone({ width: 768, height: 1024 }), false);
  assert.equal(isPhone(PC), false);
  assert.equal(isPhone(undefined), false);
});

test('layout: two panels on a wide window, a slimmer right panel when tighter, then one column', () => {
  assert.deepEqual([layoutFor(1433, PC).twoPanels, layoutFor(1433, PC).part], [true, 360]);
  assert.deepEqual([layoutFor(900, PC).twoPanels, layoutFor(900, PC).part], [true, 300]);
  assert.deepEqual([layoutFor(768, PC).twoPanels, layoutFor(768, PC).part], [false, null]);
});

test('layout: at every width, the photo and both panels fit inside the page', () => {
  for (let w = 280; w <= 2600; w += 1) {
    const l = layoutFor(w, PC);
    const page = Math.min(1240, w) - 32;
    assert.ok(l.photo > 0 && l.photo + 34 + (l.twoPanels ? l.part + 24 : 0) <= page, `width ${w}`);
    assert.ok(l.help <= page, `width ${w}`);
  }
});

test('layout: a phone gets one column even when the browser shows Jira zoomed out', () => {
  assert.equal(layoutFor(375, PHONE).twoPanels, false);
  assert.equal(layoutFor(1200, PHONE).twoPanels, false);
});

test('layout: a phone held sideways gets a photo that fits its short side', () => {
  const sideways = { width: 812, height: 375 };
  assert.ok((layoutFor(812, sideways).photo * 3) / 4 <= 375);
  assert.equal(layoutFor(812, PHONE).photo, layoutFor(812, sideways).photo); // some browsers never swap the two
});

test('layout: before the frame has a width, the screen stands in', () => {
  assert.deepEqual(layoutFor(0, PHONE), layoutFor(375, PHONE));
  assert.equal(layoutFor(0, undefined).twoPanels, true);
});

test('board: lines that fit share the row; with more, whole columns show and the dots move them', () => {
  assert.equal(across(343, 196, 4), 1);
  for (const n of [1, 4]) assert.deepEqual([boardFor(1208, n).lane, boardFor(1208, n).across], [null, null]);
  for (let w = 476; w <= 1208; w += 1) {
    const b = boardFor(w, 9);
    assert.equal(b.lane, null);
    assert.ok(b.across >= 1 && b.across < 9 && w / b.across >= 240, `width ${w}: ${b.across} across`);
  }
});

test('cards go in the shortest column: the top row in order, none lost, columns about even (#248)', () => {
  const list = [100, 400, 110, 120, 100, 100, 100, 130, 90].map((h, i) => ({ i, h }));
  const cols = columnsOf(list, 4, (x) => x.h);
  assert.deepEqual(cols.map((c) => c[0].i), [0, 1, 2, 3]);
  assert.deepEqual(cols.flat().map((x) => x.i).sort((a, b) => a - b), list.map((x) => x.i));
  // The tall card stands alone while the others fill up beside it.
  assert.equal(cols[1].length, 1);
  // Showing more moves nothing that is already there.
  const fewer = columnsOf(list.slice(0, 6), 4, (x) => x.h);
  fewer.forEach((c, k) => assert.deepEqual(cols[k].slice(0, c.length), c));
  assert.deepEqual(columnsOf(list.slice(0, 2), 3, (x) => x.h).map((c) => c.length), [1, 1, 0]);
  assert.deepEqual(columnsOf(list, 1, (x) => x.h)[0], list);
});

test('a card with a photo, or a longer title, is counted as taller', () => {
  const plain = cardHeight({ title: 'Short title', detail: 'Task' }, 296);
  // Measured in Jira at this width: 117 px, and about 462 px with a photo and two more notes.
  assert.ok(Math.abs(plain - 117) <= 5);
  const full = cardHeight({ title: 'Moulder-07 overheating, barrel zone 3 alarm again', detail: 'Breakdown · Moulder-07 · open 8 shifts · no update this shift', photo: true, before: true, also: ['Moulder 7 alarm again zone 3!!'] }, 296);
  assert.ok(Math.abs(full - 462) <= 25, `${full}`);
});

test('kept: what was typed is still there for a form built again, and a late save clears it', () => {
  const kept = createKept();
  assert.equal(kept.get('note:text', ''), '');
  kept.set('note:text', 'Check dryer 2');
  assert.equal(kept.get('note:text', ''), 'Check dryer 2'); // the rebuilt form
  const seen = [];
  const stop = kept.subscribe('note:text', (v) => seen.push(v));
  kept.set('note:text', ''); // the first form's save finishing
  stop();
  kept.set('note:text', 'later');
  assert.deepEqual(seen, ['']);
});

test('kept: closing a form forgets it, and leaves the others', () => {
  const kept = createKept();
  kept.set('add:title', 'Leak');
  kept.set('note:text', 'Hello');
  kept.forget('add:');
  assert.equal(kept.get('add:title', ''), '');
  assert.equal(kept.get('note:text', ''), 'Hello');
});

test('layout: the mobile view is for phones held either way and windows as narrow, not tablets or computers', () => {
  assert.equal(layoutFor(375, PHONE).mobile, true);
  assert.equal(layoutFor(812, PHONE).mobile, true);
  assert.equal(layoutFor(480, PC).mobile, true);
  assert.equal(layoutFor(768, { width: 768, height: 1024 }).mobile, false);
  assert.equal(layoutFor(1433, PC).mobile, false);
});

test('layout: on a phone one line fits whole and the next one shows at the edge', () => {
  for (let w = 320; w <= 560; w += 1) {
    const { lane } = boardFor(layoutFor(w, PHONE).content, 7, true);
    assert.ok(lane >= 230 && lane + 8 + 24 <= w - 32, `width ${w}: ${lane}`);
  }
});

test('layout: held sideways, a phone\'s height is its short side, also where the browser never swaps the two (#237)', () => {
  const upright = { width: 390, height: 844 };
  assert.deepEqual([layoutFor(844, upright).sideways, layoutFor(844, upright).tall], [true, 390]);
  assert.deepEqual([layoutFor(844, { width: 844, height: 390 }).sideways, layoutFor(844, { width: 844, height: 390 }).tall], [true, 390]);
  assert.deepEqual([layoutFor(390, upright).sideways, layoutFor(390, upright).tall], [false, 844]);
  assert.deepEqual([layoutFor(1433, PC).sideways, layoutFor(1433, PC).tall], [false, 1080]);
});

test('layout: the photo panel on an issue uses its full width and never two panels (#239)', () => {
  for (const w of [320, 390, 560, 800, 1200]) {
    const l = issueLayoutFor(w, PC);
    assert.ok(l.photo + 34 <= w && l.photo + 34 > w - 4 && !l.twoPanels, `width ${w}: ${l.photo}`);
  }
  assert.deepEqual([issueLayoutFor(800, PC).previews, issueLayoutFor(390, PHONE).previews], [true, false]);
});
