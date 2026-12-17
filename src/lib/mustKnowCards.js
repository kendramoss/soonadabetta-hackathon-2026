// One Must know card at a time on a computer (#249): which card shows, worked out apart from the page so
// it can be tested. Cards are found by their issue key, never their place, so a problem closed or added
// while someone reads doesn't move them to another card.

/** The card to open on: the first one not read yet, so a reload carries on where the person stopped. */
export function openingKey(keys, reads) {
  return keys.find((k) => !reads.has(k)) ?? keys[0] ?? null;
}

/**
 * The card on show once the list has changed: the same key if it is still there; if it went, the card
 * now in its place (or the last one).
 */
export function keepPlace(key, keys, oldKeys = []) {
  if (!keys.length) return null;
  if (key && keys.includes(key)) return key;
  const was = Math.max(0, oldKeys.indexOf(key));
  return keys[Math.min(was, keys.length - 1)];
}

/**
 * What comes after `key` has just been read: the next unread card after it, then any skipped before it.
 * With every card read, it stays where it is.
 */
export function nextUnread(keys, reads, key) {
  const at = Math.max(0, keys.indexOf(key));
  for (let d = 1; d < keys.length; d += 1) {
    const k = keys[(at + d) % keys.length];
    if (!reads.has(k)) return k;
  }
  return key;
}

/** The card the board shows next, for "Next:" in Your part: the one on show if unread, else the one after a tick. */
export function upNext(keys, reads, key) {
  if (!keys.length) return null;
  const here = keys.includes(key) ? key : openingKey(keys, reads);
  if (!reads.has(here)) return here;
  const next = nextUnread(keys, reads, here);
  return reads.has(next) ? null : next;
}

/** Keys read now that weren't before: a tick here, by voice, or from another screen. */
export function newlyRead(before, after) {
  if (!before) return [];
  return [...after].filter((k) => !before.has(k));
}
