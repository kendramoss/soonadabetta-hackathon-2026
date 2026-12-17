import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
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
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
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
import { invoke, requestJira, rovo, router } from '@forge/bridge';
import { PRIORITIES, TEMPLATES } from '../lib/templates.js';
import { fitIn, imageSize } from '../lib/imageSize.js';
import { groupReports } from '../lib/similar.js';
import { createKept } from '../lib/kept.js';
import { photoNames } from '../lib/reportPhotos.js';
import { boardFor, isPhone, layoutFor, rowsOf } from '../lib/layout.js';
import { placeZoom, spotAt, zoomLevels } from '../lib/zoom.js';
import { machineNames, SORTS, columnItems, filterItems, sortItems } from '../lib/openItems.js';

// ── The layout follows the width the board really has (#231) ──
// This code runs in a hidden frame that Jira keeps as wide as its content area, so the frame's width
// is the board's: it changes with the window, Jira's sidebar and the Rovo panel.
const SCREEN = globalThis.screen;
// Only for words that depend on the device: "tap", and the microphone on a phone's keyboard.
const PHONE = isPhone(SCREEN);
const TO_ENLARGE = PHONE ? 'tap to look closer' : 'click to enlarge';
const measure = () => layoutFor(globalThis.innerWidth, SCREEN);
const Layout = createContext(measure());
const useLayout = () => useContext(Layout);

function LayoutProvider({ children }) {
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

const card = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});

// ── Two panels (#169): what you read on the left, what you do on the right ──
// The right panel can't stay in view while this side scrolls (#208, tried live 16 Dec): Jira ignores
// position: sticky, and a fixed-height scroll box here cut the cards off at its bottom edge.
const readPane = xcss({ flexGrow: 1, minWidth: '0' });
const partBase = { padding: 'space.200', borderRadius: 'border.radius.200', backgroundColor: 'color.background.accent.blue.subtlest' };
// Same width on every tab: without this, a wide left panel squeezes it (#112).
const partPane = (w) => cached(`part${w}`, () => (w ? { ...partBase, width: `${w}px`, minWidth: `${w}px` } : { ...partBase, width: '100%' }));

const PanelLabel = ({ children }) => (
  <Text size="small" color="color.text.subtle">
    <Strong>{children}</Strong>
  </Text>
);

/**
 * One tab's body: reading on the left (photos, then `read`, then `more`), the person's own part on
 * the right. Where two panels don't fit it is one column, and their part has one place on every tab:
 * right under the photos, or at the top where there are none. Without `act` the left side has the full
 * width.
 *
 * The left side keeps its place in both, so an open photo, a search or half-filled settings stay as
 * they are while the window is resized. Only the part moves; its forms use useKept.
 */
