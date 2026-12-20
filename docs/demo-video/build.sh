#!/bin/sh
# Draws every frame, adds the sound, writes out.mp4. Takes several minutes.
set -e
cd "$(dirname "$0")"
# The phone clip goes after the main video (clip.sh makes it); the mix runs on under it.
TAIL=0; [ -f a/phone-clip.mp4 ] && TAIL=$(ffprobe -v error -show_entries format=duration -of csv=p=0 a/phone-clip.mp4)
N=$(${PY:-python3} -c "import json;print(round(json.load(open('timing.json'))['dur']*30))")
./recframes.sh
# Four parts and the sound, side by side.
rm -f part1.mp4 part2.mp4 part3.mp4 part4.mp4 mix.wav
TAIL=$TAIL ${PY:-python3} sfx.py &
for i in 1 2 3 4; do node film.mjs $i $((N*(i-1)/4)) $((N*i/4)) & done; wait
: > c.txt; for i in 1 2 3 4; do [ -f part$i.mp4 ] || { echo "part$i failed"; exit 1; }; echo "file part$i.mp4" >> c.txt; done
[ -f mix.wav ] || { echo "sound failed"; exit 1; }
[ "$TAIL" = 0 ] || printf 'file a/phone-clip.mp4\n' >> c.txt
ffmpeg -v error -y -f concat -i c.txt -i mix.wav -map 0:v -map 1:a -c:v copy -af "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000" -c:a aac -b:a 192k -movflags +faststart -shortest out.mp4
