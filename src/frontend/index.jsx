import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Label,
  Inline,
  Link,
  LinkButton,
  LoadingButton,
  Lozenge,
  Popup,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const CATEGORY_LABEL = {
  safety: 'Safety',
  'line-down': 'Line down',
  'quality-hold': 'Quality hold',
  breakdown: 'Breakdown',
  task: 'Task',
};

// The only categories that get a coloured tag on the board.
const URGENT = new Set(['safety', 'line-down']);

// The board reads in one column: wider than this and the eye has to travel across the screen.
// Centred in Jira's content area, which narrows when the sidebar or Rovo panel opens, so the
// column moves with them.
// The basic layout has no page margin of its own, so the column brings its own top and bottom space.
const page = xcss({ width: '100%', maxWidth: '760px', paddingBlock: 'space.400' });

// A running line needs no colour; only stopped and watch lines should catch the eye.
const LINE_APPEARANCE = { red: 'removed', amber: 'moved', green: 'default' };
const LINE_WORD = { red: 'Stopped', amber: 'Watch', green: 'Running' };

// Must match the rovo:agent module in manifest.yml.
const VICIS = { type: 'forge', agentKey: 'vicis-agent', agentName: 'Vicis' };

const card = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});

const lineCard = xcss({
  padding: 'space.150',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
  minWidth: '200px',
  maxWidth: '240px',
});

// Times are shown in the plant's time zone (Plant settings), not the viewer's.
const formatTime = (iso, timeZone = 'Asia/Kuala_Lumpur') =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Messages the app writes for people (validation, permissions): show them as they are.
const USER_ERRORS =
  /(Only a Jira admin|Only .+ can give back|can't add comments|don't have access|Keep the note under|is not an issue key|only adds notes to|There is no issue|The note is empty|is not a time zone|is not a Jira project key|at least one|Adding the note to)/;
function userMessage(msg) {
  const m = msg.match(USER_ERRORS);
  if (!m) return null;
  // Keep the sentence that holds the match, without any "Error:" prefix from the bridge.
  // Drop what the bridge puts in front ("There was an error invoking the function - ", "Error: ").
  return msg.replace(/^[\s\S]*?(error invoking the function\s*-\s*|Error:\s*)/i, '').trim();
}

/** Plain words for the supervisor; the raw error goes to the browser console. */
function friendly(action, err) {
  console.error(`Vicis Works: ${action} failed`, err);
  const msg = String(err?.message ?? err ?? '');
  const own = userMessage(msg);
  if (own) return own;
  if (/Unknown shift/i.test(msg)) return "That shift's handover is no longer available. Reload the board and try again.";
  if (/\b(401|403)\b|permission|scope/i.test(msg)) return "Vicis Works doesn't have permission to read this Jira project.";
  if (/\b(5\d\d)\b|timed? ?out|network|fetch/i.test(msg)) return 'Jira is not responding right now. Try again in a moment.';
  return "Something went wrong talking to Jira. Try again, and if it keeps happening, check the app's logs.";
}


function ageText(issue) {
  if (issue.isNew ?? issue.shiftsOpen <= 1) return 'new this shift';
  return `open ${plural(issue.shiftsOpen, 'shift')}`;
}

function IssueRow({ issue, rank, showAge = true, quietText = 'No update last shift' }) {
  // One coloured tag per row at most (safety and line-down only); everything else is plain grey text.
  const urgent = URGENT.has(issue.category);
  const meta = [
    !urgent && (CATEGORY_LABEL[issue.category] ?? 'Task'),
    issue.line,
    issue.machine,
    showAge && issue.shiftsOpen != null ? ageText(issue) : null,
    issue.assignee && `owner ${issue.assignee}`,
    issue.quiet && quietText.toLowerCase(),
    issue.done && 'fixed since handover',
  ];
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {rank ? <Strong>{rank}.</Strong> : null}
        {urgent ? <Lozenge appearance="removed">{CATEGORY_LABEL[issue.category]}</Lozenge> : null}
        <Link href={issue.url} openNewTab>
          {issue.key}
        </Link>
        <Text>{issue.summary}</Text>
      </Inline>
      <Text size="small" color="color.text.subtle">
        {meta.filter(Boolean).join(' · ')}
      </Text>
      {issue.lastComment ? (
        <Text size="small">
          <Strong>Latest note:</Strong> {issue.lastComment}
        </Text>
      ) : null}
      {issue.seenBefore ? <SeenBefore memory={issue.seenBefore} machine={issue.machine} /> : null}
    </Stack>
  );
}

