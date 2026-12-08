import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  LinkButton,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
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

const CATEGORY_APPEARANCE = {
  safety: 'removed',
  'line-down': 'removed',
  'quality-hold': 'moved',
  breakdown: 'moved',
  task: 'default',
};

const LINE_APPEARANCE = { red: 'removed', amber: 'moved', green: 'success' };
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
  maxWidth: '320px',
});

const formatTime = (iso) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Plain words for the supervisor; the raw error goes to the browser console. */
function friendly(action, err) {
  console.error(`Vicis Works: ${action} failed`, err);
  const msg = String(err?.message ?? err ?? '');
  if (/Unknown shift/i.test(msg)) return "That shift's handover is no longer available. Reload the board and try again.";
  if (/\b(401|403)\b|permission|scope/i.test(msg)) return "Vicis Works doesn't have permission to read this Jira project.";
  if (/\b(5\d\d)\b|timed? ?out|network|fetch/i.test(msg)) return 'Jira is not responding right now. Try again in a moment.';
  return "Something went wrong talking to Jira. Try again, and if it keeps happening, check the app's logs.";
}

function ageText(issue) {
  if (issue.isNew ?? issue.shiftsOpen <= 1) return 'new this shift';
  return `open ${plural(issue.shiftsOpen, 'shift')}`;
}

