# Makes the heavy rotary cannon out of the two recordings in tools/gun: gun.mp3 (firing), gun-end.mp3 (the last rounds and their echo) and gun-spin.mp3 (the barrels turning).
# python tools/gun.py <out folder>. Needs numpy, scipy, miniaudio and lameenc.
import os,sys,numpy as np,lameenc,miniaudio
R=44100; HERE=os.path.join(os.path.dirname(os.path.abspath(__file__)),'gun'); OUT=sys.argv[1]; rng=np.random.default_rng(11)
RATE=71; TURNS=RATE/6   # rounds a second in the recording, and turns of six barrels
OCT=np.array([31,63,125,250,500,1000,2000,4000,8000,15000.])
def load(p): return np.array(miniaudio.decode(open(p,'rb').read(),output_format=miniaudio.SampleFormat.FLOAT32,nchannels=2,sample_rate=R).samples).reshape(-1,2).astype(float)
def save(name,x,rate):
    e=lameenc.Encoder(); e.set_bit_rate(rate); e.set_in_sample_rate(R); e.set_channels(2); e.set_quality(2); open(f'{OUT}/{name}.mp3','wb').write(bytes(e.encode((np.clip(x,-1,1)*32767).astype('<i2').tobytes()))+bytes(e.flush()))
# Everything is worked out on a circle, so a loop has no seam.
def through(x,gain):
    f=np.fft.rfftfreq(len(x),1/R); return np.fft.irfft(np.fft.rfft(x,axis=0)*gain(np.maximum(f,1))[:,None],len(x),axis=0)
band=lambda lo,hi: lambda f: 1/np.sqrt(1+(lo/f)**4)/np.sqrt(1+(f/hi)**4)
def shape(x,want):
    F=abs(np.fft.rfft(x,axis=0))**2; f=np.fft.rfftfreq(len(x),1/R); P=F.sum(1); have=np.array([10*np.log10(P[(f>c/1.41)&(f<c*1.41)].sum()+1e-9) for c in OCT]); g=np.array(want)-have
    return unit(through(x,lambda f:10**((np.interp(np.log(f),np.log(OCT),g-g.mean())-60*(f<26))/20)))
unit=lambda x: x/x.std()
noise=lambda n: rng.standard_normal((n,2))
# Bass and body in front. The high notes stay, or it would sound like a bad recording, but well below: they were what clattered.
HEAVY=[-20,-6,-3.5,-5,-6.5,-6.5,-9.5,-12.5,-17.5,-24]
# ---- Firing: six seconds, 426 rounds, 71 turns of the barrels.
two=load(f'{HERE}/gun.mp3')[int(.1*R):][:2*R]; N=6*R; base=np.tile(two,(3,1)); t=np.arange(N)/R
loud=abs(two).mean(1); phase=-np.angle((loud*np.exp(-2j*np.pi*RATE*np.arange(2*R)/R)).sum())/(2*np.pi)/RATE   # where the rounds lie in the recording
barrel=np.array([1.12,.94,1.04,.88,1.08,.96]); hits=np.zeros((N,2))
for i in range(6*RATE): hits[int((i/RATE+phase+rng.normal(0,.00025))*R)%N]+=barrel[i%6]*rng.uniform(.93,1.07)*(1+rng.uniform(-.06,.06,2))
v=np.arange(N)/R; blow=np.zeros((N,2)); swell=np.zeros((N,2))
places=[np.flatnonzero(hits[:,0])[j::6] for j in range(6)]
for at in places:
    # Every barrel has a blow of its own, gone before the next round, or they would melt into one tone.
    own=np.zeros((N,2)); own[at]=hits[at]; body=np.zeros(N)
    for hz,last,g in ((62,.0085,1.0),(104,.0075,1.0),(178,.006,.95),(300,.005,.8),(480,.0036,.6)): body+=g*np.sin(2*np.pi*hz*rng.uniform(.9,1.1)*v+rng.uniform(-.5,.9))*np.exp(-v/last)*np.minimum(1,v/.0006)
    F=np.fft.rfft(own,axis=0); blow+=np.fft.irfft(F*np.fft.rfft(body)[:,None],N,axis=0); swell+=np.fft.irfft(F*np.fft.rfft(np.exp(-v/.0045)*np.minimum(1,v/.0006))[:,None],N,axis=0)
swell/=np.percentile(swell,99)
roar=through(noise(N),band(140,1500))*(.12+swell)   # gas and air torn along with every round
drift=1+.05*np.sin(2*np.pi*t/3)+.04*np.sin(2*np.pi*t*5/6+1)
fire=shape(1.0*unit(base)+1.35*unit(blow)+.9*unit(roar),HEAVY)*drift[:,None]*(.42+.75*np.minimum(1.15,swell))
fire=np.tanh(.62*unit(fire))*.92; k=int(.1*R); save('gun',np.concatenate([fire[-k:],fire,fire[:k]]),192)
# ---- The end: the last rounds of the recording, just as heavy, and their thunder rolling away.
e=load(f'{HERE}/gun-end.mp3'); m=len(e); s=np.arange(m)/R; first=int(np.argmax(abs(e).mean(1)>.05))
e=np.concatenate([e[first:],np.zeros((first,2))])
boom=through(np.concatenate([noise(m),np.zeros((m,2))]),band(45,260))[:m]*(np.minimum(1,s/.02)*(.75*np.exp(-s/.16)+.25*np.exp(-s/.5)))[:,None]
last=shape(np.concatenate([e/abs(e).max()+.5*boom/abs(boom).max(),np.zeros((m,2))]),HEAVY)[:m]; last=np.tanh(1.5*last/abs(last[:R//10]).max())*.8; last*=np.clip((s[-1]-s)/.4,0,1)[:,None]; save('gun-end',last,160)
# ---- The barrels at full speed: 36 turns. The game plays it slower while they gather speed and run down, and quieter too. Motor, gears and rollers, and nothing that rings.
M=round(36/TURNS*R); turn=2*np.pi*36*np.arange(M)/M; whine=np.zeros((M,2))
for teeth,g in ((18,.5),(36,1),(54,.35),(72,.45),(108,.12)):
    for c in (0,1): whine[:,c]+=g*np.sin(teeth*turn+rng.uniform(0,6)+.35*np.sin(turn+c))*(1+.22*np.sin(turn*2+teeth)+.15*np.sin(6*turn+c))
knock=(.5+.5*np.cos(6*turn))**3
rollers=through(noise(M),band(70,420))*(.25+knock)[:,None]; gears=through(noise(M),band(500,2200))*(.4+.6*knock)[:,None]
spin=.8*unit(whine)+1.0*unit(rollers)+.4*unit(gears); spin=np.tanh(.55*unit(spin))*.7; save('gun-spin',np.concatenate([spin[-k:],spin,spin[:k]]),128)
