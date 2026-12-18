// Drafting the handover at shift end (#106). The agent only writes the words: what goes in is
// the shift's own Jira work, chosen by the same fixed rules as the brief, and nothing is posted
// until the outgoing supervisor has read and edited it.
import { CATEGORY_LABEL, NO_LINE } from './brief.js';
import { tokens } from './match.js';
import { DATA_NOT_ORDERS, NOTE_FORMAT, machineName, tagOf, tagRank } from './noteFormat.js';

export const MAX_DRAFT = 2000;
const MAX_ITEMS = 6;
/** The draft stops here, so the supervisor has room to add to it. */
const ROOM = MAX_DRAFT - 100;

const oneLine = (s, max = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Never cut in the middle of a sentence: a long text keeps the whole sentences that fit. */
function wholeSentences(s, max) {
  const t = oneLine(s, max);
  if (!t.endsWith('…')) return t;
  const cut = Math.max(...['. ', '! ', '? '].map((x) => t.lastIndexOf(x)));
  if (cut > 0) return t.slice(0, cut + 1);
  // One long sentence: all of it, if it isn't much longer.
  const first = /^.*?[.!?](?=\s|$)/.exec(oneLine(s, 1000))?.[0];
  return first && first.length <= max * 1.7 ? first : t;
}

/** "Raj (night supervisor): Taped off." → who wrote it, and what. */
const commentBy = (text) => /^([^:\n]{2,60}):\s+(.+)$/s.exec(String(text ?? '').trim());

const latestOf = (text) => {
  const [, by, said] = commentBy(text) ?? [];
  return by ? `${by}: ${wholeSentences(said, 120)}` : wholeSentences(text, 120);
};

/** The facts a draft may use: this shift's raised, fixed and still-open items, from the brief. */
export function draftFacts(brief, { notes = [] } = {}) {
  // The draft is about what this shift leaves: not a safety issue raised after it ended (#258).
  const left = (list) => list.filter((i) => !i.afterShift);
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
      ...(noUpdate ? { noUpdateThisShift: true } : { latestNote: i.lastComment ? latestOf(i.lastComment) : null }),
      // The next step from the item's form, unless a later comment may have changed it.
      ...(i.next && !i.nextOld ? { next: wholeSentences(i.next, 200) } : {}),
    };
  };
  const mustKnowKeys = new Set((brief.mustKnow ?? []).map((i) => i.key));
  const newKeys = new Set((brief.newThisShift ?? []).map((i) => i.key));
  const open = left(brief.open ?? brief.carryOvers ?? []);
  return {
    shift: brief.shift?.label ?? '',
    counts: {
      raised: brief.counts?.new ?? (brief.newThisShift ?? []).length,
      fixed: brief.counts?.resolved ?? (brief.resolvedThisShift ?? []).length,
      stillOpen: brief.counts?.open != null ? brief.counts.open - (brief.counts.afterShift ?? 0) : open.length,
    },
    mustKnow: left(brief.mustKnow ?? []).slice(0, MAX_ITEMS).map(item),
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

const end = (t) => (/[.!?…]$/.test(t) ? t : `${t}.`);
const sentence = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** "Latest from Raj: Taped off." The job in brackets stays out: the name is enough. */
function latestLine(note) {
  if (!note) return '';
  const [, by, said] = commentBy(note) ?? [];
  return by ? `Latest from ${by.replace(/\s*\(.*\)$/, '')}: ${end(said)}` : `Latest: ${end(note)}`;
}

/** One item as a person would say it: what, where (only what the title doesn't already say), then the next step. */
function itemLine(i) {
  // The group's heading already says "Quality hold".
  const title = sentence(i.summary.replace(/^(?:quality hold|safety|line down|breakdown)\s*:\s*/i, ''));
  const said = ` ${tokens(title).join(' ')} `;
  const place = [i.line !== NO_LINE && i.line, machineName(i.machine)].filter((x) => x && !said.includes(` ${tokens(x).join(' ')} `));
  return [
    `- ${title} (${[...place, i.key].join(', ')}).`,
    latestLine(i.latestNote),
    i.next ? `Next: ${end(i.next)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The first lines of a handover: whose it is, then the numbers in words. */
export const headline = (facts) => {
  const c = facts.counts ?? { raised: facts.raised.length, fixed: facts.fixed.length, stillOpen: facts.stillOpen.length };
  const shift = String(facts.shift ?? '').replace(/\s*·\s*/g, ', ');
  const some = (n, what) => `${n || 'None'} ${what}`;
  const open = c.stillOpen === 1 ? '1 problem is still open' : `${c.stillOpen || 'No'} problems are still open`;
  return `Handover from the ${shift.charAt(0).toLowerCase()}${shift.slice(1)}.\n${open}. ${some(c.raised, 'raised this shift')}, ${some(c.fixed, 'fixed').toLowerCase()}.`;
};

const GROUPS = { Open: 'Other open problems' };

/**
 * The draft without AI, written to be read (#228): whose shift, the numbers, then the problems grouped
 * by kind (safety first, fixed last), each with its next step. Too long for one note: the least
 * urgent are left out, and a line says how many. Must know is never left out.
 */
export function ruleDraft(facts) {
  const fixed = [...facts.mustKnow.filter((i) => i.done), ...facts.raised.filter((i) => i.done), ...facts.fixed];
  const open = [...facts.mustKnow, ...facts.raised.filter((i) => !i.done), ...facts.stillOpen].filter((i) => !fixed.includes(i));
  const total = Math.max(facts.counts?.stillOpen ?? 0, open.length);
  if (!open.length && !fixed.length && !facts.notesLeft?.length) {
    return `${headline(facts)}\nNothing new was logged in Jira this shift, and nothing is open.`;
  }
  const write = (shown, steps = true) => {
    const groups = new Map();
    for (const i of [...shown].sort((a, b) => tagRank(a.tag) - tagRank(b.tag))) groups.set(i.tag, [...(groups.get(i.tag) ?? []), i]);
    const out = [headline(facts)];
    for (const [tag, list] of groups) out.push(`\n${GROUPS[tag] ?? tag}:`, ...list.map((i) => itemLine(steps ? i : { ...i, next: null })));
    const quiet = shown.filter((i) => i.noUpdateThisShift);
    const left = total - shown.length;
    const last = [
quiet.length > 0 && (quiet.length === shown.length ? 'Nobody updated these in Jira this shift.' : quiet.length > 5 ? `${quiet.length} of these had no update this shift.` : `No update this shift: ${quiet.map((i) => i.key).join(', ')}.`),
      left > 0 && `${left} more ${left === 1 ? 'problem is' : 'problems are'} open: see the Open problems tab.`,
    ].filter(Boolean);
    if (last.length) out.push(`\n${last.join(' ')}`);
    if (fixed.length) out.push('\nFixed this shift:', ...fixed.map((i) => itemLine({ ...i, next: null })));
    if (facts.notesLeft?.length) out.push('\nMy comments:', ...facts.notesLeft.map((n) => `- ${n.text}`));
    return out.join('\n');
  };
  const must = new Set(facts.mustKnow);
  let shown = [...open];
  // Too long: small tasks keep only their next step before any problem is left out.
  if (write(shown).length > ROOM) shown = shown.map((i) => (i.tag === 'Open' && i.next && !must.has(i) ? { ...i, latestNote: null } : i));
  while (write(shown).length > ROOM && shown.length && !must.has(shown.at(-1))) shown.pop();
  const text = write(shown);
  return fitDraft(text.length > MAX_DRAFT ? write(shown, false) : text);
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
  'Start with the headline given in the JSON, word for word. Then the items, grouped by kind, safety first.',
  'Cite every item by its issue key. Use no other issue keys. Say each item once.',
  'End with each item of notesLeft, word for word, as a line "- <text>" under "My comments:". These are the supervisor\'s own notes.',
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
