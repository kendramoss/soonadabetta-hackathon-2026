import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  FilePicker,
  Heading,
  Icon,
  Image,
  Label,
  Inline,
  Link,
  LinkButton,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  Popup,
  Pressable,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  Tooltip,
  User,
  xcss,
} from '@forge/react';
import { invoke, requestJira, rovo, view } from '@forge/bridge';
import { PRIORITIES, TEMPLATES } from '../lib/templates.js';
import { groupReports } from '../lib/similar.js';
import { createKept } from '../lib/kept.js';
import { photoNames } from '../lib/reportPhotos.js';
import { LOGO, MARK_FIXED, MARK_NEW, MARK_SPEAK } from './marks.js';
import { boardFor, cardHeight, columnsOf } from '../lib/layout.js';
import { pageOf, soFarItems } from '../lib/soFar.js';
import { machineNames, SORTS, columnItems, filterItems, sortItems } from '../lib/openItems.js';
import { beginCall, busyWith, endCall, handoverIsOld, stepIn } from '../lib/boardState.js';
import { backSaid, boardIsBehind, turnSaid, userMessage } from '../lib/messages.js';
import { keepPlace, newlyRead, nextUnread, openingKey } from '../lib/mustKnowCards.js';
import { IssueLink, LayoutProvider, PHONE, SCREEN, ToolButton, cached, card, formatTime, useLayout } from './shared.jsx';
import { MicButton, VoicePopup } from './voice.jsx';
import { MAX_PHOTO_BYTES, PhotoSection, Photos, Slideshow, useEased, HIDDEN_CELL, cellShare, round } from './photos.jsx';

// What someone typed outlives the form it was typed in: see lib/kept.js.
const kept = createKept();
/** useState for a form in the side part, which is built again when the layout changes between one and two panels. */
function useKept(key, initial) {
  const [, redraw] = useState(0);
  useEffect(() => kept.subscribe(key, () => redraw((n) => n + 1)), [key]);
  return [kept.get(key, initial), (next) => kept.set(key, next)];
}

const CATEGORY_LABEL = {
  safety: 'Safety',
  'line-down': 'Line down',
  'quality-hold': 'Quality hold',
  breakdown: 'Breakdown',
  task: 'Task',
};

// The only categories that get a coloured tag on the board.
const URGENT = new Set(['safety', 'line-down']);

// Two panels side by side (#169), centred in Jira's content area, which narrows when the sidebar
// or Rovo panel opens. The basic layout has no page margin of its own, so the page brings its own
// top and bottom space.
// Space between a tab's name and what it shows.
const tabBody = xcss({ paddingBlockStart: 'space.200', width: '100%' });

const page = xcss({ width: '100%', maxWidth: '1240px', paddingBlock: 'space.400', paddingInline: 'space.200' });

// A running line needs no colour; only stopped and watch lines should catch the eye.
const LINE_APPEARANCE = { red: 'removed', amber: 'moved', green: 'default' };
const LINE_WORD = { red: 'Stopped', amber: 'Watch', green: 'Running' };
const LINE_MEANING = {
  red: 'Stopped: a line-down issue is open on this line.',
  amber: 'Watch: running, but something open here needs attention.',
  green: 'Running: nothing open that affects this line.',
  safety: 'Safety: a safety issue is open on this line. Deal with it first.',
};

// Must match the rovo:agent module in manifest.yml.
const VICIS = { type: 'forge', agentKey: 'vicis-agent', agentName: 'Vicis' };

// ── Two panels (#169): what you read on the left, what you do on the right ──
// The right panel can't stay in view while this side scrolls (#208, tried live 16 Dec): Jira ignores
// position: sticky, and a fixed-height scroll box here cut the cards off at its bottom edge.
const readPane = xcss({ flexGrow: 1, minWidth: '0' });
const partBase = { padding: 'space.200', borderRadius: '8px', backgroundColor: 'color.background.accent.blue.subtlest' };
// Same width on every tab: without this, a wide left panel squeezes it (#112).
const partPane = (w) => cached(`part${w}`, () => (w ? { ...partBase, width: `${w}px`, minWidth: `${w}px` } : { ...partBase, width: '100%' }));
// The right panel when something sits above their part (#249): the same width, without the blue box.
const sidePane = (w) => cached(`side${w}`, () => ({ width: `${w}px`, minWidth: `${w}px` }));

const PanelLabel = ({ children }) => (
  <Text size="small" color="color.text.subtle">
    <Strong>{children}</Strong>
  </Text>
);

/**
 * One tab's body: reading on the left (photos, then `read`, then `more`), the person's own part on
 * the right. Where two panels don't fit it is one column, and their part has one place on every tab:
 * right under the photos, or at the top where there are none. Without `act` the left side has the full
 * width. `above` sits over their part in the right panel (#249); it is only given where two panels fit.
 *
 * The left side keeps its place in both, so an open photo, a search or half-filled settings stay as
 * they are while the window is resized. Only the part moves; its forms use useKept.
 */
function TwoPanel({ photos = null, read = null, more = null, above = null, actLabel, act }) {
  const { twoPanels, part: width } = useLayout();
  const part = act ? (
    <Box xcss={partPane(width)}>
      <Stack space="space.200">
        {actLabel ? <PanelLabel>{actLabel}</PanelLabel> : null}
        {act}
      </Stack>
    </Box>
  ) : null;
  return (
    <Inline space="space.300" alignBlock="start">
      <Box xcss={readPane}>
        <Stack space="space.300">
          {photos}
          {twoPanels ? null : part}
          {read}
          {more}
        </Stack>
      </Box>
      {twoPanels && above ? (
        <Box xcss={sidePane(width)}>
          <Stack space="space.300">
            {above}
            {part}
          </Stack>
        </Box>
      ) : twoPanels ? (
        part
      ) : null}
    </Inline>
  );
}

/** On a phone, the keyboard's own microphone already turns speech into text in any box (#232). */
const SpeakHint = () =>
  PHONE ? (
    <Text size="small" color="color.text.subtle">
      To speak instead of type, tap the microphone on your phone's keyboard.
    </Text>
  ) : null;

/** A picked file (FilePicker gives base64) as a Blob for upload. */
function fileToBlob(file) {
  const raw = String(file.data ?? '');
  const b64 = raw.startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: file.type || 'image/jpeg' });
}

