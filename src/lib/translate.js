// The brief in the reader's language (#108). Pure logic, no AI here: what gets translated, how
// issue keys, machine and line names are kept exactly as they are, and how a translation is
// checked before anyone sees it. The English brief stays the record that gets signed; a
// translation is only ever returned to the reader, never stored.

export const TRANSLATED_LABEL = 'Translated by Ask Vicis';
const MAX_PART = 300;
const MAX_PARTS = 40;

const ENGLISH = new Set(['english', 'en', 'en-us', 'en-gb', 'en-au', 'en-in', 'en-my', 'british english', 'american english']);

/**
 * The language the person asked for, cleaned. null when none was asked for, or it is English
 * (the original). Throws on input that is not a language name.
 */
export function normaliseLanguage(input) {
  const t = String(input ?? '').trim().replace(/\s+/g, ' ');
  if (!t) return null;
  // Letters in any script, spaces, hyphens, brackets: "Spanish", "Bahasa Melayu", "pt-BR", "中文", "Chinese (Traditional)".
  if (t.length > 40 || !/^[\p{L}\p{M}][\p{L}\p{M} \-()]*$/u.test(t)) {
    throw new Error(`"${t.slice(0, 40)}" is not a language name. Use a name like "Spanish" or "Bahasa Melayu".`);
  }
  return ENGLISH.has(t.toLowerCase()) ? null : t;
}

const ISSUE_KEY = /\b[A-Z][A-Z0-9_]+-\d+\b/g;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Swap issue keys and the given names (machines, lines) for numbered placeholders, so the model
 * cannot translate or change them. Longer names first, so "Line 10" wins over "Line 1".
 */
export function protect(text, terms = []) {
  const tokens = [];
  const swap = (m) => {
    let i = tokens.indexOf(m);
    if (i < 0) i = tokens.push(m) - 1;
    return `⟦${i}⟧`;
  };
  let out = String(text ?? '').replace(ISSUE_KEY, swap);
  const names = [...new Set(terms.filter((t) => t && t.trim().length > 1))].sort((a, b) => b.length - a.length);
  for (const name of names) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'giu'), swap);
  }
  return { text: out, tokens };
}

/**
 * Put the kept words back. null if the model dropped, added or changed any placeholder: each one
 * in what was sent must come back the same number of times (the order may change).
 */
export function restore(translated, sent, tokens) {
  const marks = (s) => (String(s ?? '').match(/⟦\d+⟧/g) ?? []).sort().join(',');
  if (marks(translated) !== marks(sent)) return null;
  return String(translated).replace(/⟦(\d+)⟧/g, (_, n) => tokens[Number(n)] ?? '');
}

/** The parts of an agent brief (summariseForAgent) that a reader needs translated. */
export function translatableParts(agentBrief) {
  const parts = [];
  const add = (id, text) => {
    const t = String(text ?? '').trim();
    if (t && parts.length < MAX_PARTS) parts.push({ id, text: t.length > MAX_PART ? `${t.slice(0, MAX_PART - 1)}…` : t });
  };
  const items = (section) =>
    (agentBrief[section] ?? []).forEach((i, n) => {
      add(`${section}.${n}.summary`, i.summary);
      add(`${section}.${n}.latestNote`, i.latestNote);
    });
  // Must know first: if the brief is long, these are never the ones cut.
  items('mustKnow');
  (agentBrief.handoverNotes ?? []).forEach((note, n) => add(`handoverNotes.${n}.text`, note.text));
  items('openSafetyIssues');
  items('carryOvers');
  return parts;
}

/** Machine and line names in the brief, kept as they are. */
export function keptTerms(agentBrief, lines = []) {
  const names = new Set(lines);
  for (const section of ['mustKnow', 'openSafetyIssues', 'carryOvers']) {
    for (const i of agentBrief[section] ?? []) {
      if (i.line && i.line !== 'Unassigned') names.add(i.line);
      if (i.machine) names.add(i.machine);
    }
  }
  for (const l of agentBrief.lines ?? []) if (l?.name) names.add(l.name);
  return [...names];
}

export const translateSystem = (language) =>
  [
    `You translate a factory shift handover from English into ${language}.`,
    'You get a JSON object of short texts keyed by id. Reply with only a JSON object with the same ids and the translated texts.',
    'Translate the meaning exactly. Never add, drop or soften anything: a safety warning stays a warning, a number stays the same number.',
    'Keep every placeholder like ⟦0⟧ exactly as written, once for each time it appears. They are issue keys, machine and line names.',
    'Plain, short words that people on a factory floor use. No notes, no explanations, no markdown.',
  ].join('\n');

/** The request text for the model: the protected parts as one JSON object, plus each part's kept words. */
export function buildRequest(parts, terms) {
  const tokensById = {};
  const payload = {};
  for (const p of parts) {
    const { text, tokens } = protect(p.text, terms);
    payload[p.id] = text;
    tokensById[p.id] = tokens;
  }
  return { payload, tokensById };
}

/** Parse the model's reply: a JSON object, maybe wrapped in a code fence. {} if it isn't one. */
export function parseReply(text) {
  const t = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    const obj = JSON.parse(t);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    return {};
  }
}

/**
 * The translated sections for the reader. A part the model left out or got wrong (a lost or
 * changed placeholder) stays in English and is listed in keptInEnglish, so nothing is lost.
 */
export function applyTranslation(agentBrief, request, reply) {
  const translated = {};
  const keptInEnglish = [];
  for (const [id, sent] of Object.entries(request.payload)) {
    const got = typeof reply[id] === 'string' ? reply[id].trim() : '';
    const back = got ? restore(got, sent, request.tokensById[id]) : null;
    if (back) translated[id] = back;
    else keptInEnglish.push(id);
  }
  const section = (name, fields, extra) =>
    (agentBrief[name] ?? []).map((item, n) => {
      const out = { ...extra(item) };
      for (const f of fields) {
        const id = `${name}.${n}.${f}`;
        if (item[f] != null && item[f] !== '') out[f] = translated[id] ?? item[f];
      }
      return out;
    });
  const itemExtra = (i) => ({ key: i.key, line: i.line, machine: i.machine, url: i.url });
  return {
    sections: {
      mustKnow: section('mustKnow', ['summary', 'latestNote'], itemExtra),
      handoverNotes: section('handoverNotes', ['text'], (n) => ({ by: n.by, at: n.at, issueKey: n.issueKey })),
      openSafetyIssues: section('openSafetyIssues', ['summary', 'latestNote'], itemExtra),
      carryOvers: section('carryOvers', ['summary', 'latestNote'], itemExtra),
    },
    translatedCount: Object.keys(translated).length,
    keptInEnglish,
  };
}
