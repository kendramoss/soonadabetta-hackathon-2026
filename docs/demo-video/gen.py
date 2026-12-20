import sys,os,json,re,difflib,numpy as np,soundfile as sf
import asr, sherpa_onnx, librosa
from voice_samples import supertonic
T=supertonic()
# scene, speed, pause after, caption text (with *key* words, | chunk breaks), spoken override
# The demo script, v4, approved by the owner on 2026-12-20 (#268). No "I" statements; general, not small details.
# (scene, mood, pause after, caption text with *key* words and | chunk breaks, spoken text or None)
L=[
(1,'calm',.4,"In a factory,|work *never* stops.|One shift hands over|to the next.","In a factory, work never stops. One shift hands over to the next."),
(1,'calm',.5,"Before leaving,|the last shift tells them|what went *wrong.*|That's the *handover.*","Before leaving, the last shift tells them what went wrong. That's the handover."),
(1,'certain',.2,"Last night,|a machine *overheated.*","Last night, a machine overheated."),
(1,'certain',.2,"Oil leaked|onto a *walkway.*",None),
(1,'certain',1.0,"And a batch|was put on *hold.*","And a batch was put on hold."),
(1,'stress',1.1,"But nobody said|*anything.*","But nobody said anything."),
(1,'grave',.4,"So the shift starts|without *anyone* knowing|what happened beforehand.","So the shift starts, without anyone knowing what happened beforehand."),
(2,'certain',.3,"A factory hands over|more than a *thousand*|shifts a year.","A factory hands over more than a thousand shifts a year."),
(2,'grave',.5,"Britain's safety regulator|says many accidents|happened because|a handover *failed.*","Britain's safety regulator says many accidents happened because a handover failed."),
(3,'warm',.3,"*Vicis Works*|does the handover,|on *Jira,*|where the factory already|logs its problems.","Vicis Works does the handover, on Jira, where the factory already logs its problems."),
(3,'delight',.3,"When a shift ends,|it builds the handover|*by itself.*","When a shift ends, it builds the handover by itself!"),
(3,'light',1.5,"No new app to learn.|No extra forms.|Just *less work,*|at the end of the shift.","No new app to learn. No extra forms. Just less work, at the end of the shift."),
(4,'calm',.3,"The morning supervisor|opens Vicis.|Photos come first,|so they *see*|the problem.","The morning supervisor opens Vicis. Photos come first, so they see the problem."),
(4,'certain',.3,"Then the few things|they *must* know,|one card at a time.","Then the few things they must know, one card at a time."),
(4,'calm',.3,"Each card says|what happened,|and what to *do*|about it.","Each card says what happened, and what to do about it."),
(4,'surprise',.4,"It even *remembers:*|this machine has|overheated before,|for the same reason.","It even remembers: this machine has overheated before, for the same reason."),
(4,'calm',1.6,"They *tick* each card|once it's read.","They tick each card, once it's red."),
(4,'certain',.9,"Only *then*|can they take over|the shift.","Only then can they take over the shift."),
(5,'light',.3,"Vicis works with|*AI agents* too.","Vicis works with AI agents too."),
(5,'unsure',1.5,"But ask an AI agent|to take over the shift|for you...","But ask an AI agent to take over the shift for you..."),
(5,'certain',.5,"and the app|says *no.*","and the app says no."),
(5,'certain',.3,"It shows what|a *person*|has to check|and agree to|before taking over.|Other AI agents|can connect too,|over *MCP.*|They get|the *same answer.*","It shows what a person has to check and agree to before taking over. Other AI agents can connect too, over M C P. They get the same answer."),
(5,'warm',.6,"An AI agent can brief you.|But the app|*records nothing*|until every item|is *confirmed.*|Then a person's name|goes on it.|That's *accountability.*","An AI agent can brief you. But the app records nothing, until every item is confirmed. Then a person's name goes on it. That's accountability."),
(6,'tired',.6,"At the end|of a long night,|notes get *messy.*|People *mistype,*|and *ramble.*|Workers can either type|or *voice them*|on the app.","At the end of a long night, notes get messy. People mistype, and ramble. Workers can either type, or voice them, on the app."),
(6,'delight',.5,"Vicis turns them|into a *clear report,*|and nothing is saved|until you say *yes.*","Vicis turns them into a clear report! And nothing is saved, until you say yes."),
(7,'light',.2,"Before going home,|*one click*|drafts the handover.","Before going home, one click drafts the handover."),
(7,'delight',.3,"No copying.|No retyping.","No copying. No retyping."),
(7,'certain',.3,"Check it, post it,|and the next shift *knows.*","Check it, post it, and the next shift knows."),
(7,'light',.5,"Supervisors walk the floor,|so it works|on their *phone* too.","Supervisors walk the floor, so it works on their phone too."),
(8,'delight',.5,"We offer|a *one-click* demo,|so you can try it|*yourself.*","We offer a one-click demo, so you can try it yourself."),
(9,'calm',1.1,"Next shift change,|the new crew walks in.","Next shift change, the new crew walks in."),
(9,'warm',1.5,"This time,|they *know.*","This time, they know."),
(9,'warm',.2,"*Vicis* Works.","Vicis Works."),
(9,'proud',2.5,"Your turn,|*fully known.*","Your turn, fully known."),
]
REF=124  # Hz: the M1 voice's usual median pitch in this script
# Mood: (speed, pitch shift in semitones, level in dB). Small moves; the text does most of the acting.
MOOD={'calm':(.95,0,0),'light':(1.0,.3,0),'grave':(.92,-.8,-1),'certain':(.97,-.3,.5),'unsure':(.93,.2,-1),
      'warm':(.95,.4,0),'delight':(1.03,1.2,1.5),'surprise':(1.0,.9,1),'tired':(.92,-.5,-1.5),'stress':(.82,-1.2,1),'slow':(.5,0,0),'proud':(.82,0,2.5)}
