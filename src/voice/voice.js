// The voice popup's own page (#232): listen, show what was heard, let the person change it, then ask
// the board to do it. UI Kit gives an app no microphone, so this part is plain HTML, shown with Frame.
// The browser writes the words. This page keeps no sound and no words, and only the board saves things.
import { events } from '@forge/bridge';
import { needOf, planOf } from '../lib/voice.js';
import { TEMPLATES } from '../lib/templates.js';

const main = document.getElementById('main');
const emit = (name, payload) => events.emit(`vicis-voice-${name}`, payload).catch(() => {});
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LANG = /^en\b/i.test(navigator.language) ? navigator.language : 'en-GB';
let ctx = null;

/** A small element builder: h('p', { class: 'x', onclick }, 'text', child). Text is never read as HTML. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
const button = (text, onclick, more = {}) => h('button', { type: 'button', class: more.main ? 'btn main' : 'btn', onclick, disabled: more.disabled }, text);
function micIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3');
  svg.append(path);
  return svg;
}
function page(...kids) {
  main.replaceChildren(...kids.flat().filter(Boolean));
  main.querySelectorAll('textarea').forEach(grow);
  main.querySelector('h2')?.focus({ preventScroll: true });
  tall();
}
const grow = (t) => {
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + 2}px`;
};
let sent = 0;
/** The board makes the popup as tall as this page. */
function tall() {
  const now = Math.ceil(main.getBoundingClientRect().height);
  if (now !== sent) emit('height', (sent = now));
}
new ResizeObserver(tall).observe(main);

// ── Listening ──
const PROBLEMS = {
  'not-allowed': 'The microphone is off for this page. Allow it in your browser, or type instead.',
  'service-not-allowed': 'This browser does not let the page turn speech into words. Type instead.',
  'audio-capture': 'No microphone was found. Type instead.',
  network: 'The browser could not reach its speech service. Try again, or type instead.',
  none: 'This browser cannot turn speech into words. Type instead.',
};
let stopNow = () => {};
// Where the sound itself can't be measured, the bars follow the speech service's own signals.
let signals = PHONE;

/**
 * Listen until stopped. Calls words(final, partly) as they arrive, level(0..1) with how loud it is,
 * and problem(message) when it can't go on. Returns a function that stops and gives all the words.
 */
function hear({ words = () => {}, level = () => {}, problem = () => {}, started = () => {} }) {
  stopNow();
  let on = true;
  let said = '';
  let partly = '';
  let rec = null;
  let sound = null;
  const stop = () => {
    if (!on) return said;
    on = false;
    said = `${said} ${partly}`.trim();
    rec?.abort();
    sound?.();
    if (stopNow === stop) stopNow = () => {};
    return said;
  };
  stopNow = stop;
  const fail = (code) => {
    if (!on) return;
    stop();
    console.warn('Vicis Works: listening stopped', code);
    problem(PROBLEMS[code] ?? PROBLEMS.network);
  };
  if (!Speech) {
    setTimeout(() => fail('none'));
    return stop;
  }
  const listen = () => {
    rec = new Speech();
    rec.lang = LANG;
    rec.interimResults = true;
    // Android repeats itself in one long session, so phones listen a phrase at a time.
    rec.continuous = !PHONE;
    rec.onresult = (e) => {
      if (!on) return;
      partly = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const t = e.results[i][0].transcript.trim();
        if (e.results[i].isFinal) said = `${said} ${t}`.trim();
        else partly = `${partly} ${t}`.trim();
      }
      if (signals) level(0.9);
      words(said, partly);
    };
    if (signals) {
      rec.onspeechstart = () => level(0.7);
      rec.onspeechend = () => level(0);
    }
    // The microphone is really on: say so now, not only once speech is heard (#241). On a phone the
    // service starts again after each phrase, so this comes more than once.
    rec.onstart = () => on && started();
    rec.onaudiostart = () => on && started();
    rec.onerror = (e) => {
      if (!['no-speech', 'aborted'].includes(e.error)) fail(e.error);
    };
    // Browsers stop after a silence; the person says when they are done.
    rec.onend = () => {
      if (!on) return;
      if (partly) {
        said = `${said} ${partly}`.trim();
        partly = '';
        words(said, '');
      }
      setTimeout(() => on && listen(), 150);
    };
    try {
      rec.start();
    } catch (err) {
      fail(err?.name === 'NotAllowedError' ? 'not-allowed' : 'network');
    }
  };
  // A phone gives its microphone to one listener at a time, so there the bars follow the speech
  // service's own "I hear speech" signals. On a computer they follow the real sound.
  if (PHONE) listen();
  else {
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
        const off = () => stream.getTracks().forEach((t) => t.stop());
        if (!on) return off();
        const audio = new AudioContext();
        const meter = audio.createAnalyser();
        meter.fftSize = 1024;
        audio.createMediaStreamSource(stream).connect(meter);
        audio.resume().catch(() => {});
        signals = audio.state !== 'running';
        audio.onstatechange = () => {
          signals = audio.state !== 'running';
        };
        const data = new Float32Array(meter.fftSize);
        const timer = setInterval(() => {
          if (signals) return;
          meter.getFloatTimeDomainData(data);
          let sum = 0;
          for (const x of data) sum += x * x;
          level(Math.min(1, Math.max(0, Math.sqrt(sum / data.length) - 0.006) * 9));
        }, 40);
        sound = () => {
          clearInterval(timer);
          off();
          audio.close().catch(() => {});
        };
        listen();
      })
      .catch((err) => fail(err?.name === 'NotFoundError' ? 'audio-capture' : 'not-allowed'));
    if (!navigator.mediaDevices) setTimeout(() => fail('none'));
  }
  return stop;
}

