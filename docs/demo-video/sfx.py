import json,numpy as np,soundfile as sf
from scipy.signal import butter,sosfilt
T=json.load(open('timing.json'));L=T['lines'];SR=48000
v,sr=sf.read('voice.wav');import librosa
v=librosa.resample(v,orig_sr=sr,target_sr=SR);v=v+.35*sosfilt(butter(2,4500,'high',fs=SR,output='sos'),v)  # a little air on the voice
# The voice stops near 11.5 kHz; a soft exciter makes a little content above it from its own top band.
_top=sosfilt(butter(2,[5000,11000],'band',fs=SR,output='sos'),v);v=v+.25*sosfilt(butter(4,11500,'high',fs=SR,output='sos'),np.tanh(_top*6))
# The phone clip after the main video (#268): TAIL more seconds, from the video's end (dur), with no voice.
import os
TAIL=float(os.environ.get('TAIL','0'));D0=T['dur']
if TAIL: v=np.concatenate([v[:int(D0*SR)],np.zeros(max(0,int(D0*SR)-len(v))+int(TAIL*SR))])
N=len(v);m=np.zeros((N,2));rg=np.random.default_rng(3)
# Sound design (#268): no music; the effects carry the video. Stereo, placed with pan (0 left, 1 right).
def put(x,t,g,pan=.5):
    i=max(0,int(t*SR))
    if i>=N: return
    x=x[:N-i]
    if x.ndim==1: x=np.stack([x*np.sqrt(1-pan),x*np.sqrt(pan)],1)*np.sqrt(2)
    m[i:i+len(x)]+=x*g
bp=lambda x,a,b,o=2:sosfilt(butter(o,[a,b],'band',fs=SR,output='sos'),x)
lp=lambda x,f,o=2:sosfilt(butter(o,f,'low',fs=SR,output='sos'),x)
hp=lambda x,f,o=2:sosfilt(butter(o,f,'high',fs=SR,output='sos'),x)
def whoosh(d=.5,a=300,b=3500):
    n=int(d*SR);e=np.sin(np.linspace(0,np.pi,n))**2;x=bp(rg.normal(size=n),a,b)*e
    sw=np.linspace(0,1,n);return np.stack([x*(1-sw)*1.4,x*sw*1.4],1)  # moves left to right
def tone(f,d,dec):
    t=np.arange(int(d*SR))/SR;return np.sin(2*np.pi*f*t)*np.exp(-t*dec)*np.minimum(1,t/.002)
def thud(d=.9):
    t=np.arange(int(d*SR))/SR;return np.sin(2*np.pi*(44*t+7*(1-np.exp(-t*16))))*np.exp(-t*5)+.25*lp(rg.normal(size=len(t)),400)*np.exp(-t*12)
def click(f=2600):
    t=np.arange(int(.03*SR))/SR;return (bp(rg.normal(size=len(t)),f*.6,min(f*1.6,20000))*np.exp(-t*260)+.4*np.sin(2*np.pi*f*t)*np.exp(-t*200))
def key():
    t=np.arange(int(.05*SR))/SR;return bp(rg.normal(size=len(t)),1500,6000)*np.exp(-t*170)*(.7+.6*rg.random())+.3*np.sin(2*np.pi*180*t)*np.exp(-t*90)
def pop(f=900):
    t=np.arange(int(.12*SR))/SR;fr=f*(1+.8*np.exp(-t*40));return np.sin(2*np.pi*np.cumsum(fr)/SR)*np.exp(-t*30)
def shimmer(f0=1046):
    out=0
    for k,f in enumerate((f0,f0*1.5,f0*2,f0*2.5)): out=out+np.pad(tone(f,1.8,2.2+k),(int(k*.06*SR),0))[:int(1.8*SR)]*(.6**k)
    return out
W=lambda l,w:L[l]['words'][w]['t']
tick=tone(2100,.06,90)+.5*tone(3400,.06,130)

# Keywords: a crisp tick as each highlighted word lands
for l in L:
    for i,w in enumerate(l['words']):
        if w['k'] and (i==0 or not l['words'][i-1]['k']): put(tick,w['t']+.02,.09,.5)
# Scene changes and camera moves: a full stereo whoosh
# Line numbers follow gen.py (script v4)
for t in [L[i]['t0']-.25 for i in (2,3,4,6,7,9,10,11,12,17,18,22,23,25,27,28,29,30)]+[W(9,5)-.3,W(9,10)-.3,L[11]['t1']+.3,W(32,0)-.3]: put(whoosh(),t-.14,.2)
# Highlight boxes on the app shots: a small UI click
for t in (W(10,7),W(13,5),W(14,6)): put(click(3000),t+.02,.22,.6)

