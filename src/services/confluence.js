import apiModule, { route } from '@forge/api';

// CommonJS interop: see src/resolvers/index.js.
const api = apiModule.default ?? apiModule;
import { CONFIG } from '../lib/config.js';
import { CATEGORY_LABEL } from '../lib/brief.js';
import { formatLocal, getShiftByKey, shiftLabel } from '../lib/shifts.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const STATUS_COLOUR = { red: 'Red', amber: 'Yellow', green: 'Green' };
const STATUS_WORD = { red: 'Stopped', amber: 'Watch', green: 'Running' };

// Notes are background reading: small grey text, so the issue itself stands out.
const quiet = (html) => `<p data-font-size="small"><span style="color: rgb(98,111,134);">${html}</span></p>`;

function pastFix({ count, days, last }) {
  return quiet(`Happened before: ${count} time${count === 1 ? '' : 's'} in ${days} days. Last fix: ${esc(last.fix ?? last.key)}`);
}

// Column widths in pixels, 760 in total. The note column is there only when an issue has a note.
const WIDTHS = { withNotes: [108, 112, 72, 212, 256], noNotes: [108, 112, 72, 468] };

/**
 * The issue's newest photo, shown from Jira rather than copied (#265): the reader's browser loads it with
 * their own Jira sign-in, so someone who can't see the issue in Jira can't see its photo here either.
 */
