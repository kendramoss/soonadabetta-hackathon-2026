// Rough notes into a clear report (#109). The AI (Rovo, or any agent over MCP) rewrites a
// supervisor's rough note into one of the board's templates; these plain rules check its work:
// the same template questions must be answered, the original note is kept word for word, and
// the write-up may not bring in a number that the note doesn't have.
import { TemplateError, templateById, TEMPLATES } from './templates.js';

export const MAX_ROUGH = 2000;

/** "template: field ids" for each template, so the agent knows which answers each one needs. */
export const FIELD_GUIDE = TEMPLATES.map((t) => `${t.id}: ${t.fields.map((f) => `${f.id}${f.required ? '' : ' (optional)'}`).join(', ')}`).join('; ');

/** The answers arrive as a JSON object in a string (Rovo action inputs are flat strings). */
export function parseAnswers(value) {
  if (value && typeof value === 'object') return value;
  const text = String(value ?? '').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // fall through
  }
  throw new TemplateError('answers must be a JSON object of the template\'s questions, e.g. {"wrong": "...", "done": "..."}.');
}

/** Numbers in a text, compared by value so "07" and "7" match. Times like 03:10 count as 3 and 10. */
const numbers = (text) => (String(text ?? '').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/**
 * Numbers in the write-up (title and answers) that the rough note does not contain. The write-up
 * may reword, but a time, quantity or batch it adds would be invented, so it is refused.
 * The line and machine are left out: they are picked from the plant's own lists.
 */
export function numbersNotInNote(rough, { title, answers }) {
  const have = new Set(numbers(rough));
  const used = [title, ...Object.values(answers ?? {})].flatMap(numbers);
  return [...new Set(used.filter((n) => !have.has(n)))];
}

/** Check the rough note and the write-up before anything is shown or saved. */
export function checkRough(rough) {
  const text = String(rough ?? '').trim();
  if (!text) throw new TemplateError('Send the rough note as the person wrote it, in roughNote.');
  if (text.length > MAX_ROUGH) throw new TemplateError(`Keep the rough note under ${MAX_ROUGH} characters.`);
  return text;
}

export function knownTemplate(id) {
  if (!templateById(id)) throw new TemplateError(`template must be one of: ${TEMPLATES.map((t) => t.id).join(', ')}.`);
  return id;
}

/** What the person is asked to check, in the order the Jira issue will show it. */
export function previewOf(item) {
  return {
    template: item.template.name,
    title: item.title,
    line: item.line,
    machine: item.machine,
    priority: item.priority,
    answers: item.template.fields.filter((f) => item.answers[f.id]).map((f) => ({ question: f.label, answer: item.answers[f.id] })),
  };
}
