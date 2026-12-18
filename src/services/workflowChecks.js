// Workflow checks (#123): two validators a Jira admin can put on a transition in the plant's
// own workflow. Each returns { result, errorMessage } as jira:workflowValidator expects.
import { normaliseIssue } from '../lib/brief.js';
import { readIssue } from './jira.js';
import { getLatestBrief } from './store.js';

const NEEDS_FIX = new Set(['breakdown', 'line-down']);

async function loadIssue(key) {
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key ?? '')) return null;
  // By key, not a search: the fix comment may have been added a second ago.
  const raw = await readIssue(key);
  return raw ? normaliseIssue(raw, '', { restricted: true }) : null;
}

/** Pure rule: a breakdown or line-down item needs a "how it was fixed" comment to close. */
export function fixRequired(issue) {
  if (!issue || !NEEDS_FIX.has(issue.category)) return { result: true };
  if (issue.lastComment) return { result: true };
  return { result: false, errorMessage: 'Add a comment on how it was fixed, then close it.' };
}

/** Pure rule: a safety item in a handover can't close until that handover is signed. */
export function signedBeforeClose(issue, brief) {
  if (!issue || issue.category !== 'safety' || !brief) return { result: true };
  const inHandover = (brief.mustKnow ?? []).some((i) => i.key === issue.key);
  if (!inHandover) return { result: true };
  // Turns taken before #262 don't say what was signed: those count for every item, as they did.
  const signed = brief.acknowledgement?.keys;
  if (brief.acknowledgement && (!signed || signed.includes(issue.key))) return { result: true };
  if (brief.acknowledgement) {
    return {
      result: false,
      errorMessage: `This safety item was not on the list that was signed for the ${brief.shift?.label ?? 'last shift'}. Give the turn back on the Shift Board, then take it again.`,
    };
  }
  return {
    result: false,
    errorMessage: `This safety item is in the handover for the ${brief.shift?.label ?? 'last shift'}, which nobody has signed yet. Take the turn on the Shift Board first.`,
  };
}

// A check that can't reach Jira lets the transition through and logs it: a Vicis outage must
// never stop a plant closing its own issues.
async function safely(name, fn) {
  try {
    return await fn();
  } catch (err) {
    console.error(`Workflow check ${name} skipped`, err?.message ?? err);
    return { result: true };
  }
}

export const checkFixRequired = (args) =>
  safely('fix-required', async () => fixRequired(await loadIssue(args?.issue?.key)));

export const checkSignedBeforeClose = (args) =>
  safely('signed-before-close', async () => {
    const [issue, brief] = await Promise.all([loadIssue(args?.issue?.key), getLatestBrief()]);
    return signedBeforeClose(issue, brief);
  });
