// The photo viewer's own page, shown inside the board's popup. UI Kit passes no pinches, drags or
// scroll wheel to an app, so this one part is plain HTML. It only draws what the board sends it:
// the picture comes from the board, which loads it with the person's own Jira access.
import { events } from '@forge/bridge';
import { clampZoom, placeAt, scrollFor, swipeOf } from '../lib/zoom.js';

const stage = document.getElementById('stage');
const pad = document.getElementById('pad');
const img = document.getElementById('photo');
const note = document.getElementById('note');
const arrows = [document.getElementById('prev'), document.getElementById('next')];
const send = (name, payload) => events.emit(`vicis-viewer-${name}`, payload).catch(() => {});

let answered = false;
let zoom = 1;
let shown = null;
let count = 1;
const photo = () => ({ w: img.naturalWidth || 4, h: img.naturalHeight || 3 });
// The outer size: scroll bars appearing must not move the photo.
const view = () => ({ w: stage.offsetWidth, h: stage.offsetHeight });

function draw(scroll) {
  const v = view();
  const p = placeAt(photo(), v, zoom);
  Object.assign(img.style, { width: `${p.w}px`, height: `${p.h}px`, left: `${p.left}px`, top: `${p.top}px` });
  Object.assign(pad.style, { width: `${zoom > 1 ? Math.max(p.w, v.w) : 0}px`, height: `${zoom > 1 ? Math.max(p.h, v.h) : 0}px` });
  stage.classList.toggle('zoomed', zoom > 1);
  stage.scrollLeft = scroll.x;
  stage.scrollTop = scroll.y;
}
const spot = (e) => {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
function zoomTo(next, point) {
  const to = clampZoom(next);
  const scroll = scrollFor(photo(), view(), zoom, to, { x: stage.scrollLeft, y: stage.scrollTop }, point);
  zoom = to;
  draw(scroll);
  remember();
}
const step = (d) => count > 1 && send('step', d);

// ── Wheel and trackpad: zoom at the pointer ──
stage.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (!shown) return;
    const px = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    // A trackpad pinch arrives as small steps with ctrlKey.
    zoomTo(zoom * Math.exp(-Math.max(-150, Math.min(150, px)) * (e.ctrlKey ? 0.01 : 0.002)), spot(e));
  },
  { passive: false },
);

// ── Fingers and mouse: drag to move, two fingers to zoom, swipe a whole photo for the next one ──
const down = new Map();
let start = null;
let pinch = null;
let speed = { x: 0, y: 0, t: 0 };
let glide = 0;
let lastTap = null;
const slide = (x) => (img.style.transform = x ? `translateX(${x}px)` : '');

