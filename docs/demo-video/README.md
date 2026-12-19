# Demo video, reel-style cut

`vicis-works-demo-cut-1.mp4` is the first cut (81 s, 1920×1080). **Not ready to submit:** it uses screenshots, not recordings of the app. What is left is in #268.

## Build
Needs Node, Python 3, ffmpeg and Chrome (set `CHROME` if it isn't at `/usr/bin/google-chrome`).

```sh
pip install numpy scipy soundfile librosa sherpa-onnx
./setup.sh          # packages, fonts, screenshots
./build.sh          # writes out.mp4
```

Check single frames first: `node film.mjs 0 stills 2.5 44.9`.

## Change
- **Pictures:** `main.js`. `SH` is the list of screenshot shots, `HL` the highlight boxes (in screenshot pixels).
- **Words or voice:** edit the lines in `gen.py`, run `./setup.sh voice` once, then `python3 gen.py`. It writes `voice.wav` and `timing.json`, which the captions follow. `main.js` and `sfx.py` refer to lines by number, so check them if you add or remove one.
- **A word the voice skips:** add it to `extra-words.txt` and to the lexicon in `models/`.
- **Sound effects:** `sfx.py`.

`setup.sh` copies the current `docs/screenshots`. The boxes and zooms were placed on the 18 Dec 2026 versions, so new screenshots need new positions.

The voice is Kokoro's stock "Fenrir".
