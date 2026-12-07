import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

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
const LINE_WORD = { red: 'Stop', amber: 'Watch', green: 'Running' };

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
  minWidth: '200px',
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

function IssueRow({ issue, rank }) {
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {rank ? <Strong>{rank}.</Strong> : null}
        <Lozenge appearance={CATEGORY_APPEARANCE[issue.category]} isBold>
          {CATEGORY_LABEL[issue.category]}
        </Lozenge>
        <Link href={issue.url} openNewTab>
          {issue.key}
        </Link>
        <Text>{issue.summary}</Text>
      </Inline>
      <Text size="small" color="color.text.subtle">
        {[issue.line, issue.machine, issue.reason?.split(' · ').slice(-1)[0], issue.assignee && `owner ${issue.assignee}`]
          .filter(Boolean)
          .join(' · ')}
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
            <Inline space="space.100" alignBlock="center">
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
          <Button appearance="primary" onClick={onAck} isDisabled={busy}>
            Take the turn
          </Button>
        </Inline>
      </Stack>
    </SectionMessage>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      return await invoke(name, payload);
    } catch (err) {
      setError(err?.message ?? String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    run('getBoard').then((d) => d && setData(d));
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
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const { brief, clock } = data;

  const acknowledge = async () => {
    const ack = await run('acknowledge', { shiftKey: brief.shift.key });
    if (ack) setData({ ...data, brief: { ...brief, acknowledgement: ack } });
  };

  const regenerate = async () => {
    const d = await run('regenerate');
    if (d) setData(d);
  };

  return (
    <Stack space="space.300">
      <Stack space="space.050">
        <Heading size="large">Shift handover</Heading>
        <Text>
          <Strong>{brief.shift.label}</Strong> → now on: {clock.current.label}
        </Text>
        <Text size="small" color="color.text.subtle">
          Generated {formatTime(brief.generatedAt)} · {brief.counts.open} open · {brief.counts.new} new ·{' '}
          {brief.counts.resolved} resolved · {brief.counts.carriedOver} carried over
        </Text>
      </Stack>

      {error ? (
        <SectionMessage appearance="warning" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      <Acknowledge brief={brief} onAck={acknowledge} busy={busy} />

      <Stack space="space.100">
        <Heading size="medium">Lines</Heading>
        <Lines lines={brief.lines} />
      </Stack>

      <Box xcss={card}>
        <Stack space="space.200">
          <Heading size="medium">Must know</Heading>
          {brief.mustKnow.length ? (
            brief.mustKnow.map((i, n) => <IssueRow key={i.key} issue={i} rank={n + 1} />)
          ) : (
            <Text>Nothing open. A quiet shift.</Text>
          )}
        </Stack>
      </Box>

      <Box xcss={card}>
        <Stack space="space.200">
          <Heading size="medium">Carried over</Heading>
          {brief.carryOvers.length ? (
            brief.carryOvers.map((i) => (
              <Stack key={i.key} space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Lozenge appearance={i.shiftsOpen >= 3 ? 'removed' : 'moved'}>{`open ${i.shiftsOpen} shifts`}</Lozenge>
                </Inline>
                <IssueRow issue={i} />
              </Stack>
            ))
          ) : (
            <Text>Nothing carried over.</Text>
          )}
        </Stack>
      </Box>

      <Box xcss={card}>
        <Stack space="space.100">
          <Heading size="medium">Resolved this shift</Heading>
          {brief.resolvedThisShift.length ? (
            brief.resolvedThisShift.map((i) => (
              <Inline key={i.key} space="space.100" alignBlock="center">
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
        </Stack>
      </Box>

      <Inline space="space.100" alignBlock="center">
        <Button onClick={regenerate} isDisabled={busy}>
          Rebuild handover
        </Button>
        {brief.confluenceUrl ? (
          <Link href={brief.confluenceUrl} openNewTab>
            Open in Confluence
          </Link>
        ) : null}
        <Text size="small" color="color.text.subtle">
          Ask Vicis in Rovo: "Has Moulder-07 overheated before?"
        </Text>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
