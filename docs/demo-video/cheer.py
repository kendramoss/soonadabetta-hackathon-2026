"""Writes cheer.wav: three of the crew, different stock voices, a short happy cheer for the phone scene near the end (#268)."""
import numpy as np, soundfile as sf, sherpa_onnx
from voice_samples import supertonic
T = supertonic(); SR = 44100; out = np.zeros((int(2.2 * SR), 2), 'float32')
# words, voice, start, pan (0 left, 1 right)
for say, sid, at, pan in (("Yay!", 1, .0, .68), ("Yes!", 7, .16, .3), ("Woohoo!", 3, .3, .5)):
    g = sherpa_onnx.GenerationConfig(); g.sid = sid; g.speed = 1.05; g.num_steps = 8
    best = None
    for _ in range(6):  # the liveliest of six takes
        x = np.array(T.generate(say, g).samples, dtype='float32'); k = np.where(np.abs(x) > .012)[0]
        if len(k) < 2000: continue
        x = x[max(0, k[0] - 300):k[-1] + 1200]; s = np.abs(np.diff(np.sign(x))).sum() / len(x)
        if best is None or s > best[0]: best = (s, x)
    x = best[1]; x = x * .1 / (np.sqrt((x[np.abs(x) > .01] ** 2).mean()) + 1e-9); x[-400:] *= np.linspace(1, 0, 400)
    i = int(at * SR); x = x[:len(out) - i]; print(say, sid, round(len(x) / SR, 2))
    out[i:i + len(x), 0] += x * np.sqrt(1 - pan) * 1.41; out[i:i + len(x), 1] += x * np.sqrt(pan) * 1.41
sf.write('cheer.wav', out, SR)
