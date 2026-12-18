// Speak to the board (#232): the microphone button, and the popup that holds the voice page
// (src/voice). The page listens, shows what it heard and lets the person change it; the board does it.
import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, Frame, Icon, Inline, Modal, ModalBody, ModalTransition, Pressable, Stack, Text, xcss } from '@forge/react';
import { events } from '@forge/bridge';
import { useLayout } from './shared.jsx';

// Round, like a phone's own microphone button (#241). Jira ignores the older 'border.radius.*' names, so this is half the size.
const micBase = { padding: 'space.0', backgroundColor: 'color.background.brand.bold', ':hover': { backgroundColor: 'color.background.brand.bold.hovered' } };
const mic = xcss({ ...micBase, width: '32px', height: '32px', borderRadius: '16px' });
const micMobile = xcss({ ...micBase, width: '44px', height: '44px', borderRadius: '22px' });

export function MicButton({ onClick }) {
  const { mobile } = useLayout();
  return (
    <Pressable xcss={mobile ? micMobile : mic} onClick={onClick}>
      <Inline alignInline="center" alignBlock="center">
        <Icon glyph="microphone" label="Speak to the board" color="color.icon.inverse" />
      </Inline>
    </Pressable>
  );
}

/**
 * The voice popup. `board` is what the rules need to know about this handover; `onDo(action)` does one
 * thing and answers { ok, message }. Things that move the person elsewhere come last and close the popup.
 */
export function VoicePopup({ board, onDo, onClose }) {
  const { tall, sideways } = useLayout();
  const [height, setHeight] = useState(420);
  const [state, setState] = useState('waiting');
  const now = useRef(null);
  now.current = { board, onDo, onClose };
  const tell = () => events.emit('vicis-voice-board', now.current.board).catch(() => {});
  useEffect(() => {
    let live = true;
    const doAll = async (actions) => {
      const away = (a) => ['show', 'tab', 'draft', 'ask'].includes(a.kind);
      const order = actions.map((action, index) => ({ action, index })).sort((a, b) => away(a.action) - away(b.action));
      const done = [];
      let good = true;
      // One at a time, in the order said: taking the turn needs the ticks before it.
      for (const { action, index } of order) {
        if (!live) return;
        const result = await now.current.onDo(action);
        good &&= result.ok;
        if (!away(action)) done.push(result.message);
        events.emit('vicis-voice-did', { index, ...result }).catch(() => {});
      }
      if (live && good && actions.some(away)) now.current.onClose(done);
    };
    const subs = [
      events.on('vicis-voice-ready', () => {
        if (!live) return;
        setState('ready');
        tell();
      }),
      events.on('vicis-voice-height', (h) => live && h > 0 && setHeight(h)),
      events.on('vicis-voice-do', (actions) => live && Array.isArray(actions) && doAll(actions)),
      events.on('vicis-voice-close', () => live && now.current.onClose([])),
    ];
    const late = setTimeout(() => setState((v) => (v === 'waiting' ? 'missing' : v)), 8000);
    return () => {
      live = false;
      clearTimeout(late);
      subs.forEach((sub) => sub.then((x) => x.unsubscribe()).catch(() => {}));
    };
  }, []);
  // After a tick or a turn, the page's rules need the board as it is now.
  const key = JSON.stringify(board);
  useEffect(() => {
    if (state === 'ready') tell();
  }, [state, key]);
  const most = Math.round(tall * (sideways ? 0.6 : 0.68));
  return (
    <ModalTransition>
      <Modal onClose={() => onClose([])} width="medium" label="Speak to the board">
        <ModalBody>
          <Box paddingBlockStart="space.200">
            {state === 'missing' ? (
              <Stack space="space.200" alignInline="start">
                <Text>Speaking is not available here. Everything on the board still works by typing.</Text>
                <Button onClick={() => onClose([])}>Close</Button>
              </Stack>
            ) : (
              <Frame resource="voice" width="100%" height={`${Math.max(140, Math.min(most, height))}px`} />
            )}
          </Box>
        </ModalBody>
      </Modal>
    </ModalTransition>
  );
}