/** Add photos to a Jira issue as the person. Returns how many were saved and which failed. */
async function uploadPhotos(issueKey, files) {
  let saved = 0;
  const failed = [];
  const names = photoNames(files.map((f) => f.name), Date.now().toString(36).slice(-5));
  for (const [i, f] of files.entries()) {
    try {
      const form = new FormData();
      form.append('file', fileToBlob(f), names[i]);
      const res = await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`, {
        method: 'POST',
        headers: { 'X-Atlassian-Token': 'no-check' },
        body: form,
      });
      if (!res.ok) throw new Error(`Jira answered ${res.status}`);
      saved += 1;
    } catch (err) {
      console.warn('Vicis Works: photo not added', f.name, err?.message ?? err);
      failed.push(f.name || 'photo');
    }
  }
  return { saved, failed };
}

/** Pick photos: pictures only, up to 10 MB each. */
const previewsOf = (files) =>
  files.map((f, i) => {
    const raw = String(f.data ?? '');
    return { key: `${i}-${f.name}`, name: f.name || 'photo', src: raw.startsWith('data:') ? raw : `data:${f.type || 'image/jpeg'};base64,${raw}` };
  });

/** `initial`: files already picked, so going Back and Next in a form doesn't lose sight of them. */
function PhotoPicker({ onChange, initial = [], description = 'Pictures up to 10 MB each. Saved on the Jira issue.' }) {
  const [skipped, setSkipped] = useState(0);
  const [ready, setReady] = useState(() => initial.map((f) => f.name || 'photo'));
  const [previews, setPreviews] = useState(() => previewsOf(initial));
  return (
    <Stack space="space.050">
      <FilePicker
        label="Photos (optional)"
        description={description}
        onChange={(files) => {
          const all = files ?? [];
          const ok = all.filter((f) => /^image\//i.test(f.type ?? '') && (f.size ?? 0) <= MAX_PHOTO_BYTES);
          setSkipped(all.length - ok.length);
          setReady(ok.map((f) => f.name || 'photo'));
          setPreviews(previewsOf(ok));
          onChange(ok);
        }}
      />
      {previews.length ? (
        <Slideshow items={previews.map((p) => <Image key={p.key} src={p.src} alt={`Preview: ${p.name}`} width="100%" />)} />
      ) : null}
      {ready.length ? <Text size="small">{`Ready to add: ${ready.join(', ')}`}</Text> : null}
      {skipped ? (
        <Text size="small" color="color.text.subtle">
          {`${plural(skipped, 'file')} left out: only pictures up to 10 MB.`}
        </Text>
      ) : null}
    </Stack>
  );
}


// Times are shown in the plant's time zone (Plant settings), not the viewer's.
// For a short line on a narrow screen: "11:00 PM–7:00 AM" and "Conveyor-2" stay in one piece at its end.
const whole = (text) =>
  String(text ?? '')
    .replace(/(\d) ([AP]M)\b/g, '$1\u00a0$2')
    .replace(/([\dM])–(?=\d)/g, '$1\u2060–\u2060')
    .replace(/(\w)-(?=\d)/g, '$1\u2011');
// A machine label as the plant writes it: moulder-07 → Moulder-07.
const cap = (m) => (m ? m.charAt(0).toUpperCase() + m.slice(1) : m);
/** A Jira comment as Vicis shows it: "Raj (outgoing supervisor): text" → the text, then who. */
function NoteLine({ label, comment }) {
  const m = /^([^:\n]{1,60}):\s+([\s\S]+)$/.exec(String(comment ?? ''));
  return (
    <Text size="small">
      <Strong>{label}</Strong> {m ? m[2] : comment}
      {m ? <Text size="small" color="color.text.subtle">{` — ${m[1]}`}</Text> : null}
    </Text>
  );
}

const AI_CALLS = new Set(['draftHandover', 'tidyNote', 'translateNotes']);
/** While Ask Vicis writes: a line under the button, since it takes a while. */
function AiWait({ busy, what = 'writing', aiOn = false }) {
  // The fixed rules answer at once: no 15-second wait to explain when the built-in AI is off (#170).
  if (!aiOn || !AI_CALLS.has(busy)) return null;
  return (
    <Inline space="space.075" alignBlock="center">
      <Spinner size="small" />
      <Text size="small" color="color.text.subtle">{`Ask Vicis is ${what}. This takes about 15 seconds.`}</Text>
    </Inline>
  );
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Plain words for the supervisor; the raw error goes to the browser console. */
function friendly(action, err) {
  console.error(`Vicis Works: ${action} failed`, err);
  const msg = String(err?.message ?? err ?? '');
  const own = userMessage(msg);
  if (own) return own;
  if (/Unknown shift/i.test(msg)) return "That shift's handover is no longer available. Reload the board and try again.";
  if (/\b(401|403)\b|permission|scope/i.test(msg)) return "Vicis Works doesn't have permission to read this Jira project.";
  if (/\b(5\d\d)\b|timed? ?out|network|fetch/i.test(msg)) return 'Jira is not responding right now. Try again in a moment.';
  return "Something went wrong talking to Jira. Try again. If it keeps happening, tell your Jira admin.";
}


function ageText(issue) {
  if (issue.afterShift) return 'raised after the shift'; // safety only (#258)
  if (issue.isNew ?? issue.shiftsOpen <= 1) return 'new this shift';
  return `open ${plural(issue.shiftsOpen, 'shift')}`;
}

/**
 * An issue key that opens the issue through Jira's own navigation, not a full page load. Some
 * sites answer /browse/KEY and /jira/browse/KEY with redirects to each other while Atlassian moves
 * Jira under /jira/, and a plain link can bounce between the two (#102). If navigation fails, the
 * plain address opens in a new tab.
 */
function IssueRow({ issue, rank, showNext = false, showAge = true, quietText = 'No update last shift' }) {
  // One coloured tag per row at most (safety and line-down only); everything else is plain grey text.
  const urgent = URGENT.has(issue.category);
  const meta = [
    !urgent && (CATEGORY_LABEL[issue.category] ?? 'Task'),
    issue.line,
    cap(issue.machine),
    showAge && (issue.afterShift || issue.shiftsOpen != null) ? ageText(issue) : null,
    issue.assignee && `owner ${issue.assignee}`,
    issue.quiet && quietText.toLowerCase(),
    issue.done && 'fixed since handover',
  ];
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {rank ? <Strong>{rank}.</Strong> : null}
        {urgent ? <Lozenge appearance="removed">{CATEGORY_LABEL[issue.category]}</Lozenge> : null}
        <IssueLink issueKey={issue.key} url={issue.url} />
        <Text>{issue.summary}</Text>
      </Inline>
      <Text size="small" color="color.text.subtle">
        {meta.filter(Boolean).join(' · ')}
      </Text>
      {showNext && issue.next ? (
        <Text>
          <Strong>{issue.nextOld ? 'What to do (when raised):' : 'What to do:'}</Strong> {issue.next}
        </Text>
      ) : null}
      {issue.lastComment ? <NoteLine label="Latest comment:" comment={issue.lastComment} /> : null}
      {issue.seenBefore ? <SeenBefore memory={issue.seenBefore} machine={issue.machine} /> : null}
    </Stack>
  );
}

const memoryBox = xcss({
  padding: 'space.100',
  borderRadius: '4px',
  backgroundColor: 'color.background.accent.blue.subtlest',
});

/** Plant memory: this machine has failed before, and this is how it was fixed. */
function SeenBefore({ memory, machine }) {
  const { last, count, days } = memory;
  return (
    <Box xcss={memoryBox}>
      <Stack space="space.050">
        <Text size="small">
          <Strong>Happened before:</Strong> {cap(machine)} had this {count === 1 ? 'once' : `${count} times`} in the last {days} days. Last
          time:{' '}
          <IssueLink inText issueKey={last.key} url={last.url} />{' '}
          {last.summary}.
        </Text>
        {last.fix ? (
          <Text size="small">
            <Strong>How it was fixed:</Strong> {last.fix}
          </Text>
        ) : null}
      </Stack>
    </Box>
  );
}

/** One tag per line: a safety issue outranks the running status. Hover says what it means. */
function LineTag({ line }) {
  return (
    <Tooltip content={LINE_MEANING[line.safety ? 'safety' : line.status]}>
      <Lozenge appearance={line.safety ? 'removed' : LINE_APPEARANCE[line.status]}>
        {line.safety ? 'Safety' : LINE_WORD[line.status]}
      </Lozenge>
    </Tooltip>
  );
}

/** `aside` sits at the right end of the title's row. */
function Section({ title, count, countNoun = ['item', 'items'], aside = null, children }) {
  return (
    <Box xcss={card}>
      <Stack space="space.200">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Inline space="space.100" alignBlock="center">
            <Heading size="medium">{title}</Heading>
            {/* A word with the number, so it isn't read out as a bare figure (#117). */}
            {count != null && count !== '' ? <Lozenge>{`${count} ${Number(count) === 1 ? countNoun[0] : countNoun[1]}`}</Lozenge> : null}
          </Inline>
          {aside}
        </Inline>
        {children}
      </Stack>
    </Box>
  );
}

/** A note's text: a drafted handover keeps its lines (#106). */
function NoteText({ note }) {
  if (!note.drafted) return <Text>{note.text}</Text>;
  return (
    <Stack space="space.025">
      {note.text.split('\n').map((line, i) => (
        // A group's name, such as "Safety:", stands out from the lines under it.
        <Text key={i}>{/^[^-].{0,40}:$/.test(line) ? <Strong>{line}</Strong> : line}</Text>
      ))}
    </Stack>
  );
}

const noteBy = (n) => (n.drafted ? `Drafted by Ask Vicis, checked by ${n.by}` : n.by);

/** What the outgoing supervisor wrote for this shift's handover (board or Vicis). */
function HandoverNotes({ notes, timeZone, translation }) {
  if (!notes?.length) return null;
  const shown = translation?.byAt ?? {};
  return (
    <Section title="Comments" count={notes.length} countNoun={['comment', 'comments']}>
      {notes.map((n) => (
        <Stack key={n.at} space="space.025">
          <NoteText note={n} />
          {shown[n.at] ? (
            <Box xcss={translatedBox}>
              <Stack space="space.025">
                <NoteText note={{ ...n, text: shown[n.at] }} />
                <Text size="small" color="color.text.subtle">{`Translated by Ask Vicis into ${translation.language}`}</Text>
              </Stack>
            </Box>
          ) : null}
          <Text size="small" color="color.text.subtle">
            {[noteBy(n), formatTime(n.at, timeZone), n.issueKey && `about ${n.issueKey}`].filter(Boolean).join(' · ')}
          </Text>
        </Stack>
      ))}
    </Section>
  );
}

/** Read the outgoing supervisor's notes in another language (right panel). */
function ReadInLanguage({ notes, languages = [], myLanguage, translation, onTranslate, busy }) {
  const [language, setLanguage] = useKept('read:language', myLanguage ?? null);
  const options = languages.map((l) => ({ label: l, value: l }));
  if (!notes?.length || !options.length) return null;
  const shown = translation?.byAt ?? {};
  return (
    <Section title="Translate">
      {/* A label, not only a placeholder, so a screen reader names the box after a pick (#151). */}
      <Label labelFor="vicis-language">Language</Label>
      <Select
        inputId="vicis-language"
        placeholder="Pick a language"
        isClearable
        options={options}
        defaultValue={options.find((o) => o.value === language)}
        onChange={(o) => setLanguage(o?.value ?? null)}
      />
      <Inline>
        <LoadingButton
          onClick={() => onTranslate(language)}
          isLoading={busy === 'translateNotes'}
          isDisabled={!!busy || (!language && !translation && !myLanguage)}
        >
          {language ? 'Translate' : 'Show English only'}
        </LoadingButton>
      </Inline>
      {busy === 'translateNotes' ? <AiWait busy={busy} what="translating" aiOn /> : null}
      {translation?.capped ? (
        <Text size="small" color="color.text.subtle">
          {translation.capped}
        </Text>
      ) : translation && Object.values(shown).some((t) => !t) ? (
        <Text size="small" color="color.text.subtle">
          Some comments stay in English: their translation changed an issue key or a number.
        </Text>
      ) : (
        <Text size="small" color="color.text.subtle">
          The English in Jira stays the record.
        </Text>
      )}
    </Section>
  );
}

const draftBox = xcss({
  padding: 'space.150',
  borderRadius: '8px',
  borderWidth: 'border.width.outline',
  borderStyle: 'solid',
  borderColor: 'color.border.brand',
  backgroundColor: 'color.background.accent.blue.subtlest',
});
const translatedBox = xcss({
  padding: 'space.100',
  borderRadius: '4px',
  backgroundColor: 'color.background.accent.blue.subtlest',
});
const noteCard = xcss({
  padding: 'space.150',
  borderRadius: '8px',
  backgroundColor: 'elevation.surface.sunken',
});

/**
 * Draft handover (#106): Ask Vicis drafts the note from this shift's Jira work; the person edits
 * it and posts it. Nothing is saved until they press Post.
 */
function DraftHandover({ draft, onDraft, onPost, onDiscard, busy, aiOn }) {
  // Per draft, so a new one starts from its own text.
  const [text, setText] = useKept(`draft:${draft?.at ?? ''}`, draft?.text ?? '');
  if (!draft) {
    return (
      <Stack space="space.100">
        <LoadingButton appearance="primary" shouldFitContainer onClick={onDraft} isLoading={busy === 'draftHandover'} isDisabled={!!busy}>
          Draft handover
        </LoadingButton>
        {busy === 'draftHandover' ? <AiWait busy={busy} aiOn={aiOn} /> : null}
      </Stack>
    );
  }
  return (
    <Box xcss={draftBox}>
      <Stack space="space.100">
        {/* The tag on its own row: beside the label it was cut off in the side panel. */}
        <Inline>
          <Lozenge appearance="inprogress">Not posted yet</Lozenge>
        </Inline>
        <Label labelFor="vicis-draft">Draft handover. Change anything, then post it.</Label>
        {draft.replaces ? (
          <Text size="small" color="color.text.subtle">
            {`Your ${plural(draft.replaces, 'earlier comment')} for this shift ${draft.replaces === 1 ? 'is' : 'are'} in the draft. Posting it replaces your earlier draft and any comment it still contains word for word, so the next shift reads each thing once.`}
          </Text>
        ) : null}
        <Text size="small" color="color.text.subtle">
          {draft.capped ?? (draft.by === 'ai' ? "Written by AI from this shift's Jira work. Check every line." : 'Written by the fixed rules.')}
        </Text>
        <TextArea
          key={`draft-${draft.at}`}
          id="vicis-draft"
          maxLength={2000}
          minimumRows={8}
          maxHeight={GROWS}
          defaultValue={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Inline space="space.100" alignBlock="center">
          <LoadingButton
            appearance="primary"
            onClick={() => onPost(text)}
            isLoading={busy === 'leaveNote'}
            isDisabled={!!busy || !text.trim()}
          >
            Post handover
          </LoadingButton>
          <Button appearance="subtle" onClick={onDiscard} isDisabled={!!busy}>
            Discard draft
          </Button>
        </Inline>
      </Stack>
    </Box>
  );
}

/** What the outgoing supervisor has already left for the next shift; nothing when there is none. */
function LeftForNext({ notes, timeZone, me, signed, savedCopy, onRemove, busy }) {
  const list = notes ?? [];
  const [asking, setAsking] = useState(null); // the comment being removed, by its time
  if (!list.length) return null;
  const remove = async (n) => {
    await onRemove(n);
    setAsking(null);
  };
  // Who left them: "Comments left by Siti (you), Raj".
  const authors = [];
  for (const n of list) if (!authors.some((a) => a.id === n.accountId)) authors.push({ id: n.accountId, name: n.by });
  const by = authors.map((a) => (me && a.id === me ? `${a.name} (you)` : a.name)).filter(Boolean);
  return (
    <Section title={by.length ? `Comments left by ${by.join(', ')}` : 'Comments left'} count={list.length} countNoun={['comment', 'comments']}>
      {signed ? (
        <Text size="small" color="color.text.subtle">
          The next supervisor has signed, so these comments can't be removed. Add a new one to correct it.
        </Text>
      ) : null}
      {list.map((n) => (
        <Box key={`${n.at}-${n.accountId}`} xcss={noteCard}>
          <Stack space="space.100">
            <NoteText note={n} />
            <Inline space="space.100" alignBlock="center" spread="space-between">
              <Text size="small" color="color.text.subtle">
                {[noteBy(n), formatTime(n.at, timeZone), n.issueKey && !n.text.includes(n.issueKey) && `about ${n.issueKey}`].filter(Boolean).join(' · ')}
              </Text>
              {me && n.accountId === me && !signed && asking !== n.at ? (
                <Button appearance="subtle" spacing="compact" onClick={() => setAsking(n.at)} isDisabled={!!busy}>
                  Remove
                </Button>
              ) : null}
            </Inline>
            {me && n.accountId === me && !signed && asking === n.at ? (
              <SectionMessage appearance="information" title="Remove this comment?">
                <Stack space="space.100">
                  <Text>
                    {[
                      "The next shift won't see it on the board.",
                      n.issueKey && `The comment on ${n.issueKey} stays in Jira.`,
                      savedCopy && 'If it is in the saved Confluence copy, it stays there.',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  </Text>
                  <Inline space="space.100">
                    <LoadingButton appearance="primary" onClick={() => remove(n)} isLoading={busy === 'removeNote'} isDisabled={!!busy}>
                      Remove
                    </LoadingButton>
                    <Button onClick={() => setAsking(null)} isDisabled={!!busy}>
                      Keep
                    </Button>
                  </Inline>
                </Stack>
              </SectionMessage>
            ) : null}
          </Stack>
        </Box>
      ))}
    </Section>
  );
}

/** Write the handover: Draft handover first, then a note of your own, whose form opens on request. */
function WriteHandover({ onSave, onTidy, busy, issues = [], draft, aiOn }) {
  // Uncontrolled fields: UI Kit's controlled inputs drop keystrokes during the round trip.
  // After a save, a new key remounts them empty.
  const [text, setText] = useKept('note:text', '');
  const [issueKey, setIssueKey] = useKept('note:issueKey', '');
  const [formKey, setFormKey] = useKept('note:formKey', 0);
  const [tidy, setTidy] = useKept('note:tidy', null);
  const [photos, setPhotos] = useKept('note:photos', []);
  const [writing, setWriting] = useKept('note:writing', false);
  const close = () => {
    setText('');
    setIssueKey('');
    setTidy(null);
    setPhotos([]);
    setFormKey((k) => k + 1);
    setWriting(false);
  };
  const save = async () => {
    const key = issueKey.trim() || undefined;
    const ok = await onSave({ text, issueKey: key, photos: key ? photos : [] });
    if (ok) close();
  };
  // Tidy my comment (#130): it comes back in the Vicis format; the box restarts from it.
  const tidyUp = async () => {
    const result = await onTidy({ text, issueKey: issueKey.trim() || undefined });
    if (result) {
      setTidy(result);
      setText(result.text);
    }
  };
  const issueOptions = issues.map((i) => ({ label: `${i.key} ${i.summary}`.slice(0, 80), value: i.key }));
  if (!writing) {
    return (
      <Stack space="space.200">
        {draft}
        <Button shouldFitContainer onClick={() => setWriting(true)} isDisabled={!!busy}>
          Write a comment
        </Button>
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      {draft}
      <Stack space="space.100">
        <Label labelFor="vicis-note">Comment for the next shift</Label>
        <TextArea
          key={`note-${formKey}-${tidy?.at ?? 0}`}
          id="vicis-note"
          maxLength={500}
          minimumRows={4}
          maxHeight={GROWS}
          defaultValue={text}
          placeholder="e.g. Stores promised the ABS top-up by 4:00 PM. Check dryer 2 before then."
          onChange={(e) => setText(e.target.value)}
        />
        <SpeakHint />
        <Label labelFor="vicis-note-issue">About an open item (optional, also posted on the issue)</Label>
        <Select
          key={`issue-${formKey}`}
          inputId="vicis-note-issue"
          isClearable
          placeholder="Pick an open item"
          options={issueOptions}
          defaultValue={issueOptions.find((o) => o.value === issueKey)}
          onChange={(o) => setIssueKey(o?.value ?? '')}
        />
        {issueKey ? (
          <PhotoPicker key={`photos-${formKey}`} initial={photos} onChange={setPhotos} description={`Pictures up to 10 MB each. Added to ${issueKey}.`} />
        ) : (
          <Text size="small" color="color.text.subtle">
            Photos go on an open item: pick one above. New problem? Use New report.
          </Text>
        )}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <LoadingButton onClick={tidyUp} isLoading={busy === 'tidyNote'} isDisabled={!!busy || !text.trim()}>
            Tidy my comment
          </LoadingButton>
          <LoadingButton
            appearance="primary"
            onClick={save}
            isLoading={busy === 'leaveNote' || busy === 'uploadPhotos'}
            isDisabled={!!busy || !text.trim()}
          >
            Leave comment
          </LoadingButton>
          <Button appearance="subtle" onClick={close} isDisabled={!!busy}>
            Cancel
          </Button>
        </Inline>
        {busy === 'tidyNote' ? <AiWait busy={busy} what="tidying your comment" aiOn={aiOn} /> : null}
        {tidy ? (
          <Text size="small" color="color.text.subtle">
            {tidy.capped ?? (tidy.by === 'ai' ? 'Tidied by Ask Vicis. Check it says what you meant.' : 'Tidied by the fixed rules.')}
          </Text>
        ) : null}
      </Stack>
    </Stack>
  );
}

// 24 px with this padding, as tall as the comment button, so rows without one keep the same gaps (#251).
const soFarTitle = xcss({ flexShrink: 1, minWidth: '0', paddingBlock: 'space.025' });
const soFarFixed = xcss({ minWidth: 'max-content' }); // never broken over two lines

/** One open item this shift, in a line; the latest note and plant memory open on request. */
function SoFarRow({ issue }) {
  const { mobile } = useLayout();
  const [open, setOpen] = useState(false);
  const urgent = URGENT.has(issue.category);
  const hasMore = !!(issue.lastComment || issue.seenBefore);
  const more = issue.lastComment ? 'comment' : 'last time'; // without a comment, only "Happened before" opens
  const state = issue.done ? 'Closed' : issue.quiet ? 'No update yet' : null;
  return (
    <Stack space="space.050">
      {/* A long title wraps beside its number; on a phone, the row wraps instead. Each Text is in its own
          box: after another item, a bare Text gets a top margin and sits lower than the row. */}
      <Inline space="space.100" alignBlock="center" shouldWrap={mobile}>
        {urgent ? (
          <Box xcss={soFarFixed}>
            <Lozenge appearance="removed">{CATEGORY_LABEL[issue.category]}</Lozenge>
          </Box>
        ) : null}
        <Box xcss={soFarFixed}>
          <IssueLink issueKey={issue.key} url={issue.url} />
        </Box>
        <Box xcss={soFarTitle}>
          <Text>{issue.summary}</Text>
        </Box>
        {state ? (
          <Box xcss={soFarFixed}>
            <Text size="small" color="color.text.subtle">
              {state}
            </Text>
          </Box>
        ) : null}
        {hasMore ? (
          <Box xcss={soFarFixed}>
            <Button appearance="subtle" spacing="compact" onClick={() => setOpen((o) => !o)}>
              {`${open ? 'Hide' : 'Show'} ${more}`}
            </Button>
          </Box>
        ) : null}
      </Inline>
      {open && issue.lastComment ? <NoteLine label="Latest comment:" comment={issue.lastComment} /> : null}
      {open && issue.seenBefore ? <SeenBefore memory={issue.seenBefore} machine={issue.machine} /> : null}
    </Stack>
  );
}

/**
 * The outgoing side: what the handover for the shift in progress will contain so far (#251). Five problems
 * at a time, so the comments under it stay in reach however many are open. A count shows only its own
 * problems; clicking it again shows every open one.
 */
function ShiftSoFar({ current, onLoad, busy }) {
  const [show, setShow] = useState(null); // 'raised', 'closed', 'quiet', or null for every open one
  const [page, setPage] = useState(0);
  if (!current) {
    return (
      <Section title="So far">
        <Inline>
          <LoadingButton onClick={onLoad} isLoading={busy === 'currentShift'} isDisabled={!!busy}>
            Show
          </LoadingButton>
        </Inline>
      </Section>
    );
  }
  const raised = current.counts?.new ?? current.newThisShift?.length ?? 0;
  const closed = current.counts?.resolved ?? current.resolvedThisShift?.length ?? 0;
  const quiet = current.counts?.quiet ?? current.gaps?.length ?? 0;
  const items = soFarItems(current, show);
  const { at, total, shown } = pageOf(items, page);
  const pick = (id) => {
    setShow(show === id ? null : id);
    setPage(0);
  };
  const counts = [
    ['raised', raised, `${raised} raised`],
    ['closed', closed, `${closed} closed`],
    ['quiet', quiet, `${quiet} with no update yet`],
  ];
  return (
    <Section
      title="So far"
      aside={total > 1 ? <Pager at={at} total={total} onStep={(d) => setPage((p) => stepIn(p, d, total))} before="Previous problems" after="More problems" /> : null}
    >
      <Inline space="space.100" shouldWrap>
        {counts.map(([id, n, label]) => (
          <Button key={id} spacing="compact" isSelected={show === id} isDisabled={!n && show !== id} onClick={() => pick(id)}>
            {label}
          </Button>
        ))}
      </Inline>
      {shown.length ? (
        shown.map((i) => <SoFarRow key={i.key} issue={i} />)
      ) : (
        <Text color="color.text.subtle">{show ? 'None now.' : 'Nothing is open.'}</Text>
      )}
      <Inline>
        <Button onClick={onLoad} isDisabled={!!busy}>
          Refresh
        </Button>
      </Inline>
    </Section>
  );
}

/** Jira admins: the plant's time zone, project and lines, and resetting the demo story. */
function zoneOptions(current) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  if (current && !zones.includes(current)) zones = [current, ...zones];
  return zones.map((z) => ({ label: z.replace(/_/g, ' '), value: z }));
}

// Short fields side by side in the wide Settings form (#210), one under another where they don't fit.
// The same boxes either way, only their widths change, so nothing typed is lost.
const HALF_FIELD = xcss({ width: '50%', minWidth: '0' });
const FULL_FIELD = xcss({ width: '100%', minWidth: '0' });
const THIRD_FIELD = xcss({ width: '33%', minWidth: '0' });
function FieldRow({ children }) {
  const { fields } = useLayout();
  return (
    <Inline space={fields === 'row' ? 'space.200' : 'space.100'} alignBlock="end" shouldWrap={fields !== 'row'}>
      {children}
    </Inline>
  );
}
function Field({ third = false, children }) {
  const { fields } = useLayout();
  return <Box xcss={fields !== 'row' ? FULL_FIELD : third ? THIRD_FIELD : HALF_FIELD}>{children}</Box>;
}

/** When Plant settings were saved, beside the button: the sign that it worked. */
const SavedAt = ({ at, timeZone }) =>
  at ? (
    <Text size="small" color="color.text.subtle">
      {`Saved ${formatTime(at, timeZone)}.`}
    </Text>
  ) : null;

/** `saver` gets this form's save, for the Save settings button in the right panel. In one column the button is under the form. */
function PlantSettings({ settings, clock, ai, onSave, saver, busy, progress, savedAt }) {
  const { twoPanels } = useLayout();
  const [timeZone, setTimeZone] = useState(settings.timeZone ?? '');
  const [projectKey, setProjectKey] = useState(settings.projectKey ?? '');
  const [spaceKey, setSpaceKey] = useState(settings.confluenceSpaceKey ?? '');
  const options = zoneOptions(settings.timeZone);
  const [lines, setLines] = useState((settings.lines ?? []).join(', '));
  const [pattern, setPattern] = useState(settings.shiftPattern ?? '3x8');
  const [firstStart, setFirstStart] = useState(settings.firstShiftStart ?? 7);
  const [ownLabels, setOwnLabels] = useState(settings.categoryLabels ?? '');
  const [aiLimit, setAiLimit] = useState(String(settings.aiDailyLimit ?? 20));
  const [mkTop, setMkTop] = useState(settings.mustKnowTop ?? 3);
  const [mkAlways, setMkAlways] = useState(new Set(settings.mustKnowAlways ?? ['safety', 'line-down']));
  const [mkAfter, setMkAfter] = useState(settings.mustKnowAfterShifts ?? 0);
  const topOptions = Array.from({ length: 10 }, (_, i) => ({ label: String(i + 1), value: i + 1 }));
  const afterOptions = [0, 2, 3, 4, 6, 9, 12].map((n) => ({ label: n ? `${n} shifts` : 'Off', value: n }));
  const toggleAlways = (cat, on) =>
    setMkAlways((prev) => {
      const next = new Set(prev);
      if (on) next.add(cat);
      else next.delete(cat);
      return next;
    });
  const patternOptions = [
    { label: 'Three 8-hour shifts', value: '3x8' },
    { label: 'Two 12-hour shifts', value: '2x12' },
  ];
  const hourOptions = Array.from({ length: 24 }, (_, h) => ({ label: `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`, value: h }));
  const save = () =>
    onSave({
      timeZone,
      projectKey,
      confluenceSpaceKey: spaceKey,
      lines,
      shiftPattern: pattern,
      firstShiftStart: firstStart,
      categoryLabels: ownLabels,
      // Left blank, the limit stays as it was: a blank must not turn the AI off.
      ...(ai?.available && aiLimit.trim() ? { aiDailyLimit: Number(aiLimit) } : {}),
      mustKnowTop: mkTop,
      mustKnowAlways: [...mkAlways],
      mustKnowAfterShifts: mkAfter,
    });
  saver.current = save;
  return (
    <Section title="Plant settings">
      <Text size="small" color="color.text.subtle">
        Only Jira admins see this. Shifts follow the plant's time zone, now {clock.zone}.
      </Text>
      <Stack space="space.100">
        <Heading size="small">Shifts</Heading>
        <FieldRow>
          <Field third>
            <Label labelFor="vicis-tz">Time zone</Label>
            <Select
              inputId="vicis-tz"
              options={options}
              defaultValue={options.find((o) => o.value === settings.timeZone)}
              onChange={(opt) => setTimeZone(opt?.value ?? '')}
            />
          </Field>
          <Field third>
            <Label labelFor="vicis-pattern">Shift pattern</Label>
            <Select
              inputId="vicis-pattern"
              options={patternOptions}
              defaultValue={patternOptions.find((o) => o.value === pattern)}
              onChange={(opt) => setPattern(opt?.value ?? '3x8')}
            />
          </Field>
          <Field third>
            <Label labelFor="vicis-first">First shift of the day starts at</Label>
            <Select
              inputId="vicis-first"
              options={hourOptions}
              defaultValue={hourOptions.find((o) => o.value === firstStart)}
              onChange={(opt) => setFirstStart(opt?.value ?? 7)}
            />
          </Field>
        </FieldRow>
        <Heading size="small">Jira and Confluence</Heading>
        <FieldRow>
          <Field>
            <Label labelFor="vicis-project">Jira project key</Label>
            <Textfield id="vicis-project" defaultValue={settings.projectKey ?? ''} onChange={(e) => setProjectKey(e.target.value)} />
          </Field>
          <Field>
            <Label labelFor="vicis-space">Confluence space key (handover pages and known fixes)</Label>
            <Textfield id="vicis-space" defaultValue={settings.confluenceSpaceKey ?? ''} onChange={(e) => setSpaceKey(e.target.value)} />
          </Field>
        </FieldRow>
        <Label labelFor="vicis-lines">Production lines (Jira components, comma-separated). Each is a column on the Open problems tab.</Label>
        <Textfield id="vicis-lines" defaultValue={(settings.lines ?? []).join(', ')} onChange={(e) => setLines(e.target.value)} />
        <Label labelFor="vicis-labels">Your own labels (optional)</Label>
        <Textfield
          id="vicis-labels"
          defaultValue={settings.categoryLabels ?? ''}
          placeholder="safety: hse, near-miss; line-down: stoppage; breakdown: mech-fault"
          onChange={(e) => setOwnLabels(e.target.value)}
        />
        <Text size="small" color="color.text.subtle">
          Jira labels or issue types your plant already uses for each type. Machine labels start with machine-.
        </Text>
        <Heading size="small">Must know</Heading>
        <Text size="small" color="color.text.subtle">
          What the next supervisor must read and sign. Fixed rules choose it, not AI.
        </Text>
        <FieldRow>
          <Field third>
            <Label labelFor="vicis-mk-top">Top items by rank</Label>
            <Select
              inputId="vicis-mk-top"
              options={topOptions}
              defaultValue={topOptions.find((o) => o.value === mkTop)}
              onChange={(o) => setMkTop(o?.value ?? 3)}
            />
          </Field>
          <Field third>
            <Label labelFor="vicis-mk-after">Plus any item open for at least</Label>
            <Select
              inputId="vicis-mk-after"
              options={afterOptions}
              defaultValue={afterOptions.find((o) => o.value === mkAfter) ?? afterOptions[0]}
              onChange={(o) => setMkAfter(o?.value ?? 0)}
            />
          </Field>
        </FieldRow>
        <Text size="small">Plus every open item that is:</Text>
        <Inline space="space.200" shouldWrap>
          <Checkbox id="vicis-mk-safety" label="Safety (always)" isChecked isDisabled />
          <Checkbox
            id="vicis-mk-line-down"
            label="Line down"
            isChecked={mkAlways.has('line-down')}
            onChange={(e) => toggleAlways('line-down', e.target.checked)}
          />
          <Checkbox
            id="vicis-mk-quality"
            label="Quality hold"
            isChecked={mkAlways.has('quality-hold')}
            onChange={(e) => toggleAlways('quality-hold', e.target.checked)}
          />
          <Checkbox
            id="vicis-mk-breakdown"
            label="Breakdown"
            isChecked={mkAlways.has('breakdown')}
            onChange={(e) => toggleAlways('breakdown', e.target.checked)}
          />
        </Inline>
        {ai?.available ? (
          <Stack space="space.100">
            <Label labelFor="vicis-ai-limit">Built-in AI uses per day (0 turns it off)</Label>
            <Box xcss={{ maxWidth: '120px' }}>
              <Textfield id="vicis-ai-limit" type="number" defaultValue={aiLimit} onChange={(e) => setAiLimit(e.target.value)} />
            </Box>
            <Text size="small" color="color.text.subtle">
              {`Used today: ${ai?.used ?? 0} of ${ai?.limit ?? settings.aiDailyLimit ?? 20}. Drafts, tidied comments and translations each use one. Past the limit the fixed rules do the work. Rovo and other agents use their own AI and don't count.`}
            </Text>
          </Stack>
        ) : null}
        {twoPanels ? null : (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <LoadingButton onClick={save} isLoading={busy === 'saveSettings'} isDisabled={!!busy}>
              Save settings
            </LoadingButton>
            {progress ? <Text>{progress}</Text> : null}
            <SavedAt at={savedAt} timeZone={settings.timeZone} />
          </Inline>
        )}
      </Stack>
    </Section>
  );
}

