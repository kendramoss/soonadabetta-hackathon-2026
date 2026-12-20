#!/bin/sh
# The real recordings (a/real/*.mp4, and the phone's a/phone-draft-raw.webm) as numbered pictures in a/rec,
# so film.mjs can show any moment of them. Runs before film.mjs; a/rec is not committed.
set -e
cd "$(dirname "$0")"
rm -rf a/rec; mkdir -p a/rec
for n in tick agent no notes rep; do mkdir a/rec/$n; ffmpeg -v error -i a/real/$n.mp4 -vf fps=20 -q:v 2 a/rec/$n/%04d.jpg & done
mkdir a/rec/phone; ffmpeg -v error -i a/phone-draft-raw.webm -t 5 -vf fps=20,scale=585:-2 -q:v 2 a/rec/phone/%04d.jpg & wait
{ printf '{"x":0'; for n in tick agent no notes rep phone; do printf ',"%s":%s' $n $(ls a/rec/$n | wc -l); done; printf '}'; } > a/rec/n.json