function photo(i) {
  const first = i.photos?.[0];
  const site = String(i.url ?? '').match(/^(https:\/\/[^/]+)\/browse\//)?.[1];
  if (!first?.id || !site) return '';
  const src = `${site}/rest/api/3/attachment/thumbnail/${encodeURIComponent(first.id)}`;
  const more = i.photos.length > 1 ? ` 1 of ${i.photos.length} photos, the rest are on the issue.` : '';
  return `<p><ac:image ac:width="200" ac:alt="${esc(`Photo: ${first.name ?? i.key}`)}"><ri:url ri:value="${esc(src)}" /></ac:image></p>${quiet(`${first.demo ? 'Demo photo, AI-generated.' : 'Photo from the issue.'}${more}`)}`;
}

function table(issues) {
  if (!issues.length) return '<p><em>None.</em></p>';
  const notes = issues.some((i) => i.lastComment);
  const cols = (notes ? WIDTHS.withNotes : WIDTHS.noNotes).map((w) => `<col style="width: ${w}.0px;" />`).join('');
  const rows = issues
    .map(
      (i) =>
        `<tr><td><p><a href="${esc(i.url)}">${esc(i.key)}</a></p></td><td><p>${esc(CATEGORY_LABEL[i.category])}</p></td><td><p>${esc(
          i.line,
        )}</p></td><td><p>${esc(i.summary)}</p>${photo(i)}${i.afterShift ? quiet('Raised after the shift ended.') : ''}${i.seenBefore ? pastFix(i.seenBefore) : ''}</td>${
          notes ? `<td>${i.lastComment ? quiet(esc(i.lastComment)) : '<p />'}</td>` : ''
        }</tr>`,
    )
    .join('');
  return `<table data-table-width="760"><colgroup>${cols}</colgroup><tbody><tr><th>Issue</th><th>Type</th><th>Line</th><th>Summary</th>${
    notes ? '<th>Latest comment</th>' : ''
  }</tr>${rows}</tbody></table>`;
}

/**
 * Which shift a page is for, in small text at its end: "Shift 2026-12-07-C, 2026-12-07 15:00 to
 * 2026-12-07 23:00 UTC". The same date and letter can be another shift after a settings change, so
 * the app checks this line before it writes over a page (#253).
 */
function shiftLine(shift) {
  if (!shift?.start || !shift.end) return null;
  const utc = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
  return `Shift ${shift.key}, ${utc(shift.start)} to ${utc(shift.end)} UTC`;
}
const ANY_SHIFT_LINE = /Shift \d{4}-\d{2}-\d{2}-[A-Z], [\d :-]+ to [\d :-]+ UTC/;

/** Confluence storage-format body for a handover page. */
export function renderHandoverPage(brief) {
  const lines = brief.lines
    .map(
      (l) =>
        `<li><ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${
          STATUS_COLOUR[l.status]
        }</ac:parameter><ac:parameter ac:name="title">${esc(STATUS_WORD[l.status] ?? l.status)}</ac:parameter></ac:structured-macro> <strong>${esc(
          l.line,
        )}</strong>: ${esc(l.headline)}</li>`,
    )
    .join('');
  return [
    `<p>Built by Vicis Works on ${esc(formatLocal(brief.generatedAt))} (plant time).</p>`,
    ...(brief.limitNote ? [`<p>${esc(brief.limitNote)}</p>`] : []),
    `<h2>Lines</h2><ul>${lines}</ul>`,
    `<h2>Must know</h2>${table(brief.mustKnow)}`,
    ...(brief.notes?.length
      ? [`<h2>From the outgoing supervisor</h2><ul>${brief.notes
          .map((n) => `<li>${esc(n.text).replace(/\n/g, '<br />')} <em>(${esc(n.by)}${n.issueKey ? `, about ${esc(n.issueKey)}` : ''})</em></li>`)
          .join('')}</ul>`]
      : []),
    ...(brief.gaps?.length
      ? [`<h2>No update during the shift</h2><ul>${brief.gaps.map((g) => `<li>${esc(g.key)} ${esc(g.summary)}</li>`).join('')}</ul>`]
      : []),
    `<h2>Carried over</h2>${table(brief.carryOvers)}`,
    `<h2>Fixed this shift</h2>${table(brief.resolvedThisShift)}`,
    ...(shiftLine(brief.shift) ? [quiet(shiftLine(brief.shift))] : []),
  ].join('\n');
}

/** Confluence label for a machine or line, matching the Jira label convention. */
export const machineLabel = (machine) => `machine-${String(machine).toLowerCase().replace(/\s+/g, '-').replace(/^machine-/, '')}`;
export const lineLabel = (line) => String(line).toLowerCase().trim().replace(/\s+/g, '-');

// CQL string literal: escape backslashes and quotes.
const cqlString = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** CQL for plant-memory pages about machines and/or a line (pages carry matching labels). */
export function plantMemoryCql({ spaceKey, machine, machines = [], line }) {
  const labels = [...new Set([...machines, machine].filter(Boolean).map(machineLabel))];
  if (line) labels.push(lineLabel(line));
  if (!labels.length) return null;
  return `space = ${cqlString(spaceKey)} AND type = page AND label in (${labels.map(cqlString).join(', ')}) ORDER BY lastmodified DESC`;
}

const json = { Accept: 'application/json' };

async function findSpace() {
  const res = await api
    .asApp()
    .requestConfluence(route`/wiki/api/v2/spaces?keys=${CONFIG.confluenceSpaceKey}`, { headers: json });
  if (!res.ok) {
    console.warn(`Confluence space lookup failed (${res.status}): ${await res.text()}`);
    return null;
  }
  const space = (await res.json()).results?.[0];
  if (!space) console.warn(`Confluence space ${CONFIG.confluenceSpaceKey} not found`);
  return space ?? null;
}

async function findPageByTitle(spaceId, title) {
  const res = await api
    .asApp()
    .requestConfluence(route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&status=current&body-format=storage`, { headers: json });
  // Not "there is none": without an answer, nothing is written.
  if (!res.ok) throw new Error(`Looking for the page failed (${res.status}): ${await res.text()}`);
  return (await res.json()).results?.[0] ?? null;
}

/**
 * Whether a page is this shift's. A page from before the shift line existed counts when it was made
 * after this shift ended: the app makes the page right after a shift, so one from another year is older.
 */
function isPageOf(page, shift) {
  const text = page.body?.storage?.value ?? '';
  if (ANY_SHIFT_LINE.test(text)) return text.includes(shiftLine(shift));
  return new Date(page.createdAt ?? NaN).getTime() >= new Date(shift.end).getTime();
}

/** { page, title }: this shift's page, or a title no other shift's page has. */
async function pageFor(spaceId, shift) {
  const year = (t) => t.replace(/(\d{1,2} [A-Z][a-z]{2}),/, `$1 ${shift.key.slice(0, 4)},`);
  const utc = ` (${new Date(shift.start).toISOString().slice(11, 16)} UTC)`;
  const title = year(`Handover: ${shift.label}`);
  // Older titles of the same page: 24-hour times before AM/PM, and no year before #253
  // ("Handover: Night shift · Mon 7 Dec, 23:00–07:00"). Kept as they are, so a shift never gets a second page.
  const h24 = `Handover: ${shiftLabel(shift, undefined, { h24: true })}`;
  const older = [...new Set([`Handover: ${shift.label}`, year(h24), `${year(h24)}${utc}`, h24])].filter((t) => t !== title);
  for (const t of [title, `${title}${utc}`]) {
    const page = await findPageByTitle(spaceId, t);
    if (page && isPageOf(page, shift)) return { page, title: t };
    if (page) continue;
    for (const o of older) {
      const old = await findPageByTitle(spaceId, o);
      if (old && isPageOf(old, shift)) return { page: old, title: o };
    }
    return { page: null, title: t };
  }
  throw new Error(`Other pages already use the title "${title}"`);
}

const pageUrl = (page, base) => {
  const webui = page?._links?.webui;
  const root = page?._links?.base ?? base;
  return webui && root ? `${root}${webui}` : null;
};

/**
 * Publish the brief as a Confluence page, updating it if this shift already has one
 * (so "Check Jira again" never hits Confluence's duplicate-title rule), never another shift's.
 * Returns { saved, url }. Never throws: Confluence is a nice-to-have.
 */
export async function publishHandoverPage(brief) {
  const notSaved = { saved: false, url: null };
  if (!CONFIG.publishToConfluence) return notSaved;
  try {
    const space = await findSpace();
    if (!space) return notSaved;
    // Every stored handover has its times; one without gets them from its key.
    const shift = brief.shift.start && brief.shift.end ? brief.shift : { ...getShiftByKey(brief.shift.key), ...brief.shift };
    const body = { representation: 'storage', value: renderHandoverPage(brief) };
    const { page: existing, title } = await pageFor(space.id, shift);

    const res = existing
      ? await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${existing.id}`, {
          method: 'PUT',
          headers: { ...json, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: existing.id,
            status: 'current',
            title,
            body,
            version: { number: (existing.version?.number ?? 1) + 1, message: 'Rebuilt by Vicis Works' },
          }),
        })
      : await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
          method: 'POST',
          headers: { ...json, 'Content-Type': 'application/json' },
          body: JSON.stringify({ spaceId: space.id, status: 'current', title, body }),
        });
    if (!res.ok) {
      console.warn(`Confluence page not ${existing ? 'updated' : 'created'} (${res.status}): ${await res.text()}`);
      return { saved: false, url: pageUrl(existing, null) };
    }
    return { saved: true, url: pageUrl(await res.json(), null) };
  } catch (err) {
    console.warn('Confluence publish failed', err);
    return notSaved;
  }
}

/** Plant-memory pages (fixes, SOPs) for a machine or line. Never throws; [] when off or not found. */
export async function findPlantMemory({ machines = [], line } = {}) {
  if (!CONFIG.publishToConfluence) return [];
  const cql = plantMemoryCql({ spaceKey: CONFIG.confluenceSpaceKey, machines, line });
  if (!cql) return [];
  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=5`, { headers: json });
    if (!res.ok) {
      console.warn(`Confluence search failed (${res.status}): ${await res.text()}`);
      return [];
    }
    const data = await res.json();
    const base = data._links?.base ?? '';
    return (data.results ?? []).map((r) => ({
      title: r.content?.title ?? r.title,
      url: r.url ? `${base}${r.url}` : pageUrl(r.content, base),
    }));
  } catch (err) {
    console.warn('Confluence search failed', err);
    return [];
  }
}
