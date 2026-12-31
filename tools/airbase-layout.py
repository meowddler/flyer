"""Lays out the home base and the mountain base and writes src/data/airfields/home.json and mountain.json. Change them here, not by hand."""
import json,math,random
rnd=random.Random(7)
roads=[];taxi=[];aprons=[];B=[];squads=[];pads=[]
r1=lambda v:round(v,1)
# The supply side is written down this much further east than it stands, m.
EAST=100;OFF=0
def way(deg): a=math.radians(deg); return math.sin(a),-math.cos(a)
def curve(a,m,b):
    """From a to b, both equally far from the corner m: part of a true circle, in steps short enough to look round."""
    u,v=(a[0]-m[0],a[1]-m[1]),(b[0]-m[0],b[1]-m[1]); L=math.hypot(*u); M=math.hypot(*v)
    half=math.acos(max(-1,min(1,(u[0]*v[0]+u[1]*v[1])/(L*M))))/2; turn=math.pi-2*half
    if turn<.02: return [a,b]
    d=min(L,M); a,b=(m[0]+u[0]*d/L,m[1]+u[1]*d/L),(m[0]+v[0]*d/M,m[1]+v[1]*d/M)
    w=(u[0]/L+v[0]/M,u[1]/L+v[1]/M); k=d/math.cos(half)/math.hypot(*w); c=(m[0]+w[0]*k,m[1]+w[1]*k); r=d*math.tan(half)
    s0=math.atan2(a[1]-c[1],a[0]-c[0]); s1=(math.atan2(b[1]-c[1],b[0]-c[0])-s0+math.pi)%(2*math.pi)-math.pi
    n=max(2,math.ceil(math.degrees(turn)/6))
    return [(c[0]+r*math.cos(s0+s1*i/n),c[1]+r*math.sin(s0+s1*i/n)) for i in range(n+1)]
def toward(a,b,d):
    L=math.dist(a,b); return a[0]+(b[0]-a[0])*d/L,a[1]+(b[1]-a[1])*d/L
def rounded(pts,r):
    """The same line with every bend a wide curve, starting r before it."""
    out=[pts[0]]
    for a,m,b in zip(pts,pts[1:],pts[2:]):
        d=min(r,.47*math.dist(m,a),.47*math.dist(m,b)); out+=curve(toward(m,a,d),m,toward(m,b,d))
    return out+[pts[-1]]
def corners(shape,r=18):
    """A convex area with round corners."""
    n=len(shape); out=[]
    for i in range(n):
        a,m,b=shape[i-1],shape[i],shape[(i+1)%n]; out+=curve(toward(m,a,min(r,.4*math.dist(m,a))),m,toward(m,b,min(r,.4*math.dist(m,b))))
    return [[round(x,2),round(z,2)] for x,z in out]
def nearest(p,pts):
    """How far a line is from a spot, where it is nearest, and how far along that is."""
    best=(1e9,p,0); gone=0
    for a,b in zip(pts,pts[1:]):
        L=math.dist(a,b)
        if L<1e-6: continue
        t=max(0,min(1,((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/(L*L))); q=toward(a,b,t*L)
        best=min(best,(math.dist(p,q),q,gone+t*L)); gone+=L
    return best
def strip(to,pts,w,name=None,r=None):
    """A strip with curved bends. Its ends are moved onto whatever they were meant to meet."""
    pts=[(x-OFF,z) for x,z in pts]
    pts=rounded(pts,r if r is not None else 75 if to is taxi else 32)
    lines=[o["points"] for o in to]+(MIDDLES if to is taxi else [])
    for k in(0,-1):
        near=min((nearest(pts[k],l) for l in lines),default=(1e9,0,0))
        if near[0]<9: pts[k]=near[1]
    s={"points":[[round(x,2),round(z,2)] for x,z in pts],"width":w}
    to.append({"name":name,**s} if name else s)
def turns(to,lines):
    """Where one strip ends in another, a curve to each side, as a jet or a lorry really drives it."""
    size=lambda l:sum(math.dist(p,q) for p,q in zip(l,l[1:]))
    more=[]
    for i,s in enumerate(to):
        for pts in(s["points"],s["points"][::-1]):
            E=pts[0]
            for j,(l,runway) in enumerate(lines+[(o["points"],False) for o in to]):
                if j==i+len(lines): continue
                off,_,at=nearest(E,l)
                if off>.6: continue
                reach=(98 if runway else 72 if s["width"]>=20 else 46) if to is taxi else 26
                for way in(-1,1):
                    d=min(reach,.9*(at if way<0 else size(l)-at),.8*size(pts))
                    if d<14: continue
                    a,b=walk(pts,d),walk(l,at+way*d)
                    back=((a[0]-E[0])*(b[0]-E[0])+(a[1]-E[1])*(b[1]-E[1]))/(math.dist(a,E)*math.dist(b,E))
                    line=curve(a,E,b)
                    # Too tight a turn for its own width would fold over itself.
                    if back>.8 or len(line)<3 or min(radius(*t) for t in zip(line,line[1:],line[2:]))<s["width"]*.7: continue
                    more.append({"points":[[round(x,2),round(z,2)] for x,z in line],"width":min(s["width"],23)})
    to+=more
def radius(a,b,c):
    twice=abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])); return math.dist(a,b)*math.dist(b,c)*math.dist(a,c)/max(2*twice,1e-9)