# Factory floor in the machine scenes: mains hum, air, and a moulding cycle (clamp clank, injection hiss) every 2.8 s
def floor(t0,t1):
    n=int((t1-t0)*SR);t=np.arange(n)/SR
    hum=.5*np.sin(2*np.pi*50*t)+.3*np.sin(2*np.pi*100*t)+.12*np.sin(2*np.pi*150*t)
    air=lp(rg.normal(size=n),900)*.6
    x=hum*.25+air*.5
    for c in np.arange(.6,t1-t0,2.8):
        i=int(c*SR)
        cl=thud(.35)*.5+bp(rg.normal(size=int(.35*SR)),2000,6000)*np.exp(-np.arange(int(.35*SR))/SR*30)*.6
        x[i:i+len(cl)]+=cl[:n-i]
        j=int((c+.9)*SR);h=bp(rg.normal(size=int(1.1*SR)),3000,9000)*np.sin(np.linspace(0,np.pi,int(1.1*SR)))*.35
        x[j:j+len(h)]+=h[:max(0,n-j)]
    f=np.minimum(1,np.minimum(t/.4,(t1-t0-t)/.4));return x*f
put(floor(0,L[7]['t0']-.2),0,.16,.45)
put(floor(L[30]['t0']-.2,W(32,0)-.15),L[30]['t0']-.2,.16,.45)

# Overheat: heater sizzle rising, and an alarm beep from "It isn't." to the end of the problem
n=int((L[3]['t0']+.6-W(2,4))*SR);t=np.arange(n)/SR
put(hp(rg.normal(size=n),4000)*np.minimum(1,t/1.5)*.5*np.minimum(1,(n/SR-t)/.5),W(2,4),.05,.62)
for k,tt in enumerate(np.arange(W(2,4)+.1,L[3]['t0']+.4,.55)): put(tone(1320 if k%2==0 else 990,.18,8)*np.minimum(1,np.arange(int(.18*SR))/SR/.01),tt,.05,.6)
for tt in (W(2,4),W(20,4)): put(thud(),tt,.3)

# The counter: ticks that slow down as it eases to 1,095
c0=W(7,1);dur=(W(7,7)-W(7,1))*.6
for q in np.linspace(0,1,34)[1:]:
    f=1-(1-q)**(1/1.6)  # time at which the count reaches q of the way
    put(click(4200),c0+f*dur,.12,.3+.4*q)
put(np.pad(pop(700)*.8,(0,int(.5*SR)-len(pop(700))))+tone(1568,.5,6)*.6,c0+dur+.02,.25)

# Logo reveals: whoosh then a shimmer
for tt in (L[9]['t0']-.1,W(32,0)-.1): put(shimmer(),tt+.3,.12,.5)

# Agent terminal: typing, then an error buzz on "Not recorded yet.", then pops as each item appears
def typing(s_,t0,t1):
    for k in range(len(s_)):
        if s_[k]!=' ': put(key(),t0+(k+.5)/len(s_)*(t1-t0),.22,.35+.3*rg.random())
typing("Take over the shift for me.",W(19,1),L[19]['t1'])
# Rough notes typed fast, then the clean report pops in
typing("c2 leakign agian, oil under teh belt, told maint they said tmrw ok so anyway its runing slow, dont run fast",L[23]['t0']+.3,W(23,13)+.5)
put(pop(650),W(24,3)-.1,.22);put(click(3000),W(24,14)+.02,.22,.6)
t=np.arange(int(.35*SR))/SR;buzz=np.sign(np.sin(2*np.pi*110*t))*np.exp(-t*7)*.5;put(lp(buzz,2500),W(20,4)+.02,.14,.5)
put(pop(700),W(21,16),.2);put(click(2400),W(21,18),.25);put(lp(buzz,2500),W(21,21)-.08,.1,.5)  # the other agent, over MCP
for i in range(3): put(pop(800+i*120),W(21,21)+.45+i*.3,.16,.4+.1*i)
# The three ticks and Take the turn, on the recording's own clicks (see s10 in main.js)
_a=L[16]['t0'];_d=L[17]['t0']-_a
for i,f in enumerate((.25,.5,.8)): put(click(2400),_a+f*_d,.3);put(pop(800+i*120),_a+f*_d+.03,.2,.4+.1*i)
put(click(1800)*1.4,W(17,4),.35);put(click(1800)*1.4,L[19]['t1']+1.5,.35)  # and the agent's Confirm button

