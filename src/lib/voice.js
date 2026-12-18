// What someone said → a list of things the board can do (#232). Fixed rules, not AI: the same words
// always give the same list. Nothing here saves anything; the person checks and changes the list first.
import { TEMPLATES, MAX_TITLE } from './templates.js';

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const numberPattern = (n) => `0*(?:${n}${NUMBERS[n] ? `|${NUMBERS[n]}` : ''})`;
const safe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// American spellings, and what speech services write for "moulder".
const SOUNDS = { moulder: '(?:moulder|molder|mulder)', labeller: '(?:labeller|labeler)' };

/** "Moulder-07" also matches "moulder 7", "molder seven" and "moulder number 07". */
function machinePattern(name) {
  const parts = String(name).toLowerCase().split(/[-_\s]+/).filter(Boolean).map((p) => (/^\d+$/.test(p) ? `(?:number )?${numberPattern(Number(p))}` : SOUNDS[p] ?? safe(p)));
  return `\\b${parts.join('[-_ ]*')}\\b`;
}
const machineIn = (text, machines) =>
  machines
    .map((name) => ({ name, at: text.search(new RegExp(machinePattern(name), 'i')) }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at || b.name.length - a.name.length)[0]?.name ?? null;
const lineIn = (text, lines) => lines.find((l) => new RegExp(`\\b${String(l).toLowerCase().split(/\s+/).map((p) => (/^\d+$/.test(p) ? numberPattern(Number(p)) : safe(p))).join('[- ]*')}\\b`, 'i').test(text)) ?? null;

/** A sentence: capital first, one full stop last. */
const sentence = (text) => {
  const s = text.trim().replace(/^(?:that|saying|to say|:|,)\s+/i, '').replace(/[\s,.;:]+$/, '');
  return s ? `${s[0].toUpperCase()}${s.slice(1)}${/[?!]$/.test(s) ? '' : '.'}` : '';
};

const COMMAND =
  "(?:(?:add|leave|write|make) a (?:comment|note|report)|comment on|comment that|(?:new|make a new) report|report|raise|log (?:a|an|that)|tell the next shift|note for the next shift|mark|confirm|i have read|i've read|show|find|search|filter|open the|go to|take the turn|take over|i'm taking over|i am taking over|give back|give the turn|draft|check jira|refresh)\\b";
const QUESTION = '(?:has|have|who|what|when|why|how|where|is|are|did|does|can)\\b';
// "and" starts a new thing only before a command, so "the filter is clean and the alarm stopped" stays whole.
const SPLIT = new RegExp(`\\s*[.;!]\\s+(?=${COMMAND}|${QUESTION})|\\?\\s+|,?\\s+(?:and then|then|and also|also|and)\\s+(?:please )?(?=${COMMAND})`, 'i');

const TYPES = [
  ['line-down', /\bline (?:is |has )?(?:down|stopped)|\bstopped the line\b/i],
  ['safety', /\b(?:oil|leak\w*|spill\w*|drip\w*|smoke|fire|hurt|injur\w*|slip\w*|hazard|splash\w*|guard|unsafe|safety|near miss)\b/i],
  ['quality-hold', /\b(?:reject\w*|quality|on hold|defect\w*|scrap|batch)\b/i],
  ['breakdown', /\b(?:broke\w*|fault\w*|alarm|overheat\w*|jam\w*|stopped|tripp\w*|noise|vibrat\w*|stuck|fail\w*|offline|leaking)\b/i],
];
const KINDS = [
  ['safety', /\bsafety\b/i],
  ['line-down', /\b(?:line[- ]down|stopped lines?|lines? stopped)\b/i],
  ['quality-hold', /\b(?:quality|on hold|holds?)\b/i],
  ['breakdown', /\bbreakdowns?\b/i],
  ['task', /\btasks?\b/i],
];
const TABS = [['lines', /\b(?:open )?problems\b(?! (?:on|for|with|about))/i], ['end', /\bend of (?:the )?shift\b/i], ['start', /\bstart of (?:the )?shift\b/i], ['settings', /\bsettings\b/i]];

/** The open items a phrase is about: by key, by place in the Must know list, by machine, then by the words of its title. */
function targets(text, ctx, last) {
  const key = text.match(new RegExp(`\\b${safe(ctx.projectKey)}[- ]?(\\d+)\\b`, 'i'));
  if (key) return ctx.items.filter((i) => i.key === `${ctx.projectKey}-${key[1]}`);
  const place = text.match(new RegExp(`\\bthe (${ORDINALS.join('|')})(?: one| item| problem)?\\b`, 'i'));
  if (place) return ctx.items.filter((i) => i.key === ctx.mustKnow[ORDINALS.indexOf(place[1].toLowerCase())]);
  const machine = machineIn(text, ctx.machines);
  if (machine) return ctx.items.filter((i) => i.machine === machine);
  if (last && /\b(?:it|that one|the same one)\b/i.test(text)) return ctx.items.filter((i) => i.key === last);
  const words = (text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !/^(?:the|one|and|for|with|about|problem|item|issue|read|mark|comment|that|beside|near)$/.test(w));
  return words.length ? ctx.items.filter((i) => words.every((w) => i.summary.toLowerCase().includes(w))) : [];
}
const brief = (i) => ({ key: i.key, summary: i.summary });

/** "on conveyor 2 that the hose is fixed" → what it is about, and what to say. */
function aboutAndText(rest, ctx, last) {
  const told = rest.match(/^(?:on|to|for|about)\s+(.{2,80}?)\s*(?:\bthat\b|\bsaying\b|\bto say\b|[:,])\s*(.+)$/i);
  if (told) {
    const found = targets(told[1], ctx, last);
    if (found.length) return { found, text: sentence(told[2]) };
  }
  const named = ctx.machines.map((m) => rest.match(new RegExp(`^(?:on|to|for|about)\\s+(?:the\\s+)?${machinePattern(m)}`, 'i'))).find(Boolean)
    ?? rest.match(new RegExp(`^(?:on|to|for|about)\\s+(?:${safe(ctx.projectKey)}[- ]?\\d+|the (?:${ORDINALS.join('|')})(?: one| item| problem)?|it\\b)`, 'i'));
  if (named) return { found: targets(named[0], ctx, last), text: sentence(rest.slice(named[0].length)) };
  return { found: [], text: sentence(rest) };
}

function report(body, ctx) {
  const id = TYPES.find(([, re]) => re.test(body))?.[0] ?? 'task';
  const template = TEMPLATES.find((t) => t.id === id);
  const machine = machineIn(body, ctx.machines);
  const line = lineIn(body, ctx.lines) ?? ctx.items.find((i) => machine && i.machine === machine)?.line ?? '';
  const said = sentence(body);
  const answers = { [template.fields[0].id]: said };
  if (id === 'breakdown') {
    const running = /\b(?:stopped|not running|won't start)\b/i.test(body) ? 'Stopped' : /\b(?:slow\w*|reduced speed)\b/i.test(body) ? 'Running at reduced speed' : /\b(?:still running|running normally)\b/i.test(body) ? 'Running normally' : null;
    if (running) answers.running = running;
  }
  const title = said.replace(/\.$/, '');
  return { template: id, title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title, line, machine: machine ?? '', answers };
}

/**
 * The things to do, in the order they were said. Each has a `kind` and what it needs; `options` when
 * the person must pick which item, `stop` when it can't be done and why.
 * ctx: { projectKey, items: [{ key, summary, machine, line }], machines, lines, mustKnow: [key], reads: [key], taken, mine, canAsk }
 */
export function planOf(text, ctx) {
  let last = null;
  const parts = String(text ?? '').replace(/\s+/g, ' ').trim().split(SPLIT).map((p) => p?.trim()).filter(Boolean);
  const list = parts.map((part) => {
    const s = part.replace(/^(?:(?:please|okay|ok|hey|hi|and|then|also|vicis|can you|could you)[, ]+)+/i, '');
    const about = (action, found) => {
      if (found.length === 1) {
        last = found[0].key;
        return { ...action, issueKey: found[0].key, about: found[0].summary };
      }
      // Several problems on one machine: the only Must know one is picked to start with, and the list stays.
      const first = found.filter((i) => ctx.mustKnow.includes(i.key));
      const guess = first.length === 1 ? first[0].key : null;
      if (guess) last = guess;
      return { ...action, issueKey: guess, options: (found.length ? found : ctx.items).map(brief) };
    };
    let m = s.match(/^(?:(?:add|leave|write|make) a )?comment\b\s*(.*)$/i);
    if (m) {
      const { found, text: said } = aboutAndText(m[1], ctx, last);
      return about({ kind: 'comment', text: said }, found);
    }
    m = s.match(/^(?:tell the next shift|(?:(?:add|leave|write|make) a )?note(?: for the next shift)?)\b\s*(?:to\s+)?(.*)$/i);
    if (m) return { kind: 'note', text: sentence(m[1]) };
    m = s.match(/^(?:(?:make a |make a new |new )?report|raise|log)\b\s*(?:that\s+|of\s+|(?:a |an )?(?:new )?(?:problem|issue)\s*(?:with|on|that|:)?\s*)?(.*)$/i);
    if (m) return { kind: 'report', report: report(m[1], ctx) };
    m = s.match(/^(?:mark|confirm|i have read|i've read)\b\s*(.*)$/i);
    if (m) {
      const what = m[1].replace(/\b(?:as )?(?:read|done|confirmed)\b\s*$/i, '');
      if (/^\s*(?:everything|all|them all|every)\b/i.test(what)) return { kind: 'read', stop: 'Say which one. Each Must know item is confirmed on its own, so nothing is missed.' };
      const open = targets(what, ctx, last).filter((i) => ctx.mustKnow.includes(i.key));
      const left = ctx.items.filter((i) => ctx.mustKnow.includes(i.key) && !ctx.reads.includes(i.key));
      if (!left.length) return { kind: 'read', stop: 'Every Must know item is read already.' };
      if (open.length === 1) return about({ kind: 'read' }, open);
      return { kind: 'read', issueKey: null, options: (open.length ? open : left).map(brief) };
    }
    if (/^(?:take (?:the turn|over)|i'm taking over|i am taking over)\b/i.test(s)) return { kind: 'turn' };
    if (/^give (?:back|the turn)\b/i.test(s)) return { kind: 'back', ...(ctx.mine ? {} : { stop: "You don't have the turn now." }) };
    if (/^draft\b/i.test(s)) return { kind: 'draft' };
    if (/^(?:check jira|refresh)\b/i.test(s)) return { kind: 'refresh' };
    m = s.match(/^(?:show|find|search|filter|open|go to)\b\s*(?:me\s+|for\s+|by\s+|all\s+)*(.*)$/i);
    if (m) {
      const machine = machineIn(m[1], ctx.machines);
      const line = lineIn(m[1], ctx.lines) ?? '';
      const kind = KINDS.find(([, re]) => re.test(m[1]))?.[0] ?? '';
      const tab = !machine && !line && !kind ? TABS.find(([, re]) => re.test(m[1]))?.[0] : null;
      if (tab) return { kind: 'tab', tab };
      const word = machine || line || kind ? machine ?? '' : m[1].replace(/\b(?:the|a|any|problems?|issues?|reports?|with|about|on|open)\b/gi, ' ').replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim();
      return { kind: 'show', find: { text: word, line, kind } };
    }
    const asked = new RegExp(`^${QUESTION}`, 'i').test(s);
    return { kind: 'ask', text: `${s[0]?.toUpperCase() ?? ''}${s.slice(1).replace(/[.?]+$/, '')}${asked ? '?' : '.'}`, ...(ctx.canAsk ? {} : { stop: 'Questions need Rovo, which is not turned on for this site.' }) };
  });
  return list.map((a, n) => ({ ...a, ...turnStop(a, list.slice(0, n), ctx) }));
}

/** Taking the turn waits until every Must know item is read, or is marked as read earlier in the same list. */
function turnStop(action, before, ctx) {
  if (action.kind !== 'turn') return {};
  if (ctx.taken) return { stop: ctx.mine ? 'You have the turn already.' : 'Someone has taken the turn already.' };
  const reads = new Set([...ctx.reads, ...before.filter((a) => a.kind === 'read').map((a) => a.issueKey)]);
  const left = ctx.mustKnow.filter((k) => !reads.has(k));
  return left.length ? { stop: `Not yet. Still to read: ${left.join(', ')}.` } : {};
}

/** What an action still needs before it can be done, in words, or null. */
export function needOf(action) {
  if (action.stop) return action.stop;
  if (action.options && !action.issueKey) return 'Pick which problem it is.';
  if (['comment', 'note', 'ask'].includes(action.kind) && !action.text?.trim()) return 'Say or type the words.';
  if (action.kind !== 'report') return null;
  const t = TEMPLATES.find((x) => x.id === action.report.template);
  const r = action.report;
  const left = [!r.title.trim() && 'Short title', !r.line && 'Line', t.machineRequired && !r.machine.trim() && 'Machine', ...t.fields.map((f) => f.required && !String(r.answers[f.id] ?? '').trim() && f.label)].filter(Boolean);
  return left.length ? `Still to fill: ${left.join(', ')}` : null;
}
