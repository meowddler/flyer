# What tools/gun.py and tools/missile.py share: reading, writing and shaping sound. Needs numpy, scipy and ffmpeg.
import subprocess,numpy as np
from scipy.signal import butter,sosfilt
R=44100
OCT=np.array([31,63,125,250,500,1000,2000,4000,8000,15000.])
def load(p): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',p,'-f','f32le','-ac','2','-ar',str(R),'-'],capture_output=True,check=True).stdout,'<f4').reshape(-1,2).astype(float)
def save(path,x,rate): subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ac','2','-ar',str(R),'-i','-','-c:a','libmp3lame','-b:a',f'{rate}k',path],input=np.clip(x,-1,1).astype('<f4').tobytes(),check=True)
unit=lambda x: x/x.std()
top=lambda x: x/abs(x).max()
flt=lambda x,kind,hz,n=2: sosfilt(butter(n,hz,kind,fs=R,output='sos'),x,axis=0)
env=lambda t,points: np.interp(t,*zip(*points))[:,None]
def pitched(x,rate):
    at=np.arange(0,len(x)-1,rate); return np.stack([np.interp(at,np.arange(len(x)),x[:,c]) for c in (0,1)],1)
def through(x,gain):
    "Filter on a circle, so that a loop has no seam."
    f=np.fft.rfftfreq(len(x),1/R); return np.fft.irfft(np.fft.rfft(x,axis=0)*gain(np.maximum(f,1))[:,None],len(x),axis=0)
def shape(x,want):
    "Bring each octave to the wanted level, dB, with gentle slopes between them."
    F=abs(np.fft.rfft(x,axis=0))**2; f=np.fft.rfftfreq(len(x),1/R); P=F.sum(1); have=np.array([10*np.log10(P[(f>c/1.41)&(f<c*1.41)].sum()+1e-9) for c in OCT]); g=np.array(want)-have
    return unit(through(x,lambda f:10**((np.interp(np.log(f),np.log(OCT),g-g.mean())-60*(f<26))/20)))
def cloud(x,length,rng,grain=.16,ring=True):
    "Any length of a steady sound, out of short pieces of it that overlap at random, so that nothing comes round again."
    g=int(grain*R); w=np.sin(np.pi*(np.arange(g)+.5)/g)[:,None]; step=g//2; n=int(np.ceil(length/step)); o=np.zeros((length+g,2))
    for i in range(n): a=int(round(i*length/n)); j=rng.integers(0,len(x)-g); o[a:a+g]+=x[j:j+g]*w
    if ring: o[:g]+=o[length:]
    return o[:length]
def level(x,over=.08,ring=True):
    "Take the slow ups and downs out of a steady sound, so that a loop of it does not pump."
    e=(x**2).mean(1); n=len(e); w=np.exp(-.5*((np.minimum(np.arange(n),n-np.arange(n)))/(over*R))**2); e=np.sqrt(np.maximum(1e-12,np.fft.irfft(np.fft.rfft(e)*np.fft.rfft(w/w.sum()),n))); return x/e[:,None]
# ---- Sounds out of numbers alone: how loud each narrow band is (`colour`), and for a blow also how each band dies away (`strike`). See tools/sounds.json.
FINE=np.geomspace(25,16000,224); THIRDS=np.geomspace(31.5,16000,28)
def coloured(levels,n,rng,ch=1):
    "Steady noise on a circle with these levels, dB, at FINE."
    x=rng.standard_normal((n,ch)); return unit(through(x,lambda f:10**(np.interp(np.log(f),np.log(FINE),levels,left=-90,right=-90)/20)))
def struck(m,rng,n=None,ch=1):
    "A blow: each third of an octave fades as `grid` says at the times `at`, s, and `modes` ring: Hz, level, seconds."
    at=np.array(m['at']); n=n or int(at[-1]*R); t=np.arange(n)/R; o=np.zeros((n,ch))
    for c,row in zip(THIRDS,m['grid']):
        if max(row)<-70: continue
        b=unit(through(rng.standard_normal((n+R//5,ch)),lambda f:1/(1+(np.log2(f/c)*6)**4)))[:n]; o+=b*(10**(np.interp(t,at,row)/20)*np.minimum(1,t/.0006))[:,None]
    for hz,g,d in m.get('modes',[]): o+=(g*np.sin(2*np.pi*hz*t+rng.uniform(0,6))*np.exp(-t/d)*np.minimum(1,t/.0005))[:,None]
    return o
def dense(x,crest):
    "Round off the highest points until they stand so many dB above the average, as a recording that has been evened out."
    lo,hi=.01,60.
    for _ in range(40):
        g=(lo*hi)**.5; y=np.tanh(g*top(x)); c=20*np.log10(abs(y).max()/y.std()); lo,hi=(g,hi) if c>crest else (lo,g)
    return y
