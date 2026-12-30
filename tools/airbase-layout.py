import json,math,random
rnd=random.Random(7)
roads=[];taxi=[];aprons=[];B=[];greens=[];squads=[];parks=[]
r1=lambda v:round(v,1)
def way(deg): a=math.radians(deg); return math.sin(a),-math.cos(a)
def strip(to,pts,w,name=None):
    s={"points":[[r1(x),r1(z)] for x,z in pts],"width":w}
    to.append({"name":name,**s} if name else s)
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
            for poly in greens+[k["shape"] for k in parks]:
                if inpoly(p,poly): return "green"
    return None
def add(kind,x,z,w,d,h,f,check=True,m=1.5,pave=True):
    b={"x":r1(x),"z":r1(z),"width":w,"depth":d,"height":h,"facing":r1(f%360),"kind":kind}
    if check:
        w_=why(b,m,pave)
        if w_: print("CLASH",kind,x,z,w_)
    B.append(b); return b
# ---- runways and taxiways
R=[{"minX":-22.86,"maxX":22.86,"minZ":-3048,"maxZ":0},{"minX":1043.14,"maxX":1088.86,"minZ":-3420,"maxZ":-980}]
A=[(205,-12),(205,-430),(161.5,-700),(161.5,-2300),(225,-2620),(225,-3036)]
Bt=[(904.5,-980),(904.5,-1500),(870,-1760),(870,-2450),(915,-2700),(915,-3420)]
strip(taxi,A,23,"A"); strip(taxi,Bt,23,"B")
for p in([(0,-23.5),(205,-23.5)],[(0,-1523.5),(161.5,-1523.5)],[(0,-3024.5),(225,-3024.5)],[(0,-1900),(161.5,-2140)],[(0,-1148),(161.5,-898)],
 [(1066,-991.5),(904.5,-991.5)],[(1066,-3408.5),(915,-3408.5)],[(1066,-2230),(870,-2230)],[(1066,-2560),(915,-2790)],[(1066,-1690),(904.5,-1440)]): strip(taxi,p,23)
strip(taxi,[(161.5,-900),(380,-880),(470,-1010),(535,-1035)],23,"S")
strip(taxi,[(161.5,-1980),(400,-1990),(600,-1790),(887.3,-1630)],23,"M")
strip(taxi,[(161.5,-2240),(330,-2330),(560,-2310),(870,-2380)],23,"N")
aprons+=[[[173,-1040],[342.5,-1075],[342.5,-1900],[173,-1925]],[[726,-2300],[859,-2315],[859,-1790],[738,-1800]],[[216.5,-146],[272,-126],[262,-12],[216.5,-12]]]
# ---- squadrons
def squadron(jet,name,loop,spurs,apron,hangar,office,start,big=False):
    strip(taxi,loop,20 if not big else 23,name.split()[0])
    aprons.append(apron); w,d,h=(28,40,9.5) if big else (25,36,9)
    sh=[]
    for seg,t,deg,L in spurs:
        (x1,z1),(x2,z2)=loop[seg],loop[seg+1]; x,z=x1+(x2-x1)*t,z1+(z2-z1)*t; ux,uz=way(deg)
        strip(taxi,[(x,z),(x+ux*L,z+uz*L)],18); sh.append((x,z,deg,L))
    done=[]
    for x,z,deg,L in sh:
        ux,uz=way(deg); done.append((x+ux*(L+d/2),z+uz*(L+d/2),deg))
    later.append((jet,name,sh,done,(w,d,h),hangar,office,start))
later=[]
squadron("su-30mki","Su-30 Squadron",[(205,-150),(330,-105),(455,-160),(505,-285),(430,-400),(205,-380)],
 [(1,.42,160,58),(0,.55,192,52),(2,.3,98,60),(3,.3,66,55),(4,.22,8,62),(4,.62,342,55)],
 [[216.5,-330],[351,-345],[351,-198],[216.5,-182]],(374,-270,70,44,16,270),(436,-262,30,13,7,276),(0,-60,0),True)
squadron("rafale","Rafale Squadron",[(225,-2945),(370,-3010),(520,-2960),(610,-2830),(590,-2690),(470,-2580),(440,-2320.4)],
 [(0,.6,352,60),(1,.5,18,66),(2,.5,60,56),(3,.5,102,58),(4,.35,140,62)],
 [[236.5,-2870],[404,-2890],[400,-2705],[236.5,-2665]],(426,-2795,76,44,15,268),(510,-2790,34,14,10,262),(0,-2988,180))
