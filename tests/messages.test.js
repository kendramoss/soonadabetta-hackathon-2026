import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { backSaid, boardIsBehind, turnSaid, userMessage } from '../src/lib/messages.js';

test('every mistake in Plant settings is shown in its own words, not blamed on Jira (#261)', () => {
  const thrown = ['src/services/settings.js', 'src/lib/config.js'].flatMap((file) =>
    [...readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').matchAll(/throw new Error\((['"`])(.+?)\1\);/g)].map((m) => m[2]),
  );
  assert.ok(thrown.length >= 11);
  for (const said of thrown) assert.equal(userMessage(`There was an error invoking the function - ${said}`), said);
});

test("the app's own messages lose the bridge's prefix and say comment; others stay out", () => {
  assert.equal(userMessage('Error: Keep the note under 500 characters.'), 'Keep the comment under 500 characters.');
  assert.equal(userMessage('Jira search failed (500): oops'), null);
});

test('a refusal that means the handover changed is told apart from the rest (#261)', () => {
  assert.equal(boardIsBehind('Tick each Must know item as read first: PLANT-6.'), true);
  assert.equal(boardIsBehind('PLANT-6 is not a Must know item in this handover.'), true);
  assert.equal(boardIsBehind('Only Raj can give back the turn they took.'), true);
  assert.equal(boardIsBehind('Only a Jira admin can do this.'), false);
  assert.equal(boardIsBehind('Jira search failed (500)'), false);
});

test('refusals to sign or read reach the person in their own words (#252, #262)', () => {
  for (const said of [
    'A newer handover is ready. Reload the board to read and sign it.',
    "Jira can't be checked for new safety issues right now, so the turn was not taken. Try again in a minute.",
    "Jira couldn't confirm your access just now, so Vicis Works shows and changes nothing. Try again in a minute.",
    'There is no PLANT project in Jira yet. A Jira admin can set it up on the Shift Board.',
  ]) assert.equal(userMessage(`Error: ${said}`), said);
  assert.equal(boardIsBehind('A newer handover is ready. Reload the board to read and sign it.'), true);
});

test('voice says who has the turn, and gives back only what was taken (#261)', () => {
  assert.deepEqual(turnSaid({ accountId: 'me', alreadyTaken: false }, 'me'), { ok: true, message: 'You have the turn.' });
  assert.deepEqual(turnSaid({ accountId: 'me', alreadyTaken: true }, 'me'), { ok: true, message: 'You have the turn.' });
  assert.deepEqual(turnSaid({ accountId: 'raj', displayName: 'Raj', alreadyTaken: true }, 'me'), { ok: false, message: 'Raj has already taken the turn.' });
  assert.deepEqual(backSaid({ undone: true }), { ok: true, message: 'You gave the turn back.' });
  assert.deepEqual(backSaid({ undone: false }), { ok: false, message: 'The turn was already given back.' });
});
