// The board's photo section on a Jira issue, above its activity (#239). The photos are read with the
// person's own Jira access, so it shows exactly what they may see.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Spinner, Text } from '@forge/react';
import { requestJira, view } from '@forge/bridge';
import { photosOf } from '../lib/brief.js';
import { issueLayoutFor } from '../lib/layout.js';
import { LayoutProvider, SCREEN } from './shared.jsx';
import { PhotoSection } from './photos.jsx';

const measure = () => issueLayoutFor(globalThis.innerWidth, SCREEN);

async function loadIssue() {
  const { extension } = await view.getContext();
  const key = extension.issue.key;
  const res = await requestJira(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,attachment`);
  if (!res.ok) throw new Error(`Jira answered ${res.status}`);
  const { fields } = await res.json();
  return { key, summary: fields.summary, photos: photosOf(fields.attachment, Infinity) };
}

function IssuePhotos() {
  const [issue, setIssue] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadIssue()
      .then(setIssue)
      .catch((err) => {
        console.error('Vicis Works: the photos of this issue were not loaded', err);
        setFailed(true);
      });
  }, []);
  if (failed) return <Text>The photos could not be loaded. They are under Attachments.</Text>;
  if (!issue) return <Spinner size="small" />;
  if (!issue.photos.length) return <Text color="color.text.subtle">No photos yet. Photos attached to this issue show here.</Text>;
  return <PhotoSection issues={[issue]} onIssue />;
}

ForgeReconciler.render(
  <React.StrictMode>
    <LayoutProvider measure={measure}>
      <IssuePhotos />
    </LayoutProvider>
  </React.StrictMode>,
);
