// Draft the handover at shift end (#106): the board's "Draft handover" button, the Rovo action and
// the MCP tool all come here. Forge's own LLM writes the words from this shift's Jira work; if it
// is not available, fails, or cites an item that isn't in the facts, the plain rule-based draft is
// used instead. Nothing is saved here: the supervisor edits the draft and posts it as a note.
import { CONFIG } from '../lib/config.js';
import { DRAFT_SYSTEM, checkAiDraft, draftFacts, ruleDraft } from '../lib/draft.js';
import { formatLocal, shiftLabel } from '../lib/shifts.js';
import { freshBrief, previewHandover } from './handover.js';
import { noteShift } from './turn.js';

// Loaded only when a draft is asked for: the SDK reaches for the Forge runtime as soon as it loads.
let llmModule;
const loadLlm = async () => (llmModule ??= await import('@forge/llm'));

let modelId;
/** The newest active Claude Sonnet model Forge offers, else any active model. */
async function pickModel() {
  if (modelId) return modelId;
  const llm = await loadLlm();
  const { models = [] } = await llm.list();
  const active = models.filter((m) => String(m.status ?? 'active').toLowerCase() === 'active').map((m) => m.model).sort().reverse();
  if (!active.length) console.warn('Draft handover: no active LLM model', JSON.stringify(models).slice(0, 300));
  modelId = active.find((m) => /sonnet/i.test(m)) ?? active.find((m) => /claude/i.test(m)) ?? active[0];
  return modelId;
}

const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).filter((p) => p.type === 'text').map((p) => p.text).join('');

async function aiDraft(facts) {
  const model = await pickModel();
  if (!model) return null;
  const llm = await loadLlm();
  const response = await llm.chat({
    model,
    messages: [
      { role: 'system', content: [{ type: 'text', text: DRAFT_SYSTEM }] },
      { role: 'user', content: [{ type: 'text', text: JSON.stringify(facts) }] },
    ],
    temperature: 0.2,
    // Newer models use part of the budget before they write: 600 stopped one after 90 characters.
    max_completion_tokens: 4000,
  });
  const text = textOf(response?.choices?.[0]?.message?.content);
  const checked = checkAiDraft(text, facts, CONFIG.projectKey);
  // A refused draft is logged (without the text) so a pattern of refusals can be fixed.
  if (!checked) console.warn(`Draft handover: AI draft refused (model ${model}, ${text.length} chars, finish ${response?.choices?.[0]?.finish_reason})`);
  return checked;
}

/**
 * The draft for the shift the outgoing supervisor is writing notes for. draftedBy is 'ai' or
 * 'rules', so the person and the next shift can see which wrote it.
 */
export async function draftHandover({ now = new Date(), useAi = true } = {}) {
  const shift = noteShift(now);
  const inProgress = shift.end.getTime() > now.getTime();
  const brief = inProgress ? await previewHandover(shift, { now }) : await freshBrief(shift, { now });
  const facts = draftFacts(brief);
  let draft = null;
  if (useAi) {
    try {
      draft = await aiDraft(facts);
    } catch (err) {
      console.warn('Draft handover: AI unavailable, using the rule-based draft.', err?.message ?? err);
    }
  }
  return {
    shift: shiftLabel(shift),
    forNextShiftAt: formatLocal(shift.end),
    draft: draft ?? ruleDraft(facts),
    draftedBy: draft ? 'ai' : 'rules',
    facts,
  };
}
