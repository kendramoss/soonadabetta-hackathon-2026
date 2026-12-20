// Item templates: every item raised from the Shift Board uses one, so each Jira issue reads the
// same way and the next shift finds what it needs in the same place. The template sets the kind
// of problem (a label), the questions asked, and which answers are required.

const NEXT = { id: 'next', required: true };

export const TEMPLATES = [
  {
    id: 'safety',
    name: 'Safety',
    short: 'A hazard to people',
    hint: 'A hazard to people: a spill, a missing guard, a near miss.',
    label: 'safety',
    priority: 'High',
    machineRequired: false,
    fields: [
      { id: 'hazard', label: 'What is the hazard?', required: true, placeholder: 'Oil on the walkway beside Conveyor-2' },
      { id: 'where', label: 'Where exactly?', required: true, placeholder: 'Main walkway, Line 1, by the tensioner' },
      { id: 'safe', label: 'What has been done to make it safe?', required: true, placeholder: 'Cones and absorbent down, walkway taped off' },
      { ...NEXT, label: 'What still needs doing, and by whom?', placeholder: 'Facilities to fix the hydraulic line' },
    ],
  },
  {
    id: 'line-down',
    name: 'Line down',
    short: 'A line has stopped',
    hint: 'A line has stopped and is not making product.',
    label: 'line-down',
    priority: 'Highest',
    machineRequired: true,
    fields: [
      { id: 'what', label: 'What stopped, and when?', required: true, placeholder: 'Moulder-07 tripped on zone 3 alarm at 03:10' },
      { id: 'cause', label: 'Cause, if known', required: false, placeholder: 'Barrel cooling fan filter half blocked' },
      { id: 'done', label: 'What has been tried?', required: true, placeholder: 'Filter cleaned, waiting for maintenance' },
      { ...NEXT, label: 'What is needed to restart?', placeholder: 'Check thermocouple TC-3, then QA first-off approval' },
    ],
  },
  {
    id: 'quality-hold',
    name: 'Quality hold',
    short: 'Product held for a check',
    hint: 'Product is held back until quality checks it.',
    label: 'quality-hold',
    priority: 'High',
    machineRequired: false,
    fields: [
      { id: 'product', label: 'Product and batch', required: true, placeholder: 'Cap housing, batch 4471' },
      { id: 'held', label: 'How many parts are held, and where?', required: true, placeholder: '1,200 pcs in the red cage' },
      { id: 'defect', label: 'What defect was found?', required: true, placeholder: 'Short shots in the hourly sample' },
      { ...NEXT, label: 'Who can release it, and what do they need?', placeholder: 'QA to re-inspect before release' },
    ],
  },
  {
    id: 'breakdown',
    name: 'Breakdown',
    short: 'A machine fault',
    hint: 'A machine fault. The line may still be running.',
    label: 'breakdown',
    priority: 'High',
    machineRequired: true,
    fields: [
      { id: 'wrong', label: "What's wrong?", required: true, placeholder: 'Barrel zone 3 over-temperature alarm' },
      {
        id: 'running',
        label: 'Is the machine running?',
        required: true,
        choices: ['Running normally', 'Running at reduced speed', 'Stopped'],
      },
      { id: 'done', label: 'What has been done so far?', required: true, placeholder: 'Cleaned the barrel cooling fan filter, restarted at 80%' },
      { ...NEXT, label: 'What must the next shift do?', placeholder: 'Keep at 80% until TC-3 is checked by 9:00 AM' },
    ],
  },
  {
    id: 'task',
    name: 'Other task',
    short: 'Anything else to follow up',
    hint: 'Anything else the next shift needs to follow up: materials, a changeover, a vendor visit.',
    label: null,
    priority: 'Medium',
    machineRequired: false,
    fields: [
      { id: 'what', label: 'What needs doing?', required: true, placeholder: 'Top up resin dryer 2 with ABS granules' },
      { id: 'why', label: 'Why does it matter?', required: false, placeholder: 'About 3 hours of material left' },
      { ...NEXT, label: 'Who does it, and by when?', placeholder: 'Stores, in the first hour' },
    ],
  },
];

const NEXT_LABELS = new Set(TEMPLATES.flatMap((t) => t.fields.filter((f) => f.id === 'next').map((f) => f.label.toLowerCase())));
const plain = (n) => (n?.type === 'text' ? n.text ?? '' : n?.type === 'hardBreak' ? ' ' : (n?.content ?? []).map(plain).join(''));

