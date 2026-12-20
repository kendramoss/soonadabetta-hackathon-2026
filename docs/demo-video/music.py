"""Original background music for the demo video, made from scratch in code, so there is no licence to check (#138).

python3 music.py STYLE SECONDS OUT.wav   (STYLE: bright, lofi, pulse, warm; or "all" to write samples)
Each style follows the video's mood: a quiet opening, a lift at "So I built Vicis Works", a calm close.
"""
import sys, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
rng = np.random.default_rng(7)

def note(n):  # MIDI to Hz
    return 440 * 2 ** ((n - 69) / 12)

def env(n, a=.005, d=.2, s=0., r=.05, hold=None):
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-4), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4)))
    if r and n > int(r * SR):
        k = int(r * SR); e[-k:] *= np.linspace(1, 0, k)
    return e

def lp(x, f, o=2): return sosfilt(butter(o, min(f, SR / 2 - 100), 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a, b], 'band', fs=SR, output='sos'), x)

def saw(f, n, ph=0.):
    t = np.arange(n) / SR; return 2 * ((f * t + ph) % 1) - 1

def supersaw(f, n, voices=5, det=.18):
    out = np.zeros((n, 2))
    for i in range(voices):
        c = (i - (voices - 1) / 2) / ((voices - 1) / 2 or 1)
        x = saw(f * 2 ** (c * det / 12), n, rng.random())
        pan = .5 + .45 * c
        out[:, 0] += x * (1 - pan); out[:, 1] += x * pan
    return out / voices

_KS = {}
def ks(f, n, bright=.5, decay=.996):
    """Karplus-Strong plucked string. Two takes per pitch, so repeats are not identical."""
    key = (round(f, 2), n, bright, decay, int(rng.integers(2)))
    if key in _KS: return _KS[key]
    _KS[key] = _ks(f, n, bright, decay); return _KS[key]

def _ks(f, n, bright, decay):
    p = max(2, int(SR / f)); buf = rng.uniform(-1, 1, p); buf = lp(buf, 2000 + 8000 * bright, 1)
    out = np.zeros(n)
    for i in range(n):
        j = i % p; out[i] = buf[j]; buf[j] = decay * .5 * (buf[j] + buf[(j + 1) % p])
    return out

def fm_keys(f, n, idx=2.2, dec=1.4):
    """Electric piano: FM, ratio 1, index falling."""
    t = np.arange(n) / SR; e = np.exp(-t * dec)
    m = np.sin(2 * np.pi * f * t) * idx * np.exp(-t * 3)
    x = np.sin(2 * np.pi * f * t + m) + .25 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 4)
    return x * e * np.minimum(1, t / .003)

def kick(n=int(.45 * SR), f0=150, f1=45, d=7):
    t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * d) + .15 * np.exp(-t * 300) * rng.normal(size=n)

def snare(n=int(.3 * SR), tone=190, noise=.8, d=18):
    t = np.arange(n) / SR
    return bp(rng.normal(size=n), 1200, 7000) * np.exp(-t * d) * noise + np.sin(2 * np.pi * tone * t) * np.exp(-t * 25) * .5

def clap(n=int(.3 * SR)):
    t = np.arange(n) / SR; e = sum(np.exp(-np.maximum(t - k, 0) * 90) * (t >= k) for k in (0, .011, .022)) + .6 * np.exp(-np.maximum(t - .03, 0) * 14) * (t >= .03)
    return bp(rng.normal(size=n), 900, 4500) * e

def hat(n=int(.08 * SR), d=55, open_=False):
    t = np.arange(n) / SR; return hp(rng.normal(size=n), 7000) * np.exp(-t * (12 if open_ else d))

def tom(f=90, n=int(.9 * SR)):
    t = np.arange(n) / SR; fr = f * (1 + .6 * np.exp(-t * 12))
    return np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t * 4.5) + .3 * lp(rng.normal(size=n), 500) * np.exp(-t * 9)