def walk(pts,d):
    for p,q in zip(pts,pts[1:]):
        L=math.dist(p,q)
        if d<=L: return toward(p,q,d) if L else p
        d-=L
    return pts[-1]
def dist(p,a,b):
    dx,dz=b[0]-a[0],b[1]-a[1]; t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz)))
    return math.hypot(p[0]-a[0]-dx*t,p[1]-a[1]-dz*t)
def inpoly(p,poly):
    c=False
    for i in range(len(poly)):
        (x1,z1),(x2,z2)=poly[i],poly[i-1]
        if (z1>p[1])!=(z2>p[1]) and p[0]<(x2-x1)*(p[1]-z1)/(z2-z1)+x1: c=not c
    return c
def foot(b,m):
    a=math.radians(b["facing"]); c,s=math.cos(a),math.sin(a); W,D=b["width"]/2+m,b["depth"]/2+m
    nx,nz=max(2,int(W/2)+1),max(2,int(D/2)+1)
    for i in range(nx+1):
        for j in range(nz+1):
            u,v=-W+2*W*i/nx,-D+2*D*j/nz
            yield b["x"]+u*c-v*s,b["z"]+u*s+v*c
def hit(p,b,m=0):
    a=math.radians(b["facing"]); dx,dz=p[0]-b["x"],p[1]-b["z"]
    return abs(dx*math.cos(a)+dz*math.sin(a))<b["width"]/2+m and abs(dz*math.cos(a)-dx*math.sin(a))<b["depth"]/2+m
def why(b,m=1.5,pave=True):
    size=b["width"]+b["depth"]+2*m
    close=[o for o in B if abs(o["x"]-b["x"])+abs(o["z"]-b["z"])<1.5*(size+o["width"]+o["depth"])]
    for p in foot(b,m):
        for o in close:
            if o is not b and hit(p,o): return "building "+json.dumps(o)
        if pave:
            for s in taxi+roads:
                for q,r in zip(s["points"],s["points"][1:]):
                    if dist(p,q,r)<s["width"]/2: return "strip "+json.dumps(s)
            for poly in aprons:
                if inpoly(p,poly): return "apron"
    return None
def add(kind,x,z,w,d,h,f,check=True,m=1.5,pave=True):
    x-=OFF; b={"x":r1(x),"z":r1(z),"width":w,"depth":d,"height":h,"facing":r1(f%360),"kind":kind}
    if check:
        w_=why(b,m,pave)
        if w_: print("CLASH",kind,x,z,w_)
    B.append(b); return b
# ---- runways and taxiways
MIDDLES=[[(0,0),(0,-3048)],[(1065.99,-980),(1065.99,-3420)]]
R=[{"minX":-22.86,"maxX":22.86,"minZ":-3048,"maxZ":0},{"minX":1043.14,"maxX":1088.86,"minZ":-3420,"maxZ":-980}]
# Straight lines beside and across the runways; a curve only where a jet turns.
A=[(0,-23.5),(161.5,-23.5),(161.5,-3024.5),(0,-3024.5)]
strip(taxi,A,23,"A"); strip(taxi,[(1066,-991.5),(161.5,-991.5)],23,"S"); strip(taxi,[(904.5,-991.5),(904.5,-3408.5),(1066,-3408.5)],23,"B")
for p in([(0,-1523.5),(161.5,-1523.5)],[(0,-1900),(161.5,-2140)],[(0,-1010),(161.5,-770)],[(1066,-2230),(904.5,-2230)],[(1066,-2560),(904.5,-2800)],[(1066,-1690),(904.5,-1450)]): strip(taxi,p,23)
strip(taxi,[(161.5,-2005),(904.5,-2005)],23,"M")
strip(taxi,[(161.5,-2370),(904.5,-2370)],23,"N")
aprons+=[corners([[161.5,-1025],[342.5,-1025],[342.5,-1925],[161.5,-1925]],22),corners([[726,-2330],[904.5,-2330],[904.5,-1775],[726,-1775]],22)]
# ---- squadrons
def squadron(jet,name,loop,spurs,apron,hangar,office,start,big=False):
    strip(taxi,loop,20 if not big else 23,name.split()[0],58)
    aprons.append(corners(apron)); w,d,h=(28,40,9.5) if big else (25,36,9)
    sh=[]
    for x,z,deg,L in spurs:
        ux,uz=way(deg); strip(taxi,[(x,z),(x+ux*L,z+uz*L)],18); sh.append((x,z,deg,L))
    done=[]
    for x,z,deg,L in sh:
        ux,uz=way(deg); done.append((x+ux*(L+d/2),z+uz*(L+d/2),deg))
    later.append((jet,name,sh,done,(w,d,h),hangar,office,start))