# Take the turn, and the closing line: a bright three-note chime
for i,f in enumerate((523,659,784)): put(tone(f,1.4,3.5),W(17,5)+.3+i*.09,.09,.4+.1*i); put(tone(f,2.2,2),W(33,2)+i*.1,.09,.4+.1*i)
# The "Set up demo data" button: a solid click
for tt in (W(25,4),W(29,3)): put(click(1800)*1.4,tt+.05,.35);put(tone(900,.06,100),tt+.05,.35)
put(pop(900),W(25,4)+.35,.2)  # the draft appears
# Jira's logo, then ours; the "How it works" words; the microphone
for tt,f in ((W(9,6)-.05,620),(W(9,6)+.55,830)): put(pop(f),tt,.2)
for i in range(3): put(pop(700+i*130),L[11]['t1']+.5+i*.14,.2,.4+.1*i)
put(tone(880,.25,14)+np.pad(tone(1320,.17,14),(int(.08*SR),0))[:int(.25*SR)],W(23,19)+.05,.12)
put(pop(820),W(22,14),.2);put(thud(),W(22,24),.2)
# The new crew is happy: a bright rising run, bells on top, and a short cheer (cheer.py)
h0=W(31,3)+.18
for i,f in enumerate((523,659,784,1046,1318)): put(tone(f,1.6,3)+.35*tone(f*2,1.6,5),h0+i*.085,.13,.3+.1*i)
for i in range(8): put(tone(2093*(1+.5*(i%3)/2),.5,9),h0+.5+i*.07,.035,(i%4)/3)
ch,_r=sf.read('cheer.wav');ch=np.stack([librosa.resample(ch[:,k],orig_sr=_r,target_sr=SR) for k in(0,1)],1);put(ch,W(31,3)+.42,.75)
if TAIL: put(click(1800)*1.4,D0+2.95,.35);put(pop(900),D0+4.95,.2)  # the phone clip: the tap on Draft handover, the draft appearing
# "But nobody said anything": every effect and the music fall silent just before it, and come back slowly after.
_t=np.arange(N)/SR;_m0=L[5]['t0']-.7;_m1=L[6]['t0']-.2
hush=np.clip(1-(_t-_m0)/.4,0,1)+np.clip((_t-_m1)/1.5,0,1)
hush=np.where(_t<_m0,1,np.where(_t>_m1,np.minimum(1,hush),np.clip(1-(_t-_m0)/.4,0,1)))
m=m*hush[:,None]
# While the narrator talks, effects and music drop about 8 dB (fast down, slower back up), so the words stay clear.
_e=np.abs(v);_a=np.exp(-1/(.03*SR));_r=np.exp(-1/(.35*SR))
from scipy.signal import lfilter
_env=lfilter([1-_r],[1,-_r],_e)  # release-smoothed level
_env=np.maximum(_env,lfilter([1-_a],[1,-_a],_e))
duck=1-(1-10**(-8/20))*np.clip(_env/(np.percentile(_env[_e>.01],50)*.6),0,1)
out=np.stack([v,v],1)+m*duck[:,None]
# Optional music bed (#268): MUSIC=bright|lofi|pulse|warm, MUSIC_DB (default -6) under the voice, a little lower while she speaks.
import os
st=os.environ.get('MUSIC')
if st:
    from music import STYLES
    mu=STYLES[st](N/SR+.5)[:N]
    rms=lambda x:np.sqrt(np.mean(x**2))+1e-9
    mu*=rms(v[np.abs(v)>.01])/rms(mu)*10**(float(os.environ.get('MUSIC_DB','-6'))/20)  # level under the voice, in dB
    # Same duck as the effects: about 8 dB under the narrator.
    out=out+mu*(duck*hush)[:,None]
if TAIL: out*=np.clip((N/SR-np.arange(N)/SR)/1.2,0,1)[:,None]  # everything fades out with the phone clip
# Soft limiter instead of a hard clip: peaks above -3 dBFS bend smoothly towards full scale.
k=10**(-3/20);ab=np.abs(out);out=np.where(ab>k,np.sign(out)*(k+(1-k)*np.tanh((ab-k)/(1-k))),out)
sf.write('mix.wav',out,SR)
