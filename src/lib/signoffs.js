// Sign-off history as a spreadsheet (#124). Pure, so it can be tested without Forge.

const VIA = { board: 'Shift Board', agent: 'Ask Vicis (Rovo or MCP)' };
export const viaLabel = (via) => VIA[via] ?? via ?? '';

const cell = (v) => {
  const raw = String(v ?? '');
  // A spreadsheet runs a cell that starts like this as a formula; with ' in front it shows it as text (#256).
  const t = /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** CSV with one row per sign-off. `localTime` turns the stored ISO time into plant time. */
export function signoffsCsv(entries, localTime = (iso) => iso) {
  const head = ['Shift', 'Event', 'Who', 'When (plant time)', 'When (UTC)', 'From', 'Must know items confirmed'];
  const rows = entries.map((e) => [
    e.shift,
    e.event,
    e.displayName,
    localTime(e.at),
    e.at,
    viaLabel(e.via),
    (e.confirmed ?? []).map((i) => `${i.key} ${i.summary}`).join('; '),
  ]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\n');
}
