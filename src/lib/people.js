// Which people a stored record names, and how to update or erase them (#176). Pure, so it can be
// tested without Forge.

/** Shown in place of the name of someone whose Atlassian account was closed. */
export const FORMER = 'Former user';

/**
 * { accountId: name } for these Jira users. Apps and bots are not people, and Jira already shows a
 * closed account as "Former user", so there is nothing left to report about it.
 */
export function peopleOf(...users) {
  const out = {};
  for (const u of users) {
    if (u?.accountId && u.accountType !== 'app' && !/^former user/i.test(u.displayName ?? '')) out[u.accountId] = u.displayName ?? null;
  }
  return out;
}

/**
 * Take the `people` maps off a handover's items and merge them into one, so account IDs are kept
 * once per handover instead of on every item. Returns { value, people }.
 */
export function takePeople(value) {
  const people = {};
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === 'people') Object.assign(people, x);
      else out[k] = walk(x);
    }
    return out;
  };
  return { value: walk(value), people };
}

/** Which turn this is: turns taken before #262 have no id, only their time. */
const turnId = (ack) => ack.id ?? ack.at ?? 'old';
export const sameTurn = (a, b) => !!a && !!b && turnId(a) === turnId(b);
/** Where the mark that a turn was given back is kept, from the turn's own storage key. */
export const goneKey = (ackKey, ack) => `${ackKey.replace(/^ack:/, 'turngone:')}:${turnId(ack)}`;

/**
 * A stored note, turn or sign-off with its person changed, or null when it isn't about them.
 * `changes` is { accountId: { closed: true } | { name } }. The record itself always stays.
 */
export function changePerson(record, changes) {
  const change = changes[record?.accountId];
  if (!change) return null;
  const field = 'by' in record ? 'by' : 'displayName';
  if (change.closed) return { ...record, accountId: null, [field]: FORMER };
  return record[field] === change.name ? null : { ...record, [field]: change.name };
}

// A note left on an issue is posted as the app, so it starts with its writer's name. The name is kept
// beside the stored text as `noteBy`, never in it, so it can go when the account does (#255).
const NOTE_MARK = ' (handover note): ';
const NO_NAME = 'Handover note: ';
export const signNote = (name, text) => (name ? `${name}${NOTE_MARK}${text}` : `${NO_NAME}${text}`);

/** The name the app put in front of a note, or null for any other comment. */
export function noteWriter(text) {
  const at = String(text ?? '').indexOf(NOTE_MARK);
  return at > 0 && at <= 200 && !text.slice(0, at).includes('\n') ? text.slice(0, at) : null;
}

// The fields that can hold such a note: an issue's latest comment, and how a past one was fixed.
const noteField = (v) => ('lastComment' in v ? 'lastComment' : 'fix');
const mapObjects = (v, fn) => {
  if (Array.isArray(v)) return v.map((x) => mapObjects(x, fn));
  if (!v || typeof v !== 'object') return v;
  return fn(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapObjects(x, fn)])));
};

/** The writers' names on a handover's items. */
export function noteNames(value) {
  const names = new Set();
  mapObjects(value, (v) => (v.noteBy && names.add(v.noteBy), v));
  return [...names];
}

/**
 * A handover as stored: notes without the name in their text. `writers` is { accountId: name } for the
 * people known to have left notes; a name that is none of theirs (a closed account's) is not kept.
 */
export function takeNoteNames(value, writers) {
  const people = {};
  const stored = mapObjects(value, (v) => {
    if (!v.noteBy) return v;
    const field = noteField(v);
    const ids = Object.keys(writers).filter((id) => writers[id] === v.noteBy);
    for (const id of ids) people[id] = v.noteBy;
    const text = String(v[field] ?? '');
    return { ...v, [field]: noteWriter(text) === v.noteBy ? text.slice(v.noteBy.length + NOTE_MARK.length) : text, noteBy: ids.length ? v.noteBy : null };
  });
  return { value: stored, people };
}

/** The other way round, for reading: the writer's name is back in front of the text. */
export const putNoteNames = (stored) =>
  mapObjects(stored, (v) => {
    if (!('noteBy' in v)) return v;
    const { noteBy, ...rest } = v;
    return { ...rest, [noteField(v)]: signNote(noteBy, v[noteField(v)] ?? '') };
  });

/**
 * For handovers stored before #255, with the name in the text: what to look for and what to put there.
 * Two writers with one name can't be told apart, so a new name is never guessed.
 */
export const noteChange = (oldName, change, shared) => ({ from: signNote(oldName, ''), to: signNote(change.closed || shared ? null : change.name, '') });

const NAME_FIELDS = new Set(['assignee', 'lastCommentBy', 'by', 'noteBy']);

/** The same for a stored handover, whose items hold names and whose `people` map says whose they are. */
export function changeBrief(brief, changes) {
  const people = { ...(brief?.people ?? {}) };
  const renamed = new Map();
  let touched = false;
  for (const [id, change] of Object.entries(changes)) {
    if (!(id in people)) continue;
    const old = people[id];
    if (change.closed) delete people[id];
    else people[id] = change.name;
    if (!change.closed && old === change.name) continue;
    touched = true;
    if (!old) continue;
    // Two people with one name can't be told apart on an item: it loses the name rather than
    // getting the wrong one. The board's next refresh reads it from Jira again.
    const shared = Object.entries(brief.people).some(([other, name]) => other !== id && name === old);
    renamed.set(old, change.closed || shared ? null : change.name);
  }
  // Notes whose text still has the name in front, from before #255.
  const inText = Object.values(changes).map((c) => c.note).filter((n) => n && n.from !== n.to);
  const retell = (text) => {
    const n = inText.find((x) => text.startsWith(x.from));
    if (!n) return text;
    touched = true;
    return n.to + text.slice(n.from.length);
  };
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        NAME_FIELDS.has(k) && renamed.has(x) ? renamed.get(x) : typeof x === 'string' && (k === 'lastComment' || k === 'fix') ? retell(x) : walk(x),
      ]),
    );
  };
  const { people: _old, ...rest } = brief ?? {};
  const next = walk(rest);
  return touched ? { ...next, people } : null;
}
