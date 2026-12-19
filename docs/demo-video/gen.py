import sys,json,re,difflib,numpy as np,soundfile as sf
from tts import T; import asr
# scene, speed, pause after, caption text (with *key* words, | chunk breaks), spoken override
L=[
(1,.98,.28,"This machine|looks *fine.*",None),
(1,.92,.45,"It *isn't.*",None),
(1,1.0,.22,"Last shift,|it *overheated.*",None),
(1,1.0,.30,"Now it has to stay|at *80%* speed.","Now it has to stay at eighty percent speed."),
(1,1.0,.25,"A new supervisor|just walked in,","A new supervisor just walked in,"),
(1,.94,.55,"and nobody said|a *word.*","And nobody said a word."),
(2,1.0,.25,"A plant with|three shifts|hands over|more than *1,000*|times a year.","A plant with three shifts hands over more than a thousand times a year."),
(2,1.0,.45,"Britain's|safety regulator|says *many* accidents|happened because|that handover *failed.*","Britain's safety regulator says many accidents happened because that handover failed."),
(3,.96,.28,"So I built|*Vicis* Works.",None),
(3,1.0,.25,"It lives|inside *Jira,*|where the plant|already logs|its problems.",None),
(3,1.0,.40,"And when|a shift ends,|it builds|the handover|*by itself.*",None),
(4,.98,.22,"*Photos* come first.",None),
(4,.86,.28,"Here, there's oil|on the *walkway.*",None),
(4,1.0,.22,"Then the things|you *must* know,|one card at a time.",None),
(4,1.0,.28,"Each card|tells you|what to *do.*",None),
(4,.98,.28,"And there's|*Moulder-07.*|Keep it at *80%.*","And there's molder oh seven. Keep it at eighty percent."),
(4,1.0,.30,"Until you've ticked|*every* card,|you *can't*|take the turn.",None),
(4,.96,.45,"Now you're|in *charge.*",None),
(5,.9,.22,"And it *remembers.*",None),
(5,1.0,.22,"Ask if Moulder-07|has overheated|*before,*","Ask if molder oh seven has overheated before,"),
(5,1.0,.45,"and it finds|*every* time,|and how it|was *fixed.*","and it finds every time, and how it was fixed."),
(6,1.0,.28,"AI agents|get the *same* rule.",None),
(6,1.0,.22,"Tell one:|take the turn|for me.","Tell one, take the turn for me."),
(6,.92,.50,"The app|says *no.*",None),
(6,1.0,.28,"First, you confirm|the *same* list.",None),
(6,1.0,.45,"The AI|can brief you,|but the turn|is still *yours.*",None),
(7,1.0,.25,"This plant|is *made up,*|and no real plant|uses it yet.",None),
(7,1.0,.25,"But the app|works *today.*",None),
(7,1.0,.50,"*One click*|sets up the demo,|and you can|try it *yourself.*",None),
(8,.95,.25,"Same machine.|Still at *80%.*","Same machine. Still at eighty percent."),
(8,.92,.50,"This time,|they know *why.*",None),
(8,.92,.30,"*Vicis* Works.",None),
(8,.90,2.6,"Your turn,|*fully briefed.*",None),
]
SR=24000
norm=lambda s:re.sub(r"[^a-z0-9]","",s.lower().replace('80%','eighty').replace('1,000','thousand'))
out=[];t=.35;aud=[np.zeros(int(t*SR),'float32')]
for sc,sp,pause,cap,spoken in L:
    say=spoken or cap.replace('|',' ').replace('*','')
    a=T.generate(say,sid=14,speed=sp*.92);x=np.array(a.samples,dtype='float32')
    e=np.abs(x);nz=np.where(e>.012)[0];x=x[max(0,nz[0]-480):nz[-1]+1400];x[-300:]*=np.linspace(1,0,300)
    x*=.105/ (np.sqrt((x[np.abs(x)>.01]**2).mean())+1e-9)
    txt,w=asr.run(x,SR)
    D=len(x)/SR
    sw=say.split(); cw=[]
    for ci,ch in enumerate(cap.split('|')):
        for m in ch.split(): cw.append([m,ci])
    # time of spoken words: align to asr, fallback to char-proportional
    ss=[norm(v) for v in sw];aa=[norm(v[0]) for v in w]
    tm=[None]*len(sw)
    for b in difflib.SequenceMatcher(None,ss,aa,autojunk=False).get_matching_blocks():
        for k in range(b.size): tm[b.a+k]=max(0,w[b.b+k][1]-.04)
    tm[0]=0 if tm[0] is None else tm[0]
    pos=np.cumsum([0]+[len(v)+1 for v in sw]);kn=[i for i,v in enumerate(tm) if v is not None]
    tm=np.interp(pos[:-1],[pos[i] for i in kn]+[pos[-1]],[tm[i] for i in kn]+[D])
    # map caption words to spoken words
    cs=[norm(c[0]) for c in cw];ct=[]
    map_={'moulder07':'molder'}
    j=0
    for c in cs:
        c=map_.get(c,c)
        for k in range(j,len(ss)):
            if ss[k]==c or norm(sw[k]).startswith(c): j=k+1;ct.append(float(tm[k]));break
        else: ct.append(None); print('MISS',c,sw)
    out.append(dict(scene=sc,t0=t,t1=t+D,words=[dict(w=c[0].replace('*',''),k='*' in c[0],c=c[1],t=round(t+(q or 0),3)) for c,q in zip(cw,ct)]))
    # multiword key: *by itself.* etc
    ink=False
    for c,o in zip(cw,out[-1]['words']):
        if c[0].startswith('*'): ink=True
        o['k']=ink
        if c[0].endswith('*'): ink=False
    print(round(t,2),round(D,2),'|',say,'=>',txt)
    aud+= [x,np.zeros(int(pause*SR),'float32')]; t+=D+pause
v=np.concatenate(aud);sf.write('voice.wav',v,SR)
json.dump(dict(dur=len(v)/SR,lines=out),open('timing.json','w'));print('TOTAL',len(v)/SR)