const memoryBox = xcss({
  padding: 'space.100',
  borderRadius: 'border.radius.100',
  backgroundColor: 'color.background.accent.blue.subtlest',
});

/** Plant memory: this machine has failed before, and this is how it was fixed. */
function SeenBefore({ memory, machine }) {
  const { last, count, days } = memory;
  return (
    <Box xcss={memoryBox}>
      <Stack space="space.050">
        <Text size="small">
          <Strong>Happened before:</Strong> {machine} had this {count === 1 ? 'once' : `${count} times`} in the last {days} days. Last
          time:{' '}
          <Link href={last.url} openNewTab>
            {last.key}
          </Link>{' '}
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

function Lines({ lines }) {
  return (
    <Inline space="space.150" shouldWrap>
      {lines.map((l) => (
        <Box key={l.line} xcss={lineCard}>
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center" spread="space-between">
              <Strong>{l.line}</Strong>
              {/* One tag per line: a safety issue outranks the running status. */}
              <Lozenge appearance={l.safety ? 'removed' : LINE_APPEARANCE[l.status]}>
                {l.safety ? 'Safety' : LINE_WORD[l.status]}
              </Lozenge>
            </Inline>
            <Text size="small">{l.headline}</Text>
          </Stack>
        </Box>
      ))}
    </Inline>
  );
}

function Section({ title, count, children }) {
  return (
    <Box xcss={card}>
      <Stack space="space.200">
        <Inline space="space.100" alignBlock="center">
          <Heading size="medium">{title}</Heading>
          {count ? <Lozenge>{String(count)}</Lozenge> : null}
        </Inline>
        {children}
      </Stack>
    </Box>
  );
}

/** What the outgoing supervisor wrote for this shift's handover (board or Vicis). */
function HandoverNotes({ notes, timeZone }) {
  if (!notes?.length) return null;
  return (
    <Section title="From the outgoing supervisor" count={notes.length}>
      {notes.map((n) => (
        <Stack key={n.at} space="space.025">
          <Text>{n.text}</Text>
          <Text size="small" color="color.text.subtle">
            {[n.by, formatTime(n.at, timeZone), n.issueKey && `about ${n.issueKey}`].filter(Boolean).join(' · ')}
          </Text>
        </Stack>
      ))}
    </Section>
  );
}

/** The outgoing side of the handover: notes for the shift that comes next. */
function LeaveNote({ notesFor, myNotes, onSave, busy, soFar, issues = [] }) {
  // Uncontrolled fields: UI Kit's controlled inputs drop keystrokes during the round trip.
  // After a save, a new key remounts them empty.
  const [text, setText] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [formKey, setFormKey] = useState(0);
  const save = async () => {
    const ok = await onSave({ text, issueKey: issueKey.trim() || undefined });
    if (ok) {
      setText('');
      setIssueKey('');
      setFormKey((k) => k + 1);
    }
  };
  return (
    <Section title="Leaving at the end of this shift?" count={myNotes?.length || null}>
      <Text size="small" color="color.text.subtle">
        Your notes go with the handover for the {notesFor}. Pick an open item to also post the note on that issue,
        signed with your name.
      </Text>
      {(myNotes ?? []).map((n) => (
        <Text key={n.at} size="small">
          <Strong>{n.by}:</Strong> {n.text}
          {n.issueKey ? ` (on ${n.issueKey})` : ''}
        </Text>
      ))}
      {soFar}
      <Stack space="space.100">
        <Label labelFor="vicis-note">Note for the next shift</Label>
        <TextArea
          key={`note-${formKey}`}
          id="vicis-note"
          maxLength={500}
          placeholder="e.g. Stores promised the PP top-up by 16:00. Check dryer 2 before then."
          onChange={(e) => setText(e.target.value)}
        />
        <Label labelFor="vicis-note-issue">About an open item (optional, also posted on the issue)</Label>
        <Inline space="space.100" alignBlock="center">
          <Box xcss={{ minWidth: '320px' }}>
            <Select
              key={`issue-${formKey}`}
              inputId="vicis-note-issue"
              isClearable
              placeholder="Pick an open item"
              options={issues.map((i) => ({ label: `${i.key} ${i.summary}`.slice(0, 80), value: i.key }))}
              onChange={(o) => setIssueKey(o?.value ?? '')}
            />
          </Box>
          <LoadingButton onClick={save} isLoading={busy === 'leaveNote'} isDisabled={!!busy || !text.trim()}>
            Leave note
          </LoadingButton>
        </Inline>
      </Stack>
    </Section>
  );
}

/** The outgoing side: what the handover for the shift in progress will contain so far. */
function ShiftSoFar({ current, onLoad, busy, timeZone }) {
  if (!current) {
    return (
      <Inline>
        <LoadingButton onClick={onLoad} isLoading={busy === 'currentShift'} isDisabled={!!busy}>
          Show this shift so far
        </LoadingButton>
      </Inline>
    );
  }
  const raised = current.newThisShift ?? [];
  const closed = current.resolvedThisShift ?? [];
  return (
    <Stack space="space.150">
      <Text size="small" color="color.text.subtle">
        {`${current.shift.label} so far, as the next shift will see it at ${formatTime(current.endsAt, timeZone)}. `}
        {`${raised.length} raised, ${closed.length} closed, ${current.gaps?.length ?? 0} carried in with no update yet.`}
      </Text>
      {(current.mustKnow ?? []).map((i, n) => (
        <IssueRow key={i.key} issue={i} rank={n + 1} quietText="No update yet this shift" />
      ))}
      {current.gaps?.length ? (
        <Text size="small">
          <Strong>No update yet this shift:</Strong> {current.gaps.map((g) => `${g.key} ${g.summary}`).join('; ')}
        </Text>
      ) : null}
      <Inline>
        <Button appearance="subtle" onClick={onLoad} isDisabled={!!busy}>
          Refresh
        </Button>
      </Inline>
    </Stack>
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

function PlantSettings({ settings, clock, seedCount, onSave, onReset, busy, progress }) {
  const [timeZone, setTimeZone] = useState(settings.timeZone ?? '');
  const [projectKey, setProjectKey] = useState(settings.projectKey ?? '');
  const [spaceKey, setSpaceKey] = useState(settings.confluenceSpaceKey ?? '');
  const options = zoneOptions(settings.timeZone);
  const [lines, setLines] = useState((settings.lines ?? []).join(', '));
  const [pattern, setPattern] = useState(settings.shiftPattern ?? '3x8');
  const [firstStart, setFirstStart] = useState(settings.firstShiftStart ?? 7);
  const [ownLabels, setOwnLabels] = useState(settings.categoryLabels ?? '');
  const patternOptions = [
    { label: 'Three 8-hour shifts', value: '3x8' },
    { label: 'Two 12-hour shifts', value: '2x12' },
  ];
  const hourOptions = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, value: h }));
  // Closed by default: the supervisor reading the handover never needs these fields.
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Inline>
        <Button appearance="subtle" onClick={() => setOpen(true)}>
          Plant settings (Jira admins)
        </Button>
      </Inline>
    );
  }
  return (
    <Section title="Plant settings">
      <Text size="small" color="color.text.subtle">
        Only Jira admins see this. Shifts follow the plant's time zone, now {clock.zone}.
      </Text>
      <Stack space="space.100">
        <Label labelFor="vicis-tz">Time zone</Label>
        <Select
          inputId="vicis-tz"
          options={options}
          defaultValue={options.find((o) => o.value === settings.timeZone)}
          onChange={(opt) => setTimeZone(opt?.value ?? '')}
        />
        <Label labelFor="vicis-pattern">Shift pattern</Label>
        <Select
          inputId="vicis-pattern"
          options={patternOptions}
          defaultValue={patternOptions.find((o) => o.value === pattern)}
          onChange={(opt) => setPattern(opt?.value ?? '3x8')}
        />
        <Label labelFor="vicis-first">First shift of the day starts at</Label>
        <Select
          inputId="vicis-first"
          options={hourOptions}
          defaultValue={hourOptions.find((o) => o.value === firstStart)}
          onChange={(opt) => setFirstStart(opt?.value ?? 7)}
        />
        <Label labelFor="vicis-project">Jira project key</Label>
        <Textfield id="vicis-project" defaultValue={settings.projectKey ?? ''} onChange={(e) => setProjectKey(e.target.value)} />
        <Label labelFor="vicis-space">Confluence space key (handover pages and known fixes)</Label>
        <Textfield id="vicis-space" defaultValue={settings.confluenceSpaceKey ?? ''} onChange={(e) => setSpaceKey(e.target.value)} />
        <Label labelFor="vicis-lines">Production lines (Jira components, comma-separated)</Label>
        <Textfield id="vicis-lines" defaultValue={(settings.lines ?? []).join(', ')} onChange={(e) => setLines(e.target.value)} />
        <Label labelFor="vicis-labels">Your own labels (optional)</Label>
        <Textfield
          id="vicis-labels"
          defaultValue={settings.categoryLabels ?? ''}
          placeholder="safety: hse, near-miss; line-down: stoppage; breakdown: mech-fault"
          onChange={(e) => setOwnLabels(e.target.value)}
        />
        <Text size="small" color="color.text.subtle">
          Issues with these labels (or issue types) count as safety, line-down, quality-hold or breakdown, as well as
          the built-in labels. Machines are labels that start with machine-, e.g. machine-moulder-07.
        </Text>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <LoadingButton
            onClick={() =>
              onSave({ timeZone, projectKey, confluenceSpaceKey: spaceKey, lines, shiftPattern: pattern, firstShiftStart: firstStart, categoryLabels: ownLabels })
            }
            isLoading={busy === 'saveSettings'}
            isDisabled={!!busy}
          >
            Save settings
          </LoadingButton>
          {seedCount ? (
            <LoadingButton appearance="subtle" onClick={onReset} isLoading={busy === 'demoSetup'} isDisabled={!!busy}>
              Reset demo story
            </LoadingButton>
          ) : null}
          {progress ? <Text>{progress}</Text> : null}
        </Inline>
        {seedCount ? (
          <Text size="small" color="color.text.subtle">
            Reset demo story deletes the {seedCount} demo issues, with any comments added to them, and creates them
            again around the shift that just ended. Other issues are not touched.
          </Text>
        ) : null}
      </Stack>
    </Section>
  );
}

