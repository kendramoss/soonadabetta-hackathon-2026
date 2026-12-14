// Drafting the handover at shift end (#106). The agent only writes the words: what goes in is
// the shift's own Jira work, chosen by the same fixed rules as the brief, and nothing is posted
// until the outgoing supervisor has read and edited it.
import { CATEGORY_LABEL } from './brief.js';
import { DATA_NOT_ORDERS, NOTE_FORMAT, machineName, tagOf, tagRank } from './noteFormat.js';

export const MAX_DRAFT = 1500;
const MAX_ITEMS = 6;

const oneLine = (s, max = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** The facts a draft may use: this shift's raised, fixed and still-open items, from the brief. */
export function draftFacts(brief, { notes = [] } = {}) {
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
      tag: tagOf(i.category),
      ...(noUpdate ? { noUpdateThisShift: true } : { latestNote: i.lastComment ? oneLine(i.lastComment, 120) : null }),
    };
  };
  const mustKnowKeys = new Set((brief.mustKnow ?? []).map((i) => i.key));
  const newKeys = new Set((brief.newThisShift ?? []).map((i) => i.key));
  const open = brief.open ?? brief.carryOvers ?? [];
  return {
    shift: brief.shift?.label ?? '',
    counts: {
      raised: brief.counts?.new ?? (brief.newThisShift ?? []).length,
      fixed: brief.counts?.resolved ?? (brief.resolvedThisShift ?? []).length,
      stillOpen: brief.counts?.open ?? (brief.open ?? brief.carryOvers ?? []).length,
    },
    mustKnow: (brief.mustKnow ?? []).slice(0, MAX_ITEMS).map(item),
    // Raised this shift and not already in Must know, so nothing is said twice.
    raised: (brief.newThisShift ?? [])
      .filter((i) => !mustKnowKeys.has(i.key))
      .slice(0, MAX_ITEMS)
      .map((i) => ({ ...item(i), done: !!i.done })),
    fixed: (brief.resolvedThisShift ?? []).filter((i) => !newKeys.has(i.key) || mustKnowKeys.has(i.key)).slice(0, MAX_ITEMS).map(item),
    // The person's own notes this shift, word for word: the draft replaces them when posted.
    notesLeft: notes.map((n) => ({ text: oneLine(n.text, 300), ...(n.issueKey ? { issueKey: n.issueKey } : {}) })),
    stillOpen: open.filter((i) => !mustKnowKeys.has(i.key) && !newKeys.has(i.key)).slice(0, MAX_ITEMS).map(item),
  };
}

/** Every issue key the facts mention: a draft may cite these and no others. */
export function factKeys(facts) {
  return new Set(
    [
      ...[...facts.mustKnow, ...facts.raised, ...facts.fixed, ...facts.stillOpen].map((i) => i.key),
      ...(facts.notesLeft ?? []).flatMap((n) => [n.issueKey, ...(n.text.match(/\b[A-Z][A-Z0-9_]+-\d+\b/g) ?? [])]).filter(Boolean),
    ],
  );
}

const where = (i) => [i.line, machineName(i.machine)].filter(Boolean).join(', ');
const end = (t) => (/[.!?…]$/.test(t) ? t : `${t}.`);
const line = (tag, i, ...status) =>
  `- ${tag}: ${i.key} ${end(`${i.summary}${where(i) ? ` (${where(i)})` : ''}`)}${status.filter(Boolean).map((x) => ` ${end(x)}`).join('')}`;
const latest = (i) => (i.noUpdateThisShift ? 'No update this shift' : i.latestNote ? `Latest: ${i.latestNote}` : '');

/** The first line of a handover in the Vicis format (#130). */
export const headline = (facts) => {
  const c = facts.counts ?? { raised: facts.raised.length, fixed: facts.fixed.length, stillOpen: facts.stillOpen.length };
  return `${facts.shift}: ${c.raised} raised, ${c.fixed} fixed, ${c.stillOpen} still open.`;
};

/**
 * The draft without AI, in the Vicis note format: one headline, then one line per item, Must know
 * first, then by tag (safety first, fixed last). Also the fallback when AI fails or is capped.
 */
export function ruleDraft(facts) {
  const rest = [
    ...facts.raised.map((i) => (i.done ? { tag: 'Fixed', i, status: ['Raised and fixed this shift'] } : { tag: i.tag, i, status: ['Raised this shift', i.latestNote && `Latest: ${i.latestNote}`] })),
    ...facts.fixed.map((i) => ({ tag: 'Fixed', i, status: [i.latestNote && `Latest: ${i.latestNote}`] })),
    ...facts.stillOpen.map((i) => ({ tag: i.tag, i, status: [latest(i)] })),
  ].sort((a, b) => tagRank(a.tag) - tagRank(b.tag));
  const lines = [
    headline(facts),
    ...facts.mustKnow.map((i) => line(i.tag, i, latest(i))),
    ...rest.map((r) => line(r.tag, r.i, ...r.status)),
  ];
  for (const n of facts.notesLeft ?? []) lines.push(`- Note: ${n.text}`);
  if (lines.length === 1) lines.push('Nothing new was logged in Jira this shift, and nothing is open.');
  return fitDraft(lines.join('\n'));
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
  NOTE_FORMAT,
  DATA_NOT_ORDERS,
  'Use only the facts in the JSON you are given. Never add a time, number, name, cause or fix that is not in it.',
  'Start with the headline given in the JSON, word for word. Then the Must know items first, then the rest by tag.',
  'Cite every item by its issue key. Use no other issue keys. Say each item once.',
  'End with each item of notesLeft, word for word, as a line "- Note: <text>". These are the supervisor\'s own notes.',
  'Only say "No update this shift" or a latest note where the facts give one; do not repeat "still open" on every line.',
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
