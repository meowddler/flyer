# Makes the engines, the cockpit, the gear motor, the shaking, the hits and the missile warning: our own, for this game.
# python tools/sounds.py <out folder>. Needs numpy, scipy and ffmpeg. No recording is used: tools/sounds.json holds how loud each pitch is and how fast it dies, and everything is drawn anew from that.
import json,os,sys; from soundkit import *
HERE=os.path.dirname(os.path.abspath(__file__)); N=json.load(open(f'{HERE}/sounds.json')); OUT=sys.argv[1]; k=int(.1*R); rng=np.random.default_rng(23)
def out(name,x,rate=96,loop=False,rms=None,peak=None,crest=12):
    x=dense(x,crest)
    x=unit(x)*10**(rms/20) if rms else top(x)*peak; x=x*min(1,.95/abs(x).max())
    if loop: x=np.concatenate([x[-k:],x,x[:k]])
    save(f'{OUT}/{name}.mp3',np.repeat(x,2,1) if x.shape[1]==1 else x,rate)
def sway(n,depth,lo,hi):
    "Uneven ups and downs between so many a second, dB, on a circle."
    return 10**(depth*unit(through(rng.standard_normal((n,1)),lambda f:(f>=lo)*(f<=hi)*1.))/20)
# ---- Steady ones. Each turns in the air a little, as real ones do.
for name,secs,depth,lo,hi in (('engine',9,1.5,3,40),('engine-big',9,1.5,2,20),('howl',3,2.4,1.5,16),('burner',7,2.1,4,45),('cabin',8,1.2,.4,12)):
    m=N[name]
    # The engines' whine needs finer steps: every 43 Hz. Pure notes for it sounded false.
    if 'steps' in m: x=unit(through(rng.standard_normal((secs*R,1)),lambda f:10**(np.interp(f,np.arange(len(m['steps']))*R/1024,m['steps'],right=-90)/20)))
    else: x=coloured(m['colour'],secs*R,rng)
    out(name,x*sway(secs*R,depth,lo,hi),loop=True,rms=-20)
# ---- The motor of the gear: its hum and the overtones, each in whole turns so that the loop closes, over the rub of its gears.
n=int(1.5*R); t=np.arange(n)/R; hum=sum(g*np.sin(2*np.pi*round(h*1.5)/1.5*t+rng.uniform(0,6)) for h,g in N['gear']['tones'])[:,None]
out('gear',(hum+.75*coloured(N['gear']['colour'],n,rng))*sway(n,3,5,25),loop=True,rms=-20)
# ---- The shaking: loose panels that knock in uneven jolts, never in time, a soft bump under each.
n=8*R; x=np.zeros((n,1)); t=np.arange(int(.16*R))/R
def panel():
    f0=rng.uniform(190,420); o=np.zeros(len(t))
    for r in (1,1.58,2.24,2.92,3.9,5.3,7.1): o+=rng.uniform(.3,1)/r**.35*np.sin(2*np.pi*f0*r*rng.uniform(.95,1.05)*t+rng.uniform(0,6))*np.exp(-t/rng.uniform(.006,.02))
    slap=unit(flt(rng.standard_normal((len(t),1)),'bandpass',[350,5200]))[:,0]*np.exp(-t/rng.uniform(.004,.012)); bump=np.sin(2*np.pi*rng.uniform(62,105)*t)*np.exp(-t/.03)
    return (o/abs(o).max()+.35*slap+.55*bump*np.minimum(1,t/.004))*np.minimum(1,t/.0008)
panels=[panel() for _ in range(40)]; at=0
while at<8:
    jolt=rng.lognormal(0,.45)
    for _ in range(rng.integers(2,7)): a=int((at+rng.exponential(.028))*R); p=panels[rng.integers(40)]; x[(a+np.arange(len(p)))%n,0]+=p*jolt*rng.uniform(.3,1)
    at+=rng.gamma(1.7,.034)
out('rattle',shape(unit(x)*(1+.25*unit(coloured(N['rattle']['colour'],n,rng)))+.5*coloured(N['rattle']['colour'],n,rng),[-18,-6,-5,-3,0,-2,-3,-8,-17,-36]),loop=True,rms=-16,crest=14)
# ---- Rounds going through metal: into the player's jet and into the enemy's.
for i in range(1,5):
    for name,peak in ((f'hull-{i}',.67),(f'hit-{i}',.85)):
        y=struck(N[name],rng); y=y*np.clip((len(y)-np.arange(len(y)))/(.02*R),0,1)[:,None]; out(name,y,128,peak=peak,crest=13)
# ---- The warning: an enemy is locking on (two notes, slowly), has locked on (the same two, fast), and is gone (two low ones). Notes and pace are this game's own.
# Parts, s, as in WARNING in src/audio/sound.ts: slow 0.1 to 2.66, fast 2.9 to 4.82, over 5 to 6.
w=np.zeros((int(6.2*R),1))
def note(a,hz,d):
    t=np.arange(int(d*R))/R; y=sum(g*np.sin(2*np.pi*hz*m*t) for m,g in ((1,1),(2,.34),(3,.22),(4,.09),(5,.07))); y*=np.minimum(1,t/.006)*np.minimum(1,(d-t)/.01); i=int(a*R); w[i:i+len(y),0]+=y
for i in range(-1,9):
    if i>=0: note(.1+.32*i,(622,466)[i%2],.3)
for i in range(16): note(2.9+.12*i,(622,466)[i%2],.108)
note(5,440,.34); note(5.44,440,.34)
save(f'{OUT}/warning.mp3',np.repeat(w/w.std()*.055,2,1),96)