const helpPanel = xcss({ padding: 'space.200', maxWidth: '380px' });

/** The help panel: what each of the two supervisors does here, and what the board shows. */
function HelpContent() {
  return (
    <Box xcss={helpPanel}>
      <Stack space="space.200">
        <Stack space="space.050">
          <Strong>Starting your shift?</Strong>
          <Text>1. Read Must know: the three things to deal with first.</Text>
          <Text>2. Ask Vicis about anything that isn't clear.</Text>
          <Text>3. Click Take the turn, near the bottom, so everyone knows you're in charge.</Text>
        </Stack>
        <Stack space="space.050">
          <Strong>Ending your shift?</Strong>
          <Text>Leave a note for the next shift at the bottom of the page. Pick an open item to post it on that issue too.</Text>
        </Stack>
        <Stack space="space.050">
          <Strong>What the board shows</Strong>
          <Text>Lines: each line is Running, Watch or Stopped. Safety is marked in red.</Text>
          <Text>Must know: ranked by plain rules, safety first.</Text>
          <Text>Happened before: how the same problem on that machine was fixed last time.</Text>
          <Text>The board builds itself when each shift ends; nobody has to fill it in.</Text>
        </Stack>
      </Stack>
    </Box>
  );
}

/** Page title and help, at the top of the centred column on every screen of the board. */
function PageHeader() {
  const [open, setOpen] = useState(false);
  return (
    <Inline spread="space-between" alignBlock="center">
      <Heading size="large">Vicis Works · Shift Board</Heading>
      <Popup
        isOpen={open}
        onClose={() => setOpen(false)}
        placement="bottom-end"
        label="What to do on this page"
        content={() => <HelpContent />}
        trigger={() => (
          <Button isSelected={open} onClick={() => setOpen(!open)}>
            What do I do here?
          </Button>
        )}
      />
    </Inline>
  );
}

