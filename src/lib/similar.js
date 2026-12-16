// Similar past failures, even in different words (#107). "Oil on the floor by C2" and
// "Conveyor-2 hydraulic leak" are the same problem: same machine (C2 is Conveyor-2) and the same
// kind of words (oil, leak). This only suggests "looks like PLANT-23"; the fixed rules still decide
// what is ranked first, and the person can ignore the suggestion.
import { machineKey, tokens } from './match.js';
import { machineName } from './noteFormat.js';

// Words that mean the same thing on the floor. Each word maps to one idea.
const IDEAS = {
  leak: ['leak', 'leaking', 'leaks', 'leaked', 'drip', 'dripping', 'drips', 'seep', 'seeping', 'spill', 'spilled', 'puddle', 'pool'],
  fluid: ['oil', 'oily', 'hydraulic', 'hydraulics', 'fluid', 'grease', 'coolant', 'lubricant'],
  heat: ['overheat', 'overheating', 'overheated', 'hot', 'heat', 'temperature', 'temp', 'thermal', 'burning'],
  jam: ['jam', 'jammed', 'jams', 'stuck', 'blocked', 'blockage', 'clog', 'clogged', 'misfeed'],
  wear: ['fray', 'frayed', 'fraying', 'worn', 'wear', 'torn', 'tear', 'crack', 'cracked'],
  belt: ['belt', 'belts'],
  sensor: ['sensor', 'sensors', 'probe', 'switch'],
  stop: ['stop', 'stopped', 'down', 'halt', 'halted', 'trip', 'trips', 'tripping', 'tripped', 'stall', 'stalled'],
  noise: ['noise', 'noisy', 'rattle', 'rattling', 'squeal', 'squealing', 'vibration', 'vibrating', 'grinding'],
  calibration: ['calibration', 'calibrate', 'drift', 'drifting', 'misaligned', 'alignment', 'offset'],
  short: ['short', 'shots', 'underfill', 'incomplete'],
  level: ['level', 'low', 'empty', 'running'],
  electrical: ['electrical', 'power', 'fuse', 'breaker', 'wiring', 'cable'],
  label: ['label', 'labels', 'printer', 'print'],
};
const IDEA_OF = new Map(Object.entries(IDEAS).flatMap(([idea, words]) => words.map((w) => [w, idea])));
// Common words that count only next to another floor word.
const WEAK = new Set(['running', 'low', 'down', 'short']);

/** The ideas a piece of text mentions: { idea → the word used }. */
export function ideas(text) {
  const found = new Map();
  const hits = [];
  for (const t of tokens(text)) {
    const idea = IDEA_OF.get(t);
    if (!idea) continue;
    hits.push(t);
    if (!found.has(idea)) found.set(idea, t);
  }
  // A single weak word ("down", "low") is too common to match on by itself.
  if (hits.length === 1 && WEAK.has(hits[0])) found.clear();
  return found;
}

/**
 * The machines a piece of text names, from the plant's known machines. Matches the label
 * ("conveyor-2"), the words ("Conveyor 2", "conveyor2") and the short form ("C2", "M07").
 */
export function machinesIn(text, machines) {
  const words = tokens(text);
  const joined = ` ${words.join(' ')} `;
  return machines.filter((m) => {
    const t = tokens(m);
    if (!t.length) return false;
    if (joined.includes(` ${t.join(' ')} `)) return true;
    const num = t.find((x) => /^\d+$/.test(x));
    if (!num) return false;
    // Short form: first letter and number, "c 2" after tokens() splits "C2".
    return joined.includes(` ${t[0][0]} ${num} `);
  });
}

// Words in almost any problem's title: sharing one says nothing about the cause.
const GENERIC = new Set(
  'a an the and or of on in at to by for from with near after before is are was be not no will it its again one all alarm fault failed failure fail error problem issue broken working line machine stop stopped down halt halted running low high left right side new old check needs'.split(' '),
);

/**
 * Whether two titles on the same machine describe the same problem (#225). "Slow ejector" and "sensor
 * fault" are both breakdowns on Moulder-05, but one is no guide to the other. The machine's own name
 * doesn't count ("Label-printer-2 offline" and "Faded print, Label-printer-2").
 */