SR=44100
norm=lambda s:re.sub(r"[^a-z0-9]","",s.lower().replace('80%','eighty').replace('1,000','thousand'))
# Lines that say the same as last time keep their recording; delete voice.wav to record everything again.
OLD={}
if os.path.exists('voice.wav') and os.path.exists('timing.json'):
    ov,_=sf.read('voice.wav',dtype='float32')
    for o in json.load(open('timing.json'))['lines']:
        if 'say' in o: OLD[o['say']]=(o,ov[int(o['t0']*SR):int(o['t1']*SR)])
out=[];t=.5;aud=[np.zeros(int(t*SR),'float32')]  # the talking starts at 0.5 s
for li,(sc,mood,pause,cap,spoken) in enumerate(L):
    # The script's silences are longer than a voice model leaves; a scene change also gets time to read the screen.
    pause=pause+(.9 if li+1<len(L) and L[li+1][0]!=sc else .15)
    say=spoken or cap.replace('|',' ').replace('*','')
    if say in OLD:
        o,x=OLD[say];k=t-o['t0'];D=len(x)/SR
        out.append({**o,'scene':sc,'t0':t,'t1':t+D,'words':[{**q,'t':round(q['t']+k,3)} for q in o['words']]})
        aud+=[x,np.zeros(int(pause*SR),'float32')];t+=D+pause;continue
    sp,semi,db=MOOD[mood]
    g=sherpa_onnx.GenerationConfig();g.sid=5;g.speed=sp*1.02;g.num_steps=8
    # Four takes; keep the one closest to the voice's usual pitch and liveliness, so every line sounds like the same person.
    best=None
    for take in range(10):
        y=np.array(T.generate(say,g).samples,dtype='float32')
        f,_,_=librosa.pyin(y[::2],fmin=60,fmax=320,sr=SR//2,frame_length=1024);f=f[~np.isnan(f)]
        if len(f)<20 and mood!='proud': continue
        if mood=='proud':
            n3=max(3,len(f)//3);sc_=(np.median(f[:n3])-np.median(f[-n3:]))/REF if len(f)>8 else -9
            if best is None or sc_>best[0]: best=(sc_,y)
            continue
        q_=-abs(np.median(f)-REF)/REF-abs(np.std(f)/np.median(f)-.12)
        if best is None or q_>best[0]: best=(q_,y)
        if take>=3 and abs(np.median(f)-REF)/REF<.1: break  # close enough to sound like the same person
    x=best[1] if best else np.array(T.generate(say,g).samples,dtype='float32')
    e=np.abs(x);nz=np.where(e>.012)[0];x=x[max(0,nz[0]-480):nz[-1]+1400];x[-300:]*=np.linspace(1,0,300)
    x*=.105/ (np.sqrt((x[np.abs(x)>.01]**2).mean())+1e-9)*10**(db/20)
    txt,w=asr.run(librosa.resample(x,orig_sr=SR,target_sr=16000),16000)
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
    map_={'moulder07':'molder','mcp':'m',**({'read':'red'} if 'red' in ss else {})}
    j=0
    for c in cs:
        c=map_.get(c,c)
        for k in range(j,len(ss)):
            if ss[k]==c or norm(sw[k]).startswith(c): j=k+1;ct.append(float(tm[k]));break
        else: ct.append(None); print('MISS',c,sw)
    out.append(dict(scene=sc,say=say,t0=t,t1=t+D,words=[dict(w=c[0].replace('*',''),k='*' in c[0],c=c[1],t=round(t+(q or 0),3)) for c,q in zip(cw,ct)]))
    # multiword key: *by itself.* etc
    ink=False
    for c,o in zip(cw,out[-1]['words']):
        if c[0].startswith('*'): ink=True
        o['k']=ink
        if c[0].endswith('*'): ink=False
    print(round(t,2),round(D,2),'|',say,'=>',txt)
    aud+= [x,np.zeros(int(pause*SR),'float32')]; t+=D+pause
# A tiny pause before "fully known": silence at the quietest point between the two words, once per recording.
BREATH=.22
z=out[-1]
if not z.get('breath'):
    x=aud[-2];c0,c1=z['words'][1]['t']-z['t0']+.12,z['words'][2]['t']-z['t0']+.08
    n=int(.012*SR);k=min(range(int(c0*SR),int(c1*SR),n//2),key=lambda i:float((x[i-n:i+n]**2).mean()))
    l,r=x[:k].copy(),x[k:].copy();l[-n:]*=np.linspace(1,0,n);r[:n]*=np.linspace(0,1,n)
    aud[-2]=np.concatenate([l,np.zeros(int(BREATH*SR),'float32'),r]);z['t1']+=BREATH;z['breath']=BREATH
    for q in z['words'][2:]: q['t']=round(q['t']+BREATH,3)
    print('pause at',round(k/SR,2),'s of the last line')
v=np.concatenate(aud);sf.write('voice.wav',v,SR)
json.dump(dict(dur=len(v)/SR,lines=out),open('timing.json','w'));print('TOTAL',len(v)/SR)