squadron("tejas","Tejas Squadron",[(915,-3330),(800,-3390),(700,-3330),(690,-3200),(770,-3090),(915,-3060)],
 [(0,.5,345,50),(1,.6,322,54),(2,.5,275,50),(3,.5,226,56),(4,.6,172,48)],
 [[903.5,-3290],[826,-3300],[822,-3112],[903.5,-3100]],(804,-3205,58,34,12,90),(748,-3222,24,12,6,84),(1066,-3360,180))
squadron("fa-18e","F/A-18 Squadron",[(904.5,-1040),(790,-985),(650,-900),(540,-960),(530,-1110),(640,-1190),(904.5,-1230)],
 [(0,.5,170,46),(1,.3,163,48),(1,.8,197,46),(2,.5,216,52),(4,.4,326,50),(5,.35,350,58),(5,.7,8,50)],
 [[893,-1060],[752,-1040],[742,-1172],[893,-1192]],(720,-1105,72,42,15,86),(628,-1052,32,13,7,100),(1066,-1040,0))
# ---- roads
gx,gz=1270,-1560
main=(2770,-1720)
strip(roads,[(gx,gz),(1218,-1540),(1214,-900),(1180,-680),(1040,-610),(700,-580),(455,-800),(430,-1200),(432,-1600),(480,-1860),(650,-2180),(690,-2520),(780,-2750),(790,-2960)],8)
# ---- the residential side: one main road from the technical area to the main gate, with quarters on both sides of it
def at(pts,t):
    """The spot a part t of the way along a line."""
    Ls=[math.hypot(q[0]-p[0],q[1]-p[1]) for p,q in zip(pts,pts[1:])]; d=t*sum(Ls)
    for (p,q),L in zip(zip(pts,pts[1:]),Ls):
        if d<=L+1e-6: return p[0]+(q[0]-p[0])*d/L,p[1]+(q[1]-p[1])*d/L
        d-=L
    return pts[-1]
def onmain(x):
    for p,q in zip(MAIN,MAIN[1:]):
        if p[0]<=x<=q[0]: return x,p[1]+(q[1]-p[1])*(x-p[0])/(q[0]-p[0])
MAIN=[(gx,gz),(1500,-1592),(1850,-1690),(2200,-1665),(2520,-1720),main]
strip(roads,MAIN+[(3300,-1745),(4300,-1690)],15)
# Side roads lead away from the main one, south and north.
S1=[onmain(1380),(1372,-1350),(1350,-1050),(1372,-690)]
S2=[onmain(1820),(1800,-1400),(1765,-1100),(1690,-800),(1650,-560)]
S3=[onmain(2480),(2560,-1420),(2490,-1100),(2310,-800),(2080,-575)]
N1=[onmain(1400),(1385,-1850),(1400,-2250),(1430,-2640)]
N2=[onmain(1900),(1925,-2000),(1890,-2350),(1850,-2700),(1800,-2990)]
N3=[onmain(2500),(2630,-1960),(2540,-2280),(2340,-2630),(2110,-2930)]
for p in (S1,S2,S3,N1,N2,N3): strip(roads,p,9)
streets=[]
def part(left,right,t0,t1):
    size=lambda l:sum(math.dist(p,q) for p,q in zip(l,l[1:]))
    return (size(left)+size(right))/2*(t1-t0)
def lane(left,right,t,k,what):
    p,q=at(left,t),at(right,t); L=math.dist(p,q)
    m=((p[0]+q[0])/2-(q[1]-p[1])/L*k,(p[1]+q[1])/2+(q[0]-p[0])/L*k)
    strip(roads,[p,m,q],7); streets.append(([p,m,q],what)); return [p,m,q]
def quarter(left,right,t0,t1,apart,bulge,what):
    """Lanes between two roads, one row of gardens apart, so that homes stand back to back."""
    n=max(2,round(part(left,right,t0,t1)/apart)+1)
    for i in range(n): lane(left,right,t0+(t1-t0)*i/(n-1),bulge,what)