later=[]
squadron("su-30mki","Su-30 Squadron",[(161.5,-130),(480,-130),(480,-390),(161.5,-390)],
 [(480,-200,90,58),(480,-260,90,58),(480,-320,90,58),(270,-130,180,55),(335,-130,180,55),(400,-130,180,55)],
 [[161.5,-340],[351,-340],[351,-198],[161.5,-198]],(374,-270,70,44,16,270),(436,-262,30,13,7,270),(0,-60,0),True)
squadron("rafale","Rafale Squadron",[(161.5,-2945),(560,-2945),(560,-2600),(161.5,-2600)],
 [(300,-2945,0,58),(370,-2945,0,58),(440,-2945,0,58),(560,-2740,90,56),(560,-2810,90,56)],
 [[161.5,-2880],[402,-2880],[402,-2670],[161.5,-2670]],(427,-2795,76,44,15,270),(510,-2790,34,14,10,270),(0,-2988,180))
squadron("tejas","Tejas Squadron",[(904.5,-3310),(700,-3310),(700,-3050),(904.5,-3050)],
 [(800,-3310,0,48),(740,-3310,0,48),(700,-3230,270,50),(700,-3150,270,50),(740,-3050,180,48)],
 [[904.5,-3290],[822,-3290],[822,-3105],[904.5,-3105]],(804,-3205,58,34,12,90),(748,-3222,24,12,6,90),(1066,-3360,180))
squadron("fa-18e","F/A-18 Squadron",[(540,-991.5),(540,-1220),(904.5,-1220)],
 [(800,-991.5,180,48),(735,-991.5,180,48),(670,-991.5,180,48),(605,-991.5,180,48),(620,-1220,0,48),(690,-1220,0,48),(760,-1220,0,48)],
 [[904.5,-1035],[742,-1035],[742,-1185],[904.5,-1185]],(720,-1110,72,42,15,90),(628,-1100,32,13,7,90),(1066,-1040,0))
# ---- roads
main=(2670,-1720)
strip(roads,[(1214,-2350),(1214,-620),(440,-620),(440,-2480),(790,-2480),(790,-2960)],8)
turns(taxi,[([(0,0),(0,-3048)],True),([(1065.99,-980),(1065.99,-3420)],True)])
# ---- the supply side: with no wall between it and the runways: one main road from the technical area to the main gate, a ring on each side of it, and a yard for each thing worth bombing
def onmain(x):
    for p,q in zip(MAIN,MAIN[1:]):
        if p[0]<=x<=q[0]: return x,p[1]+(q[1]-p[1])*(x-p[0])/(q[0]-p[0])
OFF=EAST
MAIN=[(1314,-1720),(2770,-1720)]
strip(roads,[(1314,-1720),(4300,-1720)],15)
for p,r in(([(1400,-1720),(1400,-2720),(2300,-2720),(2500,-2420),(2500,-1720)],70),([(1400,-1720),(1400,-620),(2100,-620),(2500,-1020),(2500,-1720)],70),
 ([(1400,-2350),(2500,-2350)],70),([(1960,-1720),(1960,-2350)],60),([(1960,-1720),(1960,-620)],60)): strip(roads,p,9,r=r)
yard=lambda x0,x1,z0,z1:aprons.append(corners([[x-OFF,z] for x,z in((x0,z0),(x1,z0),(x1,z1),(x0,z1))],20))
HELI,STORE,PARK,FUEL=(1510,1890,-2190,-1910),(2060,2440,-2250,-1930),(1480,1860,-1290,-1080),(2060,2250,-2480,-2440)
for y in(HELI,STORE,PARK,FUEL): yard(*y)
for p in([(1400,-2030),(1525,-2030)],[(1960,-2050),(2075,-2050)],[(1400,-1140),(1495,-1140)],[(1845,-1140),(1960,-1140)],[(2150,-2350),(2150,-2455)],
 [(1400,-2525),(1960,-2525),(1960,-2350)],[(1960,-1255),(2500,-1255)],[(1314,-2350),(1400,-2350)],[(1314,-1000),(1400,-1000)]): strip(roads,p,8)
