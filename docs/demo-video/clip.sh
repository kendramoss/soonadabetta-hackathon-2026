#!/bin/sh
# The phone clip after the main video (#268): a recording of Draft handover on the phone layout
# (a/phone-draft-raw.webm, 1170x2532), in a phone frame beside one line of text. Writes a/phone-clip.mp4.
set -e
cd "$(dirname "$0")"
END=${END:-9.2}
node clip.mjs
${PY:-python3} - <<'PY'
from PIL import Image, ImageDraw
W,H=448,970;B=18  # screen 448x970 (1170x2532 scaled), bezel 18
im=Image.new('RGBA',(W+2*B,H+2*B),(0,0,0,0));d=ImageDraw.Draw(im)
d.rounded_rectangle((0,0,W+2*B-1,H+2*B-1),70,fill=(20,24,31,255))
m=Image.new('L',im.size,0);ImageDraw.Draw(m).rounded_rectangle((B,B,B+W-1,B+H-1),52,fill=255)
# the screen area is see-through, so the recording shows; its corners stay under the frame
im.putalpha(Image.composite(Image.new('L',im.size,0),im.split()[3],m));im.save('a/phone-frame.png')
PY
# The draft, enlarged beside the phone once it is on screen (from ZOOM s): its box in the recording's pixels.
ZOOM=${ZOOM:-6.7}
ffmpeg -v error -y -loop 1 -i a/clip-bg-a.png -loop 1 -i a/clip-bg-b.png -i a/phone-draft-raw.webm -i a/phone-frame.png -filter_complex \
 "[2:v]fps=30,trim=0:$END,setpts=PTS-STARTPTS,split[r1][r2];[r1]scale=448:970:flags=lanczos[ph];\
[r2]crop=980:1080:96:320,scale=600:-1:flags=lanczos,format=yuva420p,fade=t=in:st=$ZOOM:d=0.35:alpha=1[zm];\
[0:v]trim=0:$END,setpts=PTS-STARTPTS[ba];[1:v]trim=0:$END,setpts=PTS-STARTPTS[bb];\
[ba][bb]xfade=transition=fade:duration=0.35:offset=$(echo "$ZOOM - 0.35"|bc)[bg];\
[bg][ph]overlay=x=470:y=55:shortest=1[a];[a][zm]overlay=x=1040:y=300:shortest=1[a3];[a3][3:v]overlay=x=452:y=37,\
fade=t=in:st=0:d=0.4,fade=t=out:st=$(echo "$END - 0.6"|bc):d=0.6,format=yuv420p[v]" \
 -map "[v]" -t $END -r 30 -c:v libx264 -crf 18 -preset veryfast -colorspace bt709 -color_primaries bt709 -color_trc bt709 a/phone-clip.mp4
echo wrote a/phone-clip.mp4