/** The moving bars. They move only when there is sound, so they never claim to hear what they don't. */
function bars(canvas, onState) {
  const N = 48;
  const heights = new Array(N).fill(0);
  let target = 0;
  let shown = 0;
  let heard = 0;
  let quiet = performance.now();
  let pushed = 0;
  let run = true;
  const draw = (t) => {
    if (!run) return;
    // Phones give signals, not loudness: between them the bars settle.
    if (signals) target *= 0.97;
    const wobble = signals ? 0.55 + 0.45 * Math.abs(Math.sin(t / 90) * Math.sin(t / 37)) : 1;
    shown += (target * wobble - shown) * (target > shown ? 0.6 : 0.15);
    if (t - pushed > 45) {
      heights.push(shown);
      heights.shift();
      pushed = t;
    }
    if (target > 0.08) heard = quiet = t;
    onState(heard && t - heard < 700 ? 'yes' : t - quiet > 7000 ? 'no' : 'wait');
    const w = canvas.clientWidth;
    const tallest = canvas.clientHeight;
    const d = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(tallest * d);
    }
    const g = canvas.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, tallest);
    if (CALM) {
      // Less motion: one bar that fills with the sound.
      g.fillStyle = '#cfe1fd';
      g.fillRect(w * 0.2, tallest / 2 - 6, w * 0.6, 12);
      g.fillStyle = '#1868db';
      g.fillRect(w * 0.2, tallest / 2 - 6, w * 0.6 * Math.min(1, shown), 12);
    } else {
      const n = Math.max(2, Math.min(N, Math.floor(w / 9)));
      const gap = w / n;
      for (let i = 0; i < n; i += 1) {
        const v = heights[N - n + i];
        const k = i / (n - 1);
        const y = Math.max(5, Math.min(1, v) * tallest * 0.94);
        g.fillStyle = v < 0.05 ? '#a9c8f5' : `rgb(${24 + 10 * k}, ${104 + 56 * k}, ${219 - 112 * k})`;
        g.beginPath();
        g.roundRect(i * gap + gap / 2 - 2.5, (tallest - y) / 2, 5, y, 2.5);
        g.fill();
      }
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  // Silence is counted from when the microphone is on, not from when the screen opened.
  return { level: (v) => (target = v), begin: () => (quiet = performance.now()), stop: () => (run = false) };
}

const WHERE = 'Your browser writes the words and may send your voice to its maker.';

