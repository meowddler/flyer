# The missile of this file is the old one: today's is made by missile.py.
# Makes missile.mp3, gun.mp3 and gun-end.mp3: our own, full range and stereo, on the timing measured in the user's recording.
# python tools/sounds.py <Freesound 184274 as mp3> <out folder>. Needs numpy, scipy, miniaudio and lameenc.
import sys, numpy as np, lameenc; from scipy.signal import butter,sosfilt,sosfiltfilt; import miniaudio
R=44100
def load(p): return np.array(miniaudio.decode(open(p,'rb').read(),output_format=miniaudio.SampleFormat.FLOAT32,nchannels=1,sample_rate=R).samples)
rng=np.random.default_rng(7); REAL,OUT=sys.argv[1:3]
flt=lambda x,k,hz,n=2: sosfilt(butter(n,hz,k,fs=R,output='sos'),x,axis=0)
noise=lambda n: rng.standard_normal((n,2))
OCT=np.array([31,63,125,250,500,1000,2000,4000,8000,15000.])
def shape(x,want):
    # Bring each octave to the wanted level, dB, with gentle slopes between them.
    F=np.fft.rfft(x,axis=0); f=np.fft.rfftfreq(len(x),1/R); P=(abs(F)**2).sum(1)
    have=np.array([10*np.log10(P[(f>c/1.41)&(f<c*1.41)].sum()+1e-9) for c in OCT]); g=np.array(want)-have; g=np.interp(np.log(np.maximum(f,20)),np.log(OCT),g-g.mean()); g[f<28]-=40
    y=np.fft.irfft(F*10**(g/20)[:,None],len(x),axis=0); y/=y.std(0); return y/abs(y).max()
def save(name,x):
    e=lameenc.Encoder(); e.set_bit_rate(192); e.set_in_sample_rate(R); e.set_channels(2); e.set_quality(2); open(f'{OUT}/{name}.mp3','wb').write(bytes(e.encode((np.clip(x,-1,1)*32767).astype('<i2').tobytes()))+bytes(e.flush()))