OFF=0
turns(roads,[])
# ---- buildings of the squadrons
for jet,name,sh,done,(w,d,h),hg,of,st in later:
    for x,z,deg in done: add("shelter",x,z,w,d,h,deg+180,pave=False,m=0)
    add("hangar",*hg,m=0); add("block",*of)
    x,z,deg,L=sh[0]; ux,uz=way(deg)
    spawn=lambda x,z,hd:{"position":{"x":r1(x),"y":0,"z":r1(z)},"heading":hd,"airspeed":0,"throttle":0,"onGround":True}
    squads.append({"name":name,"jets":[jet],"hangar":{"x":hg[0],"z":hg[1]},
      "runway":spawn(st[0],st[1],round(math.radians(st[2]),6)),"shelter":spawn(x+ux*(L-20),z+uz*(L-20),round(math.radians((deg+180)%360),6))})
# ---- main apron
for z,w,d,h,f,x in((-1100,50,40,12,270,363),(-1190,60,45,14,270,365.5),(-1280,60,45,14,270,365.5),(-1370,60,45,14,270,365.5),(-1460,60,45,14,270,365.5),(-1690,90,52,18,270,375),(-1825,64,45,14,270,371)): add("hangar",x,z,w,d,h,f,m=0)
add("tower",475,-1560,10,10,36,270)
for a in((490,-1500,44,16,8,270),(480,-1655,36,20,7,270),(402,-1575,26,14,6,90),(480,-1330,50,18,10,270),(478,-1240,30,14,7,270),(560,-1420,40,22,9,270),(620,-1530,28,28,8,0),(560,-1660,56,20,11,270)): add("block",*a)
def wall(x,z,w,d,f,**k): return add("wall",x,z,w,d,4.3,f,**k)
for z in(-1147,-1235,-1325,-1415): wall(352,z,18,0.6,0,check=False)
for top,n in((-2290,9),(-1990,6)):
    for i in range(n): wall(746,top+15+i*30,29.4,0.6,90,check=False)
    for i in range(n+1): wall(759,top+i*30,24,0.6,0,check=False)
def run(pts,gap=None,half=8,d=0.8,h=4.3):
    for a,b in zip(pts,pts[1:]):
        L=math.hypot(b[0]-a[0],b[1]-a[1]); u=((b[0]-a[0])/L,(b[1]-a[1])/L); parts=[(0,L)]
        if gap and dist(gap,a,b)<2:
            t=(gap[0]-a[0])*u[0]+(gap[1]-a[1])*u[1]; parts=[(0,t-half),(t+half,L)]
        for s,e in parts:
            m=(s+e)/2; f=math.degrees(math.atan2(u[1],u[0]))
            x={"x":r1(a[0]+u[0]*m),"z":r1(a[1]+u[1]*m),"width":r1(e-s+d*.6),"depth":d,"height":h,"facing":round(f%360,2),"kind":"wall"}
            y=why({**x,"width":x["width"]-3},0.3)
            if y and "wall" not in y: print("CLASH wall",x,y)
            B.append(x)
        if len(parts)>1:
            n=(-u[1],u[0])
            for s in(-1,1): add("block",gap[0]+u[0]*s*(half+4.5)+n[0]*6,gap[1]+u[1]*s*(half+4.5)+n[1]*6,5,5,3.4,math.degrees(math.atan2(u[1],u[0])),m=0)
E=[(1500,-370),(1600,-385),(2010,-470),(2340,-780),(2520,-1160),(2645,-1480),(2695,-1960),(2560,-2330),(2300,-2760),(1990,-3080),(1670,-3230)]
D=[(1190,-262)]+E+[(1330,-3520),(1200,-3300)]
P=[(-210,310),(170,330),(520,190),(900,40),(1190,-250)]+E+[(1330,-3530),(1190,-3790),(900,-3830),(560,-3560),(240,-3420),(-160,-3440),(-250,-2700),(-190,-1900),(-290,-1100),(-240,-300),(-210,310)]
run(P,main,10)
run([(470,15),(600,-10),(632,-200),(600,-400)],d=.6,h=3.8); run([(480,-3135),(640,-3065),(725,-2900)],d=.6,h=3.8); run([(560,-3300),(580,-3120),(680,-3010)],d=.6,h=3.8); run([(480,-820),(640,-740),(840,-830)],d=.6,h=3.8)
# ---- watch towers just inside the boundary
for a,b in zip(P,P[1:]):
    L=math.hypot(b[0]-a[0],b[1]-a[1]); u=((b[0]-a[0])/L,(b[1]-a[1])/L); n=(u[1],-u[0]); k=2 if L>600 else 1
    for i in range(k):
        t=L*(i+.12+rnd.random()*.1)/k; add("watch",a[0]+u[0]*t+n[0]*6,a[1]+u[1]*t+n[1]*6,4.5,4.5,10,math.degrees(math.atan2(u[1],u[0])),m=0)