function examples() {
  const machine = ctx.items.find((i) => i.machine)?.machine?.replace('-', ' ') ?? 'Conveyor 2';
  return [`Comment on ${machine} that the hose is replaced`, `Mark ${machine} as read`, 'Report oil on the floor and tell the next shift to keep the tape up', `Has ${machine} failed before?`];
}

function listening(before = '') {
  const live = h('p', { class: 'live', 'aria-live': 'polite' }, before || h('i', {}, 'Your words show here as you speak.'));
  const state = h('span', {}, 'Starting the microphone');
  const dot = h('span', { class: 'dot' });
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const tips = before ? null : h('div', {}, h('p', { class: 'label' }, 'For example'), h('ul', { class: 'egs' }, examples().map((t) => h('li', {}, `“${t}”`))));
  let began = false;
  const WORDS = { yes: 'I can hear you', no: "I can't hear you. Speak a bit closer.", wait: 'Listening' };
  const motion = bars(canvas, (s) => {
    if (!began) return;
    dot.classList.toggle('yes', s === 'yes');
    if (state.textContent !== WORDS[s]) state.textContent = WORDS[s];
  });
  const box = h('div', { class: 'hear' }, canvas, h('div', { class: 'state', role: 'status' }, dot, state));
  // Some browsers ask first; if it isn't on after a while, say why it may be waiting.
  const slow = setTimeout(() => {
    if (!began) state.textContent = 'Still starting the microphone. If your browser asks, allow it.';
  }, 6000);
  const stop = hear({
    started: () => {
      clearTimeout(slow);
      if (began) return;
      began = true;
      motion.begin();
      state.textContent = WORDS.wait;
    },
    level: (v) => {
      began = true;
      motion.level(v);
    },
    words: (said, partly) => {
      began = true;
      if (tips) tips.hidden = true;
      live.replaceChildren([before, said].filter(Boolean).join(' '), partly ? h('i', {}, ` ${partly}`) : '');
    },
    problem: (message) => {
      motion.stop();
      box.replaceChildren(h('p', {}, message), PHONE ? h('p', { class: 'quiet' }, "The microphone on your phone's keyboard works in any box.") : '');
      for (const el of [live, tips, where]) if (el) el.hidden = true;
      done.textContent = 'Type instead';
      // Some browsers open the microphone only after a tap inside this page.
      if (Speech) done.before(button('Try again', () => listening(before)));
      tall();
    },
  });
  const finish = () => {
    motion.stop();
    check([before, stop()].filter(Boolean).join(' '));
  };
  const done = button('Done speaking', finish, { main: true });
  const where = h('p', { class: 'quiet small' }, WHERE);
  page(h('h2', { tabindex: -1 }, 'Speak'), box, live, tips, where, h('div', { class: 'foot' }, button('Cancel', () => { motion.stop(); stop(); emit('close'); }), done));
}

// ── Check and change ──
const TITLE = {
  comment: 'Comment', note: 'Comment for the next shift', report: 'New report', read: 'Mark as read', turn: 'Take the turn', back: 'Give the turn back',
  draft: 'Draft the handover', refresh: 'Check Jira again', show: 'Show on Open problems', tab: 'Open the tab', ask: 'Ask Vicis',
};
const TAB = { start: 'Start of shift', lines: 'Open problems', end: 'End of shift', settings: 'Settings' };
const KIND = { safety: 'Safety', 'line-down': 'Line down', 'quality-hold': 'Quality hold', breakdown: 'Breakdown', task: 'Task' };