/** What the next shift must do, read back from an item's Jira description (its "next" answer), or null. */
export function nextStepOf(description) {
  const nodes = Array.isArray(description?.content) ? description.content : [];
  const at = nodes.findIndex((n) => n.type === 'heading' && NEXT_LABELS.has(plain(n).trim().toLowerCase()));
  if (at < 0) return null;
  const rest = nodes.slice(at + 1);
  const end = rest.findIndex((n) => n.type === 'heading' || n.type === 'rule');
  return (end < 0 ? rest : rest.slice(0, end)).map(plain).join(' ').replace(/\s+/g, ' ').trim() || null;
}

export const PRIORITIES = ['Highest', 'High', 'Medium', 'Low'];
export const MAX_TITLE = 120;
export const MAX_ANSWER = 1000;

export const templateById = (id) => TEMPLATES.find((t) => t.id === id) ?? null;

/** machine-moulder-07 from "Moulder-07", "moulder 07" or "machine-moulder-07". */
export const machineLabel = (machine) =>
  `machine-${String(machine).trim().toLowerCase().replace(/^machine-/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

export class TemplateError extends Error {}

const clean = (v) => String(v ?? '').trim();

/**
 * Check an item raised from the board against its template. Returns the cleaned item, or throws
 * a TemplateError that says exactly what is missing (shown to the person as it is).
 */
export function validateItem(input, { lines = [] } = {}) {
  const template = templateById(input?.template);
  if (!template) throw new TemplateError('Pick a template first: Safety, Line down, Quality hold, Breakdown or Other task.');
  const title = clean(input.title);
  const line = clean(input.line);
  const machine = clean(input.machine);
  const answers = input.answers ?? {};
  const missing = [];
  if (!title) missing.push('a short title');
  if (!line) missing.push('the line');
  if (template.machineRequired && !machine) missing.push('the machine');
  for (const f of template.fields) if (f.required && !clean(answers[f.id])) missing.push(`"${f.label}"`);
  if (missing.length) throw new TemplateError(`Fill in ${missing.join(', ')} before adding the item.`);
  if (title.length > MAX_TITLE) throw new TemplateError(`Keep the title under ${MAX_TITLE} characters.`);
  if (lines.length && !lines.includes(line)) throw new TemplateError(`"${line}" is not a line in Plant settings: pick one of ${lines.join(', ')}.`);
  for (const f of template.fields) {
    if (clean(answers[f.id]).length > MAX_ANSWER) throw new TemplateError(`Keep each answer under ${MAX_ANSWER} characters.`);
    if (f.choices && clean(answers[f.id]) && !f.choices.includes(clean(answers[f.id]))) {
      throw new TemplateError(`"${f.label}" must be one of: ${f.choices.join(', ')}.`);
    }
  }
  const priority = PRIORITIES.includes(input.priority) ? input.priority : template.priority;
  return {
    template,
    title,
    line,
    machine: machine || null,
    priority,
    answers: Object.fromEntries(template.fields.map((f) => [f.id, clean(answers[f.id])])),
  };
}

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });

/**
 * The Jira description for an item: the same headings, in the same order, on every item of a
 * kind, so the issue page reads like a form. Unanswered optional questions are left out.
 */
export function describeItem({ template, line, machine, answers }, { by, roughNote } = {}) {
  const where = [line, machine].filter(Boolean).join(' · ');
  const content = [para(text(`${template.name}`, [{ type: 'strong' }]), text(where ? ` · ${where}` : ''))];
  for (const f of template.fields) {
    const answer = answers[f.id];
    if (!answer) continue;
    content.push({ type: 'heading', attrs: { level: 3 }, content: [text(f.label)] });
    content.push(para(text(answer)));
  }
  if (roughNote) {
    // The person's own words stay with the report, so nothing is lost in the rewrite (#109).
    content.push({ type: 'heading', attrs: { level: 3 }, content: [text('Original note, as written')] });
    const lines = roughNote.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    content.push({ type: 'blockquote', content: lines.map((l) => para(text(l))) });
  }
  content.push({ type: 'rule' });
  const footer = roughNote
    ? `Written up by Ask Vicis from ${by ? `${by}'s` : 'a'} rough note, checked and saved by ${by ?? 'the person'} with the ${template.name} template.`
    : `Raised${by ? ` by ${by}` : ''} with the ${template.name} template on the Vicis Works Shift Board.`;
  content.push(para(text(footer, [{ type: 'em' }])));
  return { type: 'doc', version: 1, content };
}

/** Jira create-issue fields for a checked item. */
export function itemFields(item, { projectKey, issueType = 'Task', by, roughNote, extraLabels = [], withPriority = true }) {
  const labels = [item.template.label, item.machine && machineLabel(item.machine), ...extraLabels].filter(Boolean);
  return {
    project: { key: projectKey },
    summary: item.title,
    issuetype: { name: issueType },
    labels,
    components: [{ name: item.line }],
    description: describeItem(item, { by, roughNote }),
    ...(withPriority ? { priority: { name: item.priority } } : {}),
  };
}
