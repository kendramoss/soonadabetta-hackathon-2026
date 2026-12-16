// How a brief is kept in Forge storage (#115). One KVS value holds at most 240 KiB, and a brief
// with every open item, again in mustKnow and carryOvers, passed that at about 90 open issues.
// Stored: mustKnow and carryOvers as keys into open (they are always items of open). Still too
// big: long comments are shortened, then the lowest-ranked items that are not Must know are left
// out, and the brief says how many, so the board can say so. Must know items are never dropped.

export const STORE_LIMIT = 220 * 1024; // under the 240 KiB KVS cap, with room for the key and encoding
const SHORT_TEXT = 200;

const size = (v) => Buffer.byteLength(JSON.stringify(v), 'utf8');
const clip = (s, n) => (typeof s === 'string' && s.length > n ? `${s.slice(0, n - 1)}…` : s);

function shorten(item) {
  const out = { ...item, lastComment: clip(item.lastComment, SHORT_TEXT) };
  delete out.next; // only Must know items show it, and those are never shortened
  delete out.nextOld;
  if (item.seenBefore?.last) {
    out.seenBefore = { ...item.seenBefore, last: { ...item.seenBefore.last, fix: clip(item.seenBefore.last.fix, SHORT_TEXT) } };
  }
  return out;
}

/** The brief as stored. Briefs whose lists aren't all in open are kept as they are. */
export function packBrief(brief, limit = STORE_LIMIT) {
  const open = brief.open ?? [];
  const inOpen = new Set(open.map((i) => i.key));
  const lists = ['mustKnow', 'carryOvers'];
  if (!brief.open || lists.some((l) => (brief[l] ?? []).some((i) => !inOpen.has(i.key)))) return brief;

  const { mustKnow = [], carryOvers = [], ...rest } = brief;
  let packed = { ...rest, mustKnowKeys: mustKnow.map((i) => i.key), carryOverKeys: carryOvers.map((i) => i.key) };
  if (size(packed) <= limit) return packed;

  // Shorten long comments everywhere except Must know, which is read and signed as it stands.
  const keep = new Set(packed.mustKnowKeys);
  const short = (i) => (keep.has(i.key) ? i : shorten(i));
  packed = {
    ...packed,
    open: open.map(short),
    newThisShift: (brief.newThisShift ?? []).map(short),
    resolvedThisShift: (brief.resolvedThisShift ?? []).map(short),
    storedTrim: { shortened: true, dropped: 0 },
  };
  if (size(packed) <= limit) return packed;

  // Leave out the lowest-ranked items (open is ranked best first) until it fits.
  // Each item's share is measured once; the gap entry and the comma it leaves behind count too.
  let total = size(packed);
  const kept = [...packed.open];
  const dropped = new Set();
  for (let n = kept.length - 1; n >= 0 && total > limit; n -= 1) {
    if (keep.has(kept[n].key)) continue;
    const gap = (packed.gaps ?? []).find((g) => g.key === kept[n].key);
    total -= size(kept[n]) + 1 + (gap ? size(gap) + 1 : 0);
    dropped.add(kept[n].key);
    kept.splice(n, 1);
  }
  return {
    ...packed,
    open: kept,
    carryOverKeys: packed.carryOverKeys.filter((k) => !dropped.has(k)),
    gaps: (packed.gaps ?? []).filter((g) => !dropped.has(g.key)),
    storedTrim: { shortened: true, dropped: dropped.size },
  };
}

/** The brief as the rest of the app uses it. Old briefs (full lists) come back as they were. */
export function unpackBrief(stored) {
  if (!stored || !stored.mustKnowKeys) return stored;
  const { mustKnowKeys, carryOverKeys = [], ...rest } = stored;
  const byKey = new Map((stored.open ?? []).map((i) => [i.key, i]));
  const pick = (keys) => keys.map((k) => byKey.get(k)).filter(Boolean);
  return { ...rest, mustKnow: pick(mustKnowKeys), carryOvers: pick(carryOverKeys) };
}
