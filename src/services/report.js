// Rough notes into a clear report (#109): the write action behind Ask Vicis and the MCP tool.
// The agent does the writing; this checks it and saves it only once the person has confirmed.
import { CONFIG } from '../lib/config.js';
import { itemFields, TemplateError, validateItem } from '../lib/templates.js';
import { checkRough, knownTemplate, numbersNotInNote, parseAnswers, previewOf } from '../lib/report.js';
import { createPlantIssue, getDisplayName, getSiteUrl, plantLines } from './jira.js';
import { openLike } from './handover.js';
import { requireCreate } from './permissions.js';

/**
 * Without confirmed, returns the checked write-up for the person to read (nothing is saved).
 * With confirmed true, creates the Jira issue with the template's headings and the rough note
 * kept word for word underneath.
 */
export async function writeUpReport(accountId, payload = {}) {
  const roughNote = checkRough(payload.roughNote);
  const answers = parseAnswers(payload.answers);
  const item = validateItem(
    {
      template: knownTemplate(String(payload.template ?? '').trim()),
      title: payload.title,
      line: payload.line,
      machine: payload.machine,
      priority: payload.priority,
      answers,
    },
    { lines: await plantLines(payload.line) },
  );
  const added = numbersNotInNote(roughNote, item);
  if (added.length) {
    throw new TemplateError(
      `The write-up has numbers that aren't in the rough note: ${added.join(', ')}. ` +
        'Take them out, or ask the person for them and add them to the rough note in their words.',
    );
  }

  if (payload.confirmed !== true && String(payload.confirmed).toLowerCase() !== 'true') {
    const alreadyOpen = item.machine ? await openLike(item) : [];
    return {
      saved: false,
      message:
        (alreadyOpen.length ? `After the write-up, add one line: ${alreadyOpen.map((i) => i.key).join(', ')} may already cover this, so they can comment there instead. ` : '') +
        'Not saved yet. Show the person this write-up and their original note, and ask them to confirm or correct it. ' +
        'Then call again with the same inputs and confirmed set to true.',
      ...(alreadyOpen.length ? { alreadyOpen } : {}),
      preview: previewOf(item),
      roughNote,
    };
  }

  await requireCreate(accountId);
  const by = (await getDisplayName(accountId)) ?? undefined;
  const created = await createPlantIssue((opts) => itemFields(item, { projectKey: CONFIG.projectKey, by, roughNote, ...opts }));
  const siteUrl = await getSiteUrl();
  return {
    saved: true,
    key: created.key,
    url: `${siteUrl}/browse/${created.key}`,
    message: `Saved as ${created.key} on ${item.line}, with the original note kept underneath.`,
    preview: previewOf(item),
  };
}