# Right of the main road, coming in by the main gate: the officers' lines.
quarter(N1,N2,.35,.97,72,-14,"officers"); quarter(N2,N3,.32,.98,72,20,"officers")
# Left of it: duplexes.
quarter(S1,S2,.42,.99,58,12,"duplex")
top,bottom=lane(S2,S3,.34,-18,"duplex"),lane(S2,S3,.98,10,"duplex"); quarter(top,bottom,.08,.92,60,14,"duplex")
def park(x,z,rx,rz,pond=.3):
    ring=lambda k,seed:[[r1(x+rx*k*(1+.07*math.sin(i*2.1+seed))*math.cos(i*math.pi/7)),r1(z+rz*k*(1+.07*math.sin(i*2.1+seed))*math.sin(i*math.pi/7))] for i in range(14)]
    def convex(p):
        p=sorted(map(tuple,p)); half=lambda l:[l[i] for i in range(0)]
        def side(l):
            o=[]
            for c in l:
                while len(o)>1 and (o[-1][0]-o[-2][0])*(c[1]-o[-2][1])-(o[-1][1]-o[-2][1])*(c[0]-o[-2][0])<=0: o.pop()
                o.append(c)
            return o[:-1]
        return [list(c) for c in side(p)+side(p[::-1])]
    parks.append({"shape":convex(ring(1,x)),"pond":convex(ring(pond,z))})
park(2370,-1890,150,122); park(1592,-1328,160,74,.26); park(2080,-1478,168,102)
def frame(x,z,f):
    c,k=math.cos(math.radians(f)),math.sin(math.radians(f))
    return lambda r,a:(x+r*c+a*k,z+r*k-a*c)
def field(o,r,a,w,d):
    greens.append([[r1(v) for v in o(r+i*w/2,a+j*d/2)] for i,j in((-1,-1),(1,-1),(1,1),(-1,1))])
MESS,SCHOOL,CENTRE,CLUB=(1655,-1822,196),(2070,-1778,184),(1600,-1528,344),(2385,-1600,350)
mess,school,centre,club=(frame(*o) for o in(MESS,SCHOOL,CENTRE,CLUB))
for r in(-94,94): field(mess,r,-52,24,44)
field(school,0,-112,130,78); field(club,0,-78,130,84)
strip(roads,[onmain(1575),mess(-0+72,30),mess(0,24),mess(-72,30),onmain(1765)],7)
# ---- buildings of the squadrons
for jet,name,sh,done,(w,d,h),hg,of,st in later:
    for x,z,deg in done: add("shelter",x,z,w,d,h,deg+180,pave=False,m=0)
    add("hangar",*hg,m=0); add("block",*of)
    x,z,deg,L=sh[0]; ux,uz=way(deg)
    spawn=lambda x,z,hd:{"position":{"x":r1(x),"y":0,"z":r1(z)},"heading":hd,"airspeed":0,"throttle":0,"onGround":True}
    squads.append({"name":name,"jets":[jet],"hangar":{"x":hg[0],"z":hg[1]},
      "runway":spawn(st[0],st[1],round(math.radians(st[2]),6)),"shelter":spawn(x+ux*(L-20),z+uz*(L-20),round(math.radians((deg+180)%360),6))})
# ---- main apron
for z,w,d,h,f,x in((-1100,50,40,12,270,363),(-1190,60,45,14,270,365.5),(-1280,60,45,14,270,365.5),(-1370,60,45,14,270,365.5),(-1460,60,45,14,270,365.5),(-1690,90,52,18,263,375),(-1825,64,45,14,277,371)): add("hangar",x,z,w,d,h,f,m=0)
add("tower",475,-1560,10,10,36,270)
for a in((490,-1500,44,16,8,268),(480,-1655,36,20,7,255),(402,-1575,26,14,6,90),(480,-1330,50,18,10,273),(478,-1240,30,14,7,280),(560,-1420,40,22,9,300),(620,-1530,28,28,8,20),(560,-1660,56,20,11,310)): add("block",*a)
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
D=[(1290,-540),(1480,-430),(1700,-400),(2110,-470),(2440,-780),(2620,-1160),(2745,-1480),(2795,-1960),(2660,-2330),(2400,-2760),(2090,-3080),(1770,-3170),(1440,-2980),(1290,-2800),(1310,-2520),(1285,-1800),(1250,-1240)]
P=[(-210,310),(170,330),(520,190),(900,40),(1030,-400)]+D[:14]+[(1270,-3300),(1190,-3790),(900,-3830),(560,-3560),(240,-3420),(-160,-3440),(-250,-2700),(-190,-1900),(-290,-1100),(-240,-300),(-210,310)]
run(P,main,10); run([D[0]]+D[:12:-1],(gx,gz),10)
run([(470,15),(600,-10),(632,-200),(600,-400)],d=.6,h=3.8); run([(480,-3135),(640,-3065),(725,-2900)],d=.6,h=3.8); run([(560,-3300),(580,-3120),(680,-3010)],d=.6,h=3.8); run([(480,-820),(640,-740),(840,-830)],d=.6,h=3.8)
# ---- watch towers just inside the boundary
def tower(p,q):
    pass
