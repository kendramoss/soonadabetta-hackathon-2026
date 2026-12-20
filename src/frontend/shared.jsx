// Shared by the Shift Board (index.jsx) and the photo panel on a Jira issue (issuePhotos.jsx).
import React, { createContext, useContext, useEffect, useState } from 'react';
import { Button, Inline, Pressable, Text, xcss } from '@forge/react';
import { router } from '@forge/bridge';
import { isPhone, layoutFor } from '../lib/layout.js';

// ── The layout follows the width the board really has (#231) ──
// This code runs in a hidden frame that Jira keeps as wide as its content area, so the frame's width
// is the board's: it changes with the window, Jira's sidebar and the Rovo panel.
export const SCREEN = globalThis.screen;
// Only for words that depend on the device: "tap", and the microphone on a phone's keyboard.
export const PHONE = isPhone(SCREEN);
export const TO_ENLARGE = PHONE ? 'tap to look closer' : 'click to enlarge';
const measureBoard = () => layoutFor(globalThis.innerWidth, SCREEN);
const Layout = createContext(measureBoard());
export const useLayout = () => useContext(Layout);

/** `measure` works the layout out; the photo panel on an issue has its own. */
export function LayoutProvider({ measure = measureBoard, children }) {
  const [layout, setLayout] = useState(measure);
  useEffect(() => {
    let timer = null;
    // Redraw only when something in the layout is different, not at every pixel of a drag.
    const check = () => {
      timer = null;
      const next = measure();
      setLayout((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    const soon = () => {
      timer ??= setTimeout(check, 80);
    };
    window.addEventListener('resize', soon);
    // Chrome sends no resize events to a hidden frame of no height, like this one (tested 17 Dec), so look.
    const look = setInterval(check, 500);
    check();
    return () => {
      window.removeEventListener('resize', soon);
      clearInterval(look);
      clearTimeout(timer);
    };
  }, []);
  return <Layout.Provider value={layout}>{children}</Layout.Provider>;
}

const xcssCache = new Map();
export const cached = (key, make) => {
  if (!xcssCache.has(key)) xcssCache.set(key, xcss(make()));
  return xcssCache.get(key);
};

export const card = xcss({
  padding: 'space.200',
  borderRadius: '8px',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});

const toolBase = { width: '44px', height: '44px', padding: 'space.0', borderRadius: '4px', borderWidth: 'border.width', borderStyle: 'solid' };
const toolOff = xcss({ ...toolBase, borderColor: 'color.border', backgroundColor: 'elevation.surface', ':hover': { backgroundColor: 'elevation.surface.hovered' } });
const toolOn = xcss({ ...toolBase, borderColor: 'color.border.selected', backgroundColor: 'color.background.selected' });
export const ToolButton = ({ on, onClick, children }) => (
  <Pressable xcss={on ? toolOn : toolOff} onClick={onClick}>
    <Inline alignInline="center" alignBlock="center">
      {children}
    </Inline>
  </Pressable>
);

/** "Mon 7 Dec, 11:00 PM" in the plant's time zone. */
export const formatTime = (iso, timeZone = 'Asia/Kuala_Lumpur') =>
  new Date(iso)
    .toLocaleString('en-GB', {
      timeZone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: 'h12',
    })
    .replace(/\b([ap])m\b/i, (m) => m.toUpperCase());

const keyLink = xcss({ padding: 'space.0', backgroundColor: 'color.background.neutral.subtle' });
export function IssueLink({ issueKey, url, inText = false }) {
  const go = () =>
    router.navigate({ target: 'issue', issueKey }).catch((err) => {
      console.warn('Vicis Works: opening the issue in Jira failed, opening its address instead', err);
      if (url) router.open(url);
    });
  // A link button does not show as blue in Jira, so the key is coloured here. Inside a sentence only a button fits.
  return inText ? (
    <Button appearance="link" spacing="none" onClick={go}>
      {issueKey}
    </Button>
  ) : (
    <Pressable xcss={keyLink} onClick={go}>
      <Text weight="medium" color="color.text.accent.blue">
        {issueKey}
      </Text>
    </Pressable>
  );
}