/** Sign-off history (#124): who signed each handover, when, and what they confirmed. Admins only. */
function SignoffHistory({ timeZone }) {
  const [state, setState] = useState(null); // null, 'loading', { signoffs, csv }, { error }
  const [showCsv, setShowCsv] = useState(false);
  const load = () => {
    setState('loading');
    invoke('signoffs')
      .then((r) => setState(r))
      .catch((err) => setState({ error: userMessage(err?.message ?? String(err)) }));
  };
  const list = state?.signoffs ?? [];
  const open = !!state && state !== 'loading';
  return (
    <Stack space="space.100">
      <LoadingButton shouldFitContainer onClick={open ? () => setState(null) : load} isLoading={state === 'loading'}>
        {open ? 'Hide sign-off history' : 'Show sign-off history'}
      </LoadingButton>
      {!open ? null : state.error ? (
        <Text color="color.text.danger">{state.error}</Text>
      ) : (
        <Stack space="space.100">
          <Text size="small" color="color.text.subtle">
            The last 30 days. Nobody can edit it.
          </Text>
          {list.length ? (
            list.slice(0, 30).map((e) => (
              <Stack key={`${e.at}-${e.accountId}`} space="space.025">
                <Text>
                  <Strong>{e.shift}</Strong>
                  {` · ${e.event === 'signed' ? 'signed by' : 'given back by'} ${e.displayName} · ${formatTime(e.at, timeZone)}`}
                </Text>
                <Text size="small" color="color.text.subtle">
                  {[
                    e.via === 'agent' ? 'From Ask Vicis (Rovo or MCP)' : 'From the Shift Board',
                    e.confirmed?.length ? `Confirmed ${e.confirmed.map((i) => i.key).join(', ')}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </Stack>
            ))
          ) : (
            <Text color="color.text.subtle">Nobody has signed a handover.</Text>
          )}
          {list.length > 30 ? <Text size="small" color="color.text.subtle">{`Showing the latest 30 of ${list.length}. The spreadsheet has them all.`}</Text> : null}
          {list.length ? (
            <Inline space="space.100">
              <Button onClick={() => setShowCsv((v) => !v)}>{showCsv ? 'Hide spreadsheet text' : 'Copy as spreadsheet (CSV)'}</Button>
              <Button appearance="subtle" onClick={load}>
                Refresh
              </Button>
            </Inline>
          ) : null}
          {showCsv ? (
            <Stack space="space.050">
              <Label labelFor="vicis-signoff-csv">Select all in the box, copy, and paste into Excel or Google Sheets.</Label>
              <TextArea id="vicis-signoff-csv" isReadOnly minimumRows={6} defaultValue={state.csv} />
            </Stack>
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}

/**
 * Every button on the Settings tab, in one box. The buttons say what they do, so there are no headings.
 * Reset asks first, as it deletes and re-makes the demo issues (#209): in place, not in a dialog, as
 * closing a dialog sent the page back to the top (#213).
 */
function SettingsActions({ brief, clock, timeZone, isAdmin, canSave, seedCount, onSave, savedAt, onRefresh, onReset, busy, progress }) {
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <Stack space="space.200">
      {canSave ? (
        <Stack space="space.050">
          <LoadingButton appearance="primary" shouldFitContainer onClick={onSave} isLoading={busy === 'saveSettings'} isDisabled={!!busy}>
            Save settings
          </LoadingButton>
          <SavedAt at={savedAt} timeZone={timeZone} />
        </Stack>
      ) : null}
      <Stack space="space.050">
        <LoadingButton shouldFitContainer onClick={onRefresh} isLoading={busy === 'regenerate'} isDisabled={!!busy}>
          Check Jira again
        </LoadingButton>
        <Text size="small" color="color.text.subtle">
          {`Last checked ${formatTime(brief.generatedAt, timeZone)}, plant time (${clock.zone}).`}
        </Text>
      </Stack>
      {brief.confluenceUrl ? (
        <LinkButton shouldFitContainer href={brief.confluenceUrl} target="_blank">
          {`See the saved ${brief.shift.name.toLowerCase()} shift handover`}
        </LinkButton>
      ) : (
        <Text size="small" color="color.text.subtle">
          No saved handover for this shift yet. If none ever appear, ask a Jira admin to install Vicis Works in Confluence.
        </Text>
      )}
      {isAdmin ? <SignoffHistory timeZone={timeZone} /> : null}
      {seedCount && !confirmReset ? (
        <LoadingButton shouldFitContainer onClick={() => setConfirmReset(true)} isLoading={busy === 'demoSetup'} isDisabled={!!busy}>
          Reset demo story
        </LoadingButton>
      ) : null}
      {seedCount && confirmReset ? (
        <Stack space="space.100">
          <Text>{`Reset the demo story? This deletes the ${seedCount} demo issues and their comments, then makes them again. Your other issues stay.`}</Text>
          <Inline space="space.100">
            <Button
              appearance="primary"
              isDisabled={!!busy}
              onClick={() => {
                setConfirmReset(false);
                onReset();
              }}
            >
              Reset
            </Button>
            <Button appearance="subtle" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          </Inline>
        </Stack>
      ) : null}
      {progress ? <Text>{progress}</Text> : null}
      {isAdmin ? null : (
        <Text size="small" color="color.text.subtle">
          The plant's time zone, shifts and lines are set by a Jira admin, in this tab.
        </Text>
      )}
    </Stack>
  );
}

/** Text boxes grow with the text; the default stops at half the window and scrolls inside. */
const GROWS = '2000px';

/** The public site: landing page, support, privacy and terms. */
const SITE = 'https://kendramoss.github.io/vicis-works';
const helpPanel = (w) => cached(`help${w}`, () => ({ padding: 'space.200', maxWidth: `${w}px` }));
// Scrolls inside the popup: taller than the window, its last lines couldn't be reached (#177).
const helpText = xcss({ maxHeight: '480px', overflow: 'auto' });
const helpCard = xcss({ backgroundColor: 'color.background.accent.blue.subtlest', borderRadius: 'border.radius.200', padding: 'space.100' });
const helpCardText = xcss({ flexGrow: 1, minWidth: '0' });

/** One thing that can come up during a shift: a mark, what happened, and what to do. */
function HelpCard({ mark, title, children }) {
  return (
    <Box xcss={helpCard}>
      <Inline space="space.100" alignBlock="start">
        <Image src={mark} alt="" width="24px" />
        <Box xcss={helpCardText}>
          <Stack space="space.0">
            <Strong>{title}</Strong>
            <Text>{children}</Text>
          </Stack>
        </Box>
      </Inline>
    </Box>
  );
}

/** The help panel: the steps for each supervisor, short enough to read at the start of a shift. */
function HelpContent({ width, canAsk }) {
  const { twoPanels } = useLayout();
  return (
    <Box xcss={helpPanel(width)}>
      <Stack space="space.200">
        <Box xcss={helpText}>
          <Stack space="space.200">
            <Stack space="space.050">
              <Strong>Starting your shift</Strong>
              <List type="ordered">
                <ListItem>Read each Must know card and tick it.</ListItem>
                {/* Without Rovo there is no Ask Vicis button. */}
                <ListItem>{canAsk ? 'Not clear? Click Ask Vicis.' : 'Not clear? Click its number to open it in Jira.'}</ListItem>
                <ListItem>Click Take the turn. Now you're in charge.</ListItem>
              </List>
            </Stack>
            <Stack space="space.075">
              <Strong>During your shift</Strong>
              <HelpCard mark={MARK_NEW} title="New problem">Open problems, then New report.</HelpCard>
              <HelpCard mark={MARK_SPEAK} title="Hands full">Tap the microphone and say what you want done.</HelpCard>
              <HelpCard mark={MARK_FIXED} title="Fixed one">Click its number, such as PLANT-12, and close it in Jira.</HelpCard>
            </Stack>
            <Stack space="space.050">
              <Strong>Ending your shift</Strong>
              <List type="ordered">
                <ListItem>Open End of shift and click Draft handover, or write your own comment.</ListItem>
                <ListItem>Check it, then post it.</ListItem>
              </List>
            </Stack>
            {/* With a mouse, the tags say this when the pointer is on them. */}
            {twoPanels ? null : (
              <Stack space="space.050">
                <Strong>The tag on each line</Strong>
                {['safety', 'red', 'amber', 'green'].map((k) => (
                  <Text key={k}>{LINE_MEANING[k]}</Text>
                ))}
              </Stack>
            )}
            <Text size="small" color="color.text.subtle">
              The board checks Jira every 15 minutes.
            </Text>
          </Stack>
        </Box>
        <Text size="small">
          <Link href={`${SITE}/`} openNewTab>Vicis Works</Link> · <Link href={`${SITE}/support.html`} openNewTab>Support</Link> · <Link href={`${SITE}/privacy.html`} openNewTab>Privacy</Link> · <Link href={`${SITE}/terms.html`} openNewTab>Terms</Link>
        </Text>
      </Stack>
    </Box>
  );
}

/** Page title and help, at the top of the centred column on every screen of the board. */
function PageHeader({ onAskVicis, onSpeak }) {
  const [open, setOpen] = useState(false);
  const { header, help } = useLayout();
  // One row, or the buttons under the title: the same elements, so an open help panel stays open.
  return (
    <Inline spread="space-between" alignBlock="center" space="space.200" rowSpace="space.150" shouldWrap={header === 'stack'}>
      <Inline space="space.100" alignBlock="center">
        <Image src={LOGO} alt="" width={header === 'stack' ? '24px' : '32px'} />
        <Heading size={header === 'stack' ? 'medium' : 'large'}>Vicis Works · Shift Board</Heading>
      </Inline>
      <Inline space="space.100" alignBlock="center">
        {onSpeak ? <MicButton onClick={onSpeak} /> : null}
        {onAskVicis ? <Button onClick={onAskVicis}>Ask Vicis</Button> : null}
        <Popup
        isOpen={open}
        onClose={() => setOpen(false)}
        placement="bottom-end"
        label="What to do on this page"
        content={() => <HelpContent width={help} canAsk={!!onAskVicis} />}
        trigger={() => (
          <Button isSelected={open} onClick={() => setOpen(!open)}>
            What do I do here?
          </Button>
        )}
      />
      </Inline>
    </Inline>
  );
}

/**
 * What to do about each item read so far: the "next" answer from its template, word for word, or
 * its latest note if it wasn't raised with one. Copied, never written by AI.
 */
function KnowList({ items }) {
  if (!items.length) return null;
  return (
    <List type="unordered">
      {items.map((i) => {
        const todoNow = i.next || String(i.lastComment ?? '').replace(/^[^:\n]{1,60}: /, '') || i.summary;
        return (
          <ListItem key={i.key}>
            <Strong>{`${CATEGORY_LABEL[i.category] ?? 'Task'} · ${cap(i.machine) || i.line}`}</Strong>
            {`: ${todoNow.length > 200 ? `${todoNow.slice(0, 199)}…` : todoNow}`}
          </ListItem>
        );
      })}
    </List>
  );
}

// The bar, with its word to the right. The count is on the tab, and read out by a screen reader.
const barBox = xcss({ flexGrow: 1, minWidth: '0' });
const barText = xcss({ minWidth: 'max-content' });

function Acknowledge({ brief, me, onAck, onGiveBack, busy, timeZone, items = [], reads }) {
  const ack = brief.acknowledgement;
  const total = items.length;
  const known = items.filter((i) => reads.has(i.key));
  const done = known.length;
  const next = items.find((i) => !reads.has(i.key));
  // The bar slides both ways as items are ticked and unticked.
  const shown = useEased(total ? done / total : 0);
  const { twoPanels } = useLayout();
  if (ack) {
    const mine = me && ack.accountId === me;
    return (
      <Stack space="space.100">
        <Strong>{mine ? "You're in charge. Have a good shift." : 'Turn taken'}</Strong>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {ack.accountId ? <User accountId={ack.accountId} /> : <Text>{ack.displayName}</Text>}
          <Text>took over at {formatTime(ack.at, timeZone)}.</Text>
        </Inline>
        {mine ? <KnowList items={items} /> : null}
        {mine ? (
          <Inline>
            <LoadingButton appearance="subtle" spacing="compact" onClick={onGiveBack} isLoading={busy === 'giveBackTurn'} isDisabled={!!busy}>
              Took it by mistake? Give it back
            </LoadingButton>
          </Inline>
        ) : null}
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      {total ? (
        <Stack space="space.075">
          <Inline space="space.150" alignBlock="center">
            <Box xcss={barBox}>
              <ProgressBar value={shown} appearance={next ? 'default' : 'success'} ariaLabel={`${done} of ${total} Must know items checked`} />
            </Box>
            <Box xcss={barText}>
              <Strong>Checked</Strong>
            </Box>
          </Inline>
          {/* In one column the cards are below this: a box that grew with each tick would push them down mid-read. */}
          {twoPanels ? <KnowList items={known} /> : null}
        </Stack>
      ) : null}
      <LoadingButton appearance="primary" shouldFitContainer onClick={onAck} isLoading={busy === 'acknowledge'} isDisabled={!!busy || done < total}>
        Take the turn
      </LoadingButton>
    </Stack>
  );
}

/** Plain words for a failed demo setup. `button`: the one that was clicked, to try again. */
function setupProblem(err, button) {
  console.error('Vicis Works: demo setup failed', err);
  const msg = String(err?.message ?? err ?? '');
  if (/Only a Jira admin/i.test(msg)) return msg.replace(/^.*?(Only a Jira admin)/, '$1');
  if (/\b(401|403)\b|permission|administer/i.test(msg)) {
    return `Vicis Works isn't allowed to create the project on this site. Create a company-managed project with the key PLANT, then click ${button} again.`;
  }
  return `The demo data couldn't be created. Click ${button} to try again: it starts over cleanly.`;
}

/**
 * On the setup screen, for a Jira admin: the plant's work is in another project, or its key was typed
 * wrong. The Settings tab only shows once a project is in use, so without this there is no way back.
 */
function OtherProject({ projectKey, busy, onSave }) {
  const [key, setKey] = useState('');
  const [space, setSpace] = useState('');
  return (
    <Section title="Does your plant use another project?">
      <Text size="small" color="color.text.subtle">
        The board looks in {projectKey}. Type the key of the Jira project your plant uses instead.
      </Text>
      <FieldRow>
        <Field third>
          <Label labelFor="vicis-other-project">Jira project key</Label>
          <Textfield id="vicis-other-project" onChange={(e) => setKey(e.target.value)} />
        </Field>
        <Field third>
          <Label labelFor="vicis-other-space">Confluence space key (optional)</Label>
          <Textfield id="vicis-other-space" onChange={(e) => setSpace(e.target.value)} />
        </Field>
      </FieldRow>
      <Inline>
        <LoadingButton
          onClick={() => onSave({ projectKey: key, ...(space.trim() ? { confluenceSpaceKey: space } : {}) })}
          isLoading={busy === 'saveSettings'}
          isDisabled={!!busy || !key.trim()}
        >
          Use this project
        </LoadingButton>
      </Inline>
    </Section>
  );
}

/** Offered on a fresh site (a new customer's): creates the demo plant from inside the app (#41). */
function DemoSetup({ projectKey, projectExists, isAdmin, onStart, progress, busy }) {
  return (
    <SectionMessage appearance="information" title="Set up demo data">
      <Stack space="space.100">
        <Text>
          {projectExists
            ? `The ${projectKey} project is empty.`
            : `This site has no ${projectKey} project yet.`}{' '}
          Vicis Works can create a demo plastics-moulding plant: the {projectKey} Jira project with 12 issues telling the
          story of the shift that just ended in your time zone, and a Confluence space with two known-fix pages. It takes
          about a minute.
        </Text>
        <Inline space="space.100" alignBlock="center">
          {isAdmin ? (
            <LoadingButton appearance="primary" onClick={onStart} isLoading={busy === 'demoSetup'} isDisabled={!!busy}>
              Set up demo data
            </LoadingButton>
          ) : (
            <Text>
              <Strong>Ask a Jira admin to open this page and set it up.</Strong>
            </Text>
          )}
          {progress ? <Text>{progress}</Text> : null}
        </Inline>
      </Stack>
    </SectionMessage>
  );
}

const todo = xcss({
  padding: 'space.200',
  borderRadius: '8px',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});
const todoDone = xcss({
  padding: 'space.200',
  borderRadius: '8px',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border.success',
  backgroundColor: 'color.background.success.subtlest',
});

const tickRow = xcss({
  paddingBlockStart: 'space.100',
  borderTopWidth: 'border.width',
  borderTopStyle: 'solid',
  borderTopColor: 'color.border',
});

/** A Must know item with its own tick (#208): the card turns green once it is read. */
function MustKnowItem({ issue, rank, checked, onToggle }) {
  return (
    <Box xcss={checked ? todoDone : todo}>
      <Stack space="space.100">
        <IssueRow issue={issue} rank={rank} showNext />
        {onToggle ? (
          <Box xcss={tickRow}>
            {/* The item's key in the label, so a screen reader says which item each box is for (#117). */}
            <Checkbox
              id={`read-${issue.key}`}
              label={`I've read ${issue.key}`}
              isChecked={checked}
              onChange={(e) => onToggle(issue.key, e.target.checked)}
            />
          </Box>
        ) : null}
      </Stack>
    </Box>
  );
}

/**
 * Must know on a computer (#249): one card at a time, so several don't make the page scroll a long way.
 * It sits in the right panel, above Take the turn. Its place and the arrows (< 2 of 5 >) are beside
 * the heading, so they don't jump as cards of other heights come in. A tick (here, by voice or on another
 * screen) shows the card green for a moment, then the next unread one. Next works without a tick, to
 * look ahead; Take the turn still needs every card ticked. `cardKey` is kept by App, so it
 * holds when the window is resized.
 */
function MustKnowCards({ items, reads, cardKey, onCard, onToggle }) {
  const keys = items.map((i) => i.key);
  const keysId = keys.join(',');
  const readsId = [...reads].sort().join(',');
  const was = useRef({ keys, reads: null });
  const latest = useRef(null);
  latest.current = { keys, reads };
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Open on the first unread card; when problems are closed or added, stay on the same card by its key.
  useEffect(() => {
    const k = cardKey ? keepPlace(cardKey, keys, was.current.keys, reads) : openingKey(keys, reads);
    was.current.keys = keys;
    if (k !== cardKey) onCard(k);
  }, [keysId]);
  useEffect(() => {
    const fresh = newlyRead(was.current.reads, reads).filter((k) => keys.includes(k));
    was.current.reads = new Set(reads);
    if (!fresh.length) return;
    const ticked = fresh[fresh.length - 1];
    onCard(ticked);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const now = latest.current;
      // Taken back in the meantime: it stays on that card.
      if (!now.reads.has(ticked)) return;
      onCard((on) => (on === ticked ? nextUnread(now.keys, now.reads, ticked) : on));
    }, 700);
  }, [readsId]);
  if (!items.length) return null;
  const shownKey = keys.includes(cardKey) ? cardKey : openingKey(keys, reads);
  const at = Math.max(0, keys.indexOf(shownKey));
  const shown = items[at];
  const step = (d) => {
    clearTimeout(timer.current);
    // From the card last asked for, not the one last drawn, so quick clicks each count.
    onCard((on) => keys[stepIn(keys.includes(on) ? keys.indexOf(on) : at, d, keys.length)]);
  };
  return (
    <Stack space="space.100">
      <Inline spread="space-between" alignBlock="center" space="space.100">
        <Heading size="medium">Must know</Heading>
        {items.length > 1 ? <Pager at={at} total={items.length} onStep={step} before="Previous card" after="Next card" /> : null}
      </Inline>
      {/* No key: the same tick box for every card, so the keyboard stays on it when the next card comes. */}
      <MustKnowItem issue={shown} rank={at + 1} checked={reads.has(shown.key)} onToggle={onToggle} />
    </Stack>
  );
}

// Board columns share the row equally, like a kanban board, on the grey Jira uses for columns.
const columnBase = {
  padding: 'space.100',
  borderRadius: '8px',
  backgroundColor: 'elevation.surface.sunken',
  flexGrow: 1,
  flexShrink: 1,
  minWidth: '0',
  overflow: 'hidden',
};
// One width per column count, so every line gets the same share however big its photos are.
const COLUMN = [1, 2, 3, 4, 5, 6].map((n) => xcss({ ...columnBase, width: `${Math.floor(10000 / n) / 100}%`, maxWidth: `${Math.floor(10000 / n) / 100}%` }));
const columnFor = (n) => COLUMN[Math.min(Math.max(n, 1), COLUMN.length) - 1];
// The lines side by side in one row that scrolls sideways, each the same width.
const laneRow = xcss({ width: '100%', overflow: 'auto' });
const laneFor = (w) => cached(`lane${w}`, () => ({ ...columnBase, flexGrow: 0, width: `${w}px`, minWidth: `${w}px` }));
// On a computer each line's cards scroll inside their column, so its heading and the sideways scroll bar
// stay in view: a mouse has no other way to reach them. On mobile the page scrolls.
const LANE_H = Math.max(320, Math.round(((SCREEN?.height || 1000) * 0.38) / 10) * 10);
// A scroll bar's width differs by computer (none on a Mac, where bars float), so it is measured once, in
// the app's own page. Null while Jira hasn't given that page any room yet: everything in it measures 0,
// which must not be taken for a Mac's bars (#250).
const barWidth = () => {
  try {
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;top:-200px;width:100px;height:100px;overflow:scroll';
    document.body.appendChild(box);
    const full = box.offsetWidth;
    const w = full - box.clientWidth;
    box.remove();
    if (!full) return null;
    return Math.max(0, Math.min(20, w));
  } catch {
    return 15;
  }
};
// Thin scroll bars in the line columns (#250). UI Kit can't style a scroll bar, a hidden one gives no sign
// that a column scrolls, and half of one looked cut off (#247). So the real bar is trimmed evenly: its
// right side sits behind the column's edge and a strip in the column's colour covers its left side,
// leaving a 4 px line from the middle of its grey part, which can still be dragged. Its arrows sit behind
// the top and bottom edges. Where bars are already thin (a Mac), the column just scrolls.
const THIN = 4; // space.050: the line left showing
const BAR_STEPS = [[16, 'space.negative.200'], [20, 'space.negative.250'], [24, 'space.negative.300']];
let barPlan = null;
/** How to trim this computer's bar: null where there is nothing to trim. */
const lanePlan = () => {
  if (barPlan) return barPlan.bar ? barPlan : null;
  const bar = barWidth();
  if (bar === null) return null; // measured again the next time the board is drawn
  if (bar <= THIN + 2) {
    barPlan = { bar: 0 };
    return null;
  }
  // The strip and the bar's left side start together: the strip's own margin can only be a step.
  const [over, token] = BAR_STEPS.find(([px]) => px >= bar) ?? BAR_STEPS[BAR_STEPS.length - 1];
  const hide = Math.round((bar - THIN) / 2); // behind the column's edge
  barPlan = {
    bar,
    clip: xcss({ overflow: 'hidden' }),
    // The arrows go behind the top and bottom edges; the padding keeps the first and last card in view.
    cards: xcss({
      flexGrow: 1,
      minWidth: '0',
      maxHeight: `${LANE_H + 32}px`,
      overflowX: 'hidden',
      overflowY: 'scroll',
      marginBlock: 'space.negative.200',
      paddingBlock: 'space.200',
      marginInlineEnd: token,
      // Past the bar's own room: the strip reaches `over - bar` into the cards.
      paddingInlineEnd: `${over - bar + 2}px`,
    }),
    // Painted over the bar's left side, then THIN px of the bar, then the column's edge with the rest behind it.
    cover: xcss({ position: 'relative', width: `${Math.max(0, over - hide - THIN)}px`, minWidth: `${Math.max(0, over - hide - THIN)}px`, marginInlineEnd: 'space.050', backgroundColor: 'elevation.surface.sunken' }),
    hide,
  };
  return barPlan;
};
// Where bars take no room, or the plan can't be made: the column scrolls as it is.
const laneScroll = xcss({ maxHeight: `${LANE_H}px`, overflowY: 'auto', overflowX: 'hidden' });

/** A line's cards. Only a column taller than its box scrolls, with a thin bar; a short one keeps full-width cards. */
function LaneCards({ tall, children }) {
  if (!tall) return children;
  const plan = lanePlan();
  if (!plan) return <Box xcss={laneScroll}>{children}</Box>;
  return (
    <Box xcss={plan.clip}>
      <Inline space="space.0" alignBlock="stretch">
        <Box xcss={plan.cards}>{children}</Box>
        <Box xcss={plan.cover} />
      </Inline>
    </Box>
  );
}
// The row the arrows move. It keeps its height, so the arrows stay put when a shorter line slides in.
const laneFrame = (h) => cached(`lf${h}`, () => ({ width: '100%', overflow: 'hidden', ...(h ? { minHeight: `${h}px` } : {}) }));
/** `ahead`: how far right of the first line on show. A line that is out of sight is hidden, so the keyboard skips it. */
const laneCell = (share, across, ahead) => {
  const w = round((share * 100) / across);
  return share < 0.002 || ahead > across - 0.002 ? HIDDEN_CELL : cached(`lc${w}`, () => ({ width: `${w}%`, minWidth: `${w}%`, overflow: 'hidden' }));
};
const laneInner = (share) => cached(`li${round(share)}`, () => ({ width: `${round(100 / Math.max(share, 0.002))}%`, minWidth: `${round(100 / Math.max(share, 0.002))}%`, paddingInline: 'space.050' }));
const laneFull = xcss({ ...columnBase, width: '100%' });
// An arrow in a 24 px target, the least a mouse or a finger needs.
const arrowButton = xcss({ width: '24px', height: '24px', padding: 'space.0', borderRadius: '12px', backgroundColor: 'color.background.neutral.subtle', ':hover': { backgroundColor: 'color.background.neutral.subtle.hovered' } });

/** < 2 of 5 >: one step back or forward (#249). `before` and `after` name the arrows for a screen reader. */
function Pager({ at, total, onStep, before, after }) {
  return (
    <Inline space="space.050" alignBlock="center">
      <Pressable xcss={arrowButton} onClick={() => onStep(-1)}>
        <Inline alignInline="center" alignBlock="center">
          <Icon glyph="chevron-left" label={before} color={at > 0 ? 'color.icon' : 'color.icon.disabled'} />
        </Inline>
      </Pressable>
      <Text>{`${at + 1} of ${total}`}</Text>
      <Pressable xcss={arrowButton} onClick={() => onStep(1)}>
        <Inline alignInline="center" alignBlock="center">
          <Icon glyph="chevron-right" label={after} color={at < total - 1 ? 'color.icon' : 'color.icon.disabled'} />
        </Inline>
      </Pressable>
    </Inline>
  );
}

// The fields keep to the left, and New report to the right.
const toolFields = xcss({ flexGrow: 1, minWidth: '0', maxWidth: '900px' });
// Big enough for a thumb in a work glove.
const kindButton = xcss({
  width: '100%',
  padding: 'space.100',
  borderRadius: '4px',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border.bold',
  backgroundColor: 'elevation.surface',
  ':hover': { backgroundColor: 'elevation.surface.hovered' },
});
// A line's title on the board, which opens the line.
const lineTitle = xcss({ padding: 'space.0', borderRadius: '4px', backgroundColor: 'color.background.neutral.subtle', ':hover': { backgroundColor: 'color.background.neutral.subtle.hovered' } });
// Cards side by side when one line or a search is shown.
const cardCell = (n) => cached(`card${n}`, () => ({ width: `${Math.floor(100 / n)}%`, maxWidth: `${Math.floor(100 / n)}%`, minWidth: '0' }));
const NO_FILTER = { text: '', line: '', kind: '' };
const RESULTS = 24; // cards shown before "Show more"
// Search and filters: one row, two by two, or one under another. Only the widths change, so a search
// half typed stays typed.
const CONTROL_W = { row: ['31%', '23%'], pairs: ['48%', '48%'], stack: ['100%', '100%'] };
const controlBox = (fields, search) =>
  cached(`ctl${fields}${search ? 's' : ''}`, () => ({ width: CONTROL_W[fields][search ? 0 : 1], minWidth: fields === 'row' ? '0' : CONTROL_W[fields][1], flexGrow: 1 }));
// The fields have no title on screen; a screen reader still reads one.
const unseen = xcss({ height: '0px', overflow: 'hidden' });
const HiddenLabel = ({ htmlFor, children }) => (
  <Box xcss={unseen}>
    <Label labelFor={htmlFor}>{children}</Label>
  </Box>
);
const searchField = xcss({ flexGrow: 1, minWidth: '0' });
// A real button laid over the right end of the search box. UI Kit's own slot there is only documented for icons.
const searchButton = xcss({
  width: '28px',
  minWidth: '28px',
  height: '32px',
  padding: 'space.0',
  marginInlineStart: 'space.negative.400',
  marginInlineEnd: 'space.050',
  borderRadius: '4px',
  backgroundColor: 'color.background.input',
  ':hover': { backgroundColor: 'color.background.input.hovered' },
});
const boardCard = xcss({
  padding: 'space.150',
  borderRadius: '4px',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});

const cardDetail = (issue, live, showLine) =>
  [showLine && issue.line, !URGENT.has(issue.category) && (CATEGORY_LABEL[issue.category] ?? 'Task'), cap(issue.machine), (issue.afterShift || issue.shiftsOpen != null) && ageText(issue), issue.quiet && (live ? 'no update this shift' : 'no update last shift')]
    .filter(Boolean)
    .join(' · ');

/** A small card on the board view: the item, who owns it, and a hint when it has happened before. */
function BoardCard({ issue, live = false, showLine = false }) {
  const { twoPanels } = useLayout();
  const before = issue.seenBefore?.last;
  const lastTime = before && (before.fix ? `Last fix: ${before.fix}` : `Last time: ${before.key}`);
  const urgent = URGENT.has(issue.category);
  return (
    <Box xcss={boardCard}>
      <Stack space="space.075">
        <Inline space="space.075" alignBlock="center" shouldWrap>
          {urgent ? <Lozenge appearance="removed">{CATEGORY_LABEL[issue.category]}</Lozenge> : null}
          <IssueLink issueKey={issue.key} url={issue.url} />
        </Inline>
        <Text>{issue.summary}</Text>
        {/* The picture itself, not a button: on the floor it says more than the text (#229). */}
        <Photos issue={issue} lead max={1} />
        <Text size="small" color="color.text.subtle">
          {cardDetail(issue, live, showLine)}
        </Text>
        {issue.seenBefore ? (
          <Tooltip content={lastTime}>
            <Text size="small" color="color.text.accent.blue">
              {`Happened before: ${issue.seenBefore.count === 1 ? 'once' : `${issue.seenBefore.count} times`} in ${issue.seenBefore.days} days`}
            </Text>
          </Tooltip>
        ) : null}
        {/* Phones and tablets have no pointer to hover with, so the fix is written out (#236). */}
        {lastTime && !twoPanels ? <Text size="small">{lastTime.length > 160 ? `${lastTime.slice(0, 159)}…` : lastTime}</Text> : null}
        {(issue.also ?? []).map((a) => (
          <Text key={a.key} size="small">
            May be the same problem: <IssueLink issueKey={a.key} url={a.url} inText /> {a.summary}
          </Text>
        ))}
      </Stack>
    </Box>
  );
}


/**
 * Add an item from the board. A template is required: it sets the kind of item and asks the
 * questions the next shift needs answered. Fields are uncontrolled (see WriteHandover); picking another
 * template remounts its questions empty.
 */
function AddItem({ lines, defaultLine, onClose, onCreate, busy }) {
  const [step, setStep] = useKept('add:step', 1);
  const [templateId, setTemplateId] = useKept('add:templateId', null);
  const [title, setTitle] = useKept('add:title', '');
  const [line, setLine] = useKept('add:line', defaultLine ?? '');
  const [machine, setMachine] = useKept('add:machine', '');
  const [priority, setPriority] = useKept('add:priority', null);
  const [answers, setAnswers] = useKept('add:answers', {});
  const [photos, setPhotos] = useKept('add:photos', []);
  const template = TEMPLATES.find((t) => t.id === templateId);
  const setAnswer = (id, value) => setAnswers((a) => ({ ...a, [id]: value }));
  const lineOptions = lines.map((l) => ({ label: l, value: l }));
  const priorityOptions = PRIORITIES.map((p) => ({ label: p, value: p }));
  const save = () => onCreate({ template: templateId, title, line, machine, priority: priority ?? template.priority, answers, photos });
  const req = (label, required) => (required ? label : `${label} (optional)`);
  const pick = (id) => {
    // Another kind has other questions; the title, line and machine still hold.
    if (id !== templateId) {
      setAnswers({});
      setPriority(null);
    }
    setTemplateId(id);
    setStep(2);
  };
  const head = (
    <Stack space="space.050">
      <ProgressBar value={step / 3} ariaLabel={`Step ${step} of 3`} />
      <Text size="small" color="color.text.subtle">
        {[`Step ${step} of 3`, step > 1 && template?.name].filter(Boolean).join(' · ')}
      </Text>
    </Stack>
  );
  const cancel = (
    <Button appearance="subtle" onClick={onClose} isDisabled={!!busy}>
      Cancel
    </Button>
  );
  if (step === 1 || !template) {
    return (
      <Stack space="space.150">
        {head}
        <Heading size="small">What type of problem?</Heading>
        <Stack space="space.100">
          {TEMPLATES.map((t) => (
            <Pressable key={t.id} xcss={kindButton} onClick={() => pick(t.id)}>
              <Stack space="space.025">
                <Strong>{t.name}</Strong>
                <Text size="small" color="color.text.subtle">
                  {t.short}
                </Text>
              </Stack>
            </Pressable>
          ))}
        </Stack>
        <Inline>{cancel}</Inline>
      </Stack>
    );
  }
  const missing = (
    step === 2
      ? [!title.trim() && 'title', !line && 'line', template.machineRequired && !machine.trim() && 'machine']
      : template.fields.map((f) => f.required && !String(answers[f.id] ?? '').trim() && f.label)
  ).filter(Boolean);
  return (
    <Stack space="space.150">
      {head}
      {step === 2 ? (
        <Stack key="where" space="space.100">
          <Heading size="small">What and where?</Heading>
          <Stack space="space.050">
            <Label labelFor="vicis-item-title">Short title</Label>
            <Textfield id="vicis-item-title" maxLength={120} defaultValue={title} placeholder={template.fields[0].placeholder} onChange={(e) => setTitle(e.target.value)} />
          </Stack>
          <Inline space="space.100">
            <Box xcss={HALF_FIELD}>
              <Label labelFor="vicis-item-line">Line</Label>
              <Select inputId="vicis-item-line" options={lineOptions} defaultValue={lineOptions.find((o) => o.value === line)} onChange={(o) => setLine(o?.value ?? '')} />
            </Box>
            <Box xcss={HALF_FIELD}>
              <Label labelFor="vicis-item-machine">{req('Machine', template.machineRequired)}</Label>
              <Textfield id="vicis-item-machine" defaultValue={machine} placeholder="e.g. Moulder-07" onChange={(e) => setMachine(e.target.value)} />
            </Box>
          </Inline>
          <Stack space="space.050">
            <Label labelFor="vicis-item-priority">Priority</Label>
            <Select
              inputId="vicis-item-priority"
              options={priorityOptions}
              defaultValue={priorityOptions.find((o) => o.value === (priority ?? template.priority))}
              onChange={(o) => setPriority(o?.value ?? null)}
            />
          </Stack>
        </Stack>
      ) : (
        <Stack key={`details-${template.id}`} space="space.100">
          <Heading size="small">Details</Heading>
          <SpeakHint />
          {template.fields.map((f) => (
            <Stack key={f.id} space="space.050">
              <Label labelFor={`vicis-item-${f.id}`}>{req(f.label, f.required)}</Label>
              {f.choices ? (
                <Select
                  inputId={`vicis-item-${f.id}`}
                  options={f.choices.map((c) => ({ label: c, value: c }))}
                  defaultValue={answers[f.id] ? { label: answers[f.id], value: answers[f.id] } : undefined}
                  onChange={(o) => setAnswer(f.id, o?.value ?? '')}
                />
              ) : (
                <TextArea
                  id={`vicis-item-${f.id}`}
                  minimumRows={2}
                  maxHeight={GROWS}
                  maxLength={1000}
                  defaultValue={answers[f.id]}
                  placeholder={`e.g. ${f.placeholder}`}
                  onChange={(e) => setAnswer(f.id, e.target.value)}
                />
              )}
            </Stack>
          ))}
          <PhotoPicker initial={photos} onChange={setPhotos} description="Up to 10 MB each." />
        </Stack>
      )}
      {missing.length ? (
        <Text size="small" color="color.text.subtle">
          {`Still to fill: ${missing.join(', ')}`}
        </Text>
      ) : null}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Button onClick={() => setStep(step - 1)} isDisabled={!!busy}>
          Back
        </Button>
        {step === 2 ? (
          <Button appearance="primary" onClick={() => setStep(3)} isDisabled={!!busy || missing.length > 0}>
            Next
          </Button>
        ) : (
          <LoadingButton
            appearance="primary"
            onClick={save}
            isLoading={busy === 'createItem' || busy === 'uploadPhotos'}
            isDisabled={!!busy || missing.length > 0}
          >
            Report it
          </LoadingButton>
        )}
        {cancel}
      </Inline>
    </Stack>
  );
}

const KIND_OPTIONS = [{ label: 'All types', value: '' }, ...Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ label, value }))];
const SORT_OPTIONS = SORTS.map((o) => ({ label: o.label, value: o.id }));

/**
 * Search, filters, sort and New report, for every line or (without `lines`) for one line on its own.
 * `onBack` puts Back to the left of the search.
 * UI Kit's fields keep their own value, so a filter set from elsewhere remounts this with a new `key`.
 */
function FindBar({ lines = null, find, onFind, by, onSort, fields, onReport, onBack = null, isDisabled, loading, start = null }) {
  const { mobile } = useLayout();
  const [tool, setTool] = useState(start); // mobile: 'search', 'filter' or 'sort' while its fields are open
  const [focusKey, setFocusKey] = useState(0);
  const showing = (t) => !mobile || tool === t;
  const toggleTool = (t) => {
    // Opening the search puts the cursor in it, so one tap is enough to start typing.
    setFocusKey((k) => (t === 'search' && tool !== t ? k + 1 : 0));
    setTool(tool === t ? null : t);
  };
  const lineOptions = lines ? [{ label: 'All lines', value: '' }, ...lines.map((n) => ({ label: n, value: n }))] : null;
  const fieldsRow = (
    <Inline space="space.100" shouldWrap={fields !== 'row'}>
      {showing('search') ? (
        <Box xcss={controlBox(fields, true)}>
          <HiddenLabel htmlFor="vicis-find">{lines ? 'Search' : 'Search this line'}</HiddenLabel>
          <Inline space="space.0" alignBlock="center">
            <Box xcss={searchField}>
              {/* The list follows every letter. The button puts the cursor back in the box: a new box that starts focused. */}
              <Textfield
                key={`find-${focusKey}`}
                id="vicis-find"
                autoFocus={focusKey > 0}
                defaultValue={find.text}
                placeholder={lines ? 'Machine, key or word' : 'Search this line'}
                onChange={(e) => onFind({ text: e.target.value })}
              />
            </Box>
            <Pressable xcss={searchButton} onClick={() => setFocusKey((k) => k + 1)}>
              <Inline alignInline="center" alignBlock="center">
                <Icon glyph="search" label="Search" />
              </Inline>
            </Pressable>
          </Inline>
        </Box>
      ) : null}
      {showing('filter') && lineOptions ? (
        <Box xcss={controlBox(fields, false)}>
          <HiddenLabel htmlFor="vicis-find-line">Line</HiddenLabel>
          <Select inputId="vicis-find-line" options={lineOptions} defaultValue={lineOptions.find((o) => o.value === find.line)} onChange={(o) => onFind({ line: o?.value ?? '' })} />
        </Box>
      ) : null}
      {showing('filter') ? (
        <Box xcss={controlBox(fields, false)}>
          <HiddenLabel htmlFor="vicis-find-kind">Type</HiddenLabel>
          <Select inputId="vicis-find-kind" options={KIND_OPTIONS} defaultValue={KIND_OPTIONS.find((o) => o.value === find.kind)} onChange={(o) => onFind({ kind: o?.value ?? '' })} />
        </Box>
      ) : null}
      {showing('sort') ? (
        <Box xcss={controlBox(fields, false)}>
          <HiddenLabel htmlFor="vicis-find-sort">Sort by</HiddenLabel>
          <Select inputId="vicis-find-sort" options={SORT_OPTIONS} defaultValue={SORT_OPTIONS.find((o) => o.value === by)} onChange={(o) => onSort(o?.value ?? 'urgent')} />
        </Box>
      ) : null}
    </Inline>
  );
  const newReport = onReport ? (
    <Button appearance="primary" shouldFitContainer={mobile} onClick={onReport} isDisabled={isDisabled}>
      New report
    </Button>
  ) : null;
  if (!mobile) {
    return (
      <Inline space="space.200" alignBlock={fields === 'row' ? 'center' : 'start'} spread="space-between">
        {/* The fields keep their place whether Back shows or not, so a search half typed stays typed. */}
        <Box xcss={toolFields}>
          <Inline space="space.100" alignBlock="center">
            {onBack ? <BackButton onClick={onBack} /> : null}
            <Box xcss={searchField}>{fieldsRow}</Box>
          </Inline>
        </Box>
        {newReport}
      </Inline>
    );
  }
  // On mobile the fields wait behind three buttons; one stays lit while it is changing what's shown.
  return (
    <Stack space="space.100">
      {newReport ? <Box paddingBlockEnd="space.100">{newReport}</Box> : null}
      <Inline space="space.100" alignBlock="center" spread="space-between">
        {onBack ? (
          <BackButton onClick={onBack} />
        ) : (
          <Text size="small" color="color.text.subtle">
            {loading ? 'Loading…' : ''}
          </Text>
        )}
        <Inline space="space.100">
          <ToolButton on={tool === 'search' || !!find.text.trim()} onClick={() => toggleTool('search')}>
            <Icon glyph="search" label="Search" />
          </ToolButton>
          <ToolButton on={tool === 'filter' || !!(find.line || find.kind)} onClick={() => toggleTool('filter')}>
            <Icon glyph="filter" label={lines ? 'Filter by line or type' : 'Filter by type'} />
          </ToolButton>
          <ToolButton on={tool === 'sort' || by !== 'urgent'} onClick={() => toggleTool('sort')}>
            <Inline space="space.0">
              <Icon glyph="arrow-up" label="Sort" size="small" />
              <Icon glyph="arrow-down" label="" size="small" />
            </Inline>
          </ToolButton>
        </Inline>
      </Inline>
      {tool ? fieldsRow : null}
    </Stack>
  );
}

/** The cards that match, in up to four columns. A tall card, such as one with a photo, leaves no gap beside it (#248). */
function FoundCards({ found, cards, live, showLine }) {
  const { content } = useLayout();
  const heightOf = (i) =>
    cardHeight({ title: i.summary, detail: cardDetail(i, live, showLine), photo: !!i.photos?.length, before: !!i.seenBefore, also: (i.also ?? []).map((a) => a.summary) }, content / cards - 8);
  const [max, setMax] = useState(RESULTS);
  return (
    <Stack space="space.200">
      {found.length ? null : <Text>Nothing open matches. Try fewer words or another type.</Text>}
      <Inline space="space.100" alignBlock="start">
        {columnsOf(found.slice(0, max), cards, heightOf).map((column, k) => (
          <Box key={k} xcss={cardCell(cards)}>
            <Stack space="space.100">
              {column.map((i) => (
                <BoardCard key={i.key} issue={i} live={live} showLine={showLine} />
              ))}
            </Stack>
          </Box>
        ))}
      </Inline>
      {found.length > max ? (
        <Inline>
          <Button onClick={() => setMax(max + RESULTS)}>{`Show ${Math.min(RESULTS, found.length - max)} more`}</Button>
        </Inline>
      ) : null}
    </Stack>
  );
}

const BackButton = ({ onClick }) => (
  <Button iconBefore="arrow-left" onClick={onClick}>
    Back
  </Button>
);

/** One line's problems, opened with its title or See all: its own search, type and sort. The board keeps its own. */
function LineView({ name, line, items, machines, opened, cards, fields, onBack, onReport, isDisabled, live, loading }) {
  const [find, setFind] = useState({ ...NO_FILTER, ...opened.find, line: '' });
  const [by, setBy] = useState(opened.by);
  const all = items.filter((i) => i.line === name);
  const matching = filterItems(sortItems(all, by), find);
  const some = !!(find.text.trim() || find.kind);
  const names = machineNames(machines?.map(cap), Infinity); // all of them: there is room here
  return (
    <Stack space="space.200">
      <FindBar find={find} onFind={(change) => setFind((f) => ({ ...f, ...change }))} by={by} onSort={setBy} fields={fields} onReport={onReport} onBack={onBack} isDisabled={isDisabled} loading={loading} start={opened.start} />
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Strong>{names || name}</Strong>
        {line ? <LineTag line={line} /> : null}
        {/* In its own box: next to a Strong, a Text gets a top margin and sits lower than the row. */}
        <Box>
          <Text color="color.text.subtle">
            {[names && name, some ? `${matching.length} of ${all.length} open` : `${all.length} open`].filter(Boolean).join(' · ')}
          </Text>
        </Box>
      </Inline>
      <FoundCards key={`${find.text}|${find.kind}`} found={groupReports(matching)} cards={cards} live={live} showLine={false} />
    </Stack>
  );
}

/**
 * The lines in one row. With a mouse, whole columns show, and the arrows under the row (< 2 of 4 >) move
 * it one line at a time. UI Kit can't tell the app how far something has been scrolled, so the number
 * can only be right when the app moves the row itself. On a phone the row is swiped instead.
 */
function LaneRow({ columns, names, across, lane, height, column }) {
  const last = across ? Math.max(0, columns.length - across) : 0;
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, last);
  const pos = useEased(at);
  if (!across) {
    return (
      <Box xcss={laneRow}>
        <Inline space="space.100" alignBlock="start">
          {columns.map((c) => column(c, lane ? laneFor(lane) : columnFor(columns.length)))}
        </Inline>
      </Box>
    );
  }
  const step = (d) => setPicked((p) => stepIn(p, d, last + 1));
  return (
    <Stack space="space.100">
      <Box xcss={laneFrame(height)}>
        <Inline space="space.0" alignBlock="start">
          {columns.map((c, k) => {
            const share = cellShare(k, pos);
            return (
              <Box key={c.name} xcss={laneCell(share, across, k - pos)}>
                <Inline alignInline="end">
                  <Box xcss={laneInner(share)}>{column(c, laneFull)}</Box>
                </Inline>
              </Box>
            );
          })}
        </Inline>
      </Box>
      <Inline alignInline="end">
        <Pager
          at={at}
          total={last + 1}
          onStep={step}
          before={`Earlier lines, showing ${names[at]} to ${names[at + across - 1]}`}
          after={`More lines, showing ${names[at]} to ${names[at + across - 1]}`}
        />
      </Inline>
    </Stack>
  );
}

/**
 * The Open problems tab: one column per production line, with the items open on it, most urgent first.
 * Columns are lines, not stages, so cards don't move between them: an item leaves when its Jira
 * issue is closed.
 */
function LineBoard({ lines, items, machines = {}, canAdd, onAdd, adding = false, busy = false, live = false, loading = false, asked = null }) {
  const names = [...new Set([...(lines ?? []).map((l) => l.line), ...items.map((i) => i.line)])].filter(Boolean);
  const { twoPanels, mobile, content, read } = useLayout();
  const [find, setFind] = useState(NO_FILTER);
  const [by, setBy] = useState('urgent');
  const [bar, setBar] = useState({ n: 0, start: null }); // a new `n` remounts the search and filters
  const [opened, setOpened] = useState(null); // { line, find, by, start }: the line whose See all is open
  const reset = (change = {}, start = null) => {
    setFind({ ...NO_FILTER, ...change });
    setBar((b) => ({ n: b.n + 1, start }));
  };
  const finding = !!(find.text.trim() || find.line || find.kind);
  const inLine = !!opened && names.includes(opened.line);
  const { lane, across, cards, fields } = boardFor(twoPanels && adding ? read : content, names.length, mobile, finding || inLine);
  const openLine = (line, more = {}) => setOpened({ line, find: {}, by, start: null, n: Date.now(), ...more });
  // Asked for by voice (#232): the same filters, set from outside.
  useEffect(() => {
    if (!asked) return;
    const start = asked.find.text ? 'search' : asked.find.kind ? 'filter' : null;
    if (asked.find.line) return openLine(asked.find.line, { find: asked.find, start });
    setOpened(null);
    reset(asked.find, start);
  }, [asked]);
  const isDisabled = busy || adding;
  // About how tall a column's cards are, to scroll only the columns that need it (#250).
  const boardWidth = twoPanels && adding ? read : content;
  const columnWidth = (across ? boardWidth / across : lane ?? boardWidth / Math.max(1, names.length)) - 16;
  const columnHeight = (list) =>
    list.reduce((sum, i) => sum + 8 + cardHeight({ title: i.summary, detail: cardDetail(i, live, false), photo: !!i.photos?.length, before: !!i.seenBefore, also: (i.also ?? []).map((a) => a.summary) }, columnWidth), -8);
  const lineNamed = (name) => (lines ?? []).find((l) => l.line === name);
  if (inLine) {
    return (
      <LineView
        key={opened.n}
        name={opened.line}
        line={lineNamed(opened.line)}
        items={items}
        machines={machines[opened.line]}
        opened={opened}
        cards={cards}
        fields={fields}
        onBack={() => setOpened(null)}
        onReport={mobile && adding ? null : () => onAdd((canAdd ?? names).includes(opened.line) ? opened.line : null)}
        isDisabled={isDisabled}
        live={live}
        loading={loading}
      />
    );
  }
  const sorted = sortItems(items, by);
  const controls = (
    // Disabled while the form is open, so a second click can't clear what was typed.
    <FindBar key={`bar-${bar.n}`} lines={names} find={find} onFind={(change) => setFind((f) => ({ ...f, ...change }))} by={by} onSort={setBy} fields={fields} onReport={mobile && adding ? null : () => onAdd(null)} onBack={finding ? () => reset() : null} isDisabled={isDisabled} loading={loading} start={bar.start} />
  );
  if (finding) {
    const matching = filterItems(sorted, find);
    const lineNow = find.line ? lineNamed(find.line) : null;
    return (
      <Stack space="space.200">
        {controls}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Strong>{[find.line && machineNames(machines[find.line]?.map(cap), Infinity), find.line, `${matching.length} of ${plural(items.length, 'problem')}`].filter(Boolean).join(' · ')}</Strong>
          {lineNow ? <LineTag line={lineNow} /> : null}
        </Inline>
        {/* A problem reported twice is one card that names both (#225); the counts stay Jira's. */}
        <FoundCards key={`${find.text}|${find.line}|${find.kind}`} found={groupReports(matching)} cards={cards} live={live} showLine={!find.line} />
      </Stack>
    );
  }
  const columns = names.map((name) => ({ name, line: lineNamed(name), items: sorted.filter((i) => i.line === name) })).map((c) => ({ ...c, cards: groupReports(c.items) }));
  const column = (c, style) => (
    <Box key={c.name} xcss={style}>
      <Stack space="space.100">
        {/* People know the machines, not the line numbers, so the machines are the heading (#224). It opens
            the line, where every machine is named. */}
        <Inline space="space.100" alignBlock="start" spread="space-between">
          <Pressable xcss={lineTitle} onClick={() => openLine(c.name)}>
            <Text align="start" color="color.text.subtle">
              {/* Weight, not Strong: Strong sets its own colour. */}
              <Text as="span" weight="bold" color="color.text.accent.blue">
                {machineNames(machines[c.name]?.map(cap)) || c.name}
              </Text>
              {`\u00a0· ${[machines[c.name]?.length && c.name, `${c.items.length} open`].filter(Boolean).join(' · ')}`}
            </Text>
          </Pressable>
          {c.line ? <LineTag line={c.line} /> : null}
        </Inline>
        {c.items.length ? (
          <LaneCards tall={!mobile && columnHeight(columnItems(c.cards)) > LANE_H}>
            <Stack space="space.100">
              {columnItems(c.cards).map((i) => (
                <BoardCard key={i.key} issue={i} live={live} />
              ))}
            </Stack>
          </LaneCards>
        ) : (
          <Text size="small" color="color.text.subtle">
            Nothing open.
          </Text>
        )}
        {c.cards.length > columnItems(c.cards).length ? (
          <Button shouldFitContainer onClick={() => openLine(c.name)}>
            {`See all ${c.items.length}`}
          </Button>
        ) : null}
        {twoPanels && (canAdd ?? names).includes(c.name) ? (
          <Button appearance="subtle" spacing="compact" isDisabled={busy || adding} onClick={() => onAdd(c.name)}>
            + New report
          </Button>
        ) : null}
      </Stack>
    </Box>
  );
  return (
    <Stack space="space.200">
      {controls}
      <LaneRow columns={columns} names={names} across={across} lane={lane} height={columns.some((c) => columnItems(c.cards).length * 130 > LANE_H) ? LANE_H + 150 : 0} column={column} />
    </Stack>
  );
}

function App({ onAskVicis, onSpeak, onPlant }) {
  const { shortTabs, twoPanels, mobile, part: partWidth } = useLayout();
  const settingsSaver = useRef(null); // the settings form's save, for the button beside it
  const [cardKey, setCardKey] = useState(null); // the Must know card on show, on a computer (#249)
  const [data, setData] = useState(null);
  // After Ask Vicis opens, a note left in Rovo should appear here without a reload (#131).
  const [watchNotesUntil, setWatchNotesUntil] = useState(0);
  const [error, setError] = useState(null); // { message, retry, from, form }
  const plantKey = data?.settings?.projectKey;
  useEffect(() => {
    if (plantKey) onPlant?.(plantKey);
  }, [plantKey]);
  const [calls, setCalls] = useState([]); // names of the calls in flight
  const busy = busyWith(calls);
  const begin = (name) => setCalls((c) => beginCall(c, name));
  const end = (name) => setCalls((c) => endCall(c, name));
  const [savedAt, setSavedAt] = useState(null); // when Plant settings were last saved here
  const [rovoReady, setRovoReady] = useState(null); // null until known
  const [progress, setProgress] = useState(null); // demo setup step, in words
  const [refreshing, setRefreshing] = useState(false); // a stale handover being rebuilt behind the board
  const [speaking, setSpeaking] = useState(false); // the voice popup (#232)
  const latest = useRef({}); // the board as last drawn, for answers that arrive later
  latest.current = { data, calls, speaking };
  const [spoken, setSpoken] = useState([]); // what it did before it closed itself
  const [tabAt, setTabAt] = useState(null); // the tab on show, once one was picked
  const [asked, setAsked] = useState(null); // { find }: what voice asked the Problems tab to show
  const problemSaid = useRef(null); // the last error in words, for the voice popup
  const saving = useRef({}); // the read tick being saved, so the next one waits for it
  const [adding, setAddingNow] = useState(null); // { line, n }: the line to start Add an item on; n remounts the form
  // Opening or closing the form starts it clean: its kept answers and photos go.
  const setAdding = (next) => {
    kept.forget('add:');
    setAddingNow(next);
  };
  const [added, setAdded] = useState(null); // the item just added, for a confirmation with its link
  // The next thing someone does ends the messages about the last one.
  const startFresh = () => {
    setError(null);
    setSpoken([]);
  };

  const setupDemo = async (button) => {
    begin('demoSetup');
    startFresh();
    try {
      setProgress('Creating the project…');
      // The plant adopts the browser's time zone on first setup, so the story lands on the
      // viewer's own last shift.
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const first = await invoke('demoSetup', { step: 'project', timeZone });
      const issueIds = [];
      for (let i = 0; i < first.total; i += 1) {
        setProgress(`Creating demo issues (${i + 1} of ${first.total})…`);
        const made = await invoke('demoSetup', { step: 'issue', shiftKey: first.shiftKey, index: i });
        issueIds.push(made.id);
      }
      setProgress('Adding the Confluence pages…');
      const pages = await invoke('demoSetup', { step: 'confluence' });
      setProgress('Building the handover…');
      await invoke('demoSetup', { step: 'finish', shiftKey: first.shiftKey, issueIds });
      const board = await invoke('getBoard');
      // The board doesn't count the demo issues, so Settings would lose its Reset button until a reload (#200).
      setData((d) => ({ ...board, setup: { ...(board.setup ?? d?.setup), projectExists: true, seedCount: issueIds.length, used: true } }));
      if (pages?.error) {
        setError({
          title: 'Demo ready, without the Confluence pages',
          message:
            "The board and Vicis work. Only the two known-fix pages in Confluence couldn't be set up, so Vicis won't link them.",
          retry: null,
        });
      }
    } catch (err) {
      // No separate "Try again": the button that started it does that.
      setError({ message: setupProblem(err, button), retry: null });
    } finally {
      end('demoSetup');
      setProgress(null);
    }
  };

  /**
   * `form`: the call comes from a form that stays open on failure, so its own button is the retry.
   * `behind`: nobody clicked for it, so it leaves the message on show alone (#261).
   * `call`: what to do, where it is more than the one call.
   */
  const run = async (name, payload, label, { form = false, behind = false, call = () => invoke(name, payload) } = {}) => {
    begin(name);
    if (!behind) startFresh();
    try {
      return await call();
    } catch (err) {
      const message = friendly(label, err);
      const raw = String(err?.message ?? '');
      // Retrying can't fix a refused permission or a bad input.
      const retry = form || userMessage(raw) ? null : () => run(name, payload, label, { call }).then(apply(name, payload));
      problemSaid.current = message;
      const problem = { message, retry, from: name, form };
      setError((e) => (behind && e && e.from !== name ? e : problem));
      // The Must know list or the turn changed elsewhere: show it as it is now, or there is no way on.
      if (boardIsBehind(raw)) {
        const board = await invoke('getBoard').catch(() => null);
        if (board?.brief) {
          setCardKey(null); // open on the first card not read yet
          showBoard(board);
        }
      }
      return null;
    } finally {
      end(name);
    }
  };

  const NEW_SHIFT = { title: 'The shift has changed', message: 'Read this handover, then take the turn.', retry: null };
  /**
   * The whole board, read again. What the person was doing stays: the tab, and a draft not posted yet. A new
   * shift's handover starts unread, and says so to someone who was reading the last one, or with `say`.
   */
  const showBoard = (result, { say = false } = {}) => {
    const before = latest.current.data;
    const newShift = !!before?.brief && !!result.brief && result.brief.shift.key !== before.brief.shift.key;
    // This shift so far still holds, unless the shift or Plant settings changed.
    const same = !newShift && JSON.stringify(result.settings) === JSON.stringify(before?.settings);
    setData((d) => ({
      ...result,
      setup: result.setup ?? d?.setup ?? null,
      draft: d?.draft ?? null,
      focus: d?.focus ?? result.focus,
      ...(same && d?.current ? { current: d.current } : {}),
    }));
    if (newShift) {
      setCardKey(null);
      setSpoken([]);
      setAutoTranslated(false);
      if (say || (before.myReads?.length && !before.brief.acknowledgement)) setError(NEW_SHIFT);
      if (before.current) readAgain();
    }
    if (result.stale && result.brief) refresh(result.brief.shift.key);
  };

  // What to do with each call's result, so a retry lands in the same place.
  const apply = (name, payload) => (result) => {
    if (!result) return;
    // An answer about a handover that is no longer on screen changes nothing on it.
    const onShown = (change) => setData((d) => (d?.brief?.shift.key === payload.shiftKey ? change(d) : d));
    if (result.board) {
      showBoard(result.board, { say: name === 'acknowledge' });
    } else if (name === 'acknowledge') {
      onShown((d) => ({ ...d, brief: { ...d.brief, acknowledgement: result } }));
    } else if (name === 'giveBackTurn') {
      // `undone: false` is a turn already given back on another screen: nobody has it either way.
      onShown((d) => ({ ...d, brief: { ...d.brief, acknowledgement: null } }));
    } else if (name === 'markRead') {
      onShown((d) => ({ ...d, myReads: result.myReads }));
    } else if (name === 'getBoard') {
      showBoard(result);
    } else {
      // regenerate / saveSettings / leaveNote return only what changed.
      setData((d) => ({ ...d, ...result }));
    }
  };

  const load = () => run('getBoard', undefined, 'loading the board').then(apply('getBoard'));

  /** This shift so far, read again behind whatever the person is doing. */
  const readAgain = async () => {
    const result = await run('currentShift', undefined, 'loading this shift', { behind: true });
    apply('currentShift')(result);
    if (result) setError((e) => (e?.from === 'currentShift' ? null : e));
  };

  // A board left open over a shift change (#261): once a minute it looks at the plant's clock, and only
  // reads the board again when a newer handover is due. Quiet: if that fails, the next look tries again.
  const lookedAt = useRef(0);
  const lookForNewShift = useRef(null);
  lookForNewShift.current = async () => {
    const free = () => !latest.current.calls.length && !latest.current.speaking;
    if (!free() || !handoverIsOld(data?.brief?.shift.key, data?.settings)) return;
    // This computer's clock can be ahead of the server's: then not every minute.
    if (Date.now() - lookedAt.current < 5 * 60 * 1000) return;
    const board = await invoke('getBoard').catch(() => null);
    if (!board) return;
    if (board.brief?.shift.key === latest.current.data?.brief?.shift.key) lookedAt.current = Date.now();
    // Something started in the meantime: the next look takes it up, so no answer lands on the wrong shift.
    else if (board.brief && free()) showBoard(board);
  };
  useEffect(() => {
    const timer = setInterval(() => lookForNewShift.current(), 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  // The board shows the stored handover at once; a stale one is rebuilt here without blocking
  // anything (#87). If the rebuild fails the stored handover stays, with its own "Updated" time.
  const refresh = async (shiftKey) => {
    setRefreshing(true);
    try {
      const result = await invoke('refreshBoard', { shiftKey });
      setData((d) =>
        d?.brief?.shift?.key === result.brief.shift.key
          ? {
              ...d,
              stale: false,
              clock: result.clock,
              // A turn taken while the rebuild ran must not disappear from the screen.
              brief: { ...result.brief, acknowledgement: result.brief.acknowledgement ?? d.brief.acknowledgement },
            }
          : d,
      );
    } catch (err) {
      console.warn('Vicis Works: refreshing the handover failed', err);
    } finally {
      setRefreshing(false);
    }
  };

  // Last hour of a shift: the board opens on End of shift, so load this shift so far for them (#89).
  const focus = data?.focus;
  const hasBrief = !!data?.brief;
  useEffect(() => {
    if (focus === 'end' && hasBrief) readAgain();
  }, [focus, hasBrief]);

  const shiftName = data?.brief?.shift?.name;
  useEffect(() => {
    if (!rovoReady || !shiftName) {
      onAskVicis(null);
      return;
    }
    const ask = async () => {
      try {
        setWatchNotesUntil(Date.now() + 15 * 60 * 1000);
        await rovo.open({ ...VICIS, prompt: `Brief me on the ${shiftName.toLowerCase()} shift that just ended.` });
      } catch (err) {
        console.error('Vicis Works: opening Rovo failed', err);
        setError({ message: "Couldn't open Rovo. Use Ask Rovo in the top bar and pick Vicis.", retry: null });
      }
    };
    onAskVicis(() => ask);
  }, [rovoReady, shiftName]);

  const canSpeak = hasBrief && !data?.needsSetup;
  useEffect(() => {
    onSpeak(canSpeak ? () => () => setSpeaking(true) : null);
  }, [canSpeak]);

  // A reader who picked a language sees the notes in it without pressing Translate each visit.
  // Once per shift and language the server asks the AI; after that it comes from its cache.
  const [autoTranslated, setAutoTranslated] = useState(false);
  const needsTranslation = !!(data?.ai?.limit && data?.myLanguage && data?.brief?.notes?.length && !data?.translation);
  useEffect(() => {
    if (!needsTranslation || autoTranslated || busy) return;
    setAutoTranslated(true);
    invoke('translateNotes', { language: data.myLanguage })
      .then((r) => r && setData((d) => ({ ...d, translation: r.translation, ai: r.ai ?? d.ai })))
      .catch(() => {});
  }, [needsTranslation, autoTranslated, busy]);

  // Read the notes again every 15 seconds while Rovo may be writing one. Quiet: no spinner, no error.
  const readNotes = () =>
    invoke('myNotes')
      .then((r) => r?.myNotes && setData((d) => (d ? { ...d, myNotes: r.myNotes } : d)))
      .catch(() => {});
  useEffect(() => {
    if (!watchNotesUntil) return undefined;
    const timer = setInterval(() => {
      if (Date.now() > watchNotesUntil) {
        clearInterval(timer);
        setWatchNotesUntil(0);
      } else readNotes();
    }, 15000);
    return () => clearInterval(timer);
  }, [watchNotesUntil]);

  useEffect(() => {
    load();
    rovo
      .isEnabled()
      .then((ok) => setRovoReady(!!ok))
      .catch(() => setRovoReady(false));
  }, []);

  if (!data && !error) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Preparing the handover…</Text>
      </Inline>
    );
  }

  if (!data) {
    return (
      <SectionMessage appearance="error" title="Couldn't load the handover">
        <Stack space="space.100">
          <Text>{error.message}</Text>
          <Inline>
            <LoadingButton onClick={load} isLoading={busy === 'getBoard'}>
              Try again
            </LoadingButton>
          </Inline>
        </Stack>
      </SectionMessage>
    );
  }

  const problem = error ? (
    <SectionMessage appearance="warning" title={error.title ?? "That didn't work"}>
      <Stack space="space.100">
        <Text>{error.message}</Text>
        {error.retry ? (
          <Inline>
            <Button onClick={error.retry} isDisabled={!!busy}>
              Try again
            </Button>
          </Inline>
        ) : null}
      </Stack>
    </SectionMessage>
  ) : null;

  if (data.noAccess) {
    return (
      <SectionMessage appearance="warning" title="No access to the plant project">
        <Text>
          The handover comes from the {data.projectKey} Jira project, and you don't have access to it. Ask a Jira admin to
          add you to the project.
        </Text>
      </SectionMessage>
    );
  }

  const isAdmin = !!data.access?.admin;
  const tz = data.clock?.timeZone;
  const aiOn = (data.ai?.limit ?? 0) > 0;

  // No project, or a project that never had an item or a note: show only the setup. A plant in use
  // with nothing open gets the normal board: people still leave notes and take the turn (#173).
  const brief = data.brief;
  const isEmpty =
    !data.needsSetup && !(brief.open ?? []).length && !brief.resolvedThisShift.length && !brief.newThisShift.length &&
    !(brief.notes ?? []).length && !(data.myNotes ?? []).length && !!data.setup && (!data.setup.projectExists || data.setup.used === false);
  if (data.needsSetup || isEmpty) {
    const setup = data.needsSetup ? data : data.setup;
    return (
      <Stack space="space.300">
        <Stack space="space.100">
          <Text>
            Vicis Works builds each shift's handover from the {setup?.projectKey ?? 'PLANT'} Jira project: which lines are
            stopped, what the next shift must know first, and what is still open.
          </Text>
          {isEmpty && setup?.projectExists ? (
            <Text>
              Nothing has been added to {setup.projectKey} yet. To try Vicis Works with a made-up plant, set up the demo data.
            </Text>
          ) : null}
        </Stack>
        {problem}
        <DemoSetup
          projectKey={setup?.projectKey ?? 'PLANT'}
          projectExists={setup?.projectExists ?? !data.needsSetup}
          isAdmin={isAdmin}
          onStart={() => setupDemo('Set up demo data')}
          progress={progress}
          busy={busy}
        />
        {isAdmin ? (
          <OtherProject
            projectKey={setup?.projectKey ?? 'PLANT'}
            busy={busy}
            onSave={async (keys) => {
              const saved = await run('saveSettings', keys, 'saving the project key');
              if (saved) await run('getBoard', undefined, 'loading the board').then(apply('getBoard'));
            }}
          />
        ) : null}
      </Stack>
    );
  }

  const { clock } = data;

  const shiftKey = brief.shift.key;
  // `{ board }` instead of an answer: the shift has changed, so the new handover comes up first (#261).
  const newer = async () => {
    const board = await invoke('getBoard');
    return board.brief?.shift.key === shiftKey ? null : { board };
  };
  /** The server's answer, already on the board. Only the handover that just ended is ever signed. */
  const takeTurn = async () => {
    const payload = { shiftKey };
    const result = await run('acknowledge', payload, 'taking the turn', { call: async () => (await newer()) ?? invoke('acknowledge', payload) });
    apply('acknowledge', payload)(result);
    return result;
  };
  const acknowledge = () => {
    takeTurn();
  };
  const loadCurrent = () => run('currentShift', undefined, 'loading this shift').then(apply('currentShift'));
  const giveBack = async () => {
    const result = await run('giveBackTurn', { shiftKey }, 'giving back the turn');
    apply('giveBackTurn', { shiftKey })(result);
    return result;
  };
  const regenerate = async () => {
    const result = await run('regenerate', undefined, 'checking Jira again', {
      call: async () => {
        const made = await invoke('regenerate');
        // Another shift's handover comes with its own ticks, comments and turn.
        return made.brief.shift.key === shiftKey ? made : { board: await invoke('getBoard') };
      },
    });
    apply('regenerate')(result);
    return result;
  };
  // Photos go straight from the browser to the Jira issue, as the person (#169).
  const addPhotos = async (issueKey, photos) => {
    if (!photos?.length) return { saved: 0, failed: [] };
    begin('uploadPhotos');
    try {
      const result = await uploadPhotos(issueKey, photos);
      // Jira hides attachments below the text, so the report shows them as well. They are saved either way.
      if (result.saved) await invoke('showPhotos', { issueKey }).catch((err) => console.warn('Vicis Works: photos not shown in the report', err?.message ?? err));
      if (result.failed.length) {
        setError({ message: `${plural(result.failed.length, 'photo')} couldn't be added to ${issueKey}. Add ${result.failed.length === 1 ? 'it' : 'them'} on the Jira issue instead.` });
      }
      return result;
    } finally {
      end('uploadPhotos');
    }
  };
  const saveNote = async ({ photos = [], ...note }) => {
    const result = await run('leaveNote', note, 'saving the comment', { form: true });
    if (result) {
      setData((d) => ({
        ...d,
        myNotes: result.myNotes,
        ...(note.drafted ? { draft: null } : {}),
        // Early in a shift it goes with the handover on screen, so it is under Comments there too.
        brief: result.shift === d.brief.shift.label ? { ...d.brief, notes: result.myNotes } : d.brief,
      }));
    }
    if (result && note.issueKey) await addPhotos(note.issueKey, photos);
    // The note is now the latest update on that issue, so "This shift so far" changes.
    if (result && note.issueKey) readAgain();
    return !!result;
  };
  const removeNote = async (note) => {
    const result = await run('removeNote', { at: note.at }, 'removing the comment');
    if (!result) return;
    setData((d) => ({
      ...d,
      ...result,
      // Early in a shift the same notes are also on Start of shift.
      brief: result.notesShift === d.brief.shift.key ? { ...d.brief, notes: result.myNotes } : d.brief,
    }));
  };
  // Draft handover (#106): each new draft gets its own time, so the text box starts from it.
  const draftNote = () =>
    run('draftHandover', undefined, 'drafting the handover', { form: true }).then((result) =>
      apply('draftHandover')(result && { draft: { ...result.draft, at: Date.now() }, ai: result.ai }),
    );
  const postDraft = (text) => saveNote({ text, drafted: true });
  const tidyNote = async (note) => {
    const result = await run('tidyNote', note, 'tidying the comment', { form: true });
    if (!result) return null;
    setData((d) => ({ ...d, ai: result.ai }));
    return result.tidy;
  };
  const translate = async (language) => {
    const result = await run('translateNotes', { language }, 'translating the comments', { form: true });
    if (result) setData((d) => ({ ...d, translation: result.translation, myLanguage: result.myLanguage, ai: result.ai ?? d.ai }));
  };
  const discardDraft = () => setData((d) => ({ ...d, draft: null }));
  /** `keepForm`: said by voice, so a report half typed on the board stays open. */
  const createItem = async ({ photos = [], ...item }, { keepForm = false } = {}) => {
    const result = await run('createItem', item, 'reporting the problem', { form: true });
    if (!result) return null;
    const { saved } = await addPhotos(result.key, photos);
    if (!keepForm) setAdding(null);
    setAdded({ ...result, photos: saved });
    // The Open problems tab is live, so the new card shows once this shift is read again.
    readAgain();
    return result;
  };
  const saveSettings = async (settings) => {
    setSavedAt(null);
    const result = await run('saveSettings', settings, 'saving Plant settings', { form: true });
    // New time zone or project: load the board again (the server has already rebuilt the handover).
    if (!result) return;
    setSavedAt(Date.now());
    await run('getBoard', undefined, 'loading the board').then(apply('getBoard'));
  };


  const { counts } = brief;
  const mustKnow = brief.mustKnow ?? [];
  const myReads = new Set(data.myReads ?? []);
  const readCount = mustKnow.filter((i) => myReads.has(i.key)).length;
  const taken = !!brief.acknowledgement;
  // Early in a shift, new notes still join the handover on screen (the server's noteShift).
  const notesHandedOver = data.notesShift === brief.shift.key;

  const toggleRead = async (issueKey, read) => {
    // Tick at once; the server's answer then becomes the truth (or the tick is undone on failure).
    const flip = (on) => (d) => {
      if (d.brief.shift.key !== shiftKey) return d;
      const keys = new Set(d.myReads ?? []);
      if (on) keys.add(issueKey);
      else keys.delete(issueKey);
      return { ...d, myReads: [...keys] };
    };
    // Here and not when the save starts: a tick waiting its turn must not clear why the one before it failed.
    startFresh();
    setData(flip(read));
    // One save at a time (#187): each save rewrites the whole list, so two at once could lose a tick.
    // The server's list is shown only after the last one, so a tick still waiting is not undone.
    const save = (saving.current.last ?? Promise.resolve()).then(() =>
      run('markRead', { shiftKey, issueKey, read }, 'saving the tick', { behind: true }),
    );
    saving.current.last = save;
    const result = await save;
    if (!result) setData(flip(!read));
    else if (saving.current.last === save) apply('markRead', { shiftKey })(result);
    return !!result;
  };

  // Every open item once, in the board's order: Must know first, then the rest.
  const seen = new Set();
  const openItems = [...mustKnow, ...(brief.carryOvers ?? []), ...(brief.open ?? [])].filter((i) =>
    seen.has(i.key) ? false : seen.add(i.key),
  );
  const closed = brief.resolvedThisShift ?? [];

  // The Open problems tab shows the floor as it is now (this shift so far) once that has loaded; until
  // then, as it was handed over.
  const live = data.current;
  const lineItems = live ? live.open ?? [] : openItems;
  const lineStatus = live ? live.lines : brief.lines;
  // The lines in Plant settings, and any other line with an open problem.
  const plantLines = [...new Set([...(data.settings?.lines ?? []), ...(lineStatus ?? []).map((l) => l.line)])].filter((n) => n && n !== 'No line');
  // The machines that head each column: those with an open problem, the most urgent one first. A line
  // with nothing open shows the machines just fixed on it.
  const machines = {};
  const addMachines = (list, skip = {}) => {
    for (const i of list) {
      if (!i.line || i.line === 'No line' || !i.machine || skip[i.line]) continue;
      if (!machines[i.line]?.includes(i.machine)) (machines[i.line] ??= []).push(i.machine);
    }
  };
  addMachines(sortItems(lineItems));
  addMachines([...closed, ...(live?.resolvedThisShift ?? [])], { ...machines });
  // New report opens the form on the right; "+ New report" on a column starts it on that line.
  const openAdd = (line) => {
    setAdded(null);
    setAdding({ line, n: Date.now() });
  };

  // Must know goes in the right panel, above Take the turn (#249). With nothing else to read on the left
  // (no photos, comments or fixes), it stays there, so half the page isn't empty.
  const leftHasMore = !!brief.notes?.length || !!closed.length || [...openItems, ...closed].some((i) => i.photos?.length);
  const cardsRight = twoPanels && leftHasMore;
  const mustKnowPart = (
    <Stack space="space.150">
      {mustKnow.length && twoPanels ? null : <Heading size="medium">Must know</Heading>}
      {mustKnow.length && twoPanels ? (
        // On a computer, one card at a time (#249); on a phone, the list that scrolls.
        <MustKnowCards items={mustKnow} reads={myReads} cardKey={cardKey} onCard={setCardKey} onToggle={taken ? null : toggleRead} />
      ) : mustKnow.length ? (
        mustKnow.map((i, n) => <MustKnowItem key={i.key} issue={i} rank={n + 1} checked={myReads.has(i.key)} onToggle={taken ? null : toggleRead} />)
      ) : (
        <Text>Nothing open. A quiet shift.</Text>
      )}
      {/* Below the photos, the person's part is out of sight, so the same button follows the last tick (#208). */}
      {!cardsRight && !taken && mustKnow.length && readCount >= mustKnow.length ? (
        <LoadingButton appearance="primary" shouldFitContainer onClick={acknowledge} isLoading={busy === 'acknowledge'} isDisabled={!!busy}>
          Take the turn
        </LoadingButton>
      ) : null}
      {!cardsRight && taken && mustKnow.length ? (
        <Text>
          <Strong>{data.me && brief.acknowledgement?.accountId === data.me ? "You're in charge. Have a good shift." : 'Turn taken.'}</Strong>
        </Text>
      ) : null}
      {brief.limitNote ? <Text size="small" color="color.text.subtle">{brief.limitNote}</Text> : null}
    </Stack>
  );

  // Settings: the form on the left, every button in one box on the right. Someone with nothing to fill in
  // gets the box on the left, so it isn't alone beside an empty page.
  const canSet = !!(isAdmin && data.settings);
  const settingsLeft = canSet || rovoReady === false;
  const settingsActions = (
    <SettingsActions
      brief={brief}
      clock={clock}
      timeZone={tz}
      isAdmin={canSet}
      canSave={canSet && twoPanels}
      seedCount={canSet ? data.setup?.seedCount ?? 0 : 0}
      onSave={() => settingsSaver.current?.()}
      savedAt={savedAt}
      onRefresh={regenerate}
      onReset={() => setupDemo('Reset demo story')}
      busy={busy}
      progress={progress}
    />
  );

  const tabs = [
    {
      id: 'start',
      label: taken || !mustKnow.length ? 'Start of shift' : `Start of shift (${readCount}/${mustKnow.length})`,
      // Four full names don't fit across a narrow window.
      short: taken || !mustKnow.length ? 'Start' : `Start (${readCount}/${mustKnow.length})`,
      panel: (
        <TwoPanel
          photos={<PhotoSection issues={[...openItems, ...closed]} />}
          above={cardsRight ? mustKnowPart : null}
          read={cardsRight ? null : mustKnowPart}
          more={
            <>
              <HandoverNotes
                notes={brief.notes}
                timeZone={tz}
                translation={data.translation?.shiftKey === brief.shift.key ? data.translation : null}
              />
              {closed.length ? (
                <Section title="Fixed" count={closed.length}>
                  <Text size="small" color="color.text.subtle">
                    Already closed. A fix can change how a machine should run.
                  </Text>
                  {closed.map((i) => (
                    <Stack key={i.key} space="space.050">
                      <Inline space="space.100" alignBlock="center" shouldWrap>
                        <IssueLink issueKey={i.key} url={i.url} />
                        <Text>{i.summary}</Text>
                      </Inline>
                      {i.lastComment ? <NoteLine label="How:" comment={i.lastComment} /> : null}
                    </Stack>
                  ))}
                </Section>
              ) : null}
            </>
          }
          act={
            <Stack space="space.200">
              <Acknowledge
                brief={brief}
                me={data.me}
                onAck={acknowledge}
                onGiveBack={giveBack}
                busy={busy}
                timeZone={tz}
                items={mustKnow}
                reads={myReads}
              />
              {aiOn ? (
                <ReadInLanguage
                  notes={brief.notes}
                  languages={data.languages}
                  myLanguage={data.myLanguage}
                  translation={data.translation?.shiftKey === brief.shift.key ? data.translation : null}
                  onTranslate={translate}
                  busy={busy}
                />
              ) : null}
            </Stack>
          }
        />
      ),
    },
    {
      id: 'lines',
      label: `Open problems (${lineItems.length})`,
      short: `Problems (${lineItems.length})`,
      panel: (
        <TwoPanel
          actLabel="New report"
          read={
            <Stack space="space.150">
              {added ? (
                <SectionMessage appearance="success" title="Added">
                  <Text>
                    <IssueLink inText issueKey={added.key} url={added.url} />{' '}
                    {`${added.title} is on ${added.line}${added.photos ? `, with ${plural(added.photos, 'photo')}` : ''}. It will be in the next handover.`}
                  </Text>
                </SectionMessage>
              ) : null}
              {!live && brief.storedTrim?.dropped ? (
                <Text size="small" color="color.text.subtle">
                  {`${brief.storedTrim.dropped} lower-ranked items are not in the saved handover (it was too big to keep whole). They appear here once the live view loads.`}
                </Text>
              ) : null}
              {(live ?? brief).limitNote ? (
                <Text size="small" color="color.text.subtle">{(live ?? brief).limitNote}</Text>
              ) : null}
              <LineBoard lines={lineStatus} items={lineItems} machines={machines} live={!!live} canAdd={plantLines} onAdd={openAdd} adding={!!adding} busy={!!busy} loading={!live && calls.includes('currentShift')} asked={asked} />
            </Stack>
          }
          act={
            adding ? (
              <AddItem
                key={`add-${adding.n}`}
                lines={plantLines}
                defaultLine={adding.line ?? null}
                onClose={() => setAdding(null)}
                onCreate={createItem}
                busy={busy}
              />
            ) : null
          }
        />
      ),
    },
    {
      id: 'end',
      label: 'End of shift',
      short: 'End',
      panel: (
        <TwoPanel
          photos={
              <PhotoSection
                issues={data.current ? [...(data.current.mustKnow ?? []), ...(data.current.open ?? []), ...(data.current.resolvedThisShift ?? [])] : [...openItems, ...closed]}
              />
          }
          read={<ShiftSoFar current={data.current} onLoad={loadCurrent} busy={busy} />}
          more={
              <LeftForNext
                notes={data.myNotes}
                timeZone={tz}
                me={data.me}
                signed={notesHandedOver && taken}
                savedCopy={notesHandedOver && !!brief.confluenceUrl}
                onRemove={removeNote}
                busy={busy}
              />
          }
          act={
            <Stack space="space.200">
              <Text size="small" color="color.text.subtle">{`Your comments go to the ${data.notesFor ?? clock.next.label}.`}</Text>
              <WriteHandover
                onSave={saveNote}
                onTidy={tidyNote}
                busy={busy}
                issues={(live ?? brief).open ?? []}
                aiOn={aiOn}
                draft={
                  <DraftHandover draft={data.draft} onDraft={draftNote} onPost={postDraft} onDiscard={discardDraft} busy={busy} aiOn={aiOn} />
                }
              />
            </Stack>
          }
        />
      ),
    },
    {
      // Everything that isn't part of handing over: keeping the board up to date, the saved copies,
      // and (for Jira admins) the plant's own settings. One place, so the other tabs stay about the shift.
      id: 'settings',
      label: 'Settings',
      panel: (
        <TwoPanel
          read={
            <Stack space="space.300">
              {settingsLeft ? null : <Box xcss={partPane(partWidth)}>{settingsActions}</Box>}
              {canSet ? (
                <PlantSettings
                  settings={data.settings}
                  clock={clock}
                  ai={data.ai}
                  onSave={saveSettings}
                  saver={settingsSaver}
                  busy={busy}
                  progress={progress}
                  savedAt={savedAt}
                />
              ) : null}
              {rovoReady === false ? (
                <Section title="Ask Vicis">
                  <Text>
                    Ask Vicis needs Rovo, Atlassian's AI assistant, which is not turned on for this site. Ask a site admin to turn
                    it on. Everything else on the board works without it.
                  </Text>
                </Section>
              ) : null}
            </Stack>
          }
          act={settingsLeft ? settingsActions : null}
        />
      ),
    },
  ];

  const startTab = data.focus === 'end' ? Math.max(0, tabs.findIndex((t) => t.id === 'end')) : 0;
  const openTab = (index) => {
    setTabAt(index);
    // End of shift and Open problems both show this shift so far: read it again when it's over a minute old.
    if (['end', 'lines'].includes(tabs[index]?.id) && !calls.includes('currentShift') && !(Date.now() - new Date(data.current?.generatedAt ?? 0) < 60000)) readAgain();
    // Notes may have been left elsewhere (Rovo, another tab) since the board loaded.
    if (tabs[index]?.id === 'end') readNotes();
    // Settings needs the demo issue count for Reset demo story; it isn't loaded with the board.
    if (tabs[index]?.id === 'settings' && isAdmin && !data.setup) {
      invoke('setupStatus')
        .then((r) => setData((d) => ({ ...d, setup: r.setup })))
        .catch((err) => console.warn('Vicis Works: reading the demo status failed', err));
    }
  };
  const openTabId = (id) => openTab(tabs.findIndex((t) => t.id === id));

  // ── Voice (#232): the popup's rules read this, and each thing said is done by the same functions
  // the buttons use, so Jira's permissions and the read-and-sign check apply in the same way. ──
  const speakItems = [...new Map([...lineItems, ...openItems].map((i) => [i.key, i])).values()];
  const mine = taken && !!data.me && brief.acknowledgement?.accountId === data.me;
  const voiceBoard = {
    projectKey: data.settings?.projectKey ?? mustKnow[0]?.key?.replace(/-\d+$/, '') ?? speakItems[0]?.key?.replace(/-\d+$/, '') ?? 'PLANT',
    items: speakItems.map((i) => ({ key: i.key, summary: i.summary, machine: i.machine ?? '', line: i.line ?? '' })),
    machines: [...new Set(speakItems.map((i) => i.machine).filter(Boolean))],
    lines: plantLines,
    mustKnow: mustKnow.map((i) => i.key),
    reads: [...myReads],
    taken,
    mine,
    canAsk: !!rovoReady,
  };
  const VOICE = {
    comment: async (a) => (await saveNote({ text: a.text, issueKey: a.issueKey })) && `Comment added to ${a.issueKey}.`,
    note: async (a) => (await saveNote({ text: a.text })) && 'Comment saved for the next shift.',
    report: async (a) => {
      const made = await createItem(a.report, { keepForm: true });
      return made && `${made.key} reported on ${made.line}.`;
    },
    read: async (a) => (await toggleRead(a.issueKey, true)) && `${a.issueKey} marked as read.`,
    turn: async () => {
      const result = await takeTurn();
      if (result?.board) return { ok: false, message: `${NEW_SHIFT.title}. ${NEW_SHIFT.message}` };
      return result && turnSaid(result, data.me);
    },
    back: async () => {
      const result = await giveBack();
      return result && backSaid(result);
    },
    refresh: async () => (await regenerate()) && 'Jira checked again.',
    show: (a) => {
      openTabId('lines');
      setAsked({ find: a.find });
      return 'Shown on Open problems.';
    },
    tab: (a) => {
      openTabId(a.tab);
      return 'Opened.';
    },
    draft: () => {
      openTabId('end');
      // A draft someone has changed is theirs: a new one would replace their words.
      if (data.draft && kept.get(`draft:${data.draft.at}`, data.draft.text) !== data.draft.text) {
        return { ok: false, message: 'You have a draft on End of shift. Post or discard it first.' };
      }
      draftNote();
      return 'The draft opens on End of shift.';
    },
    ask: async (a) => {
      setWatchNotesUntil(Date.now() + 15 * 60 * 1000);
      await rovo.open({ ...VICIS, prompt: a.text });
      return 'Vicis opens beside the board.';
    },
  };
  const voiceDo = async (action) => {
    problemSaid.current = null;
    try {
      const said = await VOICE[action?.kind]?.(action);
      if (said) return typeof said === 'string' ? { ok: true, message: said } : said;
    } catch (err) {
      problemSaid.current = friendly('doing what was said', err);
    }
    // The popup shows the problem, so the board doesn't show it a second time.
    setError(null);
    return { ok: false, message: problemSaid.current ?? "That didn't work. Try again, or do it on the board." };
  };

  const formBelow = mobile && !!error?.form;
  return (
    <Stack space="space.300">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>
          Handed over from the <Strong>{whole(brief.shift.label)}</Strong>
        </Text>
        {counts.safety ? <Lozenge appearance="removed">{plural(counts.safety, 'safety issue')}</Lozenge> : null}
      </Inline>
      {refreshing ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text size="small" color="color.text.subtle">
            {`Checking Jira for changes since ${formatTime(brief.generatedAt, tz)}…`}
          </Text>
        </Inline>
      ) : null}

      {/* On a phone a form runs long, so its own problem shows under it, beside its button (#261). */}
      {formBelow ? null : problem}

      {spoken.length ? (
        <SectionMessage appearance="success" title="Done">
          {spoken.map((m, i) => (
            <Text key={i}>{m}</Text>
          ))}
        </SectionMessage>
      ) : null}

      {speaking ? (
        <VoicePopup
          board={voiceBoard}
          onDo={voiceDo}
          onClose={(did) => {
            setSpeaking(false);
            setSpoken(did);
          }}
        />
      ) : null}

      {/* Views of the same handover, one per job, instead of one long page. Panels stay mounted,
          so a half-written note survives a look at the board. */}
      <Tabs
        id="vicis-views"
        shouldUnmountTabPanelOnChange={false}
        selected={tabAt ?? startTab}
        onChange={openTab}
      >
        <TabList>
          {tabs.map((t) => (
            <Tab key={t.id}>{(shortTabs && t.short) || t.label}</Tab>
          ))}
        </TabList>
        {tabs.map((t) => (
          <TabPanel key={t.id}>
            <Box xcss={tabBody}>{t.panel}</Box>
          </TabPanel>
        ))}
      </Tabs>
      {formBelow ? problem : null}
    </Stack>
  );
}

/**
 * As a tab in a Jira space (#267), the board shows in every space. In one that isn't the plant's, one line
 * says which space it is for. The board itself is the same everywhere.
 */
function OtherSpace({ space, plant }) {
  if (!space || !plant || space === plant) return null;
  return (
    <SectionMessage appearance="information">
      <Text>
        This board is for the {plant} space, not {space}. <Link href={`/browse/${plant}`}>Open {plant}</Link>
      </Text>
    </SectionMessage>
  );
}

/** The page frame: the header on every screen, with Ask Vicis once there is a handover to ask about. */
function Root() {
  const [askVicis, setAskVicis] = useState(null);
  const [speak, setSpeak] = useState(null);
  const [space, setSpace] = useState(null); // the Jira space this tab is open in, if it is one
  const [plant, setPlant] = useState(null);
  useEffect(() => {
    view
      .getContext()
      .then((c) => setSpace(c?.extension?.type === 'jira:projectPage' ? c.extension.project?.key ?? null : null))
      .catch(() => setSpace(null));
  }, []);
  return (
    <Stack space="space.300">
      <PageHeader onAskVicis={askVicis} onSpeak={speak} />
      <OtherSpace space={space} plant={plant} />
      <App onAskVicis={setAskVicis} onSpeak={setSpeak} onPlant={setPlant} />
      {/* Footer under every tab: the same one line as the README, landing page and Devpost (#126). */}
      <Inline alignInline="center">
        <Text size="small" color="color.text.subtlest">
          Shift handover for factory lines. The next supervisor knows what matters before taking over.{' '}
          <Link href={`${SITE}/`} openNewTab>Visit our website</Link>
        </Text>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Inline alignInline="center">
      <Box xcss={page}>
        <LayoutProvider>
          <Root />
        </LayoutProvider>
      </Box>
    </Inline>
  </React.StrictMode>,
);