for a,b in zip(P,P[1:]):
    L=math.hypot(b[0]-a[0],b[1]-a[1]); u=((b[0]-a[0])/L,(b[1]-a[1])/L); n=(u[1],-u[0]); k=2 if L>600 else 1
    for i in range(k):
        t=L*(i+.12+rnd.random()*.1)/k; add("watch",a[0]+u[0]*t+n[0]*6,a[1]+u[1]*t+n[1]*6,4.5,4.5,10,math.degrees(math.atan2(u[1],u[0])),m=0)
# ---- where people live and work
def along(pts,w,off,step,make):
    for a,b in zip(pts,pts[1:]):
        L=math.hypot(b[0]-a[0],b[1]-a[1]); u=((b[0]-a[0])/L,(b[1]-a[1])/L)
        for side in(-1,1):
            t=step*(.4+rnd.random()*.4)
            while t<L-8:
                kind,W,Dp,H=make(); n=(-u[1]*side,u[0]*side); o=w/2+off+Dp/2+rnd.random()*5
                f=math.degrees(math.atan2(-n[0],n[1]))+rnd.uniform(-5,5)
                b_={"x":r1(a[0]+u[0]*t+n[0]*o),"z":r1(a[1]+u[1]*t+n[1]*o),"width":W,"depth":Dp,"height":H,"facing":r1(f%360),"kind":kind}
                if all(math.hypot(b_["x"]-x,b_["z"]-z)>r for x,z,r in commons) and all(inpoly(p,D) for p in foot(b_,7)) and not why(b_,3): B.append(b_)
                t+=max(step,W+7)*rnd.uniform(.9,1.35)
def site(o,f,*parts):
    for name,r,a,w,d,h,turn in parts:
        x,z=o(r,a); b=add("block",x,z,w,d,h,f+turn)
        if name: b["name"]=name
site(mess,MESS[2],("OFFICERS MESS",0,0,96,24,8.4,0),(None,-56,-48,58,16,7.6,270),(None,56,-48,58,16,7.6,90),(None,0,-98,70,20,6.4,180))
greens_pool=mess(0,-50)
parks.append({"shape":[[r1(v) for v in mess(r,-50+a)] for r,a in((-34,-24),(34,-24),(34,24),(-34,24))],"pond":[[r1(v) for v in mess(r,-50+a)] for r,a in((-13,-6),(13,-6),(13,6),(-13,6))]})
site(school,SCHOOL[2],("AIR FORCE SCHOOL",0,0,86,15,7.8,0),(None,-36,-41,56,13,7.8,270),(None,36,-41,56,13,7.8,90),(None,72,-14,24,30,6.4,0))
site(centre,CENTRE[2],("COMMUNITY CENTRE",0,0,74,24,8,0),("MARKET",-72,-22,56,15,5,300),("MEDICAL CENTRE",72,-22,56,17,7.8,60),(None,0,-52,40,18,6.4,180))
site(club,CLUB[2],("SPORTS CLUB",0,0,48,18,6.4,0))
x,z=onmain(2690); b=add("block",x,z-32,30,13,5,181); b["name"]="GUARD ROOM"
# Arches over the two gates.
B.append({"x":gx,"z":gz,"width":21,"depth":1.2,"height":9.5,"facing":93.6,"kind":"arch","name":"TECHNICAL AREA"})
B.append({"x":main[0],"z":main[1],"width":21,"depth":1.2,"height":9.5,"facing":84,"kind":"arch","name":"AIR FORCE STATION"})
KINDS={"officers":lambda:("bungalow",rnd.choice([19,20,21]),14,rnd.choice([5.6,5.6,8.7])),"duplex":lambda:("duplex",18,10.5,8.2)}
def line(pts,w,off,gap,what):
    """Homes in a straight line on both sides, next to each other."""
    for a,b in zip(pts,pts[1:]):
        L=math.dist(a,b); u=((b[0]-a[0])/L,(b[1]-a[1])/L)
        for side in(-1,1):
            t=0
            while True:
                kind,W,Dp,H=KINDS[what](); t+=W/2+gap/2
                if t>L: break
                n=(-u[1]*side,u[0]*side); o=w/2+off+Dp/2
                b_={"x":r1(a[0]+u[0]*t+n[0]*o),"z":r1(a[1]+u[1]*t+n[1]*o),"width":W,"depth":Dp,"height":H,"facing":r1(math.degrees(math.atan2(-n[0],n[1]))%360),"kind":kind}
                if all(inpoly(p,D) for p in foot(b_,7)) and not why(b_,2.5): B.append(b_)
                else: t+=3-W/2-gap/2; continue
                t+=W/2+gap/2
