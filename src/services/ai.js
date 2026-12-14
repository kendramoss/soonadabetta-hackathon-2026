// The built-in AI (#130): Forge's own LLM, Atlassian-hosted. Every token is billed to the app's
// developer and there is no free quota, so each site gets a daily number of AI calls (Plant
// settings, default 20). Past it, callers fall back to the fixed rules, which cost nothing.
// A plant's own agent (Rovo, or Claude and others over MCP) writes with its own AI and never
// comes here.
import { kvs } from '@forge/kvs';
import { CONFIG, FEATURES } from '../lib/config.js';
import { localDateString } from '../lib/shifts.js';

// Loaded only when AI is asked for: the SDK reaches for the Forge runtime as soon as it loads.
let llmModule;
const loadLlm = async () => (llmModule ??= await import('@forge/llm'));

/** AI calls allowed today on this site: none at all while the owner's switch is off (#170). */
const dailyLimit = () => (FEATURES.builtInAi ? Number(CONFIG.aiDailyLimit ?? 0) : 0);

let modelId;
/** The newest active Claude Sonnet model Forge offers, else any active model. */
async function pickModel() {
  if (modelId) return modelId;
  const llm = await loadLlm();
  const { models = [] } = await llm.list();
  const active = models.filter((m) => String(m.status ?? 'active').toLowerCase() === 'active').map((m) => m.model).sort().reverse();
  if (!active.length) console.warn('Vicis AI: no active LLM model', JSON.stringify(models).slice(0, 300));
  modelId = active.find((m) => /sonnet/i.test(m)) ?? active.find((m) => /claude/i.test(m)) ?? active[0];
  return modelId;
}

const usageKey = (now) => `ai-usage:${localDateString(now.getTime())}`;
// One key per use of the day ("slot"), claimed with FAIL_IF_EXISTS, so many calls at once can't
// all read the same count and all go over the limit (#146).
const slotKey = (now, n) => `${usageKey(now)}:${n}`;

/** Today's AI calls on this site, plant time, and the limit. */
export async function aiUsage(now = new Date()) {
  if (!FEATURES.builtInAi) return { available: false, used: 0, limit: 0, left: 0 };
  const used = Number((await kvs.get(usageKey(now))) ?? 0);
  const limit = dailyLimit();
  return { available: true, used, limit, left: Math.max(limit - used, 0) };
}

/** Claim the next free use of today, or false when the limit is reached. */
async function claimUse(now, limit) {
  let n = Number((await kvs.get(usageKey(now))) ?? 0);
  while (n < limit) {
    try {
      await kvs.set(slotKey(now, n), 1, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 2, unit: 'DAYS' } });
      // The count is for showing "uses left"; the slots are what hold the limit.
      await kvs.set(usageKey(now), n + 1);
      return true;
    } catch (err) {
      // Someone else took this slot (or storage failed): if it is there now, try the next one.
      if (!(await kvs.get(slotKey(now, n)))) throw err;
      n += 1;
    }
  }
  return false;
}

/** Message for a person when today's AI calls are used up. */
export const cappedMessage = (limit, instead = 'the fixed rules did this') =>
  !FEATURES.builtInAi ? null : limit > 0
    ? `Today's ${limit} AI uses on this site are used up, so ${instead}. They reset at midnight, plant time.`
    : `AI is turned off in Plant settings, so ${instead}.`;

const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).filter((p) => p.type === 'text').map((p) => p.text).join('');

/**
 * One AI call, counted against today's limit. Returns { text, model, finish }, or { capped: true }
 * when the limit is reached. Throws when the model fails; callers fall back to the rules.
 */
export async function aiChat({ system, user, purpose, maxTokens = 4000, now = new Date() }) {
  const limit = dailyLimit();
  // Counted before the call: a failed call still used tokens.
  if (!(await claimUse(now, limit))) return { capped: true, limit };
  const model = await pickModel();
  if (!model) throw new Error('No AI model is available.');
  const llm = await loadLlm();
  const response = await llm.chat({
    model,
    messages: [
      { role: 'system', content: [{ type: 'text', text: system }] },
      { role: 'user', content: [{ type: 'text', text: user }] },
    ],
    temperature: 0.2,
    // Newer models use part of the budget before they write: 600 stopped one after 90 characters.
    max_completion_tokens: maxTokens,
  });
  const choice = response?.choices?.[0];
  const text = textOf(choice?.message?.content);
  return { text, model, finish: choice?.finish_reason, purpose };
}

/** Log a refused AI answer without its text, so a pattern of refusals can be fixed. */
export const logRefused = (r) =>
  console.warn(`Vicis AI: ${r.purpose} refused (model ${r.model}, ${String(r.text ?? '').length} chars, finish ${r.finish})`);