stage.addEventListener('pointerdown', (e) => {
  const at = spot(e);
  // The scroll bars work as usual.
  if (e.button > 0 || at.x > stage.clientWidth || at.y > stage.clientHeight) return;
  cancelAnimationFrame(glide);
  e.preventDefault();
  stage.focus({ preventScroll: true });
  stage.setPointerCapture(e.pointerId);
  down.set(e.pointerId, at);
  speed = { x: 0, y: 0, t: e.timeStamp };
  if (down.size === 1) start = { ...at, moved: false, type: e.pointerType };
  if (down.size === 2) {
    slide(0);
    start = null;
    pinch = null;
  }
  stage.classList.add('held');
});
stage.addEventListener('pointermove', (e) => {
  const was = down.get(e.pointerId);
  if (!was || !shown) return;
  const at = spot(e);
  down.set(e.pointerId, at);
  if (down.size === 2) {
    const [a, b] = [...down.values()];
    const now = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (pinch) {
      // Both fingers moving together moves the photo as well.
      stage.scrollLeft -= now.x - pinch.x;
      stage.scrollTop -= now.y - pinch.y;
      zoomTo(zoom * (now.d / pinch.d), now);
    }
    pinch = now;
    return;
  }
  if (down.size !== 1) return;
  if (start && Math.hypot(at.x - start.x, at.y - start.y) > 6) start.moved = true;
  if (zoom > 1) {
    stage.scrollLeft -= at.x - was.x;
    stage.scrollTop -= at.y - was.y;
    const dt = Math.max(1, e.timeStamp - speed.t);
    speed = { x: 0.6 * speed.x + (0.4 * (at.x - was.x)) / dt, y: 0.6 * speed.y + (0.4 * (at.y - was.y)) / dt, t: e.timeStamp };
  } else if (start && count > 1 && start.type !== 'mouse') slide(at.x - start.x);
});
function release(e) {
  if (!down.delete(e.pointerId)) return;
  pinch = null;
  if (down.size) return;
  stage.classList.remove('held');
  slide(0);
  const s = start;
  start = null;
  if (!s || e.type === 'pointercancel') return;
  const at = spot(e);
  if (!s.moved) {
    // Double tap or double click: closer at that spot, or back to the whole photo.
    if (lastTap && e.timeStamp - lastTap.t < 350 && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < 30) {
      lastTap = null;
      zoomTo(zoom > 1 ? 1 : 2.5, at);
    } else lastTap = { ...at, t: e.timeStamp };
    return;
  }
  if (zoom === 1) {
    if (s.type !== 'mouse') {
      const d = swipeOf(at.x - s.x, at.y - s.y);
      if (d) step(d);
    }
    return;
  }
  // Let go while moving: the photo glides to a stop.
  if (s.type === 'mouse' || e.timeStamp - speed.t > 60 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let { x, y } = speed;
  let t = performance.now();
  const run = (now) => {
    const dt = Math.min(40, now - t);
    t = now;
    stage.scrollLeft -= x * dt;
    stage.scrollTop -= y * dt;
    const slow = 0.995 ** dt;
    x *= slow;
    y *= slow;
    if (Math.hypot(x, y) > 0.02) glide = requestAnimationFrame(run);
  };
  glide = requestAnimationFrame(run);
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
// iPhones would otherwise zoom the whole page.
for (const name of ['gesturestart', 'gesturechange']) document.addEventListener(name, (e) => e.preventDefault(), { passive: false });

// ── Keyboard ──
document.addEventListener('keydown', (e) => {
  const v = view();
  const mid = { x: v.w / 2, y: v.h / 2 };
  if (e.key === 'Escape') send('close');
  else if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.4, mid);
  else if (e.key === '-') zoomTo(zoom / 1.4, mid);
  else if (e.key === '0') zoomTo(1, mid);
  // Zoomed in, the arrow keys scroll the photo, as they do in any scrolling box.
  else if (zoom === 1 && e.key === 'ArrowLeft') step(-1);
  else if (zoom === 1 && e.key === 'ArrowRight') step(1);
  else return;
  e.preventDefault();
});
arrows[0].addEventListener('click', () => step(-1));
arrows[1].addEventListener('click', () => step(1));

// Turning the phone, or a window that changes size, keeps the middle of the view where it was.
let middle = null;
const sameView = () => middle && middle.w === stage.offsetWidth && middle.h === stage.offsetHeight;
function remember() {
  const v = view();
  const p = placeAt(photo(), v, zoom);
  middle = { ...v, x: (stage.scrollLeft + v.w / 2 - p.left) / p.w, y: (stage.scrollTop + v.h / 2 - p.top) / p.h };
}
stage.addEventListener('scroll', () => sameView() && remember());
let told = 0;
new ResizeObserver(() => {
  // The board sets this page's height from its width and the photo's shape.
  if (answered && told !== stage.offsetWidth) send('width', (told = stage.offsetWidth));
  if (!shown || sameView()) return;
  const v = view();
  const p = placeAt(photo(), v, zoom);
  draw(zoom > 1 && middle ? { x: middle.x * p.w + p.left - v.w / 2, y: middle.y * p.h + p.top - v.h / 2 } : { x: 0, y: 0 });
  remember();
}).observe(stage);

// ── The board says which photo to show ──
function show(p) {
  answered = true;
  count = p.count;
  for (const a of arrows) a.hidden = count < 2;
  note.textContent = p.src ? '' : p.failed ? 'This photo could not be loaded. Open the issue to see it.' : 'Loading the photo…';
  if (p.src && p.id === shown) return;
  cancelAnimationFrame(glide);
  shown = null;
  zoom = 1;
  img.hidden = true;
  if (!p.src) return;
  img.alt = p.alt;
  img.onload = () => {
    shown = p.id;
    img.hidden = false;
    draw({ x: 0, y: 0 });
    remember();
  };
  img.onerror = () => {
    note.textContent = 'This photo could not be shown. Open the issue to see it.';
  };
  img.src = p.src;
}
events.on('vicis-viewer-show', show).then(() => {
  // The board may start listening after this page has loaded, so keep asking until it answers.
  const ask = () => {
    if (answered) return;
    send('ready', stage.offsetWidth);
    setTimeout(ask, 300);
  };
  ask();
});
