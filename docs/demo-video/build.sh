#!/bin/sh
# Draws every frame, adds the sound, writes out.mp4. Takes several minutes.
set -e
cd "$(dirname "$0")"
# The phone clip goes after the main video (clip.sh makes it); the mix runs on under it.
TAIL=0; [ -f a/phone-clip.mp4 ] && TAIL=$(ffprobe -v error -show_entries format=duration -of csv=p=0 a/phone-clip.mp4)
TAIL=$TAIL ${PY:-python3} sfx.py
N=$(${PY:-python3} -c "import json;print(round(json.load(open('timing.json'))['dur']*30))")
C=$(${PY:-python3} -c "import json;print(int(json.load(open('timing.json'))['lines'][12]['t0']*30))")
rm -f part1.mp4 part2.mp4
node film.mjs 1 0 "$C" & node film.mjs 2 "$C" "$N"; wait
printf 'file part1.mp4\nfile part2.mp4\n' > c.txt
[ "$TAIL" = 0 ] || printf 'file a/phone-clip.mp4\n' >> c.txt
ffmpeg -v error -y -f concat -i c.txt -i mix.wav -map 0:v -map 1:a -c:v copy -af "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000" -c:a aac -b:a 192k -movflags +faststart -shortest out.mp4
