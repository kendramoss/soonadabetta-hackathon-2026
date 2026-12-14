// Notes in one format and language (#130): Tidy my note, the rules every saved note goes through,
// and reading notes in another language (#108). The built-in AI is optional and capped; the fixed
// rules always run and cost nothing.
import { kvs } from '@forge/kvs';
import { CONFIG } from '../lib/config.js';
import { getPreviousShift } from '../lib/shifts.js';
import { LANGUAGES, MAX_NOTE, TIDY_SYSTEM, checkTidy, checkTranslations, tidyNote, tidyProblem, translateSystem } from '../lib/noteFormat.js';
import { aiChat, cappedMessage, logRefused } from './ai.js';
import { getBrief } from './store.js';
import { rememberPeople } from './privacy.js';

/** The plant's known machines and open items, from the latest handover: what the rules can name. */
export async function plantContext(now = new Date()) {
  const brief = (await getBrief(getPreviousShift(now).key).catch(() => null)) ?? {};
  const items = [...(brief.mustKnow ?? []), ...(brief.open ?? []), ...(brief.resolvedThisShift ?? [])];
  const machines = [...new Set(items.map((i) => i.machine).filter(Boolean))];
  const issues = new Map(items.map((i) => [i.key, i]));
  return { machines, issues };
}

/** The fixed-rules version of a note: what every saved note goes through. */
export async function standardNote(text, { issueKey = null, now = new Date() } = {}) {
  const { machines, issues } = await plantContext(now);
  const issue = issueKey ? issues.get(issueKey) ?? { key: issueKey } : null;
  return tidyNote(text, { projectKey: CONFIG.projectKey, machines, issue });
}

/**
 * Tidy my note: the note in the Vicis format, by the built-in AI when today's limit allows, else by
 * the fixed rules. Saves nothing: the person reads it and then leaves the note.
 */
export async function tidyMyNote({ text, issueKey = null, useAi = true, now = new Date() } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('Write the note first.');
  if (raw.length > MAX_NOTE * 2) throw new Error(`Keep the note under ${MAX_NOTE} characters.`);
  const { machines, issues } = await plantContext(now);
  const issue = issueKey ? issues.get(issueKey) ?? { key: issueKey } : null;
  const ruled = tidyNote(raw, { projectKey: CONFIG.projectKey, machines, issue });
  if (!useAi) return { text: ruled, by: 'rules' };
  try {
    const facts = issue ? { issue: { key: issue.key, tag: issue.category ?? null, line: issue.line ?? null, machine: issue.machine ?? null } } : {};
    const r = await aiChat({
      system: TIDY_SYSTEM,
      user: JSON.stringify({ note: raw, knownMachines: machines, ...facts }),
      purpose: 'tidy',
      maxTokens: 2000,
      now,
    });
    if (r.capped) return { text: ruled, by: 'rules', capped: cappedMessage(r.limit) ?? undefined };
    const checked = checkTidy(r.text, raw, { projectKey: CONFIG.projectKey, issue });
    if (!checked) {
      logRefused({ ...r, purpose: `tidy (${tidyProblem(r.text, raw, { projectKey: CONFIG.projectKey, issue })})` });
      return { text: ruled, by: 'rules' };
    }
    // The AI's words, then the rules once more, so the format is the same whoever wrote it.
    return { text: tidyNote(checked, { projectKey: CONFIG.projectKey, machines, issue }), by: 'ai' };
  } catch (err) {
    console.warn('Tidy my note: AI unavailable, using the rules.', err?.message ?? err);
    return { text: ruled, by: 'rules' };
  }
}

const trKey = (cacheKey, language) => `tr:${cacheKey}:${language}`;
/** A short fingerprint of the notes, so a cached translation is only used for the same words. */
function signature(texts) {
  let h = 5381;
  for (const ch of JSON.stringify(texts)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
/** This shift's notes in a language, if already translated and unchanged. No AI. */
export async function cachedTranslation(cacheKey, language, texts) {
  if (!cacheKey || !language) return null;
  const hit = await kvs.get(trKey(cacheKey, language));
  return hit?.sig === signature(texts.map((t) => String(t ?? ''))) ? hit.translations : null;
}

/**
 * Read handover notes in another language (#108). One AI call for all of them. A translation that
 * drops an issue key or changes a number is not shown; the reader sees the English for that one.
 * Nothing is stored: the English stays the record.
 */
export async function translateNotes({ texts = [], language, cacheKey = null, now = new Date() } = {}) {
  if (!LANGUAGES.includes(language)) throw new Error('Pick a language from the list.');
  const sources = texts.map((t) => String(t ?? '')).slice(0, 20);
  if (!sources.length) return { language, translations: [] };
  const cached = await cachedTranslation(cacheKey, language, sources);
  if (cached) return { language, translations: cached };
  const r = await aiChat({
    system: translateSystem(language),
    user: JSON.stringify(sources),
    purpose: 'translate',
    now,
  });
  if (r.capped) return { language, translations: sources.map(() => null), capped: cappedMessage(r.limit, 'the notes stay in English') };
  const translations = checkTranslations(r.text, sources, CONFIG.projectKey);
  if (translations.some((t) => t === null)) logRefused({ ...r, purpose: 'translate (some items)' });
  // Kept for this shift's notes only, so the next reader in that language costs no AI use. A
  // reading aid, never the record: a changed or added note makes it stale and it is redone.
  if (cacheKey) await kvs.set(trKey(cacheKey, language), { sig: signature(sources), translations });
  return { language, translations };
}

// The language a person reads notes in, kept per person (not a record).
const langKey = (accountId) => `lang:${accountId}`;
export async function getLanguage(accountId) {
  return accountId ? (await kvs.get(langKey(accountId))) ?? null : null;
}
export async function setLanguage(accountId, language) {
  if (language && !LANGUAGES.includes(language)) throw new Error('Pick a language from the list.');
  if (language) {
    await rememberPeople([accountId]);
    await kvs.set(langKey(accountId), language);
  }
  else await kvs.delete(langKey(accountId));
  return language || null;
}
