# Flyer

A browser-based 3D jet dogfighting game built with Three.js, TypeScript and Vite.
It is built in layers. Layers 1 (flight) and 2 (airbase) are ready to fly: four jets, a runway, take-off and landing.

## Run it

Needs Node 22.12 or newer and a browser with WebGL 2.

```
npm install
npm run dev
```

Open the address it prints, normally http://localhost:5173, and press **Fly**. Pick a jet with the mouse, or with the
arrow keys and Enter. To change it later, press Escape and then **Change jet**: the new jet starts a new flight.

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run typecheck` | Type check, including the simulation without browser types |
| `npm run build` | Production build in `dist/` |

## Modes

Chosen on the main screen, or in the pause menu during a flight:

- **Free flight**: no enemy and no weapons, just flying.
- **Practice**: one enemy, on the level you choose.

## The enemy

**Harmless** only flies and turns, **Easy**, **Medium** and **Hard** fight back. It has the same controls and limits as you.
Every few seconds the three that fight pick the gun or a missile at random. They have six missiles too, under the same rules as yours, and one takes 60 of your 100 health.
You hear it coming: two beeps when an enemy starts to lock on, a slow alarm while it does, a fast one once it has or when its missile is on the way, and two low beeps when
you are safe. In the cockpit a lamp blinks amber, then red, and the missile is an amber ring on the radar. From outside, `ENEMY LOCK` and `MISSILE` flash in red. Break the lock by
turning hard across its nose; against a missile from far off, turn as hard as you can in the last two or three seconds.
It leaves you alone on the ground and for the first seconds in the air. Shooting it down repairs your jet and refills the gun and the missiles.
Each enemy comes in another jet, 3 to 7 km from you, anywhere within 10 km of the runway and pointing anywhere. A start in the air puts you somewhere in that circle too.

## Controls

| Input | Action |
| --- | --- |
| S / W, or Down / Up | Nose up / nose down |
| A / D, or Left / Right | Roll left / right |
| Q / E | Rudder left / right. Steers the nose wheel on the ground |
| R / F, or mouse wheel | Throttle up / down. Afterburner above 90% |
| G | Landing gear up / down. Flaps follow. Locked on the ground. It will not go down above 250 knots (Su-30: 270), and comes up by itself if you go faster with it down |
| Space (hold) | Fire the gun. Within 1,400 m, fly the cross onto the circle. Every jet has the same gun: 1,500 rounds, 75 a second. About half a second of hits brings the enemy down |
| Right mouse button, or C | Launch one homing missile, six on each flight. They hang three under each wing and leave from the left and right in turn. A small square roams about your nose while the enemy is in front of you. To lock on, get within 5 km from behind (3 km from the side, 1 km head-on) and keep it near your nose, which reaches wider than the display: the square slides onto it and beeps faster and faster, then MISSILE LOCK shows with one long beep. The closer you are, the easier: behind it within 1 km it takes one second and the enemy may be 45 degrees off your nose, at 5 km it takes four seconds and 20 degrees. Once locked it holds to 60 degrees. In a turning fight, slow to 330 to 390 knots: that is where every jet turns best. It smokes for seven seconds, then coasts and slows down: from close up it nearly always hits, but from beyond 3 km a hard turn in the last two seconds can shake it off. Easy enemies only turn at the last moment; Medium and Hard ones also run and dive, the better ones sooner and harder |
| B (hold) | Speed brake, and wheel brakes when the wheels are on the ground |
| Hold left mouse button | Mouse joystick. Starts from centre, and centres again on release. A steering key also centres it |
| Y | Recentre the mouse stick |
| M | Mouse steering on / off |
| Hold middle mouse button, or Z | Look around with the mouse; the wheel zooms. Let go and the view swings back. Keys still fly the jet |
| X (hold) | Look behind |
| T | Track the enemy, then the runway, then nothing: keeps it in view, with an arrow when it is out of sight |
| V | Chase / cockpit / fly-by view. Every jet has its own cockpit, with working screens and dials, and a stick that follows your controls |
| Backspace | Start again |
| H | Show / hide the controls list |
| N | Sound on / off. The volume is in Settings |
| P or Esc | Pause and settings (start place, time of day, mouse sensitivity, invert Y, keys) |
| F3 | Frame rate |

These are the defaults. To change a key, open the menu and press **Controls**. Your keys are saved in the browser.

## Reading the HUD

**From outside** you see speed in knots on the left, altitude in feet on the right, and between them the small aircraft that shows where
the jet is really going. Words such as `GEAR DOWN` or `AIR BRAKE` appear below only when they matter.
`STALL` flashes in the middle.

**From the cockpit** the full display is on the glass in front of you: heading on top, the angles above and below the horizon in steps of
5 degrees, speed with angle of attack (`α`), Mach and G on the left, and altitude with feet per minute on the right. `HIGH AOA` and `STALL`
appear in a box under the nose mark. With the wheels down, a yellow line marks the 3 degree glide path.

The speed is indicated airspeed, as in a real cockpit. It reads lower than true speed when you are high, and the jet
stalls near 125 on it at any height in level flight. A flight computer limits hard pulls to 9 G and stops them short
of the stall, so expect a `STALL` warning only when you get slow.

## Take-off and landing

**Take-off:** hold R for full throttle, and steer with Q and E. From about 150 knots the flight computer raises the
nose, and the jet lifts off by itself near 180. Pull gently (S) at about 130 to leave sooner, or hold W to stay down.
Press G for gear up. The helper works only above 70% throttle.

**Landing:** slow below 200 knots, press G, and line up with the runway from several miles out. Aim for about 150
knots with 11 to 13 degrees AOA. Use the throttle to control how fast you sink and the stick to hold the nose. Put the
dashed 3 degree line and the circle on the start of the runway. Beside it, four lights show your height: two red and
two white is right, more red is too low, more white is too high. Just before touchdown, close the throttle and raise
the nose slightly. On the ground, hold B.

You crash if you touch down faster than about 1,200 feet per minute, with the wheels up, or on the tail or a wingtip.
Grass is safe but slow. With the throttle closed and the jet nearly stopped, the brakes hold it.

## Adding an aircraft

Copy `src/data/aircraft/kestrel.json`, change the numbers, and add it to the list in
`src/data/aircraft/index.ts`. `src/sim/aircraft.ts` describes every field, and a bad
file fails on load with a list of what is wrong. Its model goes in the list in `src/render/models.ts`, its card in
`src/data/aircraft/cards.ts` and its picture in `public/jets`.

The jets are licensed models, credited in [CREDITS.md](CREDITS.md). If one cannot load, you can try again or fly a
placeholder built from simple shapes.