/** A text box with a small microphone: one answer can be spoken too. */
function sayBox(value, onchange, label, placeholder) {
  const box = h('textarea', { rows: 1, 'aria-label': label, placeholder, oninput: () => { grow(box); onchange(box.value); } });
  box.value = value ?? '';
  let stop = null;
  const end = () => {
    stop = null;
    mic.classList.remove('on');
    mic.setAttribute('aria-label', `Speak: ${label}`);
  };
  const mic = h('button', { type: 'button', class: 'mic', 'aria-label': `Speak: ${label}`, onclick: () => {
    if (stop) {
      stop();
      end();
      return;
    }
    const before = box.value.trim();
    document.querySelectorAll('.mic.on').forEach((m) => m.click());
    const put = (said, partly) => {
      const words = [before, said, partly].filter(Boolean).join(' ');
      box.value = words ? words[0].toUpperCase() + words.slice(1) : '';
      grow(box);
      onchange(box.value);
      tall();
    };
    mic.classList.add('on');
    mic.setAttribute('aria-label', `Stop: ${label}`);
    stop = hear({ words: put, problem: (m) => { end(); box.placeholder = m; } });
  } }, micIcon());
  return h('div', { class: 'say' }, box, Speech ? mic : null);
}
const field = (label, el) => h('div', {}, h('div', { class: 'label' }, label), el);
const pick = (label, options, value, onchange) => {
  const s = h('select', { 'aria-label': label, onchange: () => onchange(s.value) }, h('option', { value: '' }, 'Choose'), options.map(([v, t]) => h('option', { value: v }, t)));
  s.value = value ?? '';
  return s;
};

function reportFields(action, changed, redraw) {
  const r = action.report;
  const t = TEMPLATES.find((x) => x.id === r.template);
  const title = h('input', { type: 'text', maxlength: 120, 'aria-label': 'Short title', oninput: () => { r.title = title.value; changed(); } });
  title.value = r.title;
  const machine = h('input', { type: 'text', 'aria-label': 'Machine', oninput: () => { r.machine = machine.value; changed(); } });
  machine.value = r.machine;
  return [
    h('div', { class: 'two' },
      field('Type', pick('Type', TEMPLATES.map((x) => [x.id, x.name]), r.template, (v) => {
        if (!v || v === r.template) return;
        // Another type asks other things: what was said stays as its first answer.
        const said = r.answers[t.fields[0].id];
        r.template = v;
        r.answers = { [TEMPLATES.find((x) => x.id === v).fields[0].id]: said };
        redraw();
      })),
      field('Line', pick('Line', ctx.lines.map((l) => [l, l]), r.line, (v) => { r.line = v; changed(); }))),
    field('Short title', title),
    field(t.machineRequired ? 'Machine' : 'Machine (optional)', machine),
    ...t.fields.map((f) => field(f.required ? f.label : `${f.label} (optional)`, f.choices
      ? pick(f.label, f.choices.map((c) => [c, c]), r.answers[f.id], (v) => { r.answers[f.id] = v; changed(); })
      : sayBox(r.answers[f.id], (v) => { r.answers[f.id] = v; changed(); }, f.label, `e.g. ${f.placeholder}`))),
  ];
}

/** Keep what the person already filled in when the words above change. */
function keepEdits(next, old) {
  return next.map((a, i) => {
    const was = old[i];
    if (!was || was.kind !== a.kind) return a;
    const kept = { ...a, off: was.off };
    if (was.edited && 'text' in a) Object.assign(kept, { text: was.text, edited: true });
    if (!a.issueKey && was.issueKey && a.options?.some((o) => o.key === was.issueKey)) kept.issueKey = was.issueKey;
    if (a.report && was.edited) Object.assign(kept, { report: was.report, edited: true });
    return kept;
  });
}

