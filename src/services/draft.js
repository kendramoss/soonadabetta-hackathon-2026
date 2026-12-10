// Draft the handover at shift end (#106): the board's "Draft handover" button, the Rovo action and
// the MCP tool all come here. Forge's own LLM writes the words from this shift's Jira work; if it
// is not available, fails, or cites an item that isn't in the facts, the plain rule-based draft is
// used instead. Nothing is saved here: the supervisor edits the draft and posts it as a note.
import { CONFIG } from '../lib/config.js';
import { DRAFT_SYSTEM, checkAiDraft, draftFacts, ruleDraft } from '../lib/draft.js';
import { formatLocal, shiftLabel } from '../lib/shifts.js';
import { freshBrief, previewHandover } from './handover.js';
import { noteShift } from './turn.js';
import { chatText } from './llm.js';

async function aiDraft(facts) {
  const text = await chatText(DRAFT_SYSTEM, JSON.stringify(facts), { temperature: 0.2, maxTokens: 600 });
  if (text == null) return null;
  return checkAiDraft(text, facts, CONFIG.projectKey);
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
