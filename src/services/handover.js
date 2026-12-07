import { CONFIG } from '../lib/config.js';
import { buildBrief, normaliseIssue } from '../lib/brief.js';
import { getPreviousShift } from '../lib/shifts.js';
import { getSiteUrl, searchIssues } from './jira.js';
import { getBrief, saveBrief } from './store.js';
import { publishHandoverPage } from './confluence.js';

/** Everything that could belong in a handover: recently touched issues plus anything still open. */
function handoverJql() {
  return `project = "${CONFIG.projectKey}" AND (updated >= -${CONFIG.lookbackHours}h OR statusCategory != Done) ORDER BY updated DESC`;
}

/** Build a brief from live Jira data without storing it (for a shift still in progress). */
export async function previewHandover(shift, { now = new Date() } = {}) {
  const [raw, siteUrl] = await Promise.all([searchIssues(handoverJql()), getSiteUrl()]);
  const issues = raw.map((r) => normaliseIssue(r, siteUrl));
  return buildBrief({ issues, shift, now, siteUrl });
}

/** Fetch, build, store (and optionally publish) the brief for one shift. */
export async function generateHandover(shift, { now = new Date(), publish = true } = {}) {
  const brief = await previewHandover(shift, { now });
  if (publish) brief.confluenceUrl = await publishHandoverPage(brief);
  await saveBrief(brief);
  return getBrief(shift.key);
}

/** Return the stored brief for a shift, generating it first if it doesn't exist yet. */
export async function getOrCreateBrief(shift, opts = {}) {
  return (await getBrief(shift.key)) ?? generateHandover(shift, opts);
}

/** Called hourly: build the brief for a shift that has just ended. */
export async function runScheduledHandover(now = new Date()) {
  const shift = getPreviousShift(now);
  const sinceEnd = now.getTime() - shift.end.getTime();
  if (sinceEnd > CONFIG.generateWindowHours * 60 * 60 * 1000) return { skipped: 'outside window', shift: shift.key };
  if (await getBrief(shift.key)) return { skipped: 'already generated', shift: shift.key };
  const brief = await generateHandover(shift, { now });
  return { generated: brief.shift.key };
}
