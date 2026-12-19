import json,numpy as np,soundfile as sf
from scipy.signal import butter,sosfilt
T=json.load(open('timing.json'));L=T['lines'];SR=48000
v,sr=sf.read('voice.wav');import librosa
v=librosa.resample(v,orig_sr=sr,target_sr=SR);N=len(v);m=np.zeros(N);rg=np.random.default_rng(3)
def put(x,t,g):
    i=max(0,int(t*SR));x=x[:N-i];m[i:i+len(x)]+=x*g
def whoosh(d=.45):
    n=int(d*SR);e=np.sin(np.linspace(0,np.pi,n))**2.2;x=rg.normal(size=n);return sosfilt(butter(2,[350,2600],'band',fs=SR,output='sos'),x)*e
def tone(f,d,dec):
    t=np.arange(int(d*SR))/SR;return np.sin(2*np.pi*f*t)*np.exp(-t*dec)*np.minimum(1,t/.002)
def thud():
    t=np.arange(int(.7*SR))/SR;return np.sin(2*np.pi*(48*t+6*(1-np.exp(-t*18))))*np.exp(-t*6)
tick=tone(2100,.06,90)+.5*tone(3400,.06,130)
W=lambda l,w:L[l]['words'][w]['t']
for l in L:
    for i,w in enumerate(l['words']):
        if w['k'] and (i==0 or not l['words'][i-1]['k']): put(tick,w['t']+.02,.035)
for t in [L[i]['t0']-.25 for i in (6,7,8,9,10,11,18,21,22,25,26,28,29)]+[W(31,0)-.3]: put(whoosh(),t-.12,.05)
for t in (W(1,1),W(23,3)): put(thud(),t,.26)
for i,f in enumerate((523,659,784)): put(tone(f,1.2,4),L[17]['t0']+.45+i*.09,.03); put(tone(f,2,2.2),W(32,2)+i*.1,.035)
put(tick+tone(900,.06,100),W(28,1)+.05,.12)
sf.write('mix.wav',np.clip(v+m,-1,1),SR)
