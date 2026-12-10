// Sign-off history as a spreadsheet (#124).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signoffsCsv } from '../src/lib/signoffs.js';

test('signoffsCsv: one row per sign-off, quoted where needed', () => {
  const csv = signoffsCsv([
    {
      shift: 'Night shift (Wed 9 Dec, 23:00–07:00)',
      event: 'signed',
      displayName: 'Siti, "the" lead',
      at: '2026-12-10T00:05:00.000Z',
      via: 'agent',
      confirmed: [{ key: 'PLANT-1', summary: 'Oil leak' }, { key: 'PLANT-2', summary: 'Hold' }],
    },
  ], () => 'Thu 10 Dec, 08:05');
  const [head, row] = csv.split('\n');
  assert.equal(head, 'Shift,Event,Who,When (plant time),When (UTC),From,Must know items confirmed');
  assert.equal(
    row,
    '"Night shift (Wed 9 Dec, 23:00–07:00)",signed,"Siti, ""the"" lead","Thu 10 Dec, 08:05",2026-12-10T00:05:00.000Z,Ask Vicis (Rovo or MCP),PLANT-1 Oil leak; PLANT-2 Hold',
  );
});
