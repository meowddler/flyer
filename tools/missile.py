# Makes a missile's launch: missile.mp3 from outside and missile-in.mp3 from the seat, one shot heard from two places.
# python tools/missile.py <out folder>. No recording is used: how a rocket's bang and roar are made up, pitch by pitch, is in tools/sounds.json. In tools/missile are a blast, a thud and a burst of flame that earshot works out.
import json,os,sys; from soundkit import *
HERE=os.path.join(os.path.dirname(os.path.abspath(__file__)),'missile'); OUT=sys.argv[1]; rng=np.random.default_rng(9); part=lambda n: load(f'{HERE}/{n}.mp3')
LIGHT=.13   # the motor lights this long after the launch blast, s
n=int(3.2*R); t=np.arange(n)/R
def put(x,at=0,length=None):
    o=np.zeros((n,2)); a=int(at*R); x=x[:min(n-a,int((length or 9)*R))]; o[a:a+len(x)]=x; return o
def onset(x,level=.35): m=abs(x).max(1); i=int(np.argmax(m>level*m.max())); return x[max(0,i-60):]
wide=lambda x: np.stack([x[:,0],np.roll(x[:,1],int(.009*R))],1)
N_=json.load(open(f'{HERE}/../sounds.json')); bang=struck(N_['bang'],rng,ch=2)
def burning(name):
    "The fire of a motor tears: uneven bursts, many a second, each with a steep front."
    x=coloured(N_[name]['colour'],n,rng,2)+.7*coloured(N_[name]['colour'],n,rng); m=np.zeros(n); a=np.flatnonzero(rng.random(n)<170/R); m[a]=rng.exponential(1,len(a)); g=np.fft.irfft(np.fft.rfft(m)*np.fft.rfft(np.exp(-np.arange(n)/R/.007)),n); return x*(.35+g/g.mean())[:,None]**.9
roar=burning('rocket'); deep=burning('himars')
noise=rng.standard_normal((n,2))
# The blast of the motor, tearing the air: full after a moment, then falling away as the missile leaves.
away=env(t,[(0,0),(LIGHT-.03,0),(LIGHT+.025,1),(.75,1),(1.1,.8),(1.5,.5),(2.0,.25),(2.55,.1),(3.2,0)])
def leaving(x,start,end):
    "High notes die first as it gets smaller: three layers, each gone sooner than the one below."
    lo=flt(x,'lowpass',end); hi=x-lo; mid=flt(hi,'lowpass',start); return lo+mid*np.exp(-np.maximum(0,t-.3)/.75)[:,None]+(hi-mid)*np.exp(-np.maximum(0,t-.2)/.38)[:,None]
crackle=(rng.random((n,2))>.9965)*rng.exponential(1,(n,2)); crackle=flt(crackle,'bandpass',[900,7000])
hiss=flt(noise,'highpass',3000)
blast=.9*top(put(onset(part('blast'))))*np.exp(-t/.16)[:,None]+.75*top(put(bang,0,.3))*np.exp(-t/.07)[:,None]+.4*top(flt(noise,'highpass',1800)*np.exp(-t/.007)[:,None])
kick=(np.sin(2*np.pi*(38*t+3.6*(1-np.exp(-t/.05))))*np.exp(-t/.16)*np.minimum(1,t/.002))[:,None]
u=np.maximum(0,t-LIGHT); push=(np.sin(2*np.pi*(41*u+4.5*(1-np.exp(-u/.16))))*np.exp(-u/.34)*np.minimum(1,u/.012))[:,None]
flame=top(put(onset(part('flame'),.3),LIGHT-.02))
motor=away*(1.0*unit(wide(roar))+.5*unit(wide(deep))+.38*unit(hiss)+.3*unit(crackle)); motor=top(leaving(motor,4200,900))
def finish(x,want,drive,peak,end=.5):
    y=top(shape(np.concatenate([x,np.zeros((n,2))]),want)[:n]); y=np.tanh(drive*y)/np.tanh(drive); y[-int(end*R):]*=np.linspace(1,0,int(end*R))[:,None]**1.5; return y/abs(y).max()*peak
outside=1.6*blast+.8*kick+2.4*motor+.3*flame+.3*push
save(f'{OUT}/missile.mp3',finish(outside,[-13,-3,0,0,-3,-4,-6,-8,-11,-16],2.4,.9),192)
# From the seat: the rail lets go with a clunk, the blow comes through the airframe, and the roar through the canopy, from the front, and soon gone.
thud=top(put(onset(pitched(part('thud'),.8)),0,.5)); clunk=top(put(onset(part('blast')),0,.05)); shake=(1+.5*np.sin(2*np.pi*23*t)*np.exp(-t/.5))[:,None]
inside=1.0*thud+.45*clunk+.8*kick+.5*blast+2.15*motor*shake*np.exp(-np.maximum(0,t-.5)/.9)[:,None]+.5*push
save(f'{OUT}/missile-in.mp3',finish(inside,[-10,0,0,-1,-3,-5,-7,-11,-18,-28],1.9,.93),192)