for p,what in streets: line(p,7,5.5,15 if what=="officers" else 9,what)
for p in (N1,N2,N3): line(p,9,8,15,"officers")
for p in (S1,S2,S3): line(p,9,8,9,"duplex")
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
hs=[b for b in B if b["kind"]=="hangar"]
for i,b in enumerate(hs):
    if i<4 or b["z"] in(-1280,-1460,-1690): b["open"]=True
def prop(kind,x,z,w,d,h,f=0):
    b={"x":x,"z":z,"width":w,"depth":d,"height":h,"facing":f,"kind":kind}
    y=why(b,.8)
    if y: print("CLASH",kind,x,z,y); return
    B.append(b)
for x,z,f in((351,-1147,270),(351,-1325,270),(351,-1520,270),(351,-1610,270),(350,-1760,270),(733,-2320,90),(733,-2008,90),(731,-1786,90),(362,-215,270),(365,-338,270),(412,-2700,270),(412,-2885,270),(812,-3308,90),(812,-3105,90),(730,-1035,90),(724,-1180,90)): prop("mast",x,z,1.2,1.2,19,f)
for x,z in((640,-1420),(664,-1424),(642,-1396),(667,-1400)): prop("tank",x,z,17,17,9)
prop("radar",585,-1580,7,7,13,40)
for x,z,f in((520,-1478,350),(512,-1477,352),(505,-1525,80),(452,-1640,10),(447,-1652,10),(655,-1445,95),(410,-1610,0),(410,-1618,0),(600,-1440,30),(404,-258,96),(466,-2800,10),(757,-3240,84),(640,-1035,100),(500,-1312,3),(492,-1312,3)): prop("truck",x,z,2.6,7.5,3,f)
F={"name":"Home base","runways":R,"taxiways":taxi,"aprons":aprons,"roads":roads,"greens":greens,"parks":parks,"boundary":[list(p) for p in P[:-1]],"homes":[list(p) for p in D],"stands":stands,"squadrons":squads,"buildings":B,
 "starts":{"runway":{"position":{"x":0,"y":0,"z":-60},"heading":0,"airspeed":0,"throttle":0,"onGround":True},"air":{"position":{"x":0,"y":1500,"z":9000},"heading":0,"airspeed":257,"throttle":0.9}}}
out=['{']
for i,(k,v) in enumerate(F.items()):
    c=',' if i<len(F)-1 else ''
    if isinstance(v,list): out.append(f'  "{k}": [\n'+',\n'.join('    '+json.dumps(e) for e in v)+f'\n  ]{c}')
    elif isinstance(v,dict): out.append(f'  "{k}": {{\n'+',\n'.join(f'    "{a}": {json.dumps(e)}' for a,e in v.items())+f'\n  }}{c}')
    else: out.append(f'  "{k}": {json.dumps(v)}{c}')
open(__import__('os').path.join(__import__('os').path.dirname(__file__),'../src/data/airfields/home.json'),'w',encoding='utf8',newline='\n').write('\n'.join(out)+'\n}\n')
from collections import Counter; print(len(P));print(Counter(b["kind"] for b in B),len(taxi),len(roads))
