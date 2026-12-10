// The brief in the reader's language (#108), for Rovo and MCP ("brief me in Spanish").
// Forge's own LLM translates; the checks in lib/translate.js keep issue keys, machine and line
// names as they are. The result goes back to the reader only: nothing here is stored, and the
// English brief stays the record that is read and signed.
import { CONFIG } from '../lib/config.js';
import {
  TRANSLATED_LABEL,
  applyTranslation,
  buildRequest,
  keptTerms,
  parseReply,
  translatableParts,
  translateSystem,
} from '../lib/translate.js';
import { chatText } from './llm.js';

const UNTRANSLATED_NOTE =
  'Give the brief in English as it is, and say the translation is not available right now.';

/**
 * agentBrief: the result of summariseForAgent. originalUrl: where the English original lives
 * (the Confluence handover page), or null. chat: for tests.
 */
export async function translateBrief(agentBrief, language, { originalUrl = null, chat = chatText } = {}) {
  const base = {
    language,
    label: TRANSLATED_LABEL,
    original: originalUrl
      ? { note: 'The English original is the record that is read and signed.', url: originalUrl }
      : { note: 'The English original (in this reply) is the record that is read and signed. Open it on the Shift Board.' },
  };
  const parts = translatableParts(agentBrief);
  if (!parts.length) return { ...base, done: true, sections: applyTranslation(agentBrief, { payload: {}, tokensById: {} }, {}).sections };

  const request = buildRequest(parts, keptTerms(agentBrief, CONFIG.lines));
  let reply = null;
  try {
    reply = await chat(translateSystem(language), JSON.stringify(request.payload), { temperature: 0, maxTokens: 8000 });
  } catch (err) {
    console.warn('Translated brief: AI unavailable.', err?.message ?? err);
  }
  if (reply == null) return { ...base, done: false, note: UNTRANSLATED_NOTE };

  const result = applyTranslation(agentBrief, request, parseReply(reply));
  if (!result.translatedCount) return { ...base, done: false, note: UNTRANSLATED_NOTE };
  return {
    ...base,
    done: true,
    sections: result.sections,
    ...(result.keptInEnglish.length
      ? { note: `${result.keptInEnglish.length} text(s) could not be translated safely and are shown in English.` }
      : {}),
  };
}
