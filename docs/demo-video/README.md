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

Python packages can go in a venv; point `PY` at it, e.g. `PY=~/.venvs/vicis-video/bin/python ./build.sh`.

Set `GPU=1` to draw on the graphics card (Vulkan). It is about 25 times faster than the default software drawing and looks the same.
Add music with `MUSIC=bright`, `lofi`, `pulse` or `warm`: original music made by `music.py`, `MUSIC_DB` (default -6) under the voice. The demo uses `MUSIC=lofi`.
`python3 music.py warm 32 sample.wav` writes a sample on its own.

## Change
- **Pictures:** `main.js`. `SH` is the list of screenshot shots, `HL` the highlight boxes (in screenshot pixels).
- **Words or voice:** edit the lines in `gen.py`, run `./setup.sh voice` once, then `python3 gen.py`. It writes `voice.wav` and `timing.json`, which the captions follow. `main.js` and `sfx.py` refer to lines by number, so check them if you add or remove one.
- **A word the voice skips:** add it to `extra-words.txt` and to the lexicon in `models/`.
- **Sound effects:** `sfx.py`.
- **Music:** `music.py`, one function per style.
- **3D machine:** `machine.js` (the machine, floor and hall); `main.js` moves the camera and the heat.

`setup.sh` copies the current `docs/screenshots`. The boxes and zooms were placed on the 18 Dec 2026 versions, so new screenshots need new positions.

The voice is Supertonic 3's stock "M1". Its sample code is MIT, but the model itself is under OpenRAIL-M (see its Hugging Face page), which asks that machine-made content is disclosed: the YouTube description and the Devpost text say the narrator is an AI voice, picked from `voice_samples.py`. Each line in `gen.py` has a mood that sets speed and pitch, and four takes are made so the one whose pitch fits the mood is kept. The renderer needs Chrome: set `CHROME` if it is not at /usr/bin/google-chrome.

**Phone clip after the video:** `./clip.sh` makes `a/phone-clip.mp4` (9.2 s): a recording of Draft handover on the phone layout, `a/phone-draft-raw.webm`, in a phone frame beside one line of text, with the draft enlarged once it shows. `build.sh` adds it after the main video when it exists, and the mix runs on under it with the tap's click. The recording was made in Chrome signed in to the demo site, emulating a 390×844 phone at 3× (it stays in `a/`, which is not in git).

**Real recordings:** `a/real/*.mp4` were recorded on the demo Jira site on 21 Dec 2026 (ticking the cards and taking over, Vicis asked to take over, rough notes into a report). `recframes.sh` turns them into pictures in `a/rec`; run it once before `film.mjs` (`build.sh` runs it). In `main.js`, `rcd()` matches a recording's own time to the narrator's words.

**Thumbnails:** `thumb.mjs` takes clean frames of the factory scene, `thumb/*.html` are the three designs, and `OUT=folder node thumb/shot.mjs` draws them.