function Acknowledge({ brief, me, onAck, onGiveBack, busy, timeZone }) {
  const ack = brief.acknowledgement;
  if (ack) {
    return (
      <SectionMessage appearance="success" title="Turn taken">
        <Stack space="space.100">
          <Text>
            {ack.displayName} took over at {formatTime(ack.at, timeZone)}.
          </Text>
          {me && ack.accountId === me ? (
            <Inline>
              <LoadingButton appearance="subtle" onClick={onGiveBack} isLoading={busy === 'giveBackTurn'} isDisabled={!!busy}>
                Took it by mistake? Give it back
              </LoadingButton>
            </Inline>
          ) : null}
        </Stack>
      </SectionMessage>
    );
  }
  return (
    <SectionMessage appearance="information" title="Starting your shift?">
      <Stack space="space.100">
        <Text>You've read the handover. Take the turn so everyone knows you're briefed and in charge.</Text>
        <Inline>
          <LoadingButton appearance="primary" onClick={onAck} isLoading={busy === 'acknowledge'} isDisabled={!!busy}>
            Take the turn
          </LoadingButton>
        </Inline>
      </Stack>
    </SectionMessage>
  );
}

/** Plain words for a failed demo setup. */
function setupProblem(err) {
  console.error('Vicis Works: demo setup failed', err);
  const msg = String(err?.message ?? err ?? '');
  if (/Only a Jira admin/i.test(msg)) return msg.replace(/^.*?(Only a Jira admin)/, '$1');
  if (/\b(401|403)\b|permission|administer/i.test(msg)) {
    return "Vicis Works isn't allowed to create the project on this site. Create a company-managed project with the key PLANT, then click Set up demo data again.";
  }
  return "The demo data couldn't be created. Click Set up demo data to try again: it starts over cleanly.";
}