def reverb(x, secs=2.2, wet=.25, damp=4000):
    n = int(secs * SR); t = np.arange(n) / SR
    ir = np.stack([lp(rng.normal(size=n), damp) * np.exp(-t * 6.9 / secs) for _ in range(2)], 1); ir[:int(.012 * SR)] = 0
    ir /= np.sqrt((ir ** 2).sum(0))
    st = x if x.ndim == 2 else np.stack([x, x], 1)
    w = np.stack([fftconvolve(st[:, c], ir[:, c])[:len(st)] for c in range(2)], 1)
    return st * (1 - wet) + w * wet * 1.6

class Track:
    def __init__(s, secs, bpm, swing=0.):
        s.n = int(secs * SR); s.bpm = bpm; s.beat = 60 / bpm; s.swing = swing
        s.bus = {k: np.zeros((s.n, 2)) for k in ('drums', 'bass', 'music', 'pad')}
    def t(s, beat):  # beat number to seconds, with swing on off-8ths
        b = beat
        if s.swing and (b * 2) % 2 == 1: b += s.swing / 2
        return b * s.beat
    def put(s, bus, x, at, g=1., pan=.5):
        i = int(at * SR)
        if i >= s.n or i < 0: return
        x = x if x.ndim == 2 else np.stack([x * (1 - pan) * 2 ** .5, x * pan * 2 ** .5], 1)
        x = x[:s.n - i]; s.bus[bus][i:i + len(x)] += x * g
    def duck(s, beats, depth=.6, rel=.22):
        e = np.ones(s.n); k = int(rel * SR); shape = 1 - depth * np.exp(-np.arange(k) / (k / 4))
        for b in beats:
            i = int(s.t(b) * SR)
            if i < s.n: m = min(k, s.n - i); e[i:i + m] = np.minimum(e[i:i + m], shape[:m])
        return e[:, None]

# Progressions as MIDI chord roots + type. Key of A minor / C major family.
CH = {'Am': [57, 60, 64], 'F': [53, 57, 60], 'C': [48, 52, 55], 'G': [55, 59, 62], 'Em': [52, 55, 59], 'Dm': [50, 53, 57],
      'Fmaj7': [53, 57, 60, 64], 'Em7': [52, 55, 59, 62], 'Am7': [57, 60, 64, 67], 'Dm9': [50, 53, 57, 60, 64], 'Cmaj7': [48, 52, 55, 59], 'G6': [55, 59, 62, 64]}

def arc(secs, lift):
    """Loudness shape: quiet intro, lift, outro fade."""
    t = np.arange(int(secs * SR)) / SR
    a = .55 + .45 * np.clip((t - lift) / 1.5, 0, 1)
    a *= np.clip(t / 1.2, 0, 1) * np.clip((secs - t) / 3, 0, 1)
    return a[:, None]

