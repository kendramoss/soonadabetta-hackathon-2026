// The photos: loading them, the photo section, the slideshow and the viewer. The Shift Board and the
// photo panel on a Jira issue show the same ones.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Frame, Icon, Image, Inline, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition, Pressable, Stack, Text, xcss } from '@forge/react';
import { events, requestJira } from '@forge/bridge';
import { fitIn, imageSize } from '../lib/imageSize.js';
import { viewerHeight } from '../lib/zoom.js';
import { stepIn } from '../lib/boardState.js';
import { IssueLink, PHONE, TO_ENLARGE, ToolButton, cached, card, formatTime, useLayout } from './shared.jsx';

// ── Photos (#169) ──
// Pictures go between the browser and Jira through the person's own session (requestJira from
// @forge/bridge): Jira's permissions apply to each photo, and nothing passes through the app's
// functions or storage.
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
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
  borderRadius: '4px',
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
  photo.demo ? 'Demo photo, AI-generated' : [photo.by, photo.at && formatTime(photo.at, tz)].filter(Boolean).join(' · ');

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

/**
 * One photo to look at closely, as in a photos app: pinch or scroll to zoom, drag to move, swipe for
 * the next (#231). UI Kit passes none of that to an app, so this part is a small page of its own
 * (src/viewer), which draws the picture the board sends it. Where it doesn't answer, the plain
 * slideshow is shown.
 */
function PhotoViewer({ photos, index, onIndex, onClose, caption }) {
  const { mobile, sideways, tall, content } = useLayout();
  const photo = photos[index];
  const { src, failed } = usePhoto(photo.id, true);
  const [state, setState] = useState('waiting');
  // The viewer says how wide it is; until then, about the popup's width less its sides.
  const [width, setWidth] = useState(null);
  // The last photo's shape stays until the next one is here, so the box doesn't jump twice.
  const size = useRef(null);
  size.current = useMemo(() => (src ? imageSize(src) : null), [src]) ?? size.current;
  const now = useRef(null);
  now.current = {
    show: { id: photo.id, src, failed, alt: `Photo: ${photo.name}`, count: photos.length },
    step: (d) => onIndex((index + (d < 0 ? -1 : 1) + photos.length) % photos.length),
    close: onClose,
  };
  const send = () => events.emit('vicis-viewer-show', now.current.show).catch(() => {});
  useEffect(() => {
    let live = true;
    const subs = [
      events.on('vicis-viewer-ready', (w) => {
        if (!live) return;
        if (w > 0) setWidth(w);
        setState('ready');
        send();
      }),
      events.on('vicis-viewer-width', (w) => live && w > 0 && setWidth(w)),
      events.on('vicis-viewer-step', (d) => live && now.current.step(d)),
      events.on('vicis-viewer-close', () => live && now.current.close()),
    ];
    const late = setTimeout(() => setState((v) => (v === 'waiting' ? 'missing' : v)), 8000);
    return () => {
      live = false;
      clearTimeout(late);
      subs.forEach((sub) => sub.then((x) => x.unsubscribe()).catch(() => {}));
    };
  }, []);
  useEffect(() => {
    if (state === 'ready') send();
  }, [state, photo.id, src, failed]);
  if (state === 'missing') {
    const said = (
      <Text size="small" color="color.text.subtle">
        {caption}
      </Text>
    );
    return <Slideshow items={photos.map((p) => <ModalPhoto key={p.id} photo={p} />)} index={index} onIndex={onIndex} caption={said} />;
  }
  const height = viewerHeight(size.current, width ?? Math.min(content - 16, 860), tall * (sideways ? 0.5 : mobile ? 0.6 : 0.55));
  // One line on a phone, so the popup stays short.
  const hint = PHONE ? 'pinch to zoom, drag to move' : 'scroll to zoom, drag to move';
  return (
    <Stack space="space.100">
      <Frame resource="viewer" width="100%" height={`${height}px`} />
      <Text size="small" color="color.text.subtle">
        {[caption, hint].filter(Boolean).join(' · ')}
      </Text>
    </Stack>
  );
}