function IssueRow({ issue, rank, showAge = true }) {
  const meta = [
    issue.line,
    issue.machine,
    showAge && issue.shiftsOpen != null ? ageText(issue) : null,
    issue.assignee && `owner ${issue.assignee}`,
  ];
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {rank ? <Strong>{rank}.</Strong> : null}
        <Lozenge appearance={CATEGORY_APPEARANCE[issue.category] ?? 'default'} isBold>
          {CATEGORY_LABEL[issue.category] ?? 'Task'}
        </Lozenge>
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
    </Stack>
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
              <Lozenge appearance={LINE_APPEARANCE[l.status]} isBold>
                {LINE_WORD[l.status]}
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

function Acknowledge({ brief, onAck, busy }) {
  const ack = brief.acknowledgement;
  if (ack) {
    return (
      <SectionMessage appearance="success" title="Turn taken">
        <Text>
          {ack.displayName} took over at {formatTime(ack.at)}.
        </Text>
      </SectionMessage>
    );
  }
  return (
    <SectionMessage appearance="information" title="Starting your shift?">
      <Stack space="space.100">
        <Text>Read the handover, then take the turn so everyone knows you're briefed.</Text>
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
  if (/\b(401|403)\b|permission|administer/i.test(msg)) {
    return "Vicis Works isn't allowed to create the project on this site. Create a company-managed project with the key PLANT, then click Set up demo data again.";
  }
  return "The demo data couldn't be created. Click Set up demo data to try again: it starts over cleanly.";
}

/** Offered on a fresh site (a judge's): creates the demo plant from inside the app (#41). */
function DemoSetup({ projectKey, projectExists, onStart, progress, busy }) {
  return (
    <SectionMessage appearance="information" title="Set up demo data">
      <Stack space="space.100">
        <Text>
          {projectExists
            ? `The ${projectKey} project has no issues yet.`
            : `This site has no ${projectKey} project yet.`}{' '}
          Vicis Works can create a demo plant for you: the {projectKey} Jira project with one night shift's issues, and a
          Confluence space with two known-fix pages. It takes about a minute.
        </Text>
        <Inline space="space.100" alignBlock="center">
          <LoadingButton appearance="primary" onClick={onStart} isLoading={busy === 'demoSetup'} isDisabled={!!busy}>
            Set up demo data
          </LoadingButton>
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
  const [rovoReady, setRovoReady] = useState(false);
  const [progress, setProgress] = useState(null); // demo setup step, in words

  const setupDemo = async () => {
    setBusy('demoSetup');
    setError(null);
    try {
      setProgress('Creating the project…');
      const first = await invoke('demoSetup', { step: 'project' });
      for (let i = 0; i < first.total; i += 1) {
        setProgress(`Creating demo issues (${i + 1} of ${first.total})…`);
        await invoke('demoSetup', { step: 'issue', shiftKey: first.shiftKey, index: i });
      }
      setProgress('Adding the Confluence pages…');
      const pages = await invoke('demoSetup', { step: 'confluence' });
      setProgress('Building the handover…');
      setData(await invoke('demoSetup', { step: 'finish' }));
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
      setError({ message: friendly(label, err), retry: () => run(name, payload, label).then(apply(name)) });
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
    } else {
      setData(result);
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
          <Heading size="large">Shift handover</Heading>
          <Text>
            Vicis Works builds each shift's handover from the {setup?.projectKey ?? 'PLANT'} Jira project: which lines are
            stopped, what the next shift must know first, and what is still open.
          </Text>
        </Stack>
        {problem}
        <DemoSetup
          projectKey={setup?.projectKey ?? 'PLANT'}
          projectExists={setup?.projectExists ?? !data.needsSetup}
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
  const regenerate = () => run('regenerate', undefined, 'rebuilding the handover').then(apply('regenerate'));

  const askVicis = async () => {
    try {
      await rovo.open({ ...VICIS, prompt: `Brief me on the ${brief.shift.name.toLowerCase()} shift that just ended.` });
    } catch (err) {
      console.error('Vicis Works: opening Rovo failed', err);
      setError({ message: "Couldn't open Rovo. Use Ask Rovo in the top bar and pick Vicis.", retry: null });
    }
  };

  const { counts } = brief;
  const shown = new Set([...brief.mustKnow, ...brief.carryOvers].map((i) => i.key));
  const alsoOpen = (brief.open ?? []).filter((i) => !shown.has(i.key));

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="large">Shift handover</Heading>
        <Text>
          <Strong>{brief.shift.label}</Strong>
        </Text>
        <Text size="small" color="color.text.subtle">
          Now on: {clock.current.label} · built {formatTime(brief.generatedAt)} · plant time (MYT, UTC+8)
        </Text>
        <Inline space="space.100" shouldWrap>
          {counts.safety ? (
            <Lozenge appearance="removed" isBold>
              {plural(counts.safety, 'safety issue')}
            </Lozenge>
          ) : null}
          <Lozenge>{`${counts.open} open`}</Lozenge>
          <Lozenge appearance="new">{`${counts.new} new`}</Lozenge>
          <Lozenge appearance="success">{`${counts.resolved} resolved`}</Lozenge>
          <Lozenge appearance="moved">{`${counts.carriedOver} carried over`}</Lozenge>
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

      <Acknowledge brief={brief} onAck={acknowledge} busy={busy} />

      <Stack space="space.100">
        <Heading size="medium">Lines</Heading>
        <Lines lines={brief.lines} />
      </Stack>

      <Section title="Must know">
        {brief.mustKnow.length ? (
          brief.mustKnow.map((i, n) => <IssueRow key={i.key} issue={i} rank={n + 1} />)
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

      <Section title="Carried over" count={brief.carryOvers.length}>
        {brief.carryOvers.length ? (
          brief.carryOvers.map((i) => (
            <Stack key={i.key} space="space.050">
              <Inline>
                <Lozenge appearance={i.shiftsOpen >= 3 ? 'removed' : 'moved'}>
                  {`open ${plural(i.shiftsOpen, 'shift')}`}
                </Lozenge>
              </Inline>
              <IssueRow issue={i} showAge={false} />
            </Stack>
          ))
        ) : (
          <Text>Nothing carried over.</Text>
        )}
      </Section>

      <Section title="Resolved this shift" count={brief.resolvedThisShift.length}>
        {brief.resolvedThisShift.length ? (
          brief.resolvedThisShift.map((i) => (
            <Inline key={i.key} space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance="success">Done</Lozenge>
              <Link href={i.url} openNewTab>
                {i.key}
              </Link>
              <Text>{i.summary}</Text>
            </Inline>
          ))
        ) : (
          <Text>Nothing resolved this shift.</Text>
        )}
      </Section>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
