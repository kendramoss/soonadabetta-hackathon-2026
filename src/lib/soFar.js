// The End of shift tab's So far list (#251): which problems it shows, five at a time. Apart from the
// page so it can be tested.

export const SO_FAR_PAGE = 5;

/**
 * The problems behind one count: 'raised', 'closed' or 'quiet' (no update yet). Without one, every open
 * problem. Must know first, then the rest in the board's order, each once.
 */
export function soFarItems(current, show = null) {
  if (show === 'raised') return current.newThisShift ?? [];
  if (show === 'closed') return current.resolvedThisShift ?? [];
  const seen = new Set();
  const open = [...(current.mustKnow ?? []), ...(current.open ?? [])].filter((i) => !seen.has(i.key) && seen.add(i.key));
  return show === 'quiet' ? open.filter((i) => i.quiet) : open;
}

/** One page of a list. A page past the end, as after a refresh with fewer problems, is the last one. */
export function pageOf(list, page, size = SO_FAR_PAGE) {
  const total = Math.max(1, Math.ceil(list.length / size));
  const at = Math.max(0, Math.min(page, total - 1));
  return { at, total, shown: list.slice(at * size, at * size + size) };
}
