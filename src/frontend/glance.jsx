// "Happened before" on a Jira issue: plant memory where the maintenance tech already works.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, SectionMessage, Spinner, Stack, Strong, Text, xcss } from '@forge/react';
import { invoke, router } from '@forge/bridge';

const memoryBox = xcss({
  padding: 'space.150',
  borderRadius: 'border.radius.100',
  backgroundColor: 'color.background.accent.blue.subtlest',
});

function Glance() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('issueMemory')
      .then(setData)
      .catch((err) => {
        console.error('Vicis Works: plant memory failed', err);
        setError(/access/i.test(String(err?.message)) ? "You don't have access to the plant project." : 'Plant memory is not available right now.');
      });
  }, []);

  if (error) return <Text>{error}</Text>;
  if (!data) return <Spinner size="small" />;
  if (!data.inPlant) return <Text>Vicis Works keeps plant memory for {data.projectKey} issues only.</Text>;

  const similar = data.similar ?? [];
  const rule = data.memory ? <RuleMemory machine={data.machine} memory={data.memory} /> : null;
  let none = null;
  if (!rule && !similar.length) {
    if (!data.machine) none = 'No earlier problem like this. Add a machine label like machine-moulder-07 to match by machine too.';
    else if (data.lookupFailed) none = `Couldn't search earlier fixes for ${data.machine} just now.`;
    else none = `No earlier problem like this on ${data.machine} in the last 120 days.`;
  }
  return (
    <Stack space="space.150">
      {rule}
      {similar.length ? <LooksLike items={similar} /> : null}
      {none ? <Text>{none}</Text> : null}
    </Stack>
  );
}

const openIssue = (item) => router.navigate({ target: 'issue', issueKey: item.key }).catch(() => router.open(item.url));

/** The fixed rule: same machine, same kind of problem. */
function RuleMemory({ machine, memory }) {
  const { count, days, last } = memory;
  return (
    <Box xcss={memoryBox}>
      <Stack space="space.100">
        <Text>
          <Strong>Happened before:</Strong> {machine} had this {count === 1 ? 'once' : `${count} times`} in the last {days}{' '}
          days.
        </Text>
        <Text>
          Last time:{' '}
          <Button appearance="link" spacing="none" onClick={() => openIssue(last)}>
            {last.key}
          </Button>{' '}
          {last.summary}
        </Text>
        {last.fix ? (
          <SectionMessage appearance="success" title="How it was fixed">
            <Text>{last.fix}</Text>
          </SectionMessage>
        ) : null}
      </Stack>
    </Box>
  );
}

/** Similar past problems in other words (#107): a suggestion the person can ignore. */
function LooksLike({ items }) {
  return (
    <Stack space="space.100">
      <Text>
        <Strong>Looks like:</Strong>
      </Text>
      {items.map((item) => (
        <Stack key={item.key} space="space.025">
          <Text>
            <Button appearance="link" spacing="none" onClick={() => openIssue(item)}>
              {item.key}
            </Button>{' '}
            {item.summary}
          </Text>
          <Text size="small" color="color.text.subtle">
            {item.why}
          </Text>
          {item.fix ? <Text size="small">Fixed: {item.fix}</Text> : null}
        </Stack>
      ))}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Glance />
  </React.StrictMode>,
);
