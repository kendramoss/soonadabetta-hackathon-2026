// Draft the handover at shift end (#106), in the Vicis note format (#130): the board's "Draft handover" button, the Rovo action and
// the MCP tool all come here. Forge's own LLM writes the words from this shift's Jira work; if it
// is not available, fails, or cites an item that isn't in the facts, the plain rule-based draft is
// used instead. Nothing is saved here: the supervisor edits the draft and posts it as a note.
import { CONFIG } from '../lib/config.js';
import { DRAFT_SYSTEM, checkAiDraft, draftFacts, headline, ruleDraft } from '../lib/draft.js';
import { aiChat, cappedMessage, logRefused } from './ai.js';
import { formatLocal, shiftLabel } from '../lib/shifts.js';
import { freshBrief, previewHandover } from './handover.js';
import { noteShift } from './turn.js';
import { getNotes } from './store.js';

async function aiDraft(facts) {
  const r = await aiChat({ system: DRAFT_SYSTEM, user: JSON.stringify({ headline: headline(facts), ...facts }), purpose: 'draft' });
  if (r.capped) return r;
  const checked = checkAiDraft(r.text, facts, CONFIG.projectKey);
  if (!checked) logRefused(r);
  return { text: checked };
}

/**
 * The draft for the shift the outgoing supervisor is writing notes for. draftedBy is 'ai' or
 * 'rules', so the person and the next shift can see which wrote it.
 */
export async function draftHandover({ now = new Date(), useAi = true, accountId = null } = {}) {
  const shift = noteShift(now);
  const inProgress = shift.end.getTime() > now.getTime();
  const brief = inProgress ? await previewHandover(shift, { now }) : await freshBrief(shift, { now });
  // This person's own notes this shift go into the draft; posting it replaces them (#131).
  const mine = accountId ? (await getNotes(shift.key)).filter((n) => n.accountId === accountId && !n.drafted) : [];
  const facts = draftFacts(brief, { notes: mine });
  let draft = null;
  let capped = null;
  if (useAi) {
    try {
      const r = await aiDraft(facts);
      if (r.capped) capped = cappedMessage(r.limit);
      else draft = r.text;
    } catch (err) {
      console.warn('Draft handover: AI unavailable, using the rule-based draft.', err?.message ?? err);
    }
  }
  return {
    shift: shiftLabel(shift),
    forNextShiftAt: formatLocal(shift.end),
    draft: draft ?? ruleDraft(facts),
    draftedBy: draft ? 'ai' : 'rules',
    ...(capped ? { capped } : {}),
    replaces: mine.length,
    facts,
  };
}