/** `given`: things that didn't work, to change and try again. Only those come back, so nothing is done twice. */
function check(text, given = null) {
  let list = given ?? planOf(text, ctx);
  const doIt = button('Do it', () => doAll(list.filter((a) => !a.off)), { main: true });
  const cards = h('div');
  const ready = () => {
    const on = list.filter((a) => !a.off);
    doIt.disabled = !on.length || on.some(needOf);
    doIt.textContent = on.length > 1 ? `Do ${on.length} things` : 'Do it';
  };
  const draw = () => {
    cards.replaceChildren(h('p', { class: 'label' }, list.length ? 'What I will do' : 'Say or type what you want done.'), ...list.map(card));
    cards.querySelectorAll('textarea').forEach(grow);
    ready();
    tall();
  };
  const card = (a) => {
    const need = h('p', { class: 'need small' });
    const show = () => {
      const n = needOf(a);
      need.hidden = !n;
      need.textContent = n ?? '';
      ready();
    };
    const changed = () => {
      a.edited = true;
      show();
    };
    const about = { read: a.about, comment: a.about, report: null, tab: TAB[a.tab], show: a.find && ([KIND[a.find.kind], a.find.line, a.find.text].filter(Boolean).join(' · ') || 'Everything'), draft: 'You read it before it is posted' }[a.kind];
    const box = h('input', { type: 'checkbox', checked: !a.off, onchange: () => {
      a.off = !box.checked;
      root.classList.toggle('off', a.off);
      ready();
      tall();
    } });
    const root = h('div', { class: a.off ? 'act off' : 'act' },
      h('label', { class: 'top' }, box, h('div', {}, [TITLE[a.kind], a.issueKey].filter(Boolean).join(': '), about ? h('span', {}, ` · ${about}`) : '')),
      h('div', { class: 'body' },
        a.options ? field('Which problem?', pick('Which problem?', a.options.map((o) => [o.key, `${o.key} ${o.summary}`]), a.issueKey, (v) => { a.issueKey = v || null; show(); })) : null,
        ['comment', 'note', 'ask'].includes(a.kind) && !a.stop ? sayBox(a.text, (v) => { a.text = v; changed(); }, TITLE[a.kind]) : null,
        a.report ? reportFields(a, changed, () => { a.edited = true; draw(); }) : null,
        need));
    show();
    return root;
  };
  const heard = h('textarea', { id: 'heard', rows: 2, oninput: () => {
    grow(heard);
    list = keepEdits(planOf(heard.value, ctx), list);
    draw();
  } });
  heard.value = text;
  page(
    h('h2', { tabindex: -1 }, 'Check before saving'),
    given ? null : h('div', { class: 'heard' }, h('label', { for: 'heard' }, 'What I heard. Change anything that is wrong.'), heard),
    cards,
    h('div', { class: 'foot' }, button('Cancel', () => { stopNow(); emit('close'); }), Speech && !given ? button('Say more', () => { stopNow(); listening(heard.value.trim()); }) : null, doIt),
  );
  draw();
  if (!text && !given) heard.focus();
}

// ── Do it ──
let onDid = () => {};
function doAll(list) {
  stopNow();
  const rows = list.map((a) => h('div', { class: 'did' }, h('span', { class: 'spin' }), h('div', {}, [TITLE[a.kind], a.issueKey].filter(Boolean).join(': '))));
  const foot = h('div', { class: 'foot' });
  const failed = [];
  let left = list.length;
  const title = h('h2', { tabindex: -1 }, 'Working on it');
  page(title, h('div', { 'aria-live': 'polite' }, rows), foot);
  onDid = ({ index, ok, message }) => {
    const row = rows[index];
    if (!row?.querySelector('.spin')) return;
    row.classList.add(ok ? 'ok' : 'bad');
    row.replaceChildren(h('span', { class: 'mark' }, ok ? '✓' : '!'), h('div', {}, message));
    if (!ok) failed.push(list[index]);
    left -= 1;
    if (left) return;
    title.textContent = failed.length ? 'Not everything worked' : 'Done';
    foot.replaceChildren(
      ...(failed.length ? [button('Change it', () => check('', failed))] : [button('Speak again', () => listening())]),
      button('Close', () => emit('close'), { main: true }),
    );
    foot.lastChild.focus();
    tall();
  };
  emit('do', list.map(({ kind, issueKey, text, report, find, tab }) => ({ kind, issueKey, text, report, find, tab })));
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    stopNow();
    emit('close');
  }
});
addEventListener('pagehide', () => stopNow());

// The board says what is on it. It may start listening after this page has loaded, so ask until it answers.
Promise.all([
  events.on('vicis-voice-board', (board) => {
    const first = !ctx;
    ctx = board;
    if (!first) return;
    listening();
  }),
  events.on('vicis-voice-did', (r) => onDid(r)),
]).then(() => {
  const ask = () => {
    if (ctx) return;
    emit('ready');
    setTimeout(ask, 300);
  };
  ask();
});