function TwoPanel({ photos = null, read, more = null, actLabel, act }) {
  const { twoPanels, part: width } = useLayout();
  const part = act ? (
    <Box xcss={partPane(width)}>
      <Stack space="space.200">
        <PanelLabel>{actLabel}</PanelLabel>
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
      {twoPanels ? part : null}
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

// ── Photos (#169) ──
// Pictures go between the browser and Jira through the person's own session (requestJira from
// @forge/bridge): Jira's permissions apply to each photo, and nothing passes through the app's
// functions or storage.
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const photoCache = new Map();
const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** A photo as a data URL: the thumbnail, or the full picture. Loaded once per board. */
function loadPhoto(id, full = false) {
  const k = `${id}:${full ? 'full' : 'thumb'}`;
  if (!photoCache.has(k)) {
    const path = full
      ? `/rest/api/3/attachment/content/${encodeURIComponent(id)}?redirect=false`
      : `/rest/api/3/attachment/thumbnail/${encodeURIComponent(id)}?redirect=false&fallbackToDefault=false&width=240&height=160`;
    const p = requestJira(path)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Jira answered ${res.status}`);
        return blobToDataUrl(await res.blob());
      })
      .catch((err) => {
        photoCache.delete(k);
        throw err;
      });
    photoCache.set(k, p);
  }
  return photoCache.get(k);
}

function usePhoto(id, full = false) {
  const [state, setState] = useState({ id, src: null, failed: false });
  useEffect(() => {
    let live = true;
    // Going from the thumbnail to the full picture, the thumbnail stays until the picture is here.
    const keep = (s) => (s.id === id ? s.src : null);
    setState((s) => ({ id, src: keep(s), failed: false }));
    loadPhoto(id, full)
      // Jira makes no thumbnail of some pictures; the picture itself still shows.
      .catch((err) => (full ? Promise.reject(err) : loadPhoto(id, true)))
      .then((src) => live && setState({ id, src, failed: false }))
      .catch((err) => {
        console.warn('Vicis Works: photo not loaded', id, err?.message ?? err);
        if (live) setState((s) => ({ id, src: keep(s), failed: !keep(s) }));
      });
    return () => {
      live = false;
    };
  }, [id, full]);
  return state.id === id ? state : { src: null, failed: false };
}

const thumbBox = xcss({
  width: '120px',
  minHeight: '80px',
  borderRadius: 'border.radius.100',
  overflow: 'hidden',
  backgroundColor: 'color.background.neutral',
  padding: 'space.0',
});

function PhotoThumb({ photo, onOpen }) {
  const { src, failed } = usePhoto(photo.id);
  return (
    <Stack space="space.025">
      <Pressable xcss={thumbBox} onClick={() => onOpen(photo)}>
        {src ? (
          <Image src={src} alt={`Photo: ${photo.name}`} width="120px" />
        ) : (
          <Box xcss={{ padding: 'space.100' }}>
            <Text size="small" color="color.text.subtlest">
              {failed ? 'No preview' : 'Loading…'}
            </Text>
          </Box>
        )}
      </Pressable>
      <Text size="small" color="color.text.subtlest">
        {photo.demo ? 'Demo photo' : (photo.by ?? photo.name)}
      </Text>
    </Stack>
  );
}

/** One line for a row of photos: "Demo photos", or who took them. */
const stripCredit = (photos) => {
  if (photos.every((p) => p.demo)) return photos.length === 1 ? 'Demo photo' : 'Demo photos';
  const by = [...new Set(photos.map((p) => p.by).filter(Boolean))];
  return by.length ? `by ${by.join(', ')}` : null;
};

/** Who and when, for a caption. Photos the demo setup added say so instead of naming the app. */
const photoCredit = (photo, tz) =>
  photo.demo ? 'Demo photo, made up for the demo story' : [photo.by, photo.at && formatTime(photo.at, tz)].filter(Boolean).join(' · ');

/**
 * One photo, large, with Previous and Next when the item has more (#199). Fits a laptop screen:
 * the "large" modal keeps a 4:3 picture, its title and buttons inside about 760 px of height.
 */
/** One photo in the large view, full width. */
function ModalPhoto({ photo, active = true }) {
  const { src, failed } = usePhoto(photo.id, true);
  return src ? (
    <Image src={src} alt={active ? `Photo: ${photo.name}` : ''} width="100%" />
  ) : (
    <Box xcss={{ padding: 'space.300' }}>
      <Text color="color.text.subtle">{failed ? 'This photo could not be loaded. Open the issue to see it.' : 'Loading the photo…'}</Text>
    </Box>
  );
}
ModalPhoto.takesActive = true;

// Mobile: the board already shows a photo as wide as the phone, so opening it starts closer (#231).
// Tap any spot to look at it; the zoom buttons stay on that spot.
const MIDDLE = { x: 0.5, y: 0.5 };
const TAP_CELLS = [0.1, 0.3, 0.5, 0.7, 0.9];
// A see-through picture, so each tap area has a name for screen readers.
const CLEAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const zoomFrame = (w, h) => cached(`zf${w}x${h}`, () => ({ width: `${w}px`, height: `${h}px`, overflow: 'hidden', backgroundColor: 'color.background.neutral' }));
const zoomWidth = (w) => cached(`zw${w}`, () => ({ width: `${w}px`, minWidth: `${w}px`, overflow: 'hidden' }));
const tapLayer = (w, h) => cached(`tl${w}x${h}`, () => ({ position: 'relative', width: `${w}px`, height: `${h}px`, overflow: 'hidden' }));
const tapCell = (w, h) =>
  cached(`tc${w}x${h}`, () => ({ display: 'block', width: `${w}px`, minWidth: `${w}px`, height: `${h}px`, padding: 'space.0', backgroundColor: 'color.background.neutral.subtle' }));

function ZoomedPhoto({ src, alt, frame, place, maxY, onSpot }) {
  const cellW = frame.w / TAP_CELLS.length;
  const cellH = frame.h / TAP_CELLS.length;
  return (
    <Box xcss={zoomFrame(frame.w, frame.h)}>
      <Stack space="space.0">
        <Box xcss={zoomFrame(frame.w, frame.h)}>
          <Shift px={place.y} levels={shiftLevels(maxY)}>
            <Box xcss={spacer(place.padY)} />
            <Inline space="space.0">
              <Box xcss={zoomWidth(place.padX)} />
              {/* Only the part from x on is kept, held to its right edge: UI Kit has no offsets. */}
              <Box xcss={zoomWidth(place.w - place.x)}>
                <Inline alignInline="end">
                  <Box xcss={zoomWidth(place.w)}>
                    <Image src={src} alt={alt} width={`${place.w}px`} height={`${place.h}px`} />
                  </Box>
                </Inline>
              </Box>
            </Inline>
          </Shift>
        </Box>
        <Shift px={frame.h} levels={shiftLevels(frame.h)}>
          <Box xcss={tapLayer(frame.w, frame.h)}>
            {TAP_CELLS.map((y, row) => (
              <Inline key={y} space="space.0">
                {TAP_CELLS.map((x, col) => (
                  <Pressable key={x} xcss={tapCell(cellW, cellH)} onClick={() => onSpot({ x, y })}>
                    <Image src={CLEAR} alt={`Look here: row ${row + 1}, column ${col + 1}`} width="1px" height="1px" />
                  </Pressable>
                ))}
              </Inline>
            ))}
          </Box>
        </Shift>
      </Stack>
    </Box>
  );
}

function ZoomPhoto({ photo, index, count, onIndex }) {
  const { viewer, sideways, tall } = useLayout();
  // Held sideways there is room for the whole photo but not much more, so it starts whole.
  const first = sideways ? 0 : 1;
  const [level, setLevel] = useState(first);
  const [at, setAt] = useState(MIDDLE);
  const { src, failed } = usePhoto(photo.id, true);
  const size = useMemo(() => (src ? imageSize(src) : null), [src]);
  // Even heights: the photo is moved up in steps of 2 px. Half the screen leaves room for the popup's title and buttons; sideways they take more of it.
  const frame = { w: viewer, h: Math.round(Math.min(viewer * 1.25, Math.max(140, tall * (sideways ? 0.4 : 0.5))) / 10) * 10 };
  const whole = fitIn(size, frame.w, frame.h);
  const levels = zoomLevels(whole, frame);
  const place = placeZoom(whole, frame, levels[level], at);
  const maxY = Math.max(0, Math.round(whole.h * levels.at(-1)) - frame.h);
  const start = () => {
    setLevel(first);
    setAt(MIDDLE);
  };
  const go = (d) => {
    start();
    onIndex((index + d + count) % count);
  };
  const look = (point) => {
    setAt(spotAt(place, frame, point));
    if (level < 2) setLevel(2);
  };
  return (
    <Stack space="space.100">
      {/* Above the photo, so the buttons never move while it changes size. */}
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <ToolButton wide off={!src || level === 0} onClick={() => setLevel(Math.max(0, level - 1))}>
            Zoom out
          </ToolButton>
          <ToolButton wide off={!src || level === levels.length - 1} onClick={() => setLevel(Math.min(levels.length - 1, level + 1))}>
            Zoom in
          </ToolButton>
        </Inline>
        {count > 1 ? <PhotoArrows onStep={go} /> : null}
      </Inline>
      {src ? (
        <Inline alignInline="center">
          <ZoomedPhoto src={src} alt={`Photo: ${photo.name}`} frame={frame} place={place} maxY={maxY} onSpot={look} />
        </Inline>
      ) : (
        <Text color="color.text.subtle">{failed ? 'This photo could not be loaded. Open the issue to see it.' : 'Loading the photo…'}</Text>
      )}
      <Text size="small" color="color.text.subtle">
        Tap the spot you want to see closer.
      </Text>
    </Stack>
  );
}

function PhotoModal({ photos, index, issue: oneIssue, issueFor, onIndex, onClose }) {
  const photo = photos[index];
  // The photo box passes every item's photos, so each photo names its own item (#204).
  const issue = issueFor ? issueFor(index) : oneIssue;
  const many = photos.length > 1;
  const { mobile } = useLayout();
  return (
    <ModalTransition>
      <Modal onClose={onClose} width="large" label={`Photo: ${photo.name}`}>
        <ModalHeader>
          <ModalTitle>{[issue?.key, photo.name].filter(Boolean).join(' · ')}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <Stack space="space.100">
            {/* The same sliding photo and faint arrows as on the board; no previews, just the count. */}
            {mobile ? (
              <ZoomPhoto photo={photo} index={index} count={photos.length} onIndex={onIndex} />
            ) : (
              <Slideshow items={photos.map((p) => <ModalPhoto key={p.id} photo={p} />)} index={index} onIndex={onIndex} />
            )}
            <Text size="small" color="color.text.subtle">
              {[many ? `${index + 1} of ${photos.length}` : null, photoCredit(photo)].filter(Boolean).join(' · ')}
            </Text>
          </Stack>
        </ModalBody>
        <ModalFooter>
          {issue ? <IssueLink issueKey={issue.key} url={issue.url} /> : null}
          <Button appearance="primary" onClick={onClose}>
            Close
          </Button>
        </ModalFooter>
      </Modal>
    </ModalTransition>
  );
}

const leadBox = xcss({
  width: '100%',
  maxWidth: '620px',
  minHeight: '120px',
  borderRadius: 'border.radius.100',
  overflow: 'hidden',
  backgroundColor: 'color.background.neutral',
  padding: 'space.0',
});

/** The newest photo, at full width: on the floor a picture says more than the text (#199). */
function PhotoLead({ photo, onOpen, fixed = false, count = null }) {
  const { src, failed } = usePhoto(photo.id, fixed || !photo.big);
  return (
    <Stack space="space.050">
      <Pressable xcss={fixed ? leadFixedBox : leadBox} onClick={() => onOpen(photo)}>
        {src && fixed ? (
          <Inline alignInline="center">
            <Image src={src} alt={`Photo: ${photo.name}`} height={`${GALLERY_H}px`} />
          </Inline>
        ) : src ? (
          <Image src={src} alt={`Photo: ${photo.name}`} width="100%" />
        ) : (
          <Box xcss={{ padding: 'space.200' }}>
            <Text color="color.text.subtle">{failed ? 'This photo could not be loaded. Open the issue to see it.' : 'Loading the photo…'}</Text>
          </Box>
        )}
      </Pressable>
      <Text size="small" color="color.text.subtle">
        {[count, photo.demo ? 'Demo photo' : `Photo${photo.by ? ` by ${photo.by}` : ''}`, !photo.demo && photo.at && formatTime(photo.at), TO_ENLARGE].filter(Boolean).join(' · ')}
      </Text>
    </Stack>
  );
}

// The other photos beside the main one, in a column that slides up and down (#199). The main photo
// and the column share one fixed height, so the column's arrows sit on a fixed line: over the top and
// bottom edges, level with the main photo's top and bottom.
const GALLERY_H = 420;
const GALLERY_SHOWN = 2;
const CELL_H = GALLERY_H / GALLERY_SHOWN;
const CELL_GAP = 6;
const GALLERY_W = 200;
const leadFixedBox = xcss({
  width: '100%',
  height: `${GALLERY_H}px`,
  overflow: 'hidden',
  borderRadius: 'border.radius.100',
  backgroundColor: 'color.background.neutral',
  padding: 'space.0',
});
const galleryColumn = xcss({ width: `${GALLERY_W}px`, minWidth: `${GALLERY_W}px` });
const galleryFrame = xcss({ height: `${GALLERY_H}px`, overflow: 'hidden' });
const vCell = (share, k, n) => {
  const gap = k < n - 1 ? CELL_GAP : 0;
  return share < 0.002
    ? HIDDEN_CELL
    : cached(`v${round(share)}`, () => ({ height: `${round(share * CELL_H)}px`, minHeight: `${round(share * CELL_H)}px`, overflow: 'hidden' }));
};
// Thumbnails fill their box (cropped at the side); the large view shows the whole photo.
const pickBase = {
  width: '100%',
  height: `${CELL_H - CELL_GAP}px`,
  overflow: 'hidden',
  padding: 'space.0',
  borderRadius: 'border.radius.100',
  borderWidth: 'border.width.outline',
  borderStyle: 'solid',
  backgroundColor: 'color.background.neutral',
};
const pickOn = xcss({ ...pickBase, borderColor: 'color.border.selected' });
const pickOff = xcss({ ...pickBase, borderColor: 'color.border.inverse', ':hover': { borderColor: 'color.border' } });
const vArrowBase = {
  // Block, not the button's usual inline-block: only then does the negative margin pull it over the photos.
  display: 'block',
  position: 'relative',
  width: '100%',
  height: '32px',
  padding: 'space.0',
  backgroundColor: 'color.background.neutral.bold',
  opacity: 0.3,
  ':hover': { opacity: 0.85 },
  ':focus-visible': { opacity: 0.85 },
};
const vArrowUp = xcss({ ...vArrowBase, marginBlockEnd: 'space.negative.400', borderStartStartRadius: 'border.radius.100', borderStartEndRadius: 'border.radius.100' });
const vArrowDown = xcss({ ...vArrowBase, marginBlockStart: 'space.negative.400', borderEndStartRadius: 'border.radius.100', borderEndEndRadius: 'border.radius.100' });
const vArrowOff = { opacity: 0.1, ':hover': { opacity: 0.1 } };
const vArrowUpOff = xcss({ ...vArrowBase, ...vArrowOff, marginBlockEnd: 'space.negative.400' });
const vArrowDownOff = xcss({ ...vArrowBase, ...vArrowOff, marginBlockStart: 'space.negative.400' });

function GalleryThumb({ photo, selected, onPick }) {
  const { src } = usePhoto(photo.id);
  return (
    <Pressable xcss={selected ? pickOn : pickOff} onClick={() => onPick(photo)}>
      {src ? <Image src={src} alt={`Show photo: ${photo.name}`} height={`${CELL_H - CELL_GAP}px`} /> : null}
    </Pressable>
  );
}

function GalleryArrow({ up, off, onClick }) {
  return (
    <Pressable xcss={up ? (off ? vArrowUpOff : vArrowUp) : off ? vArrowDownOff : vArrowDown} isDisabled={off} onClick={onClick}>
      <Inline alignInline="center" alignBlock="center">
        <Icon glyph={up ? 'chevron-up' : 'chevron-down'} label={up ? 'Earlier photos' : 'More photos'} color="color.icon.inverse" />
      </Inline>
    </Pressable>
  );
}

/** Main photo on the left; every photo in a column on its right, with arrows over its top and bottom. */
function PhotoGallery({ photos, onOpen }) {
  const [sel, setSel] = useState(0);
  const [top, setTop] = useState(0);
  const last = Math.max(0, photos.length - GALLERY_SHOWN);
  const pos = useEased(Math.min(top, last));
  const pick = (p) => setSel(Math.max(0, photos.findIndex((x) => x.id === p.id)));
  const paged = photos.length > GALLERY_SHOWN;
  return (
    <Inline space="space.150" alignBlock="start">
      <Box xcss={{ flexGrow: 1, minWidth: '0' }}>
        <PhotoLead photo={photos[sel]} onOpen={onOpen} fixed count={`${sel + 1} of ${photos.length}`} />
      </Box>
      <Box xcss={galleryColumn}>
        {paged ? <GalleryArrow up off={top <= 0} onClick={() => setTop(Math.max(0, top - 1))} /> : null}
        <Box xcss={galleryFrame}>
          {photos.map((p, k) => (
            <Box key={p.id} xcss={vCell(cellShare(k, pos), k, photos.length)}>
              <GalleryThumb photo={p} selected={k === sel} onPick={pick} />
            </Box>
          ))}
        </Box>
        {paged ? <GalleryArrow off={top >= last} onClick={() => setTop(Math.min(last, top + 1))} /> : null}
      </Box>
    </Inline>
  );
}

// Photos have their own section on Start and End of shift (#199): the main photo on the left with
// faint arrows that slide, every photo in a column on its right (one click reaches any), and a
// caption inside each picture saying which item it belongs to.
// Sizes are worked out so the main photo and the column together fill the box's width, the column's
// bottom is level with the main photo's, and each picture is sized from its own width and height so
// all of it shows and its edges are the edges of what you click (UI Kit's Image can't fit a picture
// in a box by itself). Up to four previews fill the column's height; with more than four, the fourth
// says "+N more" so nobody misses that there are others.
// The box's width comes from the layout, so the photos shrink and grow with the window.
const SECTION_THUMBS = 4;
const SECTION_THUMB_GAP = 8; // space.100
const SECTION_MAX_H = 480;
/** Main photo and preview sizes in a box `width` wide, when the column holds `n` previews (0 = no column). */
function sectionLayout(n, width) {
  for (let H = SECTION_MAX_H; H > 120; H -= 1) {
    const mainW = Math.round((H * 4) / 3);
    if (!n) {
      if (mainW <= width) return { mainW, mainH: H, thumb: null };
      continue;
    }
    const h = Math.floor((H - (n - 1) * SECTION_THUMB_GAP) / n);
    const w = Math.round((h * 4) / 3);
    // The main photo takes the column's exact height, so their bottoms are level.
    const mainH = n * h + (n - 1) * SECTION_THUMB_GAP;
    const mW = Math.round((mainH * 4) / 3);
    if (mW + SECTION_THUMB_GAP + w <= width) return { mainW: mW, mainH, thumb: { w, h } };
  }
  return { mainW: width, mainH: Math.round((width * 3) / 4), thumb: null };
}
const sectionMainBox = (w) => cached(`mb${w}`, () => ({ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }));
// Buttons are inline-block by default, which adds a line gap above them; block keeps the edges level.
const sectionSlideBox = (h) =>
  cached(`sb${h}`, () => ({ display: 'block', width: '100%', height: `${h}px`, overflow: 'hidden', padding: 'space.0' }));
const sectionColumn = (w) => cached(`col${w}`, () => ({ width: `${w}px`, minWidth: `${w}px` }));
const tagBase = { position: 'relative', backgroundColor: 'color.blanket' };
const tagStrip = xcss({ ...tagBase, marginBlockStart: 'space.negative.400', height: '32px', paddingInline: 'space.100' });
const tagStripSmall = xcss({ ...tagBase, marginBlockStart: 'space.negative.300', height: '24px', paddingInline: 'space.075' });
// The preview on show is marked by a blue caption instead of a border, so nothing sits round the picture.
const tagStripSmallOn = xcss({ ...tagBase, marginBlockStart: 'space.negative.300', height: '24px', paddingInline: 'space.075', backgroundColor: 'color.background.brand.bold' });
const sectionThumb = (w, h) =>
  cached(`st${w}x${h}`, () => ({ display: 'block', width: `${w}px`, height: `${h}px`, overflow: 'hidden', padding: 'space.0', opacity: 0.9, ':hover': { opacity: 1 } }));
// Moving the whole column up by any number of pixels (#199): UI Kit allows no offsets, only negative
// margins in fixed steps (2 to 32 px), so the column sits inside a fixed number of nested boxes, each
// pulling it up by one step. Each step is inside a Stack (a flex box), so the margins add up instead
// of collapsing into one. The nesting never changes while it moves, so the pictures don't reload.
const NEG_STEPS = [
  [32, 'space.negative.400'],
  [24, 'space.negative.300'],
  [20, 'space.negative.250'],
  [16, 'space.negative.200'],
  [12, 'space.negative.150'],
  [8, 'space.negative.100'],
  [6, 'space.negative.075'],
  [4, 'space.negative.050'],
  [2, 'space.negative.025'],
];
const NEG_XCSS = Object.fromEntries(NEG_STEPS.map(([px, token]) => [px, xcss({ marginBlockStart: token })]));
const NO_SHIFT = xcss({ marginBlockStart: 'space.0' });
/** Enough levels to move `maxPx`: whole 32 px steps, plus two for the rest. */
const shiftLevels = (maxPx) => Math.ceil(Math.max(0, maxPx) / 32) + 2;
/** The step at each level that together come to `px` (to the nearest 2 px). */
function shiftSteps(px, levels) {
  let left = Math.max(0, Math.round(px / 2) * 2);
  return Array.from({ length: levels }, () => {
    const step = NEG_STEPS.find(([s]) => s <= left);
    if (!step) return 0;
    left -= step[0];
    return step[0];
  });
}
function Shift({ px, levels, children }) {
  let node = children;
  for (const s of shiftSteps(px, levels).reverse()) {
    node = (
      <Stack space="space.0">
        <Box xcss={s ? NEG_XCSS[s] : NO_SHIFT}>{node}</Box>
      </Stack>
    );
  }
  return node;
}
const fixedCell = (h) => cached(`fc${h}`, () => ({ height: `${h}px`, minHeight: `${h}px`, overflow: 'hidden' }));
const columnFrame = (h) => cached(`cf${h}`, () => ({ height: `${h}px`, overflow: 'hidden' }));
// A preview at the column's edge with more past it is darkened, so it reads as "there's more this way".
const thumbShade = xcss({ backgroundColor: 'color.background.neutral.bold' });
const thumbDim = xcss({ opacity: 0.35 });
const thumbClear = xcss({ opacity: 1 });
const sized = (w, h) => cached(`sz${w}x${h}`, () => ({ width: `${w}px`, height: `${h}px`, overflow: 'hidden', borderRadius: 'border.radius.100' }));
const spacer = (h) => cached(`sp${h}`, () => ({ height: `${Math.max(0, h)}px` }));


/** A photo shown whole and centred in a box, with its caption across the bottom of the picture. */
function FittedPhoto({ src, alt, boxW, boxH, tag, small = false, on = false }) {
  const size = useMemo(() => imageSize(src), [src]);
  const { w, h } = fitIn(size, boxW, boxH);
  return (
    <Stack space="space.0">
      <Box xcss={spacer(Math.floor((boxH - h) / 2))} />
      <Inline alignInline="center">
        <Box xcss={sized(w, h)}>
          <Stack space="space.0">
            <Image src={src} alt={alt} width={`${w}px`} height={`${h}px`} />
            <PhotoTag text={tag} small={small} on={on} />
          </Stack>
        </Box>
      </Inline>
    </Stack>
  );
}

/** Which item a photo is for, written inside the bottom of the picture. */
function PhotoTag({ text, small = false, on = false }) {
  return (
    <Box xcss={on ? tagStripSmallOn : small ? tagStripSmall : tagStrip}>
      <Inline alignBlock="center" grow="fill">
        <Text size={small ? 'small' : 'medium'} color="color.text.inverse" maxLines={1}>
          {text}
        </Text>
      </Inline>
    </Box>
  );
}

function SectionSlide({ entry, w, h, onOpen, active = true, near = true }) {
  const { photo, issue, n, total } = entry;
  // A big photo is downloaded once its slide is next; until then Jira's thumbnail stands in (#233).
  const reached = useRef(false);
  reached.current ||= near || !photo.big;
  const { src, failed } = usePhoto(photo.id, reached.current);
  // A disabled button can't be focused or clicked; staying a button keeps the picture from reloading.
  return (
    <Pressable xcss={sectionSlideBox(h)} isDisabled={!active} onClick={() => onOpen(entry)}>
      {src ? (
        <FittedPhoto
          src={src}
          alt={active ? `Photo ${n} of ${total} for ${issue.key}: ${photo.name}` : ''}
          boxW={w}
          boxH={h}
          tag={[issue.key, total > 1 ? `photo ${n} of ${total}` : 'photo', issue.summary].join(' · ')}
        />
      ) : (
        <Box xcss={{ padding: 'space.200' }}>
          <Text color="color.text.subtle">{failed ? 'This photo could not be loaded. Open the issue to see it.' : 'Loading the photo…'}</Text>
        </Box>
      )}
    </Pressable>
  );
}
SectionSlide.takesActive = true;

function SectionThumb({ entry, w, h, selected, more, onPick }) {
  const { src } = usePhoto(entry.photo.id);
  return (
    <Pressable xcss={sectionThumb(w, h)} onClick={onPick}>
      <Box xcss={more ? thumbShade : undefined}>
        <Box xcss={more ? thumbDim : thumbClear}>
          {src ? (
            <FittedPhoto
              src={src}
              alt={`${entry.issue.key} photo ${entry.n}. ${more ? `More photos ${more === 'down' ? 'below' : 'above'}: scroll the column` : 'Show this photo'}`}
              boxW={w}
              boxH={h}
              tag={`${entry.issue.key} · ${entry.n}`}
              small
              on={selected}
            />
          ) : null}
        </Box>
      </Box>
    </Pressable>
  );
}

/** Every photo on the given items, in one section. Nothing when none has a photo. */
function PhotoSection({ issues }) {
  const entries = [];
  const seen = new Set();
  for (const issue of issues ?? []) {
    if (!issue || seen.has(issue.key)) continue;
    seen.add(issue.key);
    const ps = issue?.photos ?? [];
    ps.forEach((photo, k) => entries.push({ photo, issue, n: k + 1, total: ps.length }));
  }
  const [at, setAt] = useState(0);
  const [top, setTop] = useState(0);
  const [open, setOpen] = useState(null);
  const colPos = useEased(top);
  const { photo: boxW, previews, mobile } = useLayout();
  if (!entries.length) return null;
  const cur = Math.min(at, entries.length - 1);
  const shownCount = Math.min(entries.length, SECTION_THUMBS);
  const last = Math.max(0, entries.length - SECTION_THUMBS);
  // Where previews would leave the photo too small, the arrows still reach every photo.
  const layout = sectionLayout(entries.length > 1 && previews ? shownCount : 0, boxW);
  const size = layout.thumb;
  const cellH = size ? size.h + SECTION_THUMB_GAP : 0;
  // Whichever photo is on show, its preview is scrolled into view in the column, one preview in from
  // the edge where there are more, so the darkened "more this way" preview stays in sight (#202).
  const topFor = (i, t) => (i <= t ? i - 1 : i >= t + SECTION_THUMBS - 1 ? i - SECTION_THUMBS + 2 : t);
  const show = (i) => {
    setAt(i);
    setTop((t) => Math.max(0, Math.min(last, topFor(i, t))));
  };
  const openEntry = (e) => setOpen({ index: Math.max(0, entries.indexOf(e)) });
  // While the column is still moving, a click on it does nothing: the preview under the pointer is
  // changing, so it may not be the one meant (#203).
  const colMoving = Math.abs(colPos - top) > 0.001;
  const onlyDemo = entries.every((e) => e.photo.demo);
  const caption = (
    <Text size="small" color="color.text.subtlest">
      {[entries.length > 1 ? `${cur + 1} of ${entries.length}` : null, onlyDemo ? 'Demo photos, made up' : null, PHONE ? 'tap a photo to look closer' : 'click a photo to enlarge'].filter(Boolean).join(' · ')}
    </Text>
  );
  return (
    // No heading: the photos speak for themselves.
    <Box xcss={card}>
     <Stack space="space.100">
      <Inline space="space.100" alignBlock="start">
        <Box xcss={sectionMainBox(layout.mainW)}>
          <Slideshow
            items={entries.map((e) => <SectionSlide key={e.photo.id} entry={e} w={layout.mainW} h={layout.mainH} onOpen={openEntry} />)}
            index={cur}
            onIndex={show}
            caption={mobile ? caption : null}
          />
        </Box>
        {size ? (
          <Box xcss={sectionColumn(size.w)}>
            {last > 0 ? <GalleryArrow up off={top <= 0} onClick={() => setTop(Math.max(0, top - 1))} /> : null}
            <Box xcss={columnFrame(layout.mainH)}>
             <Shift px={colPos * cellH} levels={shiftLevels(last * cellH)}>
              {entries.map((e, k) => {
                // At an edge with more past it: darkened, and a click scrolls that way.
                const more = k === top + SECTION_THUMBS - 1 && top < last ? 'down' : k === top && top > 0 ? 'up' : null;
                return (
                  <Box key={e.photo.id} xcss={fixedCell(cellH)}>
                    <SectionThumb
                      entry={e}
                      w={size.w}
                      h={size.h}
                      selected={k === cur}
                      more={k === cur ? null : more}
                      onPick={() => {
                        if (colMoving) return;
                        if (more && k !== cur) setTop(Math.min(last, Math.max(0, top + (more === 'down' ? 1 : -1))));
                        else show(k);
                      }}
                    />
                  </Box>
                );
              })}
             </Shift>
            </Box>
            {last > 0 ? <GalleryArrow off={top >= last} onClick={() => setTop(Math.min(last, top + 1))} /> : null}
          </Box>
        ) : null}
      </Inline>
      {mobile ? null : caption}
      {open ? (
        <PhotoModal
          photos={entries.map((e) => e.photo)}
          index={Math.min(open.index, entries.length - 1)}
          issueFor={(i) => entries[i]?.issue}
          onIndex={(i) => setOpen({ index: i })}
          onClose={() => {
            // Back on the board, show the photo you were last looking at (#204).
            show(Math.min(open.index, entries.length - 1));
            setOpen(null);
          }}
        />
      ) : null}
     </Stack>
    </Box>
  );
}

// Arrows that sit over the photo's edges: faint until the pointer is on them (#199). UI Kit has no
// absolute positioning, so each arrow is relatively positioned (painted above the photo) and a
// negative margin takes its width back, which puts it over the photo instead of beside it.
const slideArrowBase = {
  position: 'relative',
  width: '32px',
  paddingBlock: 'space.300',
  paddingInline: 'space.050',
  borderRadius: 'border.radius.200',
  backgroundColor: 'color.background.neutral.bold',
  opacity: 0.3,
  ':hover': { opacity: 0.85 },
  ':focus-visible': { opacity: 0.85 },
};
const slideArrowLeft = xcss({ ...slideArrowBase, marginInlineEnd: 'space.negative.400' });
const slideArrowRight = xcss({ ...slideArrowBase, marginInlineStart: 'space.negative.400' });
const slideFrame = xcss({ flexGrow: 1, minWidth: '0', width: '100%', overflow: 'hidden' });
// Slides (#199). UI Kit drops CSS transitions and transforms, and only accepts its own spacing steps
// for margins, so a row can't simply be shifted. Widths and heights take any value, though: each slide
// sits in a cell that shrinks from full size to nothing as the position moves past it, so the next
// one slides in over it. All slides stay rendered, so the board's height never changes (swapping them
// in and out made Jira jump the page to the top). The position eases in and out over about 0.3 s.
const SLIDE_STEPS = 10;
const SLIDE_STEP_MS = 28;
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const reducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/** A number that eases to `target` whenever it changes. */
function useEased(target) {
  const [pos, setPos] = useState(target);
  const now = useRef(target);
  const timers = useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    timers.current.forEach(clearTimeout);
    const from = now.current;
    if (from === target) return;
    const set = (v) => {
      now.current = v;
      setPos(v);
    };
    if (reducedMotion()) return set(target);
    timers.current = Array.from({ length: SLIDE_STEPS }, (_, n) =>
      setTimeout(() => set(from + (target - from) * easeInOut((n + 1) / SLIDE_STEPS)), (n + 1) * SLIDE_STEP_MS),
    );
  }, [target]);
  return pos;
}

/** How much of cell `k` is showing at position `pos`: 1 = all of it, 0 = none. */
const cellShare = (k, pos) => Math.min(1, Math.max(0, k + 1 - pos));
const xcssCache = new Map();
const cached = (key, make) => {
  if (!xcssCache.has(key)) xcssCache.set(key, xcss(make()));
  return xcssCache.get(key);
};
const round = (n) => Math.round(n * 1000) / 1000;
const HIDDEN_CELL = xcss({ display: 'none' });
// A sideways cell and its content: the content stays the frame's full width while the cell narrows.
const hCell = (share) =>
  share < 0.002 ? HIDDEN_CELL : cached(`h${round(share)}`, () => ({ width: `${round(share * 100)}%`, minWidth: `${round(share * 100)}%`, overflow: 'hidden' }));
const hInner = (share) => cached(`hi${round(share)}`, () => ({ width: `${round(100 / Math.max(share, 0.002))}%`, minWidth: `${round(100 / Math.max(share, 0.002))}%` }));

/**
 * A slideshow: one picture at a time across the full width, with ‹ › over its edges (#199).
 * `items` are elements that fill their width. On mobile the arrows are thumb-sized and under the
 * photo, beside the `caption`: a tap that just missed one over the photo opened the photo (#235).
 */
function Slideshow({ items, index, onIndex, caption = null }) {
  const n = items.length;
  const { mobile } = useLayout();
  const [own, setOwn] = useState(0);
  const at = Math.min(index ?? own, n - 1);
  // The row's position, in slides; n is a copy of the first slide after the last, so going on from
  // the last photo keeps sliding the same way and brings the first one in (then jumps back to 0).
  const [pos, setPosState] = useState(at);
  const posRef = useRef(at);
  const timers = useRef([]);
  const wrap = useRef(0);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const setPos = (v) => {
    posRef.current = v;
    setPosState(v);
  };
  const animate = (from, to, done) => {
    timers.current.forEach(clearTimeout);
    if (reducedMotion()) {
      setPos(to);
      done?.();
      return;
    }
    timers.current = Array.from({ length: SLIDE_STEPS }, (_, k) =>
      setTimeout(() => {
        setPos(from + (to - from) * easeInOut((k + 1) / SLIDE_STEPS));
        if (k === SLIDE_STEPS - 1) done?.();
      }, (k + 1) * SLIDE_STEP_MS),
    );
  };
  useEffect(() => {
    const w = wrap.current;
    wrap.current = 0;
    if (w === 1) animate(n - 1, n, () => setPos(0));
    else if (w === -1) {
      setPos(n);
      animate(n, n - 1);
    } else if (posRef.current !== at) animate(posRef.current, at);
  }, [at]);
  // Clicks faster than a redraw each count: step from the latest photo asked for, not the last one drawn (#201).
  const atRef = useRef(at);
  atRef.current = Math.min(atRef.current, n - 1);
  useEffect(() => {
    atRef.current = at;
  }, [at]);
  const step = (d) => {
    const from = atRef.current;
    const next = (from + d + n) % n;
    atRef.current = next;
    if (d === 1 && from === n - 1) wrap.current = 1;
    if (d === -1 && from === 0) wrap.current = -1;
    if (onIndex) onIndex(next);
    else setOwn(next);
  };
  const many = n > 1;
  // Only the slide on show can be focused or read out (#205); the others, and the wrap-around copy,
  // are plain pictures to the keyboard and screen readers.
  const live = (item, on, near) => (item?.type?.takesActive ? React.cloneElement(item, { active: on, near }) : item);
  const slides = many ? [...items.map((item, i) => live(item, i === at, Math.min(Math.abs(i - at), n - Math.abs(i - at)) <= 1)), live(React.cloneElement(items[0], { key: 'vicis-first-again' }), false, at === n - 1)] : items;
  const over = many && !mobile;
  const row = (
    <Inline space="space.0" alignBlock="center">
      {over ? (
        <Pressable xcss={slideArrowLeft} onClick={() => step(-1)}>
          <Icon glyph="chevron-left" label="Previous photo" color="color.icon.inverse" />
        </Pressable>
      ) : null}
      <Box xcss={slideFrame}>
        <Inline space="space.0" alignBlock="start">
          {slides.map((item, i) => (
            <Box key={item.key ?? i} xcss={hCell(cellShare(i, pos))}>
              {/* Kept to the cell's right edge, so a slide on its way out moves left with the next one. */}
              <Inline alignInline="end">
                <Box xcss={hInner(cellShare(i, pos))}>{item}</Box>
              </Inline>
            </Box>
          ))}
        </Inline>
      </Box>
      {over ? (
        <Pressable xcss={slideArrowRight} onClick={() => step(1)}>
          <Icon glyph="chevron-right" label="Next photo" color="color.icon.inverse" />
        </Pressable>
      ) : null}
    </Inline>
  );
  return (
    <Stack space="space.100">
      {row}
      {many && mobile ? (
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Box xcss={{ flexGrow: 1, minWidth: '0' }}>{caption}</Box>
          <PhotoArrows onStep={step} />
        </Inline>
      ) : (
        caption
      )}
    </Stack>
  );
}

const PhotoArrows = ({ onStep }) => (
  <Inline space="space.100">
    <ToolButton onClick={() => onStep(-1)}>
      <Icon glyph="chevron-left" label="Previous photo" />
    </ToolButton>
    <ToolButton onClick={() => onStep(1)}>
      <Icon glyph="chevron-right" label="Next photo" />
    </ToolButton>
  </Inline>
);

const slideBox = xcss({
  width: '100%',
  minHeight: '160px',
  borderRadius: 'border.radius.100',
  overflow: 'hidden',
  backgroundColor: 'color.background.neutral',
  padding: 'space.0',
});

/** One slide: the full picture across the slideshow's width; a click opens it larger. */
function PhotoSlide({ photo, onOpen }) {
  const { src, failed } = usePhoto(photo.id, true);
  return (
    <Pressable xcss={slideBox} onClick={() => onOpen(photo)}>
      {src ? (
        <Image src={src} alt={`Photo: ${photo.name}`} width="100%" />
      ) : (
        <Box xcss={{ padding: 'space.200' }}>
          <Text color="color.text.subtle">{failed ? 'This photo could not be loaded. Open the issue to see it.' : 'Loading the photo…'}</Text>
        </Box>
      )}
    </Pressable>
  );
}

/** An issue's photos: the newest large (`lead`), a row with arrows (`strip`), or thumbnails; any opens larger. */
function Photos({ issue, lead = false, strip = false, max = Infinity }) {
  const [open, setOpen] = useState(-1);
  const [slide, setSlide] = useState(0);
  const all = issue?.photos ?? [];
  const photos = all.slice(0, max);
  if (!photos.length) return null;
  const first = photos[0];
  const thumbs = lead ? [] : photos;
  // Any photo opens the full set, so Previous and Next reach the ones not shown here too.
  const openPhoto = (p) => setOpen(Math.max(0, all.findIndex((x) => x.id === p.id)));
  const modal = open >= 0 && all[open] ? <PhotoModal photos={all} index={open} issue={issue} onIndex={setOpen} onClose={() => setOpen(-1)} /> : null;
  if (strip) {
    return (
      <Stack space="space.050">
        <Slideshow items={photos.map((p) => <PhotoSlide key={p.id} photo={p} onOpen={openPhoto} />)} index={slide} onIndex={setSlide} />
        <Text size="small" color="color.text.subtlest">
          {[photos.length > 1 ? `${slide + 1} of ${photos.length}` : null, stripCredit(photos), TO_ENLARGE].filter(Boolean).join(' · ')}
        </Text>
        {modal}
      </Stack>
    );
  }
  return (
    <Stack space="space.100">
      {lead && photos.length > 1 ? <PhotoGallery photos={photos} onOpen={openPhoto} /> : null}
      {lead && photos.length === 1 ? <PhotoLead photo={first} onOpen={openPhoto} count={all.length > 1 ? `Photo 1 of ${all.length}` : null} /> : null}
      {thumbs.length ? (
        <Inline space="space.100" shouldWrap>
          {thumbs.map((p) => (
            <PhotoThumb key={p.id} photo={p} onOpen={openPhoto} />
          ))}
        </Inline>
      ) : null}
      {modal}
    </Stack>
  );
}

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
const formatTime = (iso, timeZone = 'Asia/Kuala_Lumpur') =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

// For a short line on a narrow screen: "23:00–07:00" and "Conveyor-2" stay in one piece at its end.
const whole = (text) => String(text ?? '').replace(/(\d)–(?=\d)/g, '$1\u2060–\u2060').replace(/(\w)-(?=\d)/g, '$1\u2011');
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

// Messages the app writes for people (validation, permissions): show them as they are.
const USER_ERRORS =
  /(Only a Jira admin|Only .+ can give back|can't add comments|don't have access|Keep the note under|is not an issue key|only adds notes to|There is no issue|The note is empty|is not a time zone|is not a Jira project key|at least one|Adding the note to|Tick each Must know|Pick a template first|Fill in .+ before adding|Keep the title under|is not a line in Plant settings|must be one of|Keep each answer under|can't create issues|This shift already has|can't be removed)/;
function userMessage(msg) {
  const m = msg.match(USER_ERRORS);
  if (!m) return null;
  // Keep the sentence that holds the match, without any "Error:" prefix from the bridge.
  // Drop what the bridge puts in front ("There was an error invoking the function - ", "Error: ").
  return msg.replace(/^[\s\S]*?(error invoking the function\s*-\s*|Error:\s*)/i, '').trim().replace(/\bnote\b/g, 'comment').replace(/\bnotes\b/g, 'comments'); // the board says "comment"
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
  return "Something went wrong talking to Jira. Try again. If it keeps happening, tell your Jira admin.";
}


function ageText(issue) {
  if (issue.isNew ?? issue.shiftsOpen <= 1) return 'new this shift';
  return `open ${plural(issue.shiftsOpen, 'shift')}`;
}

/**
 * An issue key that opens the issue through Jira's own navigation, not a full page load. Some
 * sites answer /browse/KEY and /jira/browse/KEY with redirects to each other while Atlassian moves
 * Jira under /jira/, and a plain link can bounce between the two (#102). If navigation fails, the
 * plain address opens in a new tab.
 */
const keyLink = xcss({ padding: 'space.0', backgroundColor: 'color.background.neutral.subtle' });
function IssueLink({ issueKey, url, inText = false }) {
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

function IssueRow({ issue, rank, showNext = false, showAge = true, quietText = 'No update last shift' }) {
  // One coloured tag per row at most (safety and line-down only); everything else is plain grey text.
  const urgent = URGENT.has(issue.category);
  const meta = [
    !urgent && (CATEGORY_LABEL[issue.category] ?? 'Task'),
    issue.line,
    cap(issue.machine),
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

function Section({ title, count, countNoun = ['item', 'items'], children }) {
  return (
    <Box xcss={card}>
      <Stack space="space.200">
        <Inline space="space.100" alignBlock="center">
          <Heading size="medium">{title}</Heading>
          {/* A word with the number, so it isn't read out as a bare figure (#117). */}
          {count != null && count !== '' ? <Lozenge>{`${count} ${Number(count) === 1 ? countNoun[0] : countNoun[1]}`}</Lozenge> : null}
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
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width.outline',
  borderStyle: 'solid',
  borderColor: 'color.border.brand',
  backgroundColor: 'color.background.accent.blue.subtlest',
});
const translatedBox = xcss({
  padding: 'space.100',
  borderRadius: 'border.radius.100',
  backgroundColor: 'color.background.accent.blue.subtlest',
});
const noteCard = xcss({
  padding: 'space.150',
  borderRadius: 'border.radius.200',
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
          placeholder="e.g. Stores promised the ABS top-up by 16:00. Check dryer 2 before then."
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

/** One open item this shift, in a line; the latest note and plant memory open on request. */
function SoFarRow({ issue }) {
  const [open, setOpen] = useState(false);
  const urgent = URGENT.has(issue.category);
  const hasMore = !!(issue.lastComment || issue.seenBefore);
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {urgent ? <Lozenge appearance="removed">{CATEGORY_LABEL[issue.category]}</Lozenge> : null}
        <IssueLink issueKey={issue.key} url={issue.url} />
        <Text>{issue.summary}</Text>
        {issue.quiet ? (
          // In its own box: a Text right after a Text gets a top margin and sat lower than the row.
          <Box>
            <Text size="small" color="color.text.subtle">
              No update yet
            </Text>
          </Box>
        ) : null}
        {hasMore ? (
          <Button appearance="subtle" spacing="compact" onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide comment' : 'Show comment'}
          </Button>
        ) : null}
      </Inline>
      {open && issue.lastComment ? <NoteLine label="Latest comment:" comment={issue.lastComment} /> : null}
      {open && issue.seenBefore ? <SeenBefore memory={issue.seenBefore} machine={issue.machine} /> : null}
    </Stack>
  );
}

/** The outgoing side: what the handover for the shift in progress will contain so far. */
function ShiftSoFar({ current, onLoad, busy }) {
  const [max, setMax] = useState(3);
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
  // Must know first, then everything else still open, each once.
  const seen = new Set();
  const items = [...(current.mustKnow ?? []), ...(current.open ?? [])].filter((i) => !seen.has(i.key) && seen.add(i.key));
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  return (
    <Section title="So far">
      <Inline space="space.100" shouldWrap>
        <Lozenge>{`${raised} raised`}</Lozenge>
        <Lozenge>{`${closed} closed`}</Lozenge>
        <Lozenge appearance={quiet ? 'inprogress' : 'default'}>{`${quiet} with no update yet`}</Lozenge>
      </Inline>
      {items.length ? (
        shown.map((i) => <SoFarRow key={i.key} issue={i} />)
      ) : (
        <Text color="color.text.subtle">Nothing is open.</Text>
      )}
      <Inline space="space.100">
        {rest ? <Button onClick={() => setMax(max + 10)}>{`Show ${Math.min(10, rest)} more${rest > 10 ? ` of ${rest}` : ''}`}</Button> : null}
        {max > 3 && items.length > 3 ? <Button onClick={() => setMax(3)}>Show fewer</Button> : null}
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

function PlantSettings({ settings, clock, ai, seedCount, onSave, onReset, busy, progress }) {
  const [confirmReset, setConfirmReset] = useState(false);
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
  const hourOptions = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, value: h }));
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
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <LoadingButton
            onClick={() =>
              onSave({
                timeZone,
                projectKey,
                confluenceSpaceKey: spaceKey,
                lines,
                shiftPattern: pattern,
                firstShiftStart: firstStart,
                categoryLabels: ownLabels,
                ...(ai?.available ? { aiDailyLimit: Number(aiLimit) } : {}),
                mustKnowTop: mkTop,
                mustKnowAlways: [...mkAlways],
                mustKnowAfterShifts: mkAfter,
              })
            }
            isLoading={busy === 'saveSettings'}
            isDisabled={!!busy}
          >
            Save settings
          </LoadingButton>
          {progress ? <Text>{progress}</Text> : null}
        </Inline>
        {/* Set apart from Save settings, and asks first: it deletes and re-makes the demo issues (#209). */}
        {/* Asked in place, not in a dialog: closing a dialog sent the page back to the top (#213). */}
        {seedCount && !confirmReset ? (
          <Inline>
            <LoadingButton onClick={() => setConfirmReset(true)} isLoading={busy === 'demoSetup'} isDisabled={!!busy}>
              Reset demo story
            </LoadingButton>
          </Inline>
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
  return (
    <Section title="Sign-off history">
      <Text size="small" color="color.text.subtle">
        Who signed each handover in the last 30 days. Nobody can edit it.
      </Text>
      {!state || state === 'loading' ? (
        <Inline>
          <LoadingButton onClick={load} isLoading={state === 'loading'}>
            Show sign-off history
          </LoadingButton>
        </Inline>
      ) : state.error ? (
        <Text color="color.text.danger">{state.error}</Text>
      ) : (
        <Stack space="space.100">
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
            <Text color="color.text.subtle">Nobody has signed a handover in the last 30 days.</Text>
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
    </Section>
  );
}

/** Text boxes grow with the text; the default stops at half the window and scrolls inside. */
const GROWS = '2000px';

/** The public site: landing page, support, privacy and terms. */
const SITE = 'https://kendramoss.github.io/vicis-works';
const helpPanel = (w) => cached(`help${w}`, () => ({ padding: 'space.200', maxWidth: `${w}px` }));
// Scrolls inside the popup: taller than the window, its last lines couldn't be reached (#177).
const helpText = xcss({ maxHeight: '400px', overflow: 'auto' });

/** The help panel: the steps for each supervisor, short enough to read at the start of a shift. */
function HelpContent({ width }) {
  const { twoPanels } = useLayout();
  return (
    <Box xcss={helpPanel(width)}>
      <Stack space="space.200">
        <Box xcss={helpText}>
          <Stack space="space.200">
            <Stack space="space.050">
              <Strong>Starting your shift</Strong>
              <Text>1. Read each Must know card and tick it.</Text>
              <Text>2. Not clear? Click Ask Vicis.</Text>
              <Text>3. Click Take the turn. Now you're in charge.</Text>
            </Stack>
            <Stack space="space.050">
              <Strong>During your shift</Strong>
              <Text>New problem? Open problems, then New report.</Text>
              <Text>Fixed one? Click its number, such as PLANT-12, and close it in Jira.</Text>
            </Stack>
            <Stack space="space.050">
              <Strong>Ending your shift</Strong>
              <Text>1. Open End of shift and click Draft handover, or write your own comment.</Text>
              <Text>2. Check it, then post it.</Text>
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
function PageHeader({ onAskVicis }) {
  const [open, setOpen] = useState(false);
  const { header, help } = useLayout();
  // One row, or the buttons under the title: the same elements, so an open help panel stays open.
  return (
    <Inline spread="space-between" alignBlock="center" space="space.200" rowSpace="space.150" shouldWrap={header === 'stack'}>
      <Heading size={header === 'stack' ? 'medium' : 'large'}>Vicis Works · Shift Board</Heading>
      <Inline space="space.100" alignBlock="center">
        {onAskVicis ? <Button onClick={onAskVicis}>Ask Vicis</Button> : null}
        <Popup
        isOpen={open}
        onClose={() => setOpen(false)}
        placement="bottom-end"
        label="What to do on this page"
        content={() => <HelpContent width={help} />}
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
          <ProgressBar value={shown} appearance={next ? 'default' : 'success'} ariaLabel={`${done} of ${total} Must know items read`} />
          <Strong>{next ? `${done} of ${total} read` : `All ${total} read`}</Strong>
          {/* In one column the cards are below this: a box that grew with each tick would push them down mid-read. */}
          {twoPanels ? <KnowList items={known} /> : null}
          {twoPanels && next ? (
            <Text size="small" color="color.text.subtle">
              <Strong>{done ? 'Next:' : 'Start with:'}</Strong> {whole(next.summary)}
            </Text>
          ) : null}
        </Stack>
      ) : null}
      <LoadingButton appearance="primary" shouldFitContainer onClick={onAck} isLoading={busy === 'acknowledge'} isDisabled={!!busy || done < total}>
        Take the turn
      </LoadingButton>
    </Stack>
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
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});
const todoDone = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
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

// Board columns share the row equally, like a kanban board, on the grey Jira uses for columns.
const columnBase = {
  padding: 'space.100',
  borderRadius: 'border.radius.200',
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
const laneCards = cached('laneCards', () => ({ maxHeight: `${Math.max(320, Math.round(((SCREEN?.height || 1000) * 0.38) / 10) * 10)}px`, overflow: 'auto' }));
// The fields keep to the left, and New report to the right.
const toolFields = xcss({ flexGrow: 1, minWidth: '0', maxWidth: '900px' });
// Big enough for a thumb in a work glove.
const toolBase = { width: '44px', height: '44px', padding: 'space.0', borderRadius: 'border.radius.100', borderWidth: 'border.width', borderStyle: 'solid' };
const toolOff = xcss({ ...toolBase, borderColor: 'color.border', backgroundColor: 'elevation.surface', ':hover': { backgroundColor: 'elevation.surface.hovered' } });
const toolOn = xcss({ ...toolBase, borderColor: 'color.border.selected', backgroundColor: 'color.background.selected' });
const toolWide = xcss({ ...toolBase, width: '92px', borderColor: 'color.border', backgroundColor: 'elevation.surface', ':hover': { backgroundColor: 'elevation.surface.hovered' } });
const toolWideOff = xcss({ ...toolBase, width: '92px', borderColor: 'color.border.disabled', backgroundColor: 'color.background.disabled' });
/** An icon, or with `wide` a word or two. */
const ToolButton = ({ on, off = false, wide = false, onClick, children }) => (
  <Pressable xcss={wide ? (off ? toolWideOff : toolWide) : on ? toolOn : toolOff} onClick={onClick} isDisabled={off}>
    <Inline alignInline="center" alignBlock="center">
      {wide ? (
        <Text weight="medium" color={off ? 'color.text.disabled' : 'color.text'}>
          {children}
        </Text>
      ) : (
        children
      )}
    </Inline>
  </Pressable>
);
const kindButton = xcss({
  width: '100%',
  padding: 'space.100',
  borderRadius: 'border.radius',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border.bold',
  backgroundColor: 'elevation.surface',
  ':hover': { backgroundColor: 'elevation.surface.hovered' },
});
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
  borderRadius: 'border.radius.100',
  backgroundColor: 'color.background.input',
  ':hover': { backgroundColor: 'color.background.input.hovered' },
});
const boardCard = xcss({
  padding: 'space.150',
  borderRadius: 'border.radius.100',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface.raised',
});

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
          {[showLine && issue.line, !urgent && (CATEGORY_LABEL[issue.category] ?? 'Task'), cap(issue.machine), issue.shiftsOpen != null && ageText(issue), issue.quiet && (live ? 'no update this shift' : 'no update last shift')]
            .filter(Boolean)
            .join(' · ')}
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

/**
 * The Open problems tab: one column per production line, with the items open on it, most urgent first.
 * Columns are lines, not stages, so cards don't move between them: an item leaves when its Jira
 * issue is closed.
 */
function LineBoard({ lines, items, machines = {}, canAdd, onAdd, adding = false, busy = false, live = false, status = null }) {
  const names = [...new Set([...(lines ?? []).map((l) => l.line), ...items.map((i) => i.line)])].filter(Boolean);
  const { twoPanels, mobile, content, read } = useLayout();
  const { lane, cards, fields } = boardFor(twoPanels && adding ? read : content, names.length, mobile);
  const [tool, setTool] = useState(null); // mobile: 'search', 'filter' or 'sort' while its fields are open
  const [find, setFind] = useState(NO_FILTER);
  const [by, setBy] = useState('urgent');
  const [formKey, setFormKey] = useState(0);
  const [focusKey, setFocusKey] = useState(0);
  const [max, setMax] = useState(RESULTS);
  const set = (change) => {
    setFind((f) => ({ ...f, ...change }));
    setMax(RESULTS);
  };
  // UI Kit's fields keep their own value, so a filter set from elsewhere remounts them.
  const reset = (change = {}) => {
    set({ ...NO_FILTER, ...change });
    setFocusKey(0);
    setFormKey((k) => k + 1);
  };
  const sorted = sortItems(items, by);
  const finding = !!(find.text.trim() || find.line || find.kind);
  const matching = finding ? filterItems(sorted, find) : [];
  // A problem reported twice is one card that names both (#225); the counts stay Jira's.
  const found = groupReports(matching);
  const lineNow = find.line ? (lines ?? []).find((l) => l.line === find.line) : null;
  const lineOptions = [{ label: 'All lines', value: '' }, ...names.map((n) => ({ label: n, value: n }))];
  const kindOptions = [{ label: 'All types', value: '' }, ...Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ label, value }))];
  const sortOptions = SORTS.map((o) => ({ label: o.label, value: o.id }));
  const columns = names.map((name) => ({ name, line: (lines ?? []).find((l) => l.line === name), items: sorted.filter((i) => i.line === name) })).map((c) => ({ ...c, cards: groupReports(c.items) }));
  const showing = (t) => !mobile || tool === t;
  const toggleTool = (t) => {
    // Opening the search puts the cursor in it, so one tap is enough to start typing.
    setFocusKey((k) => (t === 'search' && tool !== t ? k + 1 : 0));
    setTool(tool === t ? null : t);
  };
  const fieldsRow = (
    <Inline key={formKey} space="space.100" shouldWrap={fields !== 'row'}>
      {showing('search') ? (
        <Box xcss={controlBox(fields, true)}>
          <HiddenLabel htmlFor="vicis-find">Search</HiddenLabel>
          <Inline space="space.0" alignBlock="center">
            <Box xcss={searchField}>
              {/* The list follows every letter. The button puts the cursor back in the box: a new box that starts focused. */}
              <Textfield
                key={`find-${focusKey}`}
                id="vicis-find"
                autoFocus={focusKey > 0}
                defaultValue={find.text}
                placeholder="Machine, key or word"
                onChange={(e) => set({ text: e.target.value })}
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
      {showing('filter') ? (
        <Box xcss={controlBox(fields, false)}>
          <HiddenLabel htmlFor="vicis-find-line">Line</HiddenLabel>
          <Select inputId="vicis-find-line" options={lineOptions} defaultValue={lineOptions.find((o) => o.value === find.line)} onChange={(o) => set({ line: o?.value ?? '' })} />
        </Box>
      ) : null}
      {showing('filter') ? (
        <Box xcss={controlBox(fields, false)}>
          <HiddenLabel htmlFor="vicis-find-kind">Type</HiddenLabel>
          <Select inputId="vicis-find-kind" options={kindOptions} defaultValue={kindOptions.find((o) => o.value === find.kind)} onChange={(o) => set({ kind: o?.value ?? '' })} />
        </Box>
      ) : null}
      {showing('sort') ? (
        <Box xcss={controlBox(fields, false)}>
          <HiddenLabel htmlFor="vicis-find-sort">Sort by</HiddenLabel>
          <Select inputId="vicis-find-sort" options={sortOptions} defaultValue={sortOptions.find((o) => o.value === by)} onChange={(o) => setBy(o?.value ?? 'urgent')} />
        </Box>
      ) : null}
    </Inline>
  );
  // On mobile the fields wait behind three buttons; one stays lit while it is changing what's shown.
  // Disabled while the form is open, so a second click can't clear what was typed.
  const newReport = (
    <Button appearance="primary" shouldFitContainer={mobile} onClick={() => onAdd(null)} isDisabled={busy || adding}>
      New report
    </Button>
  );
  const controls = (
    <Stack key="controls" space="space.100">
      {mobile && !adding ? <Box paddingBlockEnd="space.100">{newReport}</Box> : null}
      {mobile ? (
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Text size="small" color="color.text.subtle">
            {status}
          </Text>
          <Inline space="space.100">
            <ToolButton on={tool === 'search' || !!find.text.trim()} onClick={() => toggleTool('search')}>
              <Icon glyph="search" label="Search" />
            </ToolButton>
            <ToolButton on={tool === 'filter' || !!(find.line || find.kind)} onClick={() => toggleTool('filter')}>
              <Icon glyph="filter" label="Filter by line or type" />
            </ToolButton>
            <ToolButton on={tool === 'sort' || by !== 'urgent'} onClick={() => toggleTool('sort')}>
              <Inline space="space.0">
                <Icon glyph="arrow-up" label="Sort" size="small" />
                <Icon glyph="arrow-down" label="" size="small" />
              </Inline>
            </ToolButton>
          </Inline>
        </Inline>
      ) : null}
      {mobile ? (
        tool ? fieldsRow : null
      ) : (
        <Inline space="space.200" alignBlock={fields === 'row' ? 'center' : 'start'} spread="space-between">
          <Box xcss={toolFields}>{fieldsRow}</Box>
          {newReport}
        </Inline>
      )}
    </Stack>
  );
  if (finding) {
    // Up to three across, in rows, so the order reads left to right.
    const rows = rowsOf(found.slice(0, max), cards);
    return (
      <Stack space="space.200">
        {controls}
        <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
          <Inline space="space.100" alignBlock="center">
            <Strong>{[find.line && machineNames(machines[find.line]?.map(cap)), find.line, `${matching.length} of ${plural(items.length, 'problem')}`].filter(Boolean).join(' · ')}</Strong>
            {lineNow ? <LineTag line={lineNow} /> : null}
          </Inline>
          <Button onClick={() => reset()}>Show all lines</Button>
        </Inline>
        {found.length ? null : <Text>Nothing open matches. Try fewer words, or show all lines.</Text>}
        <Stack space="space.100">
          {rows.map((row) => (
            <Inline key={row[0].key} space="space.100" alignBlock="stretch">
              {row.map((i) => (
                <Box key={i.key} xcss={cardCell(cards)}>
                  <BoardCard issue={i} live={live} showLine={!find.line} />
                </Box>
              ))}
            </Inline>
          ))}
        </Stack>
        {found.length > max ? (
          <Inline>
            <Button onClick={() => setMax(max + RESULTS)}>{`Show ${Math.min(RESULTS, found.length - max)} more`}</Button>
          </Inline>
        ) : null}
      </Stack>
    );
  }
  const column = (c, style) => (
    <Box key={c.name} xcss={style}>
      <Stack space="space.100">
        {/* People know the machines, not the line numbers, so the machines are the heading (#224). */}
        <Inline space="space.100" alignBlock="start" spread="space-between">
          <Stack>
            <Strong>{machineNames(machines[c.name]?.map(cap)) || c.name}</Strong>
            <Text size="small" color="color.text.subtle">
              {[machines[c.name]?.length && c.name, `${c.items.length} open`].filter(Boolean).join(' · ')}
            </Text>
          </Stack>
          {c.line ? <LineTag line={c.line} /> : null}
        </Inline>
        {c.items.length ? (
          <Box xcss={mobile ? undefined : laneCards}>
            <Stack space="space.100">
              {columnItems(c.cards).map((i) => (
                <BoardCard key={i.key} issue={i} live={live} />
              ))}
            </Stack>
          </Box>
        ) : (
          <Text size="small" color="color.text.subtle">
            Nothing open.
          </Text>
        )}
        {c.cards.length > columnItems(c.cards).length ? (
          <Button shouldFitContainer onClick={() => reset({ line: c.name })}>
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
      <Box xcss={laneRow}>
        <Inline space="space.100" alignBlock="start">
          {columns.map((c) => column(c, lane ? laneFor(lane) : columnFor(columns.length)))}
        </Inline>
      </Box>
    </Stack>
  );
}

function App({ onAskVicis }) {
  const { twoPanels, mobile, shortTabs } = useLayout();
  const [data, setData] = useState(null);
  // After Ask Vicis opens, a note left in Rovo should appear here without a reload (#131).
  const [watchNotesUntil, setWatchNotesUntil] = useState(0);
  const [error, setError] = useState(null); // { message, retry }
  const [busy, setBusy] = useState(null); // name of the call in flight
  const [rovoReady, setRovoReady] = useState(null); // null until known
  const [progress, setProgress] = useState(null); // demo setup step, in words
  const [refreshing, setRefreshing] = useState(false); // a stale handover being rebuilt behind the board
  const saving = useRef({}); // the read tick being saved, so the next one waits for it
  const [adding, setAddingNow] = useState(null); // { line, n }: the line to start Add an item on; n remounts the form
  // Opening or closing the form starts it clean: its kept answers and photos go.
  const setAdding = (next) => {
    kept.forget('add:');
    setAddingNow(next);
  };
  const [added, setAdded] = useState(null); // the item just added, for a confirmation with its link

  const setupDemo = async () => {
    setBusy('demoSetup');
    setError(null);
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
      // No separate "Try again": the Set up demo data button right below does that.
      setError({ message: setupProblem(err), retry: null });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  /** `form`: the call comes from a form that stays open on failure, so its own button is the retry. */
  const run = async (name, payload, label, { form = false } = {}) => {
    setBusy(name);
    setError(null);
    try {
      return await invoke(name, payload);
    } catch (err) {
      const message = friendly(label, err);
      // Retrying can't fix a refused permission or a bad input.
      const retry = form || userMessage(String(err?.message ?? '')) ? null : () => run(name, payload, label).then(apply(name));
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
      setData((d) => ({ ...result, setup: result.setup ?? d?.setup ?? null }));
      if (result.stale && result.brief) refresh(result.brief.shift.key);
    } else {
      // regenerate / saveSettings / leaveNote return only what changed.
      setData((d) => ({ ...d, ...result }));
    }
  };

  const load = () => run('getBoard', undefined, 'loading the board').then(apply('getBoard'));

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
    if (focus === 'end' && hasBrief) run('currentShift', undefined, 'loading this shift').then(apply('currentShift'));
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
  const regenerate = () => run('regenerate', undefined, 'checking Jira again').then(apply('regenerate'));
  // Photos go straight from the browser to the Jira issue, as the person (#169).
  const addPhotos = async (issueKey, photos) => {
    if (!photos?.length) return { saved: 0, failed: [] };
    setBusy('uploadPhotos');
    try {
      const result = await uploadPhotos(issueKey, photos);
      // Jira hides attachments below the text, so the report shows them as well. They are saved either way.
      if (result.saved) await invoke('showPhotos', { issueKey }).catch((err) => console.warn('Vicis Works: photos not shown in the report', err?.message ?? err));
      if (result.failed.length) {
        setError({ message: `${plural(result.failed.length, 'photo')} couldn't be added to ${issueKey}. Add ${result.failed.length === 1 ? 'it' : 'them'} on the Jira issue instead.` });
      }
      return result;
    } finally {
      setBusy(null);
    }
  };
  const saveNote = async ({ photos = [], ...note }) => {
    const result = await run('leaveNote', note, 'saving the comment', { form: true });
    if (result) setData((d) => ({ ...d, myNotes: result.myNotes, ...(note.drafted ? { draft: null } : {}) }));
    if (result && note.issueKey) await addPhotos(note.issueKey, photos);
    // The note is now the latest update on that issue, so "This shift so far" changes.
    if (result && note.issueKey) loadCurrent();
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
  const createItem = async ({ photos = [], ...item }) => {
    const result = await run('createItem', item, 'reporting the problem', { form: true });
    if (!result) return;
    const { saved } = await addPhotos(result.key, photos);
    setAdding(null);
    setAdded({ ...result, photos: saved });
    // The Open problems tab is live, so the new card shows once this shift is read again.
    loadCurrent();
  };
  const saveSettings = async (settings) => {
    const result = await run('saveSettings', settings, 'saving Plant settings', { form: true });
    // New time zone or project: load the board again (the server has already rebuilt the handover).
    if (result) await run('getBoard', undefined, 'loading the board').then(apply('getBoard'));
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
      const keys = new Set(d.myReads ?? []);
      if (on) keys.add(issueKey);
      else keys.delete(issueKey);
      return { ...d, myReads: [...keys] };
    };
    setData(flip(read));
    // One save at a time (#187): each save rewrites the whole list, so two at once could lose a tick.
    // The server's list is shown only after the last one, so a tick still waiting is not undone.
    const save = (saving.current.last ?? Promise.resolve()).then(() =>
      run('markRead', { shiftKey: brief.shift.key, issueKey, read }, 'saving the tick'),
    );
    saving.current.last = save;
    const result = await save;
    if (!result) setData(flip(!read));
    else if (saving.current.last === save) setData((d) => ({ ...d, myReads: result.myReads }));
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

  const liveText = live ? `Live from Jira, ${formatTime(live.generatedAt, tz)}` : 'Loading…';
  const tabs = [
    {
      id: 'start',
      label: taken || !mustKnow.length ? 'Start of shift' : `Start of shift (${readCount}/${mustKnow.length})`,
      // Four full names don't fit across a narrow window.
      short: taken || !mustKnow.length ? 'Start' : `Start (${readCount}/${mustKnow.length})`,
      panel: (
        <TwoPanel
          actLabel="Your part"
          photos={<PhotoSection issues={[...openItems, ...closed]} />}
          read={
              <Stack space="space.150">
                <Heading size="medium">Must know</Heading>
                {mustKnow.length ? (
                  mustKnow.map((i, n) => <MustKnowItem key={i.key} issue={i} rank={n + 1} checked={myReads.has(i.key)} onToggle={taken ? null : toggleRead} />)
                ) : (
                  <Text>Nothing open. A quiet shift.</Text>
                )}
                {/* The person's part is out of sight down here, so the same button follows the last tick (#208). */}
                {!taken && mustKnow.length && readCount >= mustKnow.length ? (
                  <LoadingButton appearance="primary" shouldFitContainer onClick={acknowledge} isLoading={busy === 'acknowledge'} isDisabled={!!busy}>
                    Take the turn
                  </LoadingButton>
                ) : null}
                {taken && mustKnow.length ? (
                  <Text>
                    <Strong>{data.me && brief.acknowledgement?.accountId === data.me ? "You're in charge. Have a good shift." : 'Turn taken.'}</Strong>
                  </Text>
                ) : null}
                {brief.limitNote ? <Text size="small" color="color.text.subtle">{brief.limitNote}</Text> : null}
              </Stack>
          }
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
              {mobile ? null : (
                <Text size="small" color="color.text.subtle">
                  {liveText}
                </Text>
              )}
              {!live && brief.storedTrim?.dropped ? (
                <Text size="small" color="color.text.subtle">
                  {`${brief.storedTrim.dropped} lower-ranked items are not in the saved handover (it was too big to keep whole). They appear here once the live view loads.`}
                </Text>
              ) : null}
              {(live ?? brief).limitNote ? (
                <Text size="small" color="color.text.subtle">{(live ?? brief).limitNote}</Text>
              ) : null}
              <LineBoard lines={lineStatus} items={lineItems} machines={machines} live={!!live} status={liveText} canAdd={plantLines} onAdd={openAdd} adding={!!adding} busy={!!busy} />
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
          actLabel="Your part"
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
          actLabel="Your part"
          read={
            <Stack space="space.300">
              {isAdmin && data.settings ? (
                <PlantSettings
                  settings={data.settings}
                  clock={clock}
                  ai={data.ai}
                  seedCount={data.setup?.seedCount ?? 0}
                  onSave={saveSettings}
                  onReset={setupDemo}
                  busy={busy}
                  progress={progress}
                />
              ) : null}
              {isAdmin ? <SignoffHistory timeZone={tz} /> : null}
              <Section title="Saved handovers">
                <Text>
                  Each handover is saved as a Confluence page when its shift ends.
                </Text>
                {brief.confluenceUrl ? (
                  <Inline>
                    <LinkButton href={brief.confluenceUrl} target="_blank">
                      {`See the saved copy for the ${brief.shift.name.toLowerCase()} shift`}
                    </LinkButton>
                  </Inline>
                ) : (
                  <Text size="small" color="color.text.subtle">
                    No saved copy for this shift yet. If none ever appear, ask a Jira admin to install Vicis Works in Confluence.
                  </Text>
                )}
              </Section>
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
          act={
            <Stack space="space.200">
              <Section title="Up to date">
                <Text>
                  {`Last checked Jira: ${formatTime(brief.generatedAt, tz)}, plant time (${clock.zone}).`}
                </Text>
                <Inline>
                  <LoadingButton onClick={regenerate} isLoading={busy === 'regenerate'} isDisabled={!!busy}>
                    Check Jira again
                  </LoadingButton>
                </Inline>
              </Section>
              {isAdmin && data.settings ? null : (
                <Text size="small" color="color.text.subtle">
                  The plant's time zone, shifts and lines are set by a Jira admin, in this tab.
                </Text>
              )}
            </Stack>
          }
        />
      ),
    },
  ];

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

      {problem}

      {/* Views of the same handover, one per job, instead of one long page. Panels stay mounted,
          so a half-written note survives a look at the board. */}
      <Tabs
        id="vicis-views"
        shouldUnmountTabPanelOnChange={false}
        defaultSelected={data.focus === 'end' ? Math.max(0, tabs.findIndex((t) => t.id === 'end')) : 0}
        onChange={(index) => {
          // End of shift and Open problems both show this shift so far: read it again when it's over a minute old.
          if (['end', 'lines'].includes(tabs[index]?.id) && busy !== 'currentShift' && !(Date.now() - new Date(data.current?.generatedAt ?? 0) < 60000)) loadCurrent();
          // Notes may have been left elsewhere (Rovo, another tab) since the board loaded.
          if (tabs[index]?.id === 'end') readNotes();
          // Settings needs the demo issue count for Reset demo story; it isn't loaded with the board.
          if (tabs[index]?.id === 'settings' && isAdmin && !data.setup) {
            invoke('setupStatus')
              .then((r) => setData((d) => ({ ...d, setup: r.setup })))
              .catch((err) => console.warn('Vicis Works: reading the demo status failed', err));
          }
        }}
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
    </Stack>
  );
}

/** The page frame: the header on every screen, with Ask Vicis once there is a handover to ask about. */
function Root() {
  const [askVicis, setAskVicis] = useState(null);
  return (
    <Stack space="space.300">
      <PageHeader onAskVicis={askVicis} />
      <App onAskVicis={setAskVicis} />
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
