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
  if (!data.machine) {
    return (
      <Text>
        This issue has no machine label. Add one like machine-moulder-07, and Vicis Works will show how the same problem
        on that machine was fixed before.
      </Text>
    );
  }
  if (data.lookupFailed) return <Text>Couldn't search earlier fixes for {data.machine} just now.</Text>;
  if (!data.memory) return <Text>No earlier problem like this on {data.machine} in the last 120 days.</Text>;

  const { count, days, last } = data.memory;
  return (
    <Box xcss={memoryBox}>
      <Stack space="space.100">
        <Text>
          <Strong>Happened before:</Strong> {data.machine} had this {count === 1 ? 'once' : `${count} times`} in the last {days}{' '}
          days.
        </Text>
        <Text>
          Last time:{' '}
          <Button appearance="link" spacing="none" onClick={() => router.navigate({ target: 'issue', issueKey: last.key }).catch(() => router.open(last.url))}>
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

ForgeReconciler.render(
  <React.StrictMode>
    <Glance />
  </React.StrictMode>,
);