def style_bright(secs, lift=20.8):
    """Bright tech: 120 BPM, plucked arpeggios over a side-chained pad, four-on-the-floor after the lift."""
    T = Track(secs, 120); prog = ['Am', 'F', 'C', 'G']; nb = int(secs / T.beat) + 1; lb = lift / T.beat
    for bar in range(nb // 4 + 1):
        ch = CH[prog[bar % 4]]; b0 = bar * 4
        T.put('pad', supersaw(note(ch[0] - 12), int(4 * T.beat * SR)) * env(int(4 * T.beat * SR), .3, 9, .8, .3)[:, None], T.t(b0), .16)
        for c in ch: T.put('pad', supersaw(note(c), int(4 * T.beat * SR), 3, .12) * env(int(4 * T.beat * SR), .25, 9, .8, .3)[:, None], T.t(b0), .07)
        for k in range(16):  # 16th arp
            nn = ch[[0, 1, 2, 1][k % 4]] + 12 + (12 if k % 8 >= 6 else 0)
            T.put('music', ks(note(nn), int(.5 * SR), .7, .993), T.t(b0 + k / 4), .2, .3 + .4 * (k % 2))
        T.put('bass', lp(saw(note(ch[0] - 24), int(4 * T.beat * SR)), 300) * env(int(4 * T.beat * SR), .01, 3, .6, .1), T.t(b0), .32)
    kicks = [b for b in range(nb) if b >= lb or b % 2 == 0 and b >= lb - 8]
    for b in kicks: T.put('drums', kick(), T.t(b), .8)
    for b in range(nb):
        if b >= lb: T.put('drums', hat(open_=True)[:int(.15 * SR)], T.t(b + .5), .12, .6)
        if b >= lb and b % 2 == 1: T.put('drums', clap(), T.t(b), .35)
        T.put('drums', hat(), T.t(b + .25), .05, .7); T.put('drums', hat(), T.t(b + .75), .05, .3)
    d = T.duck(kicks)
    mix = T.bus['drums'] + T.bus['bass'] * d + reverb(T.bus['music'], 1.6, .3) * d + reverb(lp(T.bus['pad'], 2200), 2.5, .35) * d
    return mix * arc(secs, lift)

def style_lofi(secs, lift=20.8):
    """Lo-fi: 84 BPM, swung, warm electric piano chords, soft drums, tape hiss and crackle."""
    T = Track(secs, 84, swing=.22); prog = ['Fmaj7', 'Em7', 'Dm9', 'Cmaj7']; nb = int(secs / T.beat) + 1; lb = lift / T.beat
    for bar in range(nb // 4 + 1):
        ch = CH[prog[bar % 4]]; b0 = bar * 4
        for j, c in enumerate(ch): T.put('music', fm_keys(note(c), int(3.5 * T.beat * SR), 1.6, .9), T.t(b0) + j * .018, .12, .3 + .1 * j)
        for j, c in enumerate(ch[1:3]): T.put('music', fm_keys(note(c + 12), int(1.2 * SR), 1.2, 2), T.t(b0 + 2.5), .06, .6)
        T.put('bass', np.sin(2 * np.pi * note(ch[0] - 24) * np.arange(int(2 * T.beat * SR)) / SR) * env(int(2 * T.beat * SR), .02, 1.5, .5, .1), T.t(b0), .45)
        T.put('bass', np.sin(2 * np.pi * note(ch[0] - 24 + 7) * np.arange(int(1.5 * T.beat * SR)) / SR) * env(int(1.5 * T.beat * SR), .02, 1, .4, .1), T.t(b0 + 2.5), .35)
    for b in range(nb):
        on = b >= lb - 8
        if on and b % 4 in (0,): T.put('drums', lp(kick(f0=110, f1=48, d=9), 2000), T.t(b), .7)
        if on and b % 4 == 2: T.put('drums', lp(kick(f0=110, f1=48, d=9), 2000), T.t(b + .5), .5)
        if b >= lb and b % 2 == 1: T.put('drums', lp(snare(tone=170, noise=.6, d=14), 4500), T.t(b), .4, .45)
        for h in (0, .5): T.put('drums', lp(hat(d=40), 9000), T.t(b + h), .06 if h else .09, .6)
    n = T.n; crackle = np.zeros(n); idx = rng.integers(0, n, int(secs * 9)); crackle[idx] = rng.uniform(-.5, .5, len(idx)); crackle = hp(crackle, 1500)
    hiss = lp(hp(rng.normal(size=n), 3000), 9000) * .006
    music = lp(reverb(T.bus['music'], 1.8, .3), 5200)
    mix = lp(T.bus['drums'], 7000) + T.bus['bass'] + music + np.stack([crackle * .08 + hiss] * 2, 1)
    wob = 1 + .003 * np.sin(2 * np.pi * .5 * np.arange(n) / SR)  # tape wow: slight level wobble
    return mix * wob[:, None] * arc(secs, lift)

def style_pulse(secs, lift=20.8):
    """Cinematic pulse: 100 BPM ticking 16ths and a low drone for the problem, toms and a hit at the lift, then open chords."""
    T = Track(secs, 100); nb = int(secs / T.beat) + 1; lb = lift / T.beat
    drone = supersaw(note(33), T.n, 5, .08) + supersaw(note(40), T.n, 3, .1) * .6
    lfo = .5 + .5 * np.sin(2 * np.pi * .07 * np.arange(T.n) / SR)
    dr = np.stack([lp(drone[:, c], 300) * (.6 + .4 * lfo) for c in range(2)], 1)
    T.bus['pad'] += dr * .6
    for k in range(nb * 4):
        b = k / 4; acc = 1 if k % 4 == 0 else .55
        tone = 69 if b < lb else [69, 72, 76, 72][(k // 4) % 4]
        T.put('music', lp(saw(note(tone), int(.11 * SR)), 2400) * env(int(.11 * SR), .002, .04, 0, .01), T.t(b), (.22 if b < lb else .12) * acc, .35 + .3 * (k % 2))
    for b in range(nb):
        if lb - 8 <= b < lb and b % 2 == 0: T.put('drums', tom(85), T.t(b), .5 + .06 * (b - lb + 8))
        if b >= lb and b % 4 == 0: T.put('drums', tom(70), T.t(b), .7); T.put('drums', kick(f0=90, f1=38, d=4), T.t(b), .5)
        if b >= lb and b % 4 == 2: T.put('drums', tom(110), T.t(b + .5), .4)
    hit = reverb(lp(rng.normal(size=int(2.5 * SR)), 900) * env(int(2.5 * SR), .005, .5, 0, .3) + kick(int(2.5 * SR), 70, 30, 2), 3.5, .5)
    T.put('drums', hit, lift - .05, .9)
    riser = hp(rng.normal(size=int(3 * SR)), 1500) * np.linspace(0, 1, int(3 * SR)) ** 3
    T.put('drums', riser, lift - 3, .12)
    for bar in range(int(lb // 4), nb // 4 + 1):
        ch = CH[['Am', 'F', 'C', 'G'][bar % 4]]
        for c in ch: T.put('pad', supersaw(note(c), int(4 * T.beat * SR), 5, .14) * env(int(4 * T.beat * SR), .6, 9, .8, .5)[:, None], T.t(bar * 4), .06)
    mix = reverb(T.bus['drums'], 2.4, .3) + reverb(T.bus['music'], 1.5, .25) + reverb(lp(T.bus['pad'], 3500), 3, .45)
    return mix * arc(secs, lift)

def style_warm(secs, lift=20.8):
    """Warm acoustic: 108 BPM, plucked guitar-like picking, claps and shaker, round bass. Friendly, product-video feel."""
    T = Track(secs, 108); prog = ['C', 'G', 'Am', 'F']; nb = int(secs / T.beat) + 1; lb = lift / T.beat
    pat = [0, 2, 1, 2, 3, 2, 1, 2]
    for bar in range(nb // 4 + 1):
        ch = CH[prog[bar % 4]] + [CH[prog[bar % 4]][0] + 12]; b0 = bar * 4
        for k in range(8):
            T.put('music', ks(note(ch[pat[k]] + 12 * (k in (3, 5))), int(1.2 * SR), .45, .9975), T.t(b0 + k / 2), .22, .35 + .3 * (k % 2))
        if bar * 4 >= lb - 4:
            for k in (0, 1.5, 2, 3.5): T.put('bass', lp(np.sin(2 * np.pi * note(ch[0] - 24) * np.arange(int(.6 * SR)) / SR) + .3 * saw(note(ch[0] - 24), int(.6 * SR)), 700) * env(int(.6 * SR), .005, .35, .2, .05), T.t(b0 + k), .35)
        if bar * 4 >= lb:
            T.put('music', fm_keys(note(ch[2] + 12), int(2 * SR), .8, 1.5), T.t(b0), .05, .7)
    for b in range(nb):
        if b >= lb:
            if b % 2 == 0: T.put('drums', kick(f0=120, f1=50, d=8), T.t(b), .55)
            if b % 2 == 1: T.put('drums', clap(), T.t(b), .3, .55)
        if b >= lb - 8:
            for h in (0, .25, .5, .75): T.put('drums', bp(rng.normal(size=int(.06 * SR)), 5000, 12000) * env(int(.06 * SR), .01, .02, 0, .005), T.t(b + h), .07 if h in (.25, .75) else .04, .65)
    mix = T.bus['drums'] + T.bus['bass'] + reverb(T.bus['music'], 1.8, .28)
    return mix * arc(secs, lift)

STYLES = {'bright': style_bright, 'lofi': style_lofi, 'pulse': style_pulse, 'warm': style_warm}

def render(style, secs, out):
    x = STYLES[style](secs)
    x = x / (np.abs(x).max() + 1e-9) * .89
    sf.write(out, x.astype(np.float32), SR)

if __name__ == '__main__':
    style, secs, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]
    render(style, secs, out)
