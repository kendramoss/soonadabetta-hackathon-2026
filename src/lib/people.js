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

const NAME_FIELDS = new Set(['assignee', 'lastCommentBy', 'by']);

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
  if (!touched) return null;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, NAME_FIELDS.has(k) && renamed.has(x) ? renamed.get(x) : walk(x)]),
    );
  };
  const { people: _old, ...rest } = brief;
  return { ...walk(rest), people };
}
