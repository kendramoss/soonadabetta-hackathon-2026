// Drafting the handover at shift end (#106). The agent only writes the words: what goes in is
// the shift's own Jira work, chosen by the same fixed rules as the brief, and nothing is posted
// until the outgoing supervisor has read and edited it.
import { CATEGORY_LABEL } from './brief.js';

export const MAX_DRAFT = 1500;
const MAX_ITEMS = 6;

const oneLine = (s, max = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** The facts a draft may use: this shift's raised, fixed and still-open items, from the brief. */
export function draftFacts(brief) {
  const quiet = new Set((brief.gaps ?? []).map((g) => g.key));
  // Only this shift's own update: an older note was already in the handover this shift received.
  const item = (i) => {
    const noUpdate = quiet.has(i.key) || !!i.quiet;
    return {
      key: i.key,
      summary: oneLine(i.summary, 90),
      line: i.line ?? null,
      machine: i.machine ?? null,
      category: CATEGORY_LABEL[i.category] ?? null,
      ...(noUpdate ? { noUpdateThisShift: true } : { latestNote: i.lastComment ? oneLine(i.lastComment, 120) : null }),
    };
  };
  const mustKnowKeys = new Set((brief.mustKnow ?? []).map((i) => i.key));
  const newKeys = new Set((brief.newThisShift ?? []).map((i) => i.key));
  const open = brief.open ?? brief.carryOvers ?? [];
  return {
    shift: brief.shift?.label ?? '',
    mustKnow: (brief.mustKnow ?? []).slice(0, MAX_ITEMS).map(item),
    // Raised this shift and not already in Must know, so nothing is said twice.
    raised: (brief.newThisShift ?? [])
      .filter((i) => !mustKnowKeys.has(i.key))
      .slice(0, MAX_ITEMS)
      .map((i) => ({ ...item(i), done: !!i.done })),
    fixed: (brief.resolvedThisShift ?? []).filter((i) => !newKeys.has(i.key) || mustKnowKeys.has(i.key)).slice(0, MAX_ITEMS).map(item),
    stillOpen: open.filter((i) => !mustKnowKeys.has(i.key) && !newKeys.has(i.key)).slice(0, MAX_ITEMS).map(item),
  };
}

/** Every issue key the facts mention: a draft may cite these and no others. */
export function factKeys(facts) {
  return new Set(
    [...facts.mustKnow, ...facts.raised, ...facts.fixed, ...facts.stillOpen].map((i) => i.key),
  );
}

const where = (i) => [i.line, i.machine].filter(Boolean).join(', ');
const row = (i, extra) => `- ${i.key} ${i.summary}${where(i) ? ` (${where(i)})` : ''}${extra ? `. ${extra}` : ''}`;
const status = (i) => (i.noUpdateThisShift ? 'No update this shift.' : i.latestNote ? `Latest: ${i.latestNote}` : '');

/** The draft without AI: the same facts, as short plain lines. Also the fallback when AI fails. */
export function ruleDraft(facts) {
  const parts = [`${facts.shift} handover.`];
  if (facts.mustKnow.length) parts.push('Must know:', ...facts.mustKnow.map((i) => row(i, status(i))));
  if (facts.raised.length) parts.push('Raised this shift:', ...facts.raised.map((i) => row(i, i.done ? 'Fixed.' : 'Still open.')));
  if (facts.fixed.length) parts.push('Fixed this shift:', ...facts.fixed.map((i) => row(i, i.latestNote ?? '')));
  if (facts.stillOpen.length) parts.push('Also still open:', ...facts.stillOpen.map((i) => row(i, status(i))));
  if (parts.length === 1) parts.push('Nothing new was logged in Jira this shift, and nothing is open.');
  return fitDraft(parts.join('\n'));
}

/** Keep a draft under the note limit, cutting at a line break. */
export function fitDraft(text) {
  const t = String(text ?? '').trim();
  if (t.length <= MAX_DRAFT) return t;
  const cut = t.slice(0, MAX_DRAFT - 2);
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), 0) || cut.length)}\n…`;
}

export const DRAFT_SYSTEM = [
  'You write the shift handover note a factory supervisor leaves for the next shift.',
  'Use only the facts in the JSON you are given. Never add a time, number, name, cause or fix that is not in it.',
  'Cite every item by its issue key, e.g. PLANT-12. Use no other issue keys.',
  'Plain, short English for readers whose first language may not be English. No jargon, no jokes, no filler.',
  'Order: safety first, then lines that are down, then quality holds, then the rest.',
  'Format: one first line naming the shift, then short lines starting with "- ". No headings, no markdown, no bold.',
  `Stay under ${MAX_DRAFT - 300} characters. If there is nothing to report, say so in one line.`,
].join('\n');

/**
 * Check an AI draft against the facts. Returns the cleaned text, or null when it must not be used:
 * empty, or citing an issue key the facts don't contain (an invented item).
 */
export function checkAiDraft(text, facts, projectKey) {
  const t = String(text ?? '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
  if (!t) return null;
  const allowed = factKeys(facts);
  const cited = t.match(new RegExp(`\\b${projectKey}-\\d+\\b`, 'g')) ?? [];
  if (cited.some((k) => !allowed.has(k))) return null;
  // Every Must know item has to be in the note: the AI may word it, not drop it.
  if (facts.mustKnow.some((i) => !cited.includes(i.key))) return null;
  return fitDraft(t);
}
