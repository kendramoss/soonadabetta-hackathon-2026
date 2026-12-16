// Finding an item on the Open problems tab: search, filter and sort. Plain rules, no Forge imports.

export const SORTS = [
  { id: 'urgent', label: 'Most urgent first' },
  { id: 'newest', label: 'Newest first' },
  { id: 'oldest', label: 'Open longest first' },
  { id: 'machine', label: 'Machine, A to Z' },
];

/** Cards shown per line before "See all". */
export const PER_LINE = 3;
const URGENT = new Set(['safety', 'line-down']);

const ms = (iso) => {
  const t = new Date(iso ?? NaN).getTime();
  return Number.isNaN(t) ? null : t;
};
// "moulder 07" finds Moulder-07, whatever the capitals.
const plain = (s) => String(s ?? '').toLowerCase().replace(/[-_]+/g, ' ');

/** In the chosen order. Items that lack what is being sorted by go last; ties keep the urgent order. */
export function sortItems(items, by = 'urgent') {
  const urgent = [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const last = (a, b, compare) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : compare(a, b));
  if (by === 'newest') return urgent.sort((a, b) => last(ms(a.openedAt), ms(b.openedAt), (x, y) => y - x));
  if (by === 'oldest') return urgent.sort((a, b) => last(ms(a.openedAt), ms(b.openedAt), (x, y) => x - y));
  if (by === 'machine') return urgent.sort((a, b) => last(a.machine || null, b.machine || null, (x, y) => x.localeCompare(y, 'en', { numeric: true })));
  return urgent;
}

/** Items that match every word typed (key, title, machine, line, owner, latest comment), the line and the kind. */
export function filterItems(items, { text = '', line = '', kind = '' } = {}) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if (line && (i.line || 'No line') !== line) return false;
    if (kind && i.category !== kind) return false;
    if (!words.length) return true;
    const hay = plain([i.key, i.summary, i.machine, i.line, i.category, i.assignee, i.lastComment].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

/** What a line's column shows: the first few, plus every safety and line-down item. Never hides one of those. */
export const columnItems = (items, n = PER_LINE) => items.filter((i, at) => at < n || URGENT.has(i.category));

/** A line's heading: the machines on it, the first few by name. Empty when none are known. */
export const machineNames = (names = [], n = 3) =>
  names.length > n ? `${names.slice(0, n).join(', ')} +${names.length - n} more` : names.join(', ');