export function sameProblem(a, b, machine) {
  // The word lists are English: for a title in another script, the machine and kind have to do.
  if (/[^\u0000-\u024f\u2000-\u206f]/.test(`${a}${b}`)) return true;
  const own = new Set(tokens(machine));
  const words = (t) => tokens(t).filter((w) => !own.has(w) && !GENERIC.has(w) && !/^\d+$/.test(w));
  const mine = new Set(words(a));
  const theirs = new Set(words(b));
  const idea = (set) => new Set([...set].map((w) => IDEA_OF.get(w)).filter(Boolean));
  const theirIdeas = idea(theirs);
  if ([...idea(mine)].some((i) => theirIdeas.has(i))) return true;
  const shared = [...mine].filter((w) => theirs.has(w)).length;
  return shared >= 2 || (shared > 0 && shared / Math.min(mine.size, theirs.size) >= 0.5);
}

/**
 * Whether two open issues look like one problem reported twice (#225). Stricter than sameProblem: same
 * line, machine and kind, two things in common in the titles, and no different numbers ("zone 2" and
 * "zone 3" are two problems). Safety and line-down are never paired: each one keeps its own card.
 */
export function sameReport(a, b) {
  if (!a.machine || a.line !== b.line || a.category !== b.category || ['safety', 'line-down'].includes(a.category)) return false;
  return twoInCommon(a, b);
}

/** Same machine, two things in common in the titles, and no different numbers. Also what a new report is checked against (#227). */
export function twoInCommon(a, b) {
  if (!a.machine || !b.machine || machineKey(a.machine) !== machineKey(b.machine)) return false;
  const own = new Set(tokens(a.machine));
  const parts = (t) => new Set(tokens(t).filter((w) => !own.has(w) && !GENERIC.has(w)).map((w) => IDEA_OF.get(w) ?? w));
  const mine = parts(a.summary);
  const theirs = parts(b.summary);
  const shared = [...mine].filter((w) => theirs.has(w));
  const number = (w) => /^\d+$/.test(w);
  if ([...mine].some(number) && [...theirs].some(number) && !shared.some(number)) return false;
  return shared.length >= 2 && shared.some((w) => !number(w));
}

/** The list with a likely second report of a problem inside the first one, as `also`. Nothing is dropped. */
export function groupReports(items) {
  const out = [];
  for (const i of items) {
    const at = out.findIndex((o) => sameReport(o, i));
    if (at < 0) out.push(i);
    else out[at] = { ...out[at], also: [...(out[at].also ?? []), i] };
  }
  return out;
}

const MAX_SIMILAR = 3;

/**
 * Up to three past issues that look like this one, best first, each with why it matched.
 * past: normalised issues (fixed ones). machines: every machine the plant has on record.
 */
export function findSimilar(issue, past, { machines = [], exclude = [] } = {}) {
  const skip = new Set([issue.key, ...exclude]);
  const mine = ideas(issue.summary);
  const myMachines = new Set([issue.machine, ...machinesIn(issue.summary, machines)].filter(Boolean));
  const scored = [];
  for (const p of past) {
    if (skip.has(p.key)) continue;
    if (issue.openedAt && p.openedAt && new Date(p.openedAt) >= new Date(issue.openedAt)) continue;
    const theirs = ideas(p.summary);
    const shared = [...mine.keys()].filter((k) => theirs.has(k));
    const theirMachines = [p.machine, ...machinesIn(p.summary, machines)].filter(Boolean);
    const machine = theirMachines.find((m) => myMachines.has(m)) ?? null;
    // Same machine and at least one shared idea, or two shared ideas anywhere in the plant.
    if (!(machine && shared.length >= 1) && shared.length < 2) continue;
    const overlap = shared.length / Math.max(1, Math.min(mine.size, theirs.size));
    const score = overlap + (machine ? 0.6 : 0) + (p.line && p.line === issue.line ? 0.1 : 0);
    const why = [];
    if (machine) why.push(`same machine (${machineName(machine)})`);
    why.push(`same words: ${shared.map((k) => (mine.get(k) === theirs.get(k) ? mine.get(k) : `${mine.get(k)} / ${theirs.get(k)}`)).join(', ')}`);
    scored.push({ p, score, why });
  }
  return scored
    .sort((a, b) => b.score - a.score || new Date(b.p.resolvedAt ?? 0) - new Date(a.p.resolvedAt ?? 0))
    .slice(0, MAX_SIMILAR)
    .map(({ p, why }) => ({
      key: p.key,
      url: p.url,
      summary: p.summary,
      machine: p.machine,
      fix: p.lastComment ?? null,
      by: p.assignee ?? null,
      why: why.join('; '),
    }));
}
