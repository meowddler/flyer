"""Lays out the canyons and writes src/sim/canyon-lines.ts. Change them here, not by hand.
Each follows a rough guide (km from the airbase, x east, z south), swings from side to side along it, and is smoothed until a jet can fly every bend."""
import math, random, pathlib

# name, kind, tightest bend (m), swing (m), floor heights at both ends (m), guide; a start as (run, share of the way) joins that run there
RUNS = [
    ('main', 'v', 460, 620, (1, -14), [(-1.7, -6.2), (-3.6, -9.4), (-7.6, -11.8), (-6.4, -16.4), (-1.5, -18.4), (4.2, -16.4), (8.6, -18.4), (11.0, -18.0)]),
    ('west', 'v', 420, 480, (None, -14), [('main', 0.32), (-11.6, -11.4), (-15.0, -9.4), (-20.5, -9.6)]),
    ('north', 'narrow', 400, 420, (None, -14), [('main', 0.53), (-7.2, -21.6), (-5.8, -25.6), (-10.5, -32.5)]),
    ('loop', 'narrow', 400, 420, (None, None), [('west', 0.36), (-13.6, -15.0), (-11.6, -19.6), ('north', 0.33)]),
    ('valley', 'u', 1000, 900, (-14, 30), [(12.0, -22.3), (15.6, -21.0), (20.5, -19.0), (25.0, -13.5), (27.0, -7.5), (24.5, 1.0), (21.6, 6.6)]),
    ('east', 'v', 440, 520, (-14, 13.3), [(13.4, -8.2), (16.6, -8.6), (20.6, -9.6), (26.003, -6.596)]),
    ('south', 'v', 430, 520, (-14, -14), [(2.6, 10.8), (3.6, 14.6), (6.4, 17.6), (11.4, 16.4), (15.4, 18.6), (19.8, 15.6), (24.0, 19.0), (31.5, 17.2)]),
]
SPACING = 1050
# The mountain base lies in the valley, which runs dead straight in line with its runway, so that jets come and go over level ground.
BASE, TURN = (25980, -6660), math.radians(5.97)
def through_base(ps):
    line = [(BASE[0] - v*math.sin(TURN), BASE[1] + v*math.cos(TURN)) for v in range(-7500, 7501, 1500)]
    ps = [p for p in ps if p[1] < -18000] + [(21700, -18000), (23500, -17400), (25200, -16600), (26500, -15500)] + line + [(24850, 2200), (24000, 3700), (22900, 5100), (21600, 6600)]
    return [(round(x), round(z)) for x, z in ps]

def spline(ps):
    ps = [ps[0]] * 2 + ps + [ps[-1]] * 2
    out = []
    for a, b, c, d in zip(ps, ps[1:], ps[2:], ps[3:]):
        for k in range(12):
            t = k / 12
            w = ((1-t)**3/6, (3*t**3-6*t*t+4)/6, (-3*t**3+3*t*t+3*t+1)/6, t**3/6)
            out.append(tuple(sum(wi*p[i] for wi, p in zip(w, (a, b, c, d))) for i in (0, 1)))
    out.append(ps[-1])
    return out

def even(ps, step):
    out, left = [ps[0]], step
    for a, b in zip(ps, ps[1:]):
        d = math.dist(a, b); at = 0
        while d - at >= left:
            at += left; out.append((a[0]+(b[0]-a[0])*at/d, a[1]+(b[1]-a[1])*at/d)); left = step
        left -= d - at
    return out

def bends(line):
    """Radius of the bend at each spot, m, measured over 150 m each way."""
    line = even(line, 50); out = []
    for i in range(3, len(line) - 3):
        a, b, c = line[i-3], line[i], line[i+3]
        area = abs((b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]))
        out.append((math.dist(a, b)*math.dist(b, c)*math.dist(a, c)/(2*area) if area > 1e-6 else 1e9, b))
    return out

def lay(guide, swing, tightest, rng):
    rough = even([(x*1000, z*1000) for x, z in guide], 200)
    length = 200 * (len(rough) - 1); n = max(3, round(length / SPACING))
    ps, side = [rough[0]], rng.choice((-1, 1))
    for k in range(1, n):
        i = round(k / n * (len(rough) - 1)); a, b = rough[max(0, i-3)], rough[min(len(rough)-1, i+3)]
        d = math.dist(a, b); off = side * swing * rng.uniform(0.55, 1.15); side = -side
        ps.append((rough[i][0] - (b[1]-a[1])/d*off, rough[i][1] + (b[0]-a[0])/d*off))
    ps.append(tuple(v*1000 for v in guide[-1]))
    for _ in range(4000):
        tight = min(bends(spline(ps)))
        if tight[0] >= tightest: break
        k = min(range(1, len(ps)-1), key=lambda k: math.dist(ps[k], tight[1]))
        m = [(ps[k-1][i] + ps[k+1][i]) / 2 for i in (0, 1)]
        ps[k] = tuple(ps[k][i] + (m[i]-ps[k][i])*0.06 for i in (0, 1))
    return [(round(x), round(z)) for x, z in ps]

if __name__ == '__main__':
    rng = random.Random(7); lines, floors, rows = {}, {}, []
    def join(p):
        if not isinstance(p[0], str): return p, None
        line = even(lines[p[0]], 20); x, z = line[round(p[1]*(len(line)-1))]; a, b = floors[p[0]]
        return (x/1000, z/1000), a + (b-a)*p[1]
    for name, kind, tightest, swing, (lo, hi), guide in RUNS:
        first, fa = join(guide[0]); last, fb = join(guide[-1])
        ps = lay([first, *guide[1:-1], last], swing, tightest, rng)
        if name == 'valley': ps = through_base(ps)
        lines[name] = spline(ps); floors[name] = (lo if fa is None else fa, hi if fb is None else fb)
        length = sum(math.dist(a, b) for a, b in zip(lines[name], lines[name][1:]))
        print(f'{name:7} {length/1000:5.1f} km, tightest bend {min(bends(lines[name]))[0]:.0f} m')
        a, b = (round(f, 1) for f in floors[name])
        rows.append(f"  {{ name: '{name}', kind: '{kind}', floor: [{a}, {b}], points: [{', '.join(f'[{x}, {z}]' for x, z in ps)}] }},")
    path = pathlib.Path(__file__).parent.parent / 'src/sim/canyon-lines.ts'
    path.write_text("/** Written by tools/canyons.py: change them there. Control points of smooth curves, m, and the height of the floor at both ends. */\n"
        "export interface CanyonLine {\n  name: string;\n  kind: 'v' | 'narrow' | 'u';\n  floor: readonly [start: number, end: number];\n  points: readonly (readonly [x: number, z: number])[];\n}\n\n"
        "export const CANYON_LINES: readonly CanyonLine[] = [\n" + '\n'.join(rows) + '\n];\n', encoding='utf8', newline='\n')
