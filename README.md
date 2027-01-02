# Flyer

A browser-based 3D jet dogfighting game built with Three.js, TypeScript and Vite.
It is built in layers. Flight, the airbases, combat against one enemy and G effects are ready: four jets, an airbase with two runways and four squadrons, take-off and landing, guns, missiles and flares. A second base lies in the snowy mountains across the strait, and every jet has its crew.

## Run it

Needs Node 22.12 or newer and a browser with WebGL 2.

```
npm install
npm run dev
```

Open the address it prints, normally http://localhost:5173, and press **Fly**, the red tag. The menu works with the mouse, or with the arrow keys, Enter and Escape.

| Menu | What it is for |
| --- | --- |
| **Practice** | The red **Fly** tag goes straight into the fight that is set up. Click the rest of the tile for the enemy, airbase and time of day |
| **Free flight** | The same, with no enemy: also choose whether to start on the runway, in a shelter, in the air or from the map |
| **Map** | The whole land. In Free flight, click where you want to fly from |
| **1v1**, **2v2**, **Co-op** | Multiplayer: coming soon |
| **Hangar** | Look round the jets and pick one. In a flight, this starts a new one |
| **Logbook** | Your rank, kills, landings, records and time in each jet, kept in the browser |
| **Settings** | Mouse, sound and G effects, and every key under **Controls** |

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run typecheck` | Type check, including the simulation without browser types |
| `npm run build` | Production build in `dist/` |

## Modes

Chosen on the main screen, or under **Flight plan** during a paused flight:

- **Free flight**: no enemy and no weapons, just flying.
- **Practice**: one enemy, on the level you choose.

Both work from either airbase: the main one by the strait, or the mountain base in the snow. From its runway or a shelter in the rock you fly out through the valley; in the air, the menu shows your jet diving between the peaks, and Fly takes over right there. A new airbase takes effect when you restart.

## The enemy

**Harmless** only flies and turns, **Easy**, **Medium** and **Hard** fight back. It has the same controls and limits as you.
Every few seconds the three that fight pick the gun or a missile at random. They have six missiles too, under the same rules as yours, and one takes 60 of your 100 health.
You hear it coming: a slow alarm while an enemy is locking on (one that is only behind you makes no sound, as in a real jet), a fast one once it has locked on and until its missile is gone, and then two low beeps. In the cockpit a lamp blinks amber, then red, MISSILE blinks in red on the glass and on a big screen, and the missile is an amber ring on the radar. From outside, `ENEMY LOCK ON` and `INCOMING MISSILE` flash in red. With a missile in the air a red arrow round the middle of the view points to the side it comes from. Break the lock by
turning hard across its nose; against a missile from far off, turn as hard as you can in the last two or three seconds.
Press X for flares: six bursts of twelve on each flight. They leave one after another in a tight line, and your flying shapes it: a ribbon to the outside of a hard turn, a corkscrew in a roll. A burst fools a missile within 2 km about one time in three when you fly straight, and three times in four in a hard turn, so turn first, then
press. A missile that has seen through one burst is half as likely to fall for the next. The three that fight have six bursts too, and the better ones use them at a better moment.
It leaves you alone on the ground and for the first seconds in the air. Shooting it down repairs your jet and refills the gun, the missiles and the flares.
Practice always starts in the air. In Free flight your jet decides where you start: every squadron has its own end of a runway, and **Shelter** parks you at home, so that you taxi out yourself. The runways are 36L/18R and 36R/18L, and you can roll into the open hangars.
Each enemy comes in another jet, 3 to 7 km from you, anywhere within 10 km of the runway and pointing anywhere. A start in the air puts you somewhere in that circle too.

## G forces

Hard turns drain the blood from your head: colours fade slowly, then you see through a tunnel, then nothing. At 9 G it begins after 3 or 4 seconds and is dark after 14, at 7 G after 60, and below 5 G it never happens.
Ease off and your sight comes back over a few seconds. Keep pulling in the dark and you pass out for 4 seconds, then fly with weak hands for 3 more. Pushing the nose down hard slowly turns everything red.
The enemy feels G too. It can all be switched off in Settings.

## Cloud on the wings

In a hard turn low down, white cloud bursts out over the wings, as on real jets, and thin lines trail from their tips. It stands only above the wing and stops before its back edge, at the shock wave. In level flight from about Mach 0.9 to just past Mach 1 a cone of cloud wraps the whole jet; slow and nose high, two streams run back from the wing roots. The reason: lift is low pressure, the air expands and cools, and its water becomes visible.
The heavy F/A-18 and Su-30 show it sooner than the lighter Rafale and Tejas. High up the air is too dry for it.

From outside, a jet near the speed of sound goes quiet for a camera ahead of it, and past Mach 1 it is silent there: it outruns its own noise.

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
| X | Drop a burst of flares against a missile, best in a hard turn |
| B (hold) | Speed brake, and wheel brakes when the wheels are on the ground |
| Hold left mouse button | Mouse joystick. Starts from centre, and centres again on release. A steering key also centres it |
| Y | Recentre the mouse stick |
| M | Mouse steering on / off |
| Hold Shift, or the middle mouse button | Look around with the mouse; the wheel zooms. Let go and the view swings back. Keys still fly the jet |
| Hold Alt, or Z | Look behind |
| T | Track the enemy, then the runway, then nothing: keeps it in view, with an arrow when it is out of sight |
| V | Chase / cockpit / fly-by view. Every jet has its own cockpit, with working screens and dials, and a stick that follows your controls |
| Backspace | Start again |
| H | Show / hide the controls list |
| N | Sound on / off. The volume is in Settings |
| P or Esc | Pause and settings (flight plan, jet, map, logbook, settings, keys) |
| F3 | Frame rate |

These are the defaults. To change a key, open **Settings** and press **Controls**. Your keys are saved in the browser.

## Reading the HUD

**From outside** you see speed in knots on the left, altitude in feet on the right, and between them the small aircraft that shows where
the jet is really going. Words such as `GEAR DOWN` or `AIR BRAKE` appear below only when they matter.
`STALL` flashes in the middle.

**From the cockpit** the full display is on the glass in front of you: heading on top, the angles above and below the horizon in steps of
5 degrees, speed with angle of attack (`α`), Mach and G on the left, and altitude with feet per minute on the right. `HIGH AOA` and `STALL`
appear in a box under the nose mark. With the wheels down, a yellow line marks the 3 degree glide path.

The speed is true airspeed, so it moves together with the Mach number. In level flight the jet stalls near 125 knots low down,
and at a higher reading when you are high. A flight computer limits hard pulls to 9 G and stops them short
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