/** Offered on a fresh site (a judge's): creates the demo plant from inside the app (#41). */
function DemoSetup({ projectKey, projectExists, isAdmin, onStart, progress, busy }) {
  return (
    <SectionMessage appearance="information" title="Set up demo data">
      <Stack space="space.100">
        <Text>
          {projectExists
            ? `The ${projectKey} project has no open or recent issues.`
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

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null); // { message, retry }
  const [busy, setBusy] = useState(null); // name of the call in flight
  const [rovoReady, setRovoReady] = useState(null); // null until known
  const [progress, setProgress] = useState(null); // demo setup step, in words
  const [lineFilter, setLineFilter] = useState(null); // one line's items only, or all

  const setupDemo = async () => {
    setBusy('demoSetup');
    setError(null);
    try {
      setProgress('Creating the project…');
      // The plant adopts the browser's time zone on first setup, so the story lands on the
      // viewer's own last shift.
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const first = await invoke('demoSetup', { step: 'project', timeZone });
      for (let i = 0; i < first.total; i += 1) {
        setProgress(`Creating demo issues (${i + 1} of ${first.total})…`);
        await invoke('demoSetup', { step: 'issue', shiftKey: first.shiftKey, index: i });
      }
      setProgress('Adding the Confluence pages…');
      const pages = await invoke('demoSetup', { step: 'confluence' });
      setProgress('Building the handover…');
      await invoke('demoSetup', { step: 'finish', shiftKey: first.shiftKey });
      setData(await invoke('getBoard'));
      if (pages?.error) {
        setError({
          title: 'Demo ready, without the Confluence pages',
          message:
            "The board and Vicis work. Only the two known-fix pages in Confluence couldn't be set up, so Vicis won't link them.",
          retry: null,
        });
      }
    } catch (err) {
      // No separate "Try again": the Set up demo data button right below does that.
      setError({ message: setupProblem(err), retry: null });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const run = async (name, payload, label) => {
    setBusy(name);
    setError(null);
    try {
      return await invoke(name, payload);
    } catch (err) {
      const message = friendly(label, err);
      // Retrying can't fix a refused permission or a bad input.
      const retry = userMessage(String(err?.message ?? '')) ? null : () => run(name, payload, label).then(apply(name));
      setError({ message, retry });
      return null;
    } finally {
      setBusy(null);
    }
  };

  // What to do with each call's result, so a retry lands in the same place.
  const apply = (name) => (result) => {
    if (!result) return;
    if (name === 'acknowledge') {
      setData((d) => (d ? { ...d, brief: { ...d.brief, acknowledgement: result } } : d));
    } else if (name === 'giveBackTurn') {
      if (result.undone) setData((d) => (d ? { ...d, brief: { ...d.brief, acknowledgement: null } } : d));
    } else if (name === 'getBoard') {
      setData(result);
    } else {
      // regenerate / saveSettings / leaveNote return only what changed.
      setData((d) => ({ ...d, ...result }));
    }
  };

  const load = () => run('getBoard', undefined, 'loading the board').then(apply('getBoard'));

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

  // No project, or a project with nothing in it: show only the setup, not an empty board
  // that would claim every line is running and it was "a quiet shift".
  const brief = data.brief;
  const isEmpty =
    !data.needsSetup && !(brief.open ?? []).length && !brief.resolvedThisShift.length && !brief.newThisShift.length;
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
              Nothing in {setup.projectKey} is open, and nothing was raised or closed around the last shift. In a real plant
              project that is a quiet shift. To try Vicis Works with a sample night shift, set up the demo data.
            </Text>
          ) : null}
        </Stack>
        {problem}
        <DemoSetup
          projectKey={setup?.projectKey ?? 'PLANT'}
          projectExists={setup?.projectExists ?? !data.needsSetup}
          isAdmin={isAdmin}
          onStart={setupDemo}
          progress={progress}
          busy={busy}
        />
      </Stack>
    );
  }

  const { clock } = data;

  const acknowledge = () =>
    run('acknowledge', { shiftKey: brief.shift.key }, 'taking the turn').then(apply('acknowledge'));
  const loadCurrent = () => run('currentShift', undefined, 'loading this shift').then(apply('currentShift'));
  const giveBack = () =>
    run('giveBackTurn', { shiftKey: brief.shift.key }, 'giving back the turn').then(apply('giveBackTurn'));
  const regenerate = () => run('regenerate', undefined, 'rebuilding the handover').then(apply('regenerate'));
  const saveNote = async (note) => {
    const result = await run('leaveNote', note, 'saving the note');
    if (result) setData((d) => ({ ...d, myNotes: result.myNotes }));
    return !!result;
  };
  const saveSettings = async (settings) => {
    const result = await run('saveSettings', settings, 'saving Plant settings');
    // New time zone or project: load the board again (the server has already rebuilt the handover).
    if (result) await run('getBoard', undefined, 'loading the board').then(apply('getBoard'));
  };

  const askVicis = async () => {
    try {
      await rovo.open({ ...VICIS, prompt: `Brief me on the ${brief.shift.name.toLowerCase()} shift that just ended.` });
    } catch (err) {
      console.error('Vicis Works: opening Rovo failed', err);
      setError({ message: "Couldn't open Rovo. Use Ask Rovo in the top bar and pick Vicis.", retry: null });
    }
  };

  const { counts } = brief;
  // The line filter narrows the lists below; the header counts stay plant-wide.
  const onLine = (list) => (lineFilter ? (list ?? []).filter((i) => i.line === lineFilter) : list ?? []);
  const view = {
    ...brief,
    mustKnow: onLine(brief.mustKnow),
    carryOvers: onLine(brief.carryOvers),
    open: onLine(brief.open),
    resolvedThisShift: onLine(brief.resolvedThisShift),
  };
  const lineNames = [...new Set([...(brief.lines ?? []).map((l) => l.name ?? l.line), ...(brief.open ?? []).map((i) => i.line)])].filter(Boolean);
  const shown = new Set([...view.mustKnow, ...view.carryOvers].map((i) => i.key));
  const alsoOpen = (view.open ?? []).filter((i) => !shown.has(i.key));
  const topKeys = new Set(view.mustKnow.map((i) => i.key));
  const carried = view.carryOvers.filter((i) => !topKeys.has(i.key));

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Text>
          Handed over from the <Strong>{brief.shift.label}</Strong>
        </Text>
        <Text size="small" color="color.text.subtle">
          Now on: {clock.current.label} · updated {formatTime(brief.generatedAt, tz)} · plant time ({clock.zone})
        </Text>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {counts.safety ? <Lozenge appearance="removed">{plural(counts.safety, 'safety issue')}</Lozenge> : null}
          <Text>
            {[
              `${counts.open} still open`,
              `${counts.resolved} closed`,
              brief.gaps?.length ? `${brief.gaps.length} with no update` : null,
              brief.acknowledgement ? `turn taken by ${brief.acknowledgement.displayName}` : 'turn not taken yet',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {rovoReady ? <Button onClick={askVicis}>Ask Vicis</Button> : null}
          {brief.confluenceUrl ? (
            <LinkButton href={brief.confluenceUrl} target="_blank">
              Open in Confluence
            </LinkButton>
          ) : null}
          <LoadingButton
            appearance="subtle"
            onClick={regenerate}
            isLoading={busy === 'regenerate'}
            isDisabled={!!busy}
          >
            Rebuild handover
          </LoadingButton>
        </Inline>
      </Stack>

      {problem}

      {rovoReady === false || !brief.confluenceUrl ? (
        <Text size="small" color="color.text.subtle">
          {[
            rovoReady === false && 'Ask Vicis needs Rovo, which is not turned on for this site.',
            !brief.confluenceUrl &&
              'No Confluence page for this handover yet: pages are written when a shift ends or on Rebuild handover. If none ever appear, install Vicis Works in Confluence too.',
          ]
            .filter(Boolean)
            .join(' ')}
        </Text>
      ) : null}

      <HandoverNotes notes={brief.notes} timeZone={tz} />

      <Stack space="space.100">
        <Heading size="medium">Lines</Heading>
        <Lines lines={brief.lines} />
        {lineNames.length > 1 ? (
          <Box xcss={{ maxWidth: '260px' }}>
            <Select
              inputId="vicis-line-filter"
              aria-label="Show items for"
              isClearable
              placeholder="All lines"
              value={lineFilter ? { label: lineFilter, value: lineFilter } : null}
              options={lineNames.map((l) => ({ label: l, value: l }))}
              onChange={(o) => setLineFilter(o?.value ?? null)}
            />
          </Box>
        ) : null}
      </Stack>

      <Section title="Must know">
        {view.mustKnow.length ? (
          view.mustKnow.map((i, n) => <IssueRow key={i.key} issue={i} rank={n + 1} />)
        ) : (
          <Text>Nothing open. A quiet shift.</Text>
        )}
      </Section>

      {/* New this shift but outside the top three: without this they appear nowhere. */}
      {alsoOpen.length ? (
        <Section title="Also open" count={alsoOpen.length}>
          {alsoOpen.map((i) => (
            <IssueRow key={i.key} issue={i} />
          ))}
        </Section>
      ) : null}

      {/* Carried over, without what Must know already shows (its rows say how long they've been open). */}
      {/* Empty sections are left out: the header counts already say "0 closed". */}
      {carried.length ? (
        <Section title="Carried over" count={carried.length}>
          {carried.map((i) => (
            <IssueRow key={i.key} issue={i} />
          ))}
        </Section>
      ) : null}

      {view.resolvedThisShift.length ? (
        <Section title={`Closed on the ${brief.shift.name.toLowerCase()} shift`} count={view.resolvedThisShift.length}>
          {view.resolvedThisShift.map((i) => (
            <Stack key={i.key} space="space.050">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Link href={i.url} openNewTab>
                  {i.key}
                </Link>
                <Text>{i.summary}</Text>
              </Inline>
              {i.lastComment ? (
                <Text size="small">
                  <Strong>Outcome:</Strong> {i.lastComment}
                </Text>
              ) : null}
            </Stack>
          ))}
        </Section>
      ) : null}

      <Acknowledge brief={brief} me={data.me} onAck={acknowledge} onGiveBack={giveBack} busy={busy} timeZone={tz} />

      <LeaveNote
        notesFor={data.notesFor ?? clock.next.label}
        myNotes={data.myNotes}
        onSave={saveNote}
        busy={busy}
        soFar={<ShiftSoFar current={data.current} onLoad={loadCurrent} busy={busy} timeZone={tz} />}
        issues={brief.open ?? []}
      />

      {isAdmin && data.settings ? (
        <PlantSettings
          settings={data.settings}
          clock={clock}
          seedCount={data.setup?.seedCount ?? 0}
          onSave={saveSettings}
          onReset={setupDemo}
          busy={busy}
          progress={progress}
        />
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Inline alignInline="center">
      <Box xcss={page}>
        <Stack space="space.300">
          <PageHeader />
          <App />
        </Stack>
      </Box>
    </Inline>
  </React.StrictMode>,
);
