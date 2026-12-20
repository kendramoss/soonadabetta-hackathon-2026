"""One-minute voice samples of the 3:55 script's opening (scenes 1 to 4, first lines), one per voice, for the owner to pick (#268).

python3 voice_samples.py OUT_DIR
"""
import os, sys, numpy as np, soundfile as sf, sherpa_onnx as s

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models') + '/'
SR = 48000
# (text, pause after in seconds), from docs/write-up/02-video-script.txt, scenes 1 to 3. "Moulder" is spelt as said.
LINES = [
    ("It's seven in the morning. A new supervisor walks in.", .6),
    ("Molder oh seven is running, so it looks fine.", .5),
    ("It isn't.", 1.0),
    ("Just after three, it overheated. It has to stay at eighty percent until a sensor is checked.", .5),
    ("And nobody said a word.", 1.0),
    ("A plant with three shifts hands over more than a thousand times a year.", .4),
    ("Britain's safety regulator says many accidents happened because the handover failed.", 1.0),
    ("I know what it's like when people go silent.", .5),
    ("So I built Vicis Works, for the supervisors on both sides of the handover.", .6),
    ("It lives inside Jira, where the plant already logs its problems.", .3),
    ("When a shift ends, it builds the handover by itself.", .3),
    ("Nobody has to type it all again.", .8),
    ("Photos come first. Oil, on a walkway.", .5),
    ("Then the three things I must know. The leak. A batch on hold. And molder oh seven.", .6),
    ("Look at this. Molder oh seven has overheated twice before. Last time, that same sensor was failing.", 1.0),
]

def kokoro():
    d = D + 'kokoro-multi-lang-v1_0/'
    return s.OfflineTts(s.OfflineTtsConfig(model=s.OfflineTtsModelConfig(kokoro=s.OfflineTtsKokoroModelConfig(
        model=d + 'model.onnx', voices=d + 'voices.bin', tokens=d + 'tokens.txt', data_dir=d + 'espeak-ng-data',
        lexicon=d + 'lexicon-us-en.txt', dict_dir=d + 'dict'), num_threads=4)))

def supertonic():
    d = D + 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11/'
    return s.OfflineTts(s.OfflineTtsConfig(model=s.OfflineTtsModelConfig(supertonic=s.OfflineTtsSupertonicModelConfig(
        duration_predictor=d + 'duration_predictor.int8.onnx', text_encoder=d + 'text_encoder.int8.onnx',
        vector_estimator=d + 'vector_estimator.int8.onnx', vocoder=d + 'vocoder.int8.onnx', tts_json=d + 'tts.json',
        unicode_indexer=d + 'unicode_indexer.bin', voice_style=d + 'voice.bin'), num_threads=4)))

# file name, engine, speaker id, speed, description
VOICES = [
    ('01-kokoro-heart-us-female', 'kokoro', 3, .95, 'Kokoro "Heart": warm US female, the most natural Kokoro voice'),
    ('02-kokoro-bella-us-female', 'kokoro', 2, .95, 'Kokoro "Bella": bright US female'),
    ('03-kokoro-emma-uk-female', 'kokoro', 21, .95, 'Kokoro "Emma": calm British female'),
    ('04-kokoro-michael-us-male', 'kokoro', 16, .95, 'Kokoro "Michael": relaxed US male'),
    ('05-kokoro-george-uk-male', 'kokoro', 26, .95, 'Kokoro "George": low British male'),
    ('06-kokoro-fenrir-us-male-current', 'kokoro', 14, .97, 'Kokoro "Fenrir": the current voice, for comparison'),
    ('07-supertonic-f1-female', 'supertonic', 0, .95, 'Supertonic 3 "F1": female, a newer engine (2026)'),
    ('08-supertonic-f3-female', 'supertonic', 2, .95, 'Supertonic 3 "F3": lower female, newer engine'),
    ('09-supertonic-m1-male', 'supertonic', 5, .95, 'Supertonic 3 "M1": male, newer engine'),
    ('10-supertonic-m2-male', 'supertonic', 6, .95, 'Supertonic 3 "M2": deep male, newer engine'),
]

def say(tts, sid, speed):
    parts = []
    for text, pause in LINES:
        a = tts.generate(text, sid=sid, speed=speed)
        x = np.array(a.samples, dtype=np.float32)
        if a.sample_rate != SR:
            import librosa; x = librosa.resample(x, orig_sr=a.sample_rate, target_sr=SR)
        parts += [x, np.zeros(int(pause * SR), np.float32)]
    return np.concatenate([np.zeros(int(.3 * SR), np.float32)] + parts)

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    engines = {}
    with open(os.path.join(out, 'README.txt'), 'w') as f:
        f.write('Vicis Works demo video: voice choices (#268)\n\nEach file reads the opening of the 3:55 script (scenes 1 to 3), about a minute.\nAll voices are open models that run on this computer, free to use.\n\n')
        for name, eng, sid, speed, desc in VOICES:
            if eng not in engines: engines[eng] = kokoro() if eng == 'kokoro' else supertonic()
            x = say(engines[eng], sid, speed)
            sf.write(os.path.join(out, name + '.wav'), x, SR)
            f.write(f'  {name}.mp3  {desc} ({len(x) / SR:.0f} s)\n')
            print(name, round(len(x) / SR, 1), 's')
        f.write('\nPick one, or two to compare in the video. Speed and pauses can be tuned per line.\n')