# ---- the supply side's buildings. `site` says which target each belongs to: missions will count them.
def put(site,kind,x,z,w,d,h,f,name=None,m=.5,pave=True):
    b=add(kind,x,z,w,d,h,f,m=m,pave=pave); b["site"]=site
    if name: b["name"]=name
OFF=EAST
# Helicopters: two rows on their pads, and hangars behind.
for i in range(5):
    for z,f in((-2130,180),(-1975,0)):
        pads.append({"x":1550+i*75-OFF,"z":z}); put("helicopters","helicopter",1550+i*75,z,14,17,4.8,f,pave=False)
for i in range(3): put("helicopters","hangar",1590+i*110,-2211,56,40,13,180,"HELICOPTERS" if i==1 else None,m=0,pave=False)
B[-1]["open"]=True
# Supplies: warehouses on two sides of a yard full of containers.
for i in range(4):
    put("supplies","shed",2115+i*88,-2267,70,30,10,180,"SUPPLIES" if i==1 else None,pave=False)
    put("supplies","shed",2115+i*88,-1913,70,30,10,0,pave=False)
for bx in(2096,2184,2272,2360):
    for bz in(-2205,-2135,-2005):
        for i in range(20):
            if rnd.random()<.25: continue
            put("supplies","container",bx+i//5*13.5,bz+i%5*4.6,12.2,2.5,rnd.choice([2.6,2.6,5.2]),0,pave=False)
for i in range(6): put("supplies","truck",2120+i*50,-2070,2.6,8,3.2,90,pave=False)
# Tanks and lorries: rows in a yard, and sheds to mend them in.
for row in range(5):
    for i in range(11): put("vehicles","armour",1510+i*13,-1262+row*(24 if row<2 else 27),3.7,8,2.6,0,pave=False)
    for i in range(12): put("vehicles","truck",1690+i*12,-1262+row*(24 if row<2 else 27),2.6,7.5,3,0,pave=False)
for i in range(4): put("vehicles","shed",1545+i*84,-1063,68,30,9,0,"VEHICLES" if i==1 else None,pave=False)
# Ammunition: bunkers under earth, far from everything, with a bank between each two.
for i in range(7):
    for z,f in((-2561,180),(-2489,0)):
        if i==6 and f==0: continue
        put("ammunition","bunker",1505+i*62,z,18,26,6.4,f)
        if i<6 and not(i==5 and f==0): put("ammunition","bank",1536+i*62,z,7,26,3.6,0)
# Fuel: tanks inside banks, pipes, and lorries to carry it.
for i in range(4):
    for z in(-2620,-2570): put("fuel","tank",2075+i*50,z,30,30,13,0)
for x,z,w,d in((2150,-2652,210,6),(2150,-2538,210,6),(2042,-2595,6,104),(2258,-2595,6,104)): put("fuel","bank",x,z,w,d,2.2,0)
put("fuel","pipe",2150,-2595,200,1.6,1.2,0); put("fuel","pipe",2150,-2510,1.6,48,1.2,0)
for i in range(4): put("fuel","truck",2090+i*22,-2462,2.6,9,3.2,0,pave=False)
put("fuel","block",2205,-2425,24,12,5,180,"FUEL")
# Command, and the power that runs it all.
put("command","block",2120,-1305,64,24,10,180,"COMMAND"); put("command","bunker",2200,-1304,30,34,7,180); put("command","radar",2060,-1318,7,7,13,0); put("command","mast",2235,-1318,1.2,1.2,24,180)
for x,z,w,d,h in((2290,-1300,44,18,7),(2360,-1306,38,20,10),(2120,-1350,50,16,7),(2440,-1300,40,18,7)): put("command","block",x,z,w,d,h,180)
put("power","block",2130,-1205,50,28,14,0,"POWER STATION")
for i in range(3): put("power","tank",2086-i*18,-1204,14,14,19,0)
for i in range(4): put("power","block",2175+i*13,-1210,6,8,5,0)
# Missiles against aircraft: three launchers round a radar, inside a bank.
for x,z in((-25,215),(-25,-3300),(1800,-480),(2690,-1950),(1900,-3035)):
    put("missiles","truck",x,z,2.6,8,3.4,40)
    for k in range(3):
        a=math.radians(k*120+80); put("missiles","bank",x+math.sin(a)*27,z-math.cos(a)*27,26,5,2,math.degrees(a))
        a=math.radians(k*120+20); put("missiles","launcher",x+math.sin(a)*17,z-math.cos(a)*17,3.2,9,4.6,math.degrees(a))
x,z=onmain(2690); add("block",x,z-32,30,13,5,181)["name"]="GUARD ROOM"
OFF=0
# The arch over the gate.
B.append({"x":main[0],"z":main[1],"width":21,"depth":1.2,"height":9.5,"facing":84,"kind":"arch","name":"AIR FORCE STATION"})
stands=[]
def stand(x,z,f): stands.append({"x":x,"z":z,"facing":f,"number":len(stands)+1})
for k in range(-13,8): stand(262,-1370+k*38,270)
for z in(-228,-264,-300): stand(300,z,270)
for z in(-2735,-2768,-2801,-2834): stand(350,z,270)
for z in(-3145,-3178,-3211,-3244): stand(846,z,90)
for z in(-1082,-1112,-1142): stand(800,z,90)
for top,n in((-2290,9),(-1990,6)):
    for i in range(n): stand(764,top+15+i*30,90)
# ---- open hangars, masts, tanks, radar, trucks
hs=[b for b in B if b["kind"]=="hangar" and "site" not in b]
for i,b in enumerate(hs):
    if i<4 or b["z"] in(-1280,-1460,-1690): b["open"]=True
def prop(kind,x,z,w,d,h,f=0):
    b={"x":x,"z":z,"width":w,"depth":d,"height":h,"facing":f,"kind":kind}
    y=why(b,.8)
    if y: print("CLASH",kind,x,z,y); return
    B.append(b)
for x,z,f in((351,-1137,270),(351,-1318,270),(351,-1520,270),(351,-1610,270),(350,-1760,270),(721,-2320,90),(721,-2035,90),(721,-1786,90),(362,-215,270),(365,-338,270),(412,-2700,270),(412,-2885,270),(812,-3292,90),(812,-3105,90),(730,-1035,90),(724,-1180,90)): prop("mast",x,z,1.2,1.2,19,f)
for x,z in((640,-1420),(664,-1424),(642,-1396),(667,-1400)): prop("tank",x,z,17,17,9)
prop("radar",585,-1580,7,7,13,40)
for x,z,f in((520,-1478,350),(512,-1477,352),(505,-1525,80),(452,-1640,10),(447,-1652,10),(655,-1445,95),(410,-1610,0),(410,-1622,0),(600,-1440,30),(404,-258,96),(466,-2800,10),(757,-3240,84),(640,-1035,100),(500,-1312,3),(492,-1312,3)): prop("truck",x,z,2.6,7.5,3,f)
F={"name":"Home base","runways":R,"taxiways":taxi,"aprons":aprons,"roads":roads,"pads":pads,"boundary":[list(p) for p in P[:-1]],"supply":[list(p) for p in D],"stands":stands,"squadrons":squads,"buildings":B,
 "starts":{"runway":{"position":{"x":0,"y":0,"z":-60},"heading":0,"airspeed":0,"throttle":0,"onGround":True},"air":{"position":{"x":0,"y":1500,"z":9000},"heading":0,"airspeed":257,"throttle":0.9}}}
def write(F,name):
    out=['{']
    for i,(k,v) in enumerate(F.items()):
        c=',' if i<len(F)-1 else ''
        if isinstance(v,list): out.append(f'  "{k}": [\n'+',\n'.join('    '+json.dumps(e) for e in v)+f'\n  ]{c}')
        elif isinstance(v,dict): out.append(f'  "{k}": {{\n'+',\n'.join(f'    "{a}": {json.dumps(e)}' for a,e in v.items())+f'\n  }}{c}')
        else: out.append(f'  "{k}": {json.dumps(v)}{c}')
    open(__import__('os').path.join(__import__('os').path.dirname(__file__),'../src/data/airfields/'+name),'w',encoding='utf8',newline='\n').write('\n'.join(out)+'\n}\n')
write(F,'home.json')
from collections import Counter; print(len(P));print(Counter(b["kind"] for b in B),len(taxi),len(roads))

# ==== The mountain base: a wide, level valley, and everything together on its east side, between the taxiway and the rock. Its own axes: 0,0 is the middle
# of the runway, north along it. From north to south: power, vehicles, helicopters, command and tower, fighters, cargo, fuel, ammunition.
# The land round it is `BASIN` and `LEDGES` in src/sim/terrain.ts, in the same axes.
TURN=5.97; GROUND=14
roads=[];taxi=[];aprons=[];B=[];pads=[];stands=[]
def put(site,kind,x,z,w,d,h,f,name=None,m=.5,pave=True):
    b=add(kind,x,z,w,d,h,f,m=m,pave=pave)
    if site: b["site"]=site
    if name: b["name"]=name
    return b
def yard(a,b,c,d,r=8): aprons.append(corners([[a,c],[b,c],[b,d],[a,d]],r))
HALF=1375; SIDE=180; LANE=320; FACE=460; ROAD=222
MIDDLES=[[(0,-HALF),(0,HALF)]]
R=[{"minX":-22.86,"maxX":22.86,"minZ":-HALF,"maxZ":HALF}]
strip(taxi,[(0,-HALF+23.5),(SIDE,-HALF+23.5),(SIDE,HALF-23.5),(0,HALF-23.5)],23,"A")
for z in(-620,620): strip(taxi,[(0,z),(SIDE,z)],23)
# Fighters: four shelters in the rock behind one apron, a lane past them, and two ways out.
CAVES=(-165,-55,55,165)
strip(taxi,[(LANE,-190),(LANE,190)],23)
for z in(-110,110): strip(taxi,[(SIDE,z),(LANE,z)],23)
for z in CAVES: strip(taxi,[(LANE,z),(FACE-1,z)],23)
# Cargo: room for two big transports, 53 m long and 52 m wide, noses to the runway.
CARGO=(355,455)
for z in CARGO: strip(taxi,[(SIDE,z),(330,z)],23)
turns(taxi,[(MIDDLES[0],True)])
yard(296,FACE-1,-205,205); yard(250,400,300,510,14)
# Room at both ends for a big one to turn round.
for s in(-1,1): yard(-75,10,*sorted((s*(HALF-2),s*(HALF-85))),r=20)
# One road along the whole block, out through the gate and down the valley.
strip(roads,[(ROAD,-790),(ROAD,1960)],8)
for z,x in((-435,252),(-608,252),(-285,FACE-1),(560,300),(312,264),(-745,350),(800,440)): strip(roads,[(ROAD,z),(x,z)],8)
turns(roads,[])
yard(250,338,-540,-330); yard(250,350,-650,-566)
for i,z in enumerate(CAVES): put(None,"cavern",FACE+23,z,36,46,14,270,f"SHELTER {i+1}",m=0,pave=False)["open"]=True
for i,z in enumerate((-110,0,110)): stands.append({"x":418,"z":z,"facing":270,"number":i+1})
for z in(-212,212): put(None,"mast",FACE-12,z,1.2,1.2,19,270)
# Command: inside the mountain, behind a door of steel, with its offices and the control tower outside.
put("command","cavern",FACE+15,-285,18,30,11,270,"COMMAND",m=0,pave=False)["open"]=True
put(None,"tower",262,-255,10,10,32,270); put("command","block",330,-250,50,18,9,0,"OPERATIONS"); put("command","block",400,-250,36,16,7,0); put("command","mast",432,-262,1.2,1.2,24,180)
put(None,"block",268,-306,30,14,7,180,"FIRE STATION"); put(None,"block",330,-308,44,16,8,180); put(None,"block",396,-308,40,16,8,180)
for i in range(3): put(None,"truck",276+i*6,-245,2.6,8,3.2,0)
# Helicopters: four pads in a row, their hangar behind.
for z in(-360,-410,-460,-510): pads.append({"x":288,"z":z}); put("helicopters","helicopter",288,z,14,17,4.8,270,pave=False)
put("helicopters","hangar",366,-435,56,40,13,270,"HELICOPTERS",m=0,pave=False)["open"]=True
for z in(-355,-515): put("helicopters","block",372,z,34,16,7,270)
put(None,"mast",343,-390,1.2,1.2,19,270); put(None,"mast",343,-480,1.2,1.2,19,270)
# Vehicles, with the snow ploughs that keep it all open, and the sheds to mend them in.
for i in range(3): put("vehicles","plough",262+i*9,-582,3.2,10,3.6,0,pave=False)
for i in range(6): put("vehicles","truck",292+i*8,-582,2.6,8,3.2,0,pave=False)
for i in range(9): put("vehicles","truck",264+i*8,-634,2.6,8,3.2,180,pave=False)
for z in(-586,-632): put("vehicles","shed",382,z,38,26,9,270)
for z in(-586,-632): put("vehicles","block",428,z,34,16,7,270)
# Power, and the radar.
put("power","block",380,-700,44,24,13,180,"POWER STATION")
for i in range(3): put("power","tank",300+i*17,-698,13,13,14,0)
put("command","radar",400,-770,7,7,13,0); put("command","block",372,-770,26,12,6,0,"RADAR"); put("command","mast",424,-770,1.2,1.2,24,180)
# Cargo: a shed behind the apron, and what the last one brought.
put("supplies","shed",434,360,64,34,12,270,"CARGO"); put("supplies","shed",434,440,64,34,12,270)
for z in(300,316,494,510): 
    for x in(414,428,442): put("supplies","container",x,z,2.6,12.2,5.2 if (x+z)%4 else 2.6,0)
for i in range(4): put("supplies","truck",262+i*8,310,2.6,8,3.2,0,pave=False)
for z in(296,516): put(None,"mast",406,z,1.2,1.2,19,270)
# Fuel: three tanks inside banks.
FX,FZ=370,598
for d in(-46,0,46): put("fuel","tank",FX+d,FZ,34,34,13,0)
for x,z,w,d in((FX,FZ-27,158,6),(FX,FZ+27,158,6),(FX-79,FZ,6,46),(FX+79,FZ,6,46)): put("fuel","bank",x,z,w,d,2.2,0)
put("fuel","pipe",FX+12,FZ-39,1.6,14,1.2,0); put("fuel","block",330,548,24,12,5,0,"FUEL")
for i in range(3): put("fuel","truck",264+i*7,548,2.6,8,3.2,0)
# Ammunition: bunkers under earth, last in the row, with a bank between each two and one towards the fuel.
put("ammunition","bank",360,682,190,8,4,0)
for i in range(4):
    for z,f in((750,180),(850,0)):
        put("ammunition","bunker",286+i*50,z,18,26,6.4,f)
        if i<3: put("ammunition","bank",311+i*50,z,7,26,3.6,0)
# Missiles against aircraft, on shelves up in the slopes: `LEDGES` in terrain.ts.
for x,z,h in((-1420,-1950,330),(1080,-1500,400),(-1420,1750,400),(1110,1560,500)):
    n=len(B)
    put("missiles","truck",x,z,2.6,8,3.4,40)
    for k in range(3):
        a=math.radians(k*120+80); put("missiles","bank",x+math.sin(a)*27,z-math.cos(a)*27,26,5,2,math.degrees(a))
        a=math.radians(k*120+20); put("missiles","launcher",x+math.sin(a)*17,z-math.cos(a)*17,3.2,9,4.6,math.degrees(a))
    for b in B[n:]: b["up"]=h-GROUND
# The wall: across the valley at both ends and along the west side. The rock closes the east side. One gate, to the south.
WEST=-300; END=1760; ROCK=596
run([(ROCK,-END),(WEST,-END),(WEST,END),(ROCK,END)],(ROAD,END),10)
B.append({"x":ROAD,"z":END,"width":21,"depth":1.2,"height":9.5,"facing":180,"kind":"arch","name":"MOUNTAIN AIR BASE"})
put(None,"block",ROAD+36,END-26,24,12,5,180,"GUARD ROOM")
for x,z,f in((WEST+7,-END+7,315),(WEST+7,-600,270),(WEST+7,600,270),(WEST+7,END-7,225),(ROCK-20,-END+7,0),(ROCK-20,END-7,180)): put(None,"watch",x,z,4.5,4.5,10,f)
P=[(WEST,-END),(ROCK,-END),(ROCK,-1300),(468,-880),(468,940),(ROCK,1280),(ROCK,END),(WEST,END)]
print("inside the boundary, square km",abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(P,P[1:]+P[:1])))/2e6)
start={"position":{"x":0,"y":0,"z":HALF-50},"heading":0,"airspeed":0,"throttle":0,"onGround":True}
# Every squadron has a shelter here too, and a jet stands in it, nose out.
squads=[{"name":n,"jets":[j],"runway":start,"shelter":{**start,"position":{"x":FACE+14,"y":0,"z":z},"heading":round(math.radians(270),6)}}
 for (j,n),z in zip((("su-30mki","Su-30 Squadron"),("rafale","Rafale Squadron"),("tejas","Tejas Squadron"),("fa-18e","F/A-18 Squadron")),CAVES)]
write({"name":"Mountain base","turn":TURN,"runways":R,"taxiways":taxi,"aprons":aprons,"roads":roads,"pads":pads,"boundary":[list(p) for p in P],"supply":[],"stands":stands,"squadrons":squads,"buildings":B,
 "snowy":True,"starts":{"runway":start,"air":start}},'mountain.json')
print(Counter(b["kind"] for b in B),len(taxi),len(roads))
