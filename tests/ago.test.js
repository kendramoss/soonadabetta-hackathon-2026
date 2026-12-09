import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago } from '../src/actions/index.js';

const NOW = Date.UTC(2026, 11, 7, 14, 0);
const before = (ms) => new Date(NOW - ms).toISOString();
const H = 3.6e6;

test('under an hour', () => {
  assert.equal(ago(before(20 * 60 * 1000), NOW), 'less than an hour ago');
});

test('one hour is singular', () => {
  assert.equal(ago(before(H), NOW), '1 hour ago');
});

test('hours up to two days', () => {
  assert.equal(ago(before(6 * H), NOW), '6 hours ago');
  assert.equal(ago(before(47 * H), NOW), '47 hours ago');
});

test('days from two days on', () => {
  assert.equal(ago(before(48 * H), NOW), '2 days ago');
  assert.equal(ago(before(41 * 24 * H), NOW), '41 days ago');
});

test('missing or bad dates give null', () => {
  assert.equal(ago(null, NOW), null);
  assert.equal(ago(undefined, NOW), null);
  assert.equal(ago('not a date', NOW), null);
});