function PhotoModal({ photos, index, issue: oneIssue, issueFor, onIssue = false, onIndex, onClose }) {
  const photo = photos[index];
  // The photo box passes every item's photos, so each photo names its own item (#204).
  const issue = issueFor ? issueFor(index) : oneIssue;
  const many = photos.length > 1;
  return (
    <ModalTransition>
      <Modal onClose={onClose} width="x-large" label={`Photo: ${photo.name}`}>
        <ModalHeader>
          <ModalTitle>{[issue?.key, photo.name].filter(Boolean).join(' · ')}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <PhotoViewer
            photos={photos}
            index={index}
            onIndex={onIndex}
            onClose={onClose}
            caption={[many ? `${index + 1} of ${photos.length}` : null, photoCredit(photo)].filter(Boolean).join(' · ')}
          />
        </ModalBody>
        <ModalFooter>
          {issue && !onIssue ? <IssueLink issueKey={issue.key} url={issue.url} /> : null}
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
  borderRadius: '4px',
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
  borderRadius: '4px',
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
  borderRadius: '4px',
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
const vArrowUp = xcss({ ...vArrowBase, marginBlockEnd: 'space.negative.400', borderStartStartRadius: '4px', borderStartEndRadius: '4px' });
const vArrowDown = xcss({ ...vArrowBase, marginBlockStart: 'space.negative.400', borderEndStartRadius: '4px', borderEndEndRadius: '4px' });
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
  const [topAt, setTop] = useState(0);
  const last = Math.max(0, photos.length - GALLERY_SHOWN);
  const top = Math.min(topAt, last);
  const pos = useEased(top);
  const pick = (p) => setSel(Math.max(0, photos.findIndex((x) => x.id === p.id)));
  const paged = photos.length > GALLERY_SHOWN;
  return (
    <Inline space="space.150" alignBlock="start">
      <Box xcss={{ flexGrow: 1, minWidth: '0' }}>
        <PhotoLead photo={photos[sel]} onOpen={onOpen} fixed count={`${sel + 1} of ${photos.length}`} />
      </Box>
      <Box xcss={galleryColumn}>
        {paged ? <GalleryArrow up off={top <= 0} onClick={() => setTop((t) => stepIn(t, -1, last + 1))} /> : null}
        <Box xcss={galleryFrame}>
          {photos.map((p, k) => (
            <Box key={p.id} xcss={vCell(cellShare(k, pos), k, photos.length)}>
              <GalleryThumb photo={p} selected={k === sel} onPick={pick} />
            </Box>
          ))}
        </Box>
        {paged ? <GalleryArrow off={top >= last} onClick={() => setTop((t) => stepIn(t, 1, last + 1))} /> : null}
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
const sized = (w, h) => cached(`sz${w}x${h}`, () => ({ width: `${w}px`, height: `${h}px`, overflow: 'hidden', borderRadius: '4px' }));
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

function SectionSlide({ entry, w, h, onOpen, onIssue, active = true, near = true }) {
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
          tag={onIssue ? photo.name : [issue.key, total > 1 ? `photo ${n} of ${total}` : 'photo', issue.summary].join(' · ')}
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

function SectionThumb({ entry, w, h, selected, more, onPick, onIssue }) {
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
              tag={onIssue ? `${entry.n} of ${entry.total}` : `${entry.issue.key} · ${entry.n}`}
              small
              on={selected}
            />
          ) : null}
        </Box>
      </Box>
    </Pressable>
  );
}

/** Every photo on the given items, in one section. Nothing when none has a photo. `onIssue`: shown on the issue's own page. */
export function PhotoSection({ issues, onIssue = false }) {
  const entries = [];
  const seen = new Set();
  for (const issue of issues ?? []) {
    if (!issue || seen.has(issue.key)) continue;
    seen.add(issue.key);
    const ps = issue?.photos ?? [];
    ps.forEach((photo, k) => entries.push({ photo, issue, n: k + 1, total: ps.length }));
  }
  const [at, setAt] = useState(0);
  const [topAt, setTop] = useState(0);
  const last = Math.max(0, entries.length - SECTION_THUMBS);
  const top = Math.min(topAt, last); // photos can go while the column is scrolled down
  const [open, setOpen] = useState(null);
  const colPos = useEased(top);
  const { photo: boxW, previews, mobile } = useLayout();
  if (!entries.length) return null;
  const cur = Math.min(at, entries.length - 1);
  const shownCount = Math.min(entries.length, SECTION_THUMBS);
  // Where previews would leave the photo too small, the arrows still reach every photo.
  const layout = sectionLayout(entries.length > 1 && previews ? shownCount : 0, boxW);
  const size = layout.thumb;
  const cellH = size ? size.h + SECTION_THUMB_GAP : 0;
  // Whichever photo is on show, its preview is scrolled into view in the column, one preview in from
  // the edge where there are more, so the darkened "more this way" preview stays in sight (#202).
  const topFor = (i, t) => (i <= t ? i - 1 : i >= t + SECTION_THUMBS - 1 ? i - SECTION_THUMBS + 2 : t);
  const show = (i) => {
    setAt(i);
    setTop((t) => Math.max(0, Math.min(last, topFor(i, Math.min(t, last)))));
  };
  const openEntry = (e) => setOpen({ index: Math.max(0, entries.indexOf(e)) });
  // While the column is still moving, a click on it does nothing: the preview under the pointer is
  // changing, so it may not be the one meant (#203).
  const colMoving = Math.abs(colPos - top) > 0.001;
  const onlyDemo = entries.every((e) => e.photo.demo);
  const caption = (
    <Text size="small" color="color.text.subtlest">
      {[entries.length > 1 ? `${cur + 1} of ${entries.length}` : null, onlyDemo ? 'Demo photos, AI-generated' : null, PHONE ? 'tap a photo to look closer' : 'click a photo to enlarge'].filter(Boolean).join(' · ')}
    </Text>
  );
  return (
    // No heading: the photos speak for themselves.
    <Box xcss={card}>
     <Stack space="space.100">
      <Inline space="space.100" alignBlock="start">
        <Box xcss={sectionMainBox(layout.mainW)}>
          <Slideshow
            items={entries.map((e) => <SectionSlide key={e.photo.id} entry={e} w={layout.mainW} h={layout.mainH} onOpen={openEntry} onIssue={onIssue} />)}
            index={cur}
            onIndex={show}
            caption={mobile ? caption : null}
          />
        </Box>
        {size ? (
          <Box xcss={sectionColumn(size.w)}>
            {last > 0 ? <GalleryArrow up off={top <= 0} onClick={() => setTop((t) => stepIn(t, -1, last + 1))} /> : null}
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
                      onIssue={onIssue}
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
            {last > 0 ? <GalleryArrow off={top >= last} onClick={() => setTop((t) => stepIn(t, 1, last + 1))} /> : null}
          </Box>
        ) : null}
      </Inline>
      {mobile ? null : caption}
      {open ? (
        <PhotoModal
          photos={entries.map((e) => e.photo)}
          index={Math.min(open.index, entries.length - 1)}
          issueFor={(i) => entries[i]?.issue}
          onIssue={onIssue}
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
  borderRadius: '8px',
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
export function useEased(target) {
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
export const cellShare = (k, pos) => Math.min(1, Math.max(0, k + 1 - pos));
export const round = (n) => Math.round(n * 1000) / 1000;
export const HIDDEN_CELL = xcss({ display: 'none' });
// A sideways cell and its content: the content stays the frame's full width while the cell narrows.
const hCell = (share) =>
  share < 0.002 ? HIDDEN_CELL : cached(`h${round(share)}`, () => ({ width: `${round(share * 100)}%`, minWidth: `${round(share * 100)}%`, overflow: 'hidden' }));
const hInner = (share) => cached(`hi${round(share)}`, () => ({ width: `${round(100 / Math.max(share, 0.002))}%`, minWidth: `${round(100 / Math.max(share, 0.002))}%` }));

/**
 * A slideshow: one picture at a time across the full width, with ‹ › over its edges (#199).
 * `items` are elements that fill their width. On mobile the arrows are thumb-sized and under the
 * photo, beside the `caption`: a tap that just missed one over the photo opened the photo (#235).
 */
export function Slideshow({ items, index, onIndex, caption = null }) {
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
  borderRadius: '4px',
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
export function Photos({ issue, lead = false, strip = false, max = Infinity }) {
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
