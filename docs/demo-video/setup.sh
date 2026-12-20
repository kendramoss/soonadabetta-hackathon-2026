#!/bin/sh
# Gets what the video needs. "./setup.sh voice" also downloads the voice models (about 900 MB).
set -e
cd "$(dirname "$0")"
npm install
mkdir -p a
cp ../screenshots/*.png a/
cp node_modules/three/build/three.module.js node_modules/three/build/three.core.js a/
cp node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js node_modules/three/examples/jsm/environments/RoomEnvironment.js a/
for w in 500 700 800; do cp node_modules/@fontsource/figtree/files/figtree-latin-$w-normal.woff2 a/; done
for w in 500 700; do cp node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-$w-normal.woff2 a/; done
[ "$1" = voice ] || exit 0
mkdir -p models
cd models
U=https://github.com/k2-fsa/sherpa-onnx/releases/download
curl -fL "$U/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2" | tar xj
# Kokoro is only for voice_samples.py, to compare voices.
curl -fL "$U/tts-models/kokoro-multi-lang-v1_0.tar.bz2" | tar xj
curl -fL "$U/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2" | tar xj
# The voice silently skips words that are not in its dictionary.
cat ../extra-words.txt >> kokoro-multi-lang-v1_0/lexicon-us-en.txt