env=lambda t,pts: np.interp(t,*zip(*pts))[:,None]
two=lambda s: np.stack([s,np.roll(s,int(.011*R))],1)
# ---- The missile: crack, "psshh", "whooosh", and away.
n=int(2.3*R); t=np.arange(n)/R; real=load(REAL)
strokes=[(0,0),(.004,1),(.05,.95),(.1,.22),(.128,.25),(.15,1.1),(.21,.85),(.33,.8),(.48,.62),(.62,.46),(.85,.3),(1.2,.16),(1.7,.05),(2.3,0)]   # as measured, then on to the end that the recording lacks
crack=np.zeros((n,2)); k=int(.3*R); i=int(9.98*R); i+=np.argmax(abs(real[i:i+R//5])>.3); crack[:k]=two(real[i-30:i-30+k])*np.exp(-np.arange(k)/R/.05)[:,None]; crack=flt(crack,'highpass',120)
pops=(rng.random((n,2))>.9975)*rng.exponential(1,(n,2)); pops=flt(pops,'highpass',1500)*6
hiss=(flt(noise(n),'highpass',2800)+pops)*env(t,strokes)*np.exp(-t/.7)[:,None]
def sweep(x):
    # The whoosh falls in pitch as the missile tears away.
    out=np.zeros_like(x); c=np.geomspace(300,4200,9); at=np.interp(t,[0,.12,.3,1.0,2.3],[2600,1300,2400,900,350]); fs=[sosfiltfilt(butter(2,[h/1.35,h*1.35],'bandpass',fs=R,output='sos'),x,axis=0) for h in c]
    for h,b in zip(c,fs): out+=b*np.exp(-(np.log2(h/at)/.75)**2)[:,None]
    return out
whoosh=sweep(noise(n))*env(t,strokes)
m=min(n,int(3*R)); jet=two(real[int(10.55*R):int(10.55*R)+n]); jet=flt(jet/jet.std(),'highpass',150)*env(t,[(0,0),(.12,.2),(.2,1),(.6,.7),(1.2,.25),(2.3,0)])
low=flt(flt(noise(n),'lowpass',260),'highpass',40); low/=low.std(); low*=env(t,[(0,0),(.01,1),(.1,.3),(.17,1),(.6,.55),(1.3,.18),(2.3,0)])
sub=(np.sin(2*np.pi*(36*t+4.2*(1-np.exp(-t/.09))))*np.exp(-t/.2)*np.minimum(1,t/.003))[:,None]
u=lambda x: x/x[:int(.8*R)].std()
y=.9*crack/abs(crack).max()*3.5+1.0*u(hiss)+1.0*u(whoosh)+.55*u(jet)+.6*u(low)+1.5*sub
y=shape(y,[-22,-10,-9,-10,-10,-7,-5,-5,-6,-10]); y=np.tanh(1.7*y)/np.tanh(1.7); y[-int(.3*R):]*=np.linspace(1,0,int(.3*R))[:,None]; save('missile',y/abs(y).max()*.95)
# ---- The gun: 142 rounds in 2 s, 71 a second as in the recording, drawn on a circle so that the loop has no seam.
L=2*R; SHOTS=142; tt=np.arange(int(.06*R))/R
def shot():
    q=len(tt); z=noise(q); snap=flt(z,'highpass',2200)*np.exp(-tt/.0017)[:,None]; bark=flt(noise(q),'bandpass',[350,2600])*np.exp(-tt/.0042)[:,None]; metal=sum(np.sin(2*np.pi*h*rng.uniform(.985,1.015)*tt+rng.uniform(0,6))*np.exp(-tt/d) for h,d in ((1480,.004),(2350,.003),(3900,.002)))[:,None]
    thump=(np.sin(2*np.pi*(66*tt+1.0*(1-np.exp(-tt/.004))))*np.exp(-tt/.012))[:,None]
    return (snap/abs(snap).max()*rng.uniform(.75,1.1)+bark/abs(bark).max()*rng.uniform(.75,1.05)+.22*metal+.95*thump*rng.uniform(.9,1.05))*np.minimum(1,tt/.0002)[:,None]
def rounds(length,times):
    o=np.zeros((length,2))
    for a in times: o[(int(a*R)+np.arange(len(tt)))%length]+=shot()*[1+rng.uniform(-.12,.12),1+rng.uniform(-.12,.12)]
    return o
tail=noise(int(.75*R)); v=np.arange(len(tail))/R; tail=flt(flt(tail,'lowpass',5500),'highpass',90)*(np.exp(-v/.13)*np.minimum(1,v/.012))[:,None]; tail/=np.sqrt((tail**2).sum(0))
def wet(x,round_):
    N=len(x) if round_ else len(x)+len(tail); return np.fft.irfft(np.fft.rfft(x,N,axis=0)*np.fft.rfft(tail,N,axis=0),N,axis=0)
dry=rounds(L,(np.arange(SHOTS)+rng.normal(0,.022,SHOTS))/71); WANT=[-24,-7,-5,-9,-9,-7,-6,-7,-10,-14]
whirr=np.fft.irfft(np.fft.rfft(noise(L),axis=0)*np.exp(-(np.log2(np.maximum(np.fft.rfftfreq(L,1/R),1)/3200)/.5)**2)[:,None],L,axis=0); whirr/=whirr.std()
mix=dry+.5*wet(dry,True)+.035*whirr; a=shape(mix,WANT); G=2.6; g=np.tanh(G*a)*.86; k=int(.1*R); save('gun',np.concatenate([g[-k:],g,g[:k]]))
# The last rounds, and their echo rolling away over the land.
d=rounds(int(1.5*R),np.array([0,1,2])/71+.0005); w=wet(d,False)[:int(1.5*R)]; far=np.zeros_like(d); 
for s,q in ((.19,.3),(.37,.16)): j=int(s*R); far[j:]+=flt(w,'lowpass',1400)[:-j]*q
run=dry[:int(.7*R)]; full=wet(run,False)[len(run):len(run)+int(.7*R)]; e=d+.5*w+.5*far; e[:len(full)]+=.5*full; e=shape(e,WANT); e=np.tanh(1.8*e/abs(e).max())*.86; e[-R//3:]*=np.linspace(1,0,R//3)[:,None]; save('gun-end',e)
for nm,x in (('missile',y),('gun',g)): print(nm,'peak %.2f rms %.2f'%(abs(x).max(),x.std()))
