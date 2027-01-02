# Makes the heavy rotary cannon: gun.mp3 (firing), gun-start.mp3 (the drive bites and the first rounds go), gun-end.mp3 (the last rounds roll away) and gun-spin.mp3 (motor and barrels).
# python tools/gun.py <out folder>. No recording is used: how a rotary cannon and its single rounds are made up, pitch by pitch, is in tools/sounds.json. In tools/gun are our own gun of before, and a motor, a drill and a blast that earshot works out.
import json,os,sys; from soundkit import *
HERE=os.path.join(os.path.dirname(os.path.abspath(__file__)),'gun'); OUT=sys.argv[1]; rng=np.random.default_rng(61); part=lambda n: load(f'{HERE}/{n}')
RATE=71; TURNS=RATE/6   # rounds a second, and turns of six barrels
HEAVY=[-14,2,3.5,0,-3,-6,-8.5,-11,-16,-23]
k=int(.1*R); N=6*R; t=np.arange(N)/R; v=np.arange(N)/R
N_=json.load(open(f'{HERE}/../sounds.json')); steady=coloured(N_['cannon']['colour'],3*R,rng,2)+.5*coloured(N_['cannon']['colour'],3*R,rng)
# Single blows, one for each barrel, each cut short and played lower, so that it is a bigger gun's.
def blow(i):
    x=pitched(struck(N_[f'shot-{i}'],rng,int(.0525*R),2)+struck(N_[f'shot-{i}'],rng,int(.0525*R)),.62); u=np.arange(len(x))/R; x=x*(np.minimum(1,u/.0008)*np.exp(-u/.0062))[:,None]; return x/np.sqrt((x**2).sum())
shots=[blow(i) for i in range(6)]; barrel=[1.1,.95,1.04,.9,1.08,.97]
# ---- Firing: six seconds, 426 rounds, 71 turns of the barrels, drawn on a circle so that the loop has no seam.
blows=np.zeros((N,2)); marks=np.zeros(N)
for i in range(6*RATE):
    a=int((i/RATE+rng.normal(0,.0002))*R)%N; g=barrel[i%6]*rng.uniform(.93,1.07); x=shots[i%6]; blows[(a+np.arange(len(x)))%N]+=x*g*(1+rng.uniform(-.06,.06,2)); marks[a]+=g
ring=lambda body: np.fft.irfft(np.fft.rfft(marks)*np.fft.rfft(body),N)[:,None]
thump=sum(g*np.sin(2*np.pi*h*v+.5)*np.exp(-v/d) for h,d,g in ((58,.0095,1.1),(96,.0085,1),(165,.006,.8)))*np.minimum(1,v/.0006)
swell=ring(np.exp(-v/.0046)*np.minimum(1,v/.0005)); swell/=np.percentile(swell,99)
roar=cloud(steady,N,rng)
old=part('gun.mp3')[int(.1*R):][:2*R]; old=np.tile(old,(3,1)); m=abs(old).mean(1); lag=-np.angle((m*np.exp(-2j*np.pi*RATE*t)).sum())/(2*np.pi)/RATE; old=np.roll(old,-int(lag*R),0)
mixed=1.25*unit(blows)+.95*unit(ring(thump)*[1,1])+1.15*unit(unit(roar)*(.14+swell))+.45*unit(old)
fire=shape(mixed,HEAVY)*(.27+.87*np.minimum(1.15,swell))*(1+.05*np.sin(2*np.pi*t/3)+.04*np.sin(2*np.pi*t*5/6+1))[:,None]
fire=np.tanh(.62*unit(fire))*.92; save(f'{OUT}/gun.mp3',np.concatenate([fire[-k:],fire,fire[:k]]),192)
# ---- The start: the drive bites, and the first blast is the biggest, because the air is still quiet.
n=int(.6*R); u=np.arange(n)/R; b=pitched(part('blast.mp3'),.8)[:n]; b=np.pad(b,((0,n-len(b)),(0,0)))
start=1.0*top(b)*np.exp(-u/.11)[:,None]+.55*top(steady[:n])*np.exp(-u/.12)[:,None]+.7*(np.sin(2*np.pi*(46*u+2.2*(1-np.exp(-u/.03))))*np.exp(-u/.09)*np.minimum(1,u/.002))[:,None]
start=np.tanh(1.5*top(shape(np.concatenate([start,np.zeros((n,2))]),[-14,-1,0,-3,-5,-7,-9,-12,-17,-24])[:n]))*.8*np.clip((u[-1]-u)/.2,0,1)[:,None]; save(f'{OUT}/gun-start.mp3',start,160)
# ---- The end: how such a gun stops, and its thunder rolling away.
q=int(2.4*R); e=struck(N_['cannon-end'],rng,q,2); w=np.arange(q)/R; e=top(e)*(np.minimum(1,w/.002)*np.exp(-w/1.1))[:,None]
last=np.zeros((q,2))
for i in range(2): x=shots[i]; a=int(i/RATE*R); last[a:a+len(x)]+=x
low=cloud(flt(steady,'lowpass',240),q,rng,ring=False)*(np.minimum(1,w/.01)*(.7*np.exp(-w/.16)+.3*np.exp(-w/.6)))[:,None]
last=shape(np.concatenate([1.0*e+.7*top(last)+.6*top(low),np.zeros((q,2))]),[-16,-2,0,-1.5,-3,-5,-8,-11,-16,-23])[:q]; last=np.tanh(1.4*last/abs(last[:R//10]).max())*.82*np.clip((w[-1]-w)/.5,0,1)[:,None]; save(f'{OUT}/gun-end.mp3',last,160)
# ---- Motor and barrels at full speed: 36 turns. The game plays it slower while they gather speed and run down, so the whine climbs and falls by itself.
M=round(36/TURNS*R); turn=2*np.pi*36*np.arange(M)/M
whine=np.zeros((M,2))
for teeth,g in ((18,.4),(36,1),(54,.8),(72,.7),(108,.25)):
    for c in (0,1): whine[:,c]+=g*np.sin(teeth*turn+rng.uniform(0,6)+.5*np.sin(turn+c))*(1+.25*np.sin(2*turn+teeth)+.2*np.sin(6*turn+c))
drill=level(flt(part('drill.mp3')[int(.8*R):int(3*R)],'lowpass',3400,4)); motor=level(flt(part('motor.mp3')[int(1.5*R):int(3.8*R)],'lowpass',3000,4))
knock=(.5+.5*np.cos(6*turn))**3
spin=.75*unit(whine)+.85*unit(cloud(pitched(drill,.75),M,rng,.22))+.6*unit(cloud(pitched(motor,.8),M,rng,.22))+.7*unit(cloud(flt(steady,'lowpass',500),M,rng)*(.2+knock)[:,None])
spin=shape(level(spin,.05),[-24,-11,-5,-1,0,-4,-9,-16,-26,-36]); spin=through(spin,lambda f:1/(1+(f/3000)**8)); spin=np.tanh(.55*unit(spin))*.72; save(f'{OUT}/gun-spin.mp3',np.concatenate([spin[-k:],spin,spin[:k]]),128)
