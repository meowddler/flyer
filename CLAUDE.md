# Flyer

Browser 3D jet dogfighting game. Three.js, TypeScript, Vite.

## Priorities
Flight feel > combat > visuals. Target 60 FPS on a 6 GB GPU with low memory use.
Feel is believable but forgiving, not a strict simulator. The user wants as much realism as possible (2026-12-30): where a choice is open, take the realistic one,
and keep the easier rules they have chosen.

## Architecture rules
- `src/sim` is a fixed-timestep simulation (120 Hz), separate from rendering and input. It must run on Node:
  no Three.js, no browser APIs, no imports from outside `src/sim`. A test and `tsconfig.sim.json` enforce this.
- The simulation must stay deterministic: no `Math.random`, `Date` or frame time inside it.
- Aircraft are JSON files in `src/data/aircraft`. A new plane needs no new flight code.
- Quaternions for orientation. Axes: +X right, +Y up, -Z forward. SI units; degrees only in data files and the HUD.
- Humans and AI both fly through `FlightInputs`.
- `src/render`, `src/audio`, `src/input` and `src/hud` read simulation state and never change it.
- Renderer: `WebGLRenderer` with reversed depth.

## Working rules
- Build layers strictly in order. Plan first; no code before the plan is approved.
- After each layer: run it, unit-test the logic, check it in the browser with Playwright, give the user the controls
  and how to run it, then STOP.
- When the user approves a layer, commit and push to https://github.com/meowddler/flyer.git (branch `main`).
- Use context7 for current library documentation.
- The player jet is `public/models/fa18e.glb` (CC BY 4.0, see `CREDITS.md`), kept as downloaded and rigged in
  `src/render/super-hornet.ts`. Update the credits when its use changes. The placeholder is the fallback.
- The user's animated Rafale and Tejas share one rig, `src/render/animated.ts`: a new one needs only a `JetSpec` like
  `src/render/tejas.ts`. The Su-30 has its own, `src/render/flanker.ts`, with one flaperon on each wing (`FLAPERON`: flap and aileron in one, as in the whole Su-27 family; the wing's end is fixed), and with main gear doors of our own (`BAY`): one for each side, because the file's two pieces looked odd to the user. All models are credited in `CREDITS.md`,
  not in the menu, by the user's choice.
- The main screen and pause menu are `src/hud/menu.ts` (Esc and arrow keys: `src/hud/pages.ts`), made anew on 2027-01-02 (**approved 2027-01-02**, "I love it") because the old slanted panel, amber on night blue, looked like every other menu. By the user's order: the live jet over the whole window, squares of different sizes below it,
  leaning towards Battlefield 5 with a touch of Hitman 3 (the idea of the layout only, never their art), light to run, and **no yellow and no blue**: black, off-white and one red, `--red`, kept for Fly, the loading ribbon and the sliders. Fly is a "Remove before flight" tag: pulled off, the tiles drop away and the flight begins.
  Say **Single player** and **Multiplayer**, never offline and online. 1v1, 2v2 and Co-op (two players in one Su-30) are on show as Coming soon and start nothing until the online system is made. A tile's Fly goes straight off with the plan as it is, the rest of the tile opens the plan; only a paused flight shows the choice of mode there.
  Hangar is the choosing page; the keys are under Settings. The jet glides over to the free part of the window (`stage`, `Glide` in `title.ts`) when a page opens. Animations stop with reduced motion.
  The pictures in `public/menu` are taken in the game by `tiles.mjs`; look at every page with `newmenu.mjs` and `otherpages.mjs` in `D:\flyer-work\pw`.
  The modes are Free flight (no enemy, no gun) and Practice (Harmless, Easy, Medium, Hard; `practice` and `normal` in the code). Add Missions only when they work.
  Behind the menu the chosen jet stands where the flight starts, on the runway or at its shelter of either base, or, for a start in the air, circles the main airbase (`src/render/patrol.ts`; the user likes it as it is) or, over the mountain base, dives between the peaks in a hard, fast turn with cloud on its wings, by the user's order (`src/render/dive.ts`):
  bank, angle of attack, G and cloud follow from the path as in a real turn, never faked. `DIVES` are places found by a search: from any moment of one, a flight can go straight on for 8 s (`tests/dive.test.ts`), so test any change to the land there. `src/render/title.ts` holds the camera: `SHOTS` for each kind of place, a cut every 14 s,
  and the swing into the flight, which starts exactly where the jet is by then. In a rock shelter (`walled`) it walks in between wing and wall. Any jump first waits for the land there (`dim`, `fade` with `environment.prepare`).
  No shaking of any kind on the main screen, by the user's order (2026-12-31), and every change must be smooth: cuts, other bases and other light melt into each other (`dissolve` keeps the last picture in `#last`), never through black; the tiles rise and the panel slides, the flight display fades in,
  a late frame never makes a jump (`SMOOTH_STEP`), and what would freeze the picture is done behind the loading bar (`warm`: the sound device, every shader). Measure it with `smooth.mjs` and `melt.mjs` in `D:\flyer-work\pw`; `tests/title.test.ts` holds the camera to it.
  Another airbase picked in a paused flight counts from the next restart (`flownFrom`). The enemies' jets load behind the main screen (`readyRival`), so that the swing does not stutter. Font: Sofia Sans Extra Condensed (OFL, `public/fonts`); the title is drawn from its letters, because the loading screen comes before any font.
- The loading screen (**approved 2026-12-31**) is written into `index.html`, look and all, because everything else comes later and the window was white until then. `src/hud/boot.ts` moves its line on and lets it melt into the menu, the title staying where it is.
  It must need no other file. After 8 s the menu comes without the jet, with its own bar.
- The logbook is `src/input/logbook.ts`: kills, losses, landings, records and a rank, in the browser's storage. Menu sounds are `src/audio/clicks.ts`, plain tones. The little plans on the airbase cards (`src/hud/base-plan.ts`) are drawn from the bases' own files.
- Times of day: morning, afternoon and evening, `LIGHT` in `src/render/environment.ts`, the same on the main screen and in the flight.
- HUD, by the user's choice (`src/hud/hud.ts`): from outside only speed left, altitude right and the flight path marker between them, as in
  Ace Combat; short words appear only while something is out or changing. STALL flashes in the middle, above the jet; HIGH AOA is
  never shown there. From the seat, a full HUD with both warnings, drawn on the jet's own glass, at true angles:
  `hudGlass` in the aircraft's file is the inner outline of the glass from the pilot's eye, and `src/hud/glass.ts` fits one shared layout to it.
  Nothing may pass its edge (`tests/hud-glass.test.ts`); a pitch line that does not fit whole is hidden. It stays on show while paused. Not a full simulator. Nothing may stand before the glass (a test checks every jet).
  Each jet has symbols of its own on the shared layout (`HUD_STYLES` in `src/hud/hud-styles.ts`, **approved 2026-12-31**): F/A-18E and Rafale after photographs through the real glass; for the Tejas and the Su-30MKI none could be read, so theirs are only drawn apart.
  Never show a reading that the game does not have. The yellow marker that looks for the enemy must stay exactly as it is, the same in all jets, by the user's order: it is not part of a style (a test checks).
  Messages at the foot of the glass push pitch numbers away, never the 3 degree line for landing.
- The choosing page is `src/hud/chooser.ts` over the airbase itself: `src/render/apron.ts` stands the jet before the hangars, and
  the player drags with the left button to look round it, by the user's choice; nothing turns by itself. Starts from there fade. A new jet also needs a card in
  `src/data/aircraft/cards.ts` (a test checks its figures) and a picture in `public/jets`. Only the chosen jet is loaded.
- Cockpits: `src/render/cockpits.ts`. A jet's `cockpit` gives the eye point and what to draw from the seat, in a second pass
  (`seatScene` in `src/main.ts`). The F/A-18E's is our own, built from simple shapes in `src/render/hornet-cockpit.ts` and shown only
  from the seat (`inside`), by the user's choice. All four are to look like their real jets and nothing like each other.
  The canopy's glass is perfectly clear from the seat, by the user's order (2027-01-02): no painted light, glow or streaks on it.
  The front frame of every canopy is part of a true circle, never an egg or an oval, by the user's order (`BowSpec`, `circleOf` in `src/render/cabin.ts`; a test checks). `cabin.ts` holds what our cockpits share: painted panel, frame, side walls, seat.
  `STYLES` in `instruments.ts` says how a jet's displays, keys and switches are built; `holdGlass` there holds the glass. The user likes the clear, simple displays of the RORTOS game "F18 Carrier Landing";
  never copy its art.
  **Approved 2026-12-31** ("I love it"): the Tejas's own (`tejas-cockpit.ts`: pale grey panel, three displays, a small standby one on each shoulder, a control panel with dark letters on yellow-green), the F/A-18E's finer one, and the Rafale's, which keeps its file's inside
  but has our frame, glass, stick and throttle; its middle screen shows the land with everything the radar sees, and key O turns it to plain radar. Each has its pages in `<jet>-screens.ts`; what they share is in `page-parts.ts`, with the moving map (`drawChart`), a piece of the map page's picture.
  The Su-30MKI's is our own too (**approved 2026-12-31**): `src/render/flanker-cockpit.ts`, after a photograph of the real front cockpit and the maker's drawing of its panel (Aero India 2001): turquoise paint, two displays on the left and one on the
  right, six dials between them, a white line down the middle, a keypad unit under the head-up display. Never a generic Su-30's, and no invented instruments. The far right dial shows G; in the real jet another one is there. Its pages are `src/render/sukhoi-screens.ts` and its cases and switches
  are in `instruments.ts` (`look: 'sukhoi'`); on its radar the side a missile comes from lights up. The side panels stay arranged as they are, by the user's choice. The file's own cockpit shows from outside only.
- Moving parts, audited 2026-12-31 (**approved 2026-12-31**): `src/render/surfaces.ts`, for show only, never physics. `Jacks` stands between the stick and the surfaces, one for each jet on show: less surface the faster it flies, a moment to get there, front edges that follow the angle of attack
  by themselves, nozzles that swivel (Su-30MKI only), wheels that run on after lift-off. The enemy's follow its real controls (`hands`). Sticks in the cockpit follow the pose itself. `gearStages`: doors open, legs move, and only then do doors shut; `passing` for a door that is shut with the gear down too (Rafale's main ones).
  `tests/moving.test.ts` measures against the shut belly (`tests/belly.ts`) that every folded leg is wholly inside before its doors move: run it after any change to `fold`, `move`, `tuck` or `lift`.
  Canopies: front up on the F/A-18E and Su-30, sideways to the right on the Rafale and Tejas (Tejas after a photograph). No key: open in the shelter and once the jet stands idling after having rolled, shut as soon as there is power. Never on the runway before take-off.
  F/A-18E: its file has the main gear's doors as one shut panel (`fi18`), the nose doors are ours; no brake panel, as in life: spoilers, ailerons up, flaps down, rudders apart; flaps turn about the middle of their round tongue (`roundHinge`), or a hole opens.
  Su-30: the front edges are loose panels in the file (`LEADING`). Rafale C: no tow bar on the nose leg (`without`), only the naval M has one. The angles are our estimates where no source was found.
- Sticks and throttles: `src/render/hands.ts`, one set for each jet, modelled after photographs of the real ones. The user wants them
  true to each aircraft: throttle on the left side console (the Su-30's on a rail along the left wall), never up beside the canopy,
  and no two jets with the same stick. The speed brake is a thumb switch on the throttle. The Rafale's are our own since 2026-12-31, after a photograph, where its file's stood; the rest of its inside follows a photograph of a Rafale C (`RAFALE_PANEL`).
- Instruments: `src/render/panels.ts` says where each jet's screens, moving levers (`quadrants`) and show switches (`boards`) are,
  `screens.ts` draws the pages,
  `readings.ts` turns the flight state into what they read. The radar and map show `contacts` from `src/main.ts`: the runway
  and the enemy. Simple and readable, not a full simulator, by the user's choice. The radar sees all the way round in every jet, also by the user's choice.
- Other models: placeholders until the user supplies licensed glTF files. Never commit secrets or unlicensed assets.
- Heavy effects (volumetric clouds, motion blur, screen space reflections) only if the user asks.

## Browser rules
Permanent, by the user's order, for every session and every time a browser is opened: a test, a code change, a fix or a quick check.
- Always a visible window (headed), on the user's main screen, 1280x720, not full screen. Never headless or hidden.
- Never capture the user's real mouse or keyboard, and never request pointer lock or full screen during checks.
- Show an on-screen label saying what is being checked.
- Tell the user in one line before each check, and pass or fail after it.
- Keep each result on screen for about 2 seconds, then close the browser when done.
- Open it only through `D:\flyer-work\pw\visible.mjs` (`chromium` and `check`), which does all this and throws when the window cannot be seen.
  Never import `playwright-core` directly: it is headless unless told otherwise, which is how the window went missing before. If that file is gone, write it again first.
- If the window cannot be shown, stop and tell the user why instead of testing hidden.

## Layers
Order chosen by the user on 2027-01-02, before all else below: jet effects (afterburners, wingtip trails, smoke, explosions), then sky, light and clouds, then the look of the land, then multiplayer. Life on the land (river, roads, villages, harbour) is undecided: the user fears it makes a browser game heavy, so do not start it unasked.
Order chosen by the user on 2026-12-30: graphics first (8), beginning with the airbase, then terrain and sky (`docs/plan-graphics.md`); then G effects (4);
then multiplayer (7): 1v1, 2v2 and a co-op mode with two players in one two-seat jet. Left for later: more than one enemy, missions, more jets.
1. Flight: one jet, HUD, chase and cockpit cameras, flat terrain. **Done, approved 2026-12-29.** Speed brake (hold B), the
   F-16-class physics base and the G/angle-of-attack limiter were added afterwards: **approved 2026-12-29.**
2. Airbase: runway, take-off, landing. Defence starts on the runway, attack in the air. **Done, approved 2026-12-29**, with
   automatic lift-off, free look, track and fly-by cameras, key settings and NASA's full brake table.
   Added before Layer 3, by the user's choice: A) own physics for the F/A-18E, Rafale, Tejas and Su-30MKI and
   B) their models (**done, approved 2026-12-29**; the F/A-18E stays as it is),
   C) a jet-choosing page with a loading bar and D) a cockpit for each jet (**done, approved 2026-12-29**),
   E) working cockpit screens, own sticks and throttles, and a detailed inside for each jet (**done, approved 2026-12-29**),
   F) the main screen, times of day and the two HUDs (**done, approved 2026-12-29**).
3. Combat, in progress. **Arcade guns and a practice jet: done, approved 2026-12-29:** `src/sim/combat.ts` (one gun for
   every jet, 1,500 rounds at 75 a second, by the user's choice, so that nobody picks a jet for its gun; hits, kills), `src/sim/drone.ts` (an opponent that only flies and turns, through `FlightInputs`), `src/render/combat.ts` (effects),
   the sight in `hud.ts`.
   **An enemy that fights back: done, approved 2026-12-29:** `src/sim/ace.ts` picks a mood (attack, defend, rest, speed, pull up)
   and steers with a player's own controls and limits. The user wants a dogfight that changes hands: `press` and `rest` in `SKILLS`. Levels are chosen on
   the main screen. It holds off until the player has been airborne for 6 s.
   **Sound: done, approved 2026-12-29:** `src/audio/mix.ts` says how loud what is, `src/audio/sound.ts` plays it with Web Audio:
   CC0 recordings in `public/sounds` (credited in `CREDITS.md`) for the engine, afterburner, cockpit and gun, noise and tones for the rest. By the user's
   choice the gun is a fast, heavy "trrrr", not a smooth buzz; a woman's voice says "pull up" and "stall"; an enemy that is only behind makes no sound (only the words BEHIND YOU), as in a real jet.
   The gun must have deep bass and be loud from outside: it has its own way past the limiter (`guns`), and the rest gives way to it.
   `gunPort` is the real opening on each model (F/A-18E on top of the nose, Su-30 beside the cockpit on the right, Rafale beside the right intake,
   Tejas under the right intake, where `tejas.ts` adds the gun); streaks grow out of it and never reach back into the jet. Each jet has its own engines in `src/audio/engines.ts`, deeper for bigger ones: Tejas, Rafale, F/A-18E, Su-30.
   From outside, a jet near the speed of sound fades for a camera ahead of it, and from Mach 1 on only the cone behind it hears anything (`outrun` in `mix.ts`), by the user's choice; never from the seat. Warnings and hits stay.
   A new jet needs an entry there (a test checks). Hits are bullets going through metal, never electronic sounds, by the user's choice: `hull-*` in the
   player's own jet, heavy but short and sharp, about 30 a second at most, because an enemy's burst lands 20 to 35 rounds and not all 75, never a thin sheet of metal, `hit-*` on the enemy, louder close by (`strikeLoudness`), past the limiter so that the gun does not drown them.
   While the jet shakes at a high angle of attack, `rattle` is the clatter of an
   airliner's loose panels in turbulence, by the user's choice. Not a light rattle, not even beats ("machine"), not a pulsing rumble ("stomach growling").
   **Homing missile: done, approved 2026-12-30:** `src/sim/missile.ts`, every number in `src/data/weapons/missile.json` (made up for
   play), passed into `Combat`. One press sends one, six for every jet, only with a lock (otherwise NO LOCK shows). `drag` and `turnDrag` are tuned so that close shots hit and a
   late hard break beats one that has slowed down (`tests/missile.test.ts`). Only the player has them.
   **Harder shot: done, approved 2026-12-30:** a lock takes 1 s within 45 degrees of the nose up to 1 km, rising to 4 s within 20 degrees at 5 km (`lockAt`), by the user's choice, and holds to 60. It works from every side,
   but the reach falls to 1 km head-on (`lockRangeFront`). A lock must be honest: `locked` only while the target is in sight, and not one that sweeps past (`lockSweep`). Judge it in real
   dogfights (`tests/ace.test.ts`), never only from straight behind: the first version could not lock once in 36 minutes against Hard. Real seekers: R-73 40 to 75 degrees, ASRAAM about 90; vazgriz/FlightSim 45.
   Three missiles hang under each wing at the aircraft file's `pylons` and leave left and right in turn (`stationOf`); `src/render/missiles.ts` draws them, hung and flying, from the user's model.
   **Lock square and beeps, by the user's choice ("the beeps are perfect": keep their pitch and rhythm; they must be loud):** a small square (never a ring) roams about the nose while the enemy is in front, slides onto it and follows it with
   beeps that speed up (`beepGap`), then one long beep while locked. `src/hud/seeker.ts` moves the square, for show only.
   **The gun as a heavy rotary cannon: done, approved 2026-12-31:** the user's order: a deep roar with the weight of an M134, never "a thin, hollow metal rod". `python tools/gun.py` makes `gun`, `gun-end` and `gun-spin` out of the two recordings the user named, kept in `tools/gun`: same 71 rounds a second, body filled in at
   60 to 500 Hz, 2 to 5 kHz well below it, and every round standing about 10 dB out of the gap after it, or it turns into the smooth buzz that was turned down. `BarrelSpin` in `src/audio/barrels.ts` (up in 0.4 s, down in about 1.8 s) drives the pitch of `gun-spin`. The first round still leaves at once.
   Turning barrels are heard and never seen, by the user's order (2026-12-31: "the noise is enough"): six of them in the F/A-18E's nose were turned down. It has one plain barrel that stays inside its opening. `gunAt` in `mix.ts` places both sides' guns. The last stage in `sound.ts` doubles what comes in: keep the gun's peaks near 0.9 there.
   **Missile sound: done, approved 2026-12-31.** Its first gun was the raw material of the one above: our own, full range and stereo, made by `python tools/sounds.py` on the timing measured in the user's phone recording (gun: a crack every 14 ms over 63 and 125 Hz; missile: "psshh", a gap, "whooosh" 0.15 s later). Cutting the
   sounds out of that recording was turned down: "144p", "so muffled". So keep both crisp: treble up to 15 kHz, no 3D headphone effect, and both past all the limiters (`rockets`, `guns`), which turned every crack to mush; the rest steps back for them
   (`rest`, `deafness`), less while a voice speaks or an enemy missile is on its way. From the seat both are a bit muffled, by the user's order, with more bass through the airframe (`CANOPY`). The gun's flash is brighter the darker it is (`night` in `render/combat.ts`). One whoosh for each launch, both sides; `missileAt` in `mix.ts` gives loudness, dullness and side. Record and measure the game's sound with `launch.mjs` in `D:\flyer-work\pw`.
   **A new missile launch: done, approved 2027-01-02:** the user turned down layered recordings ("just not cutting it") and left it to us. `python tools/missile.py <out.mp3>` makes it from the physics, with no recording: a pressure wave, a bark and a deep blow, then the exhaust, whose loud waves overtake the quiet ones and pile up into shocks (`shocks`: the crackle of a real rocket),
   heard from a jet that the missile leaves at 25 g, so that pitch and treble fall by themselves. Its file is kept at half the full level, or the last stage in `sound.ts` flattens the kick. The one before is in git (`9e59c1f`). The user then had it turned down to 40% (`WHOOSH`): too loud, a danger with headphones on; and the flare tone in the cockpit turned up by 36% (`FLARE`).
   **Turned down 2027-01-02 ("more horrible", the wind-up of the gun and the missiles above all):** a new cannon and launch, and every sound drawn anew from measured numbers so that none needs a licence (commit 99f3500, taken back). earshot's scores were good and the user hated it: a score never stands for the user's ear.
   Change one sound at a time, let the user hear it next to the old one, and replace or push nothing before they have chosen.
   **The enemy dodges: done, approved 2026-12-30:** the mood `evade` in `ace.ts`: it notices a missile after `notice` s, runs downhill for speed (`runs`, not Easy), and breaks hard
   `breakAt` s before the hit. Within 2 km nobody gets away. Of 16 shots each at 3, 4 and 4.8 km, 14, 10 and 5 hit Medium, 8, 6 and 0 hit Hard. A slow enemy cannot turn, so it is an easy target.
   Harmless never tries (`tests/ace.test.ts`).
   A new jet needs `pylons` clear of its own tanks and pods.
   **Random enemies: done, approved 2026-12-30:** every new enemy comes in another jet, picked in `src/main.ts` out of all four, the player's own type too, and handed to
   `Combat.next`, because the simulation holds no chance. All four are loaded once, from the main screen on, and kept (`hangar`, about 160 MB): loading one in a fight froze the picture.
   **The enemy fires missiles: done, approved 2026-12-30:** `mine` and `theirs` in `combat.ts` are the same `Rack` under the same rules. `ace.ts` picks gun or missile at random every 5 to 10 s
   (`missiles`, `patience`, `reload` in `SKILLS`), never the gun twice running while a missile is ready, hangs back at 900 m to lock, one in the air at a time. The user met one that sat on
   their six and only shot: judge changes with an enemy behind a player who turns gently, not only in hard dogfights. One takes 60 health (`playerDamage`). `Combat.warning` feeds everything: `WarningTune` in
   `mix.ts` plays the parts of the user's `missilelock.mp3` (from Zedge, in git since 2026-12-30 by the user's order, page in `CREDITS.md`; plain beeps without it). By the user's choice the slow part is the recording
   itself, looped and never cut up (quick beeps cut from it were turned down), only while an enemy is locking on; the fast part runs from the lock until the missile is gone, never sped up (tried and turned down); a red arrow in `gunSight` shows its side. No voice for it, the page `warning` is the lamp in each cockpit, clear of radar and map; with a missile in the air MISSILE also blinks on the glass and the `flight` screen; and from
   outside `ENEMY LOCK ON` and `INCOMING MISSILE` flash, because `MISSILE LOCK` is the player's own. "Pull up" and "stall" are heard over it.
   **Flares: done, approved 2026-12-30:** `src/sim/flares.ts`, numbers in `src/data/weapons/flare.json`: key X, six bursts of twelve for both sides. They leave one by one from `flarePort` in a tight line, pushed out of the belly, and only physics (the jet's speed, tilt and turning, air drag, gravity) shapes it:
   Its sound is our own since 2027-01-02, made by `tools/flare.py`, because the user wants nothing from Battlefield 3 in the game. It should feel like a relief and be so cool that one flares again on purpose. One low, pure, dry tone with a soft start and a fade, from the pilot's ears only, so none for the enemy's. Every flare that leaves plays its own knock at that moment (`flares` in `sound.ts`), `flare-in` through the jet from the seat and `flare-out` from outside, by the user's order, after the pace measured in a film clip of theirs (75 ms, so `gap` is 0.075; nothing of the clip is in the game). Hear it with `flaresound.mjs` in `D:\flyer-work\pw`. Turned down: a high blip before the tone and hard edges on it ("stings your ear"), rising double beeps, echo, a whoosh at the end, the click of a switch ("a mechanical keyboard"), beats as slow as 0.1 s.
   the user turned down a fan like a cargo plane's ("flower"). Never script a pattern. One roll of the seeded chance for each burst and missile (`foolChance`): best in a
   hard turn, less each time. A fooled missile (`fooled`, `decoy`) goes for the flare and does no harm. `flares`, `flareAt` and `bursts` in `SKILLS` say how well an enemy uses them; Harmless never does. The user finds the difficulty good (2026-12-30): no balancing step.
   Still to come: more than one enemy.
4. G effects: **done, approved 2026-12-30.** `src/sim/body.ts` (`BODY`), stepped by `Simulation` for both pilots: grey, tunnel, black, then passing out; red when pushing. NASA TP-1538's line: black-out
   after 300 s at 5 g and 10 s at 9 g, straight between them on log-log axes. By the user's choice shorter than life: 4 s unconscious and 3 s with weak hands (really about 12 and 16), a slow fade and never a sudden one
   (at 9 g from 3.5 s to 14 s, out at 16 s), no strain key and no grunts (tried and turned down). The enemy eases its turn in time (`TIRED` in `ace.ts`). `src/hud/sight.ts` draws the veil over picture and display. One switch in Settings (`gEffects`) for all of it, both pilots.
5. Missions: dogfight and airbase defence.
6. Variety: at least 6 visibly different fictional jets that handle differently.
7. Multiplayer: 1v1 and 2v2 over WebSockets, authoritative Node server, room codes, prediction, interpolation.
8. Visuals: atmospheric scattering, image-based lighting, PBR, bloom, afterburner, shock diamonds, wingtip
   vortices, vapour cones.

## Controls decided so far
Keyboard plus mouse as a joystick (on/off key, sensitivity, invert Y, recentre key). The mouse steers only while the
left button is held: each press starts from centre and release centres it. Any steering key (pitch, roll, rudder)
centres the mouse stick at once and holds it there; throttle keys do not. The speed brake is open only while B is held;
B also works the wheel brakes on the ground.
The missile is on the right mouse button, or C under the thumb, as in most jet games: the user found Z highly inconvenient. Fighting keys must be reachable without letting go of W, A, S, D or the
mouse. Saved old defaults are moved on in `readBindings` (`moveOn`). Hold Shift or the middle button to look around (the view returns on release), Alt or Z looks behind, X drops flares, all by the user's choice, T tracks the enemy, then the runway, then nothing, O turns the Rafale's middle screen from map to radar, V cycles chase, cockpit and fly-by. Every key can be changed in the menu: new actions go in
`src/input/bindings.ts`. G is the gear (flaps follow), H shows or hides the controls list. Gamepad later. Space
fires the gun. Never Ctrl (Ctrl+W closes the tab, and a page cannot stop it). Five taps of Shift open Windows' sticky keys,
which the user accepts; Alt's own menu is held back in `controller.ts`.

## Notes
- The airbase is `src/data/airfields/home.json`, shared by the simulation and the scenery: two parallel north-south runways about 1 km apart (fights are centred on the first), taxiways and
  roads as bent lines with a width, aprons of any convex shape, and buildings that face any way (`facing`). `pavementOf` in `airfield.ts` turns the lines into shapes, paved corners
  included; the wheels and the scenery use the same ones. By the user's choice it is never four equal squares, and takes after Indian bases: a crooked boundary wall 14 ft high with
  watch towers. No homes, by the user's order (2026-12-30: "destruction of logistics compared to destruction of life"): what was a town is the supply side
  (`supply` in the file), beside the runways and never before their ends, with no wall or gap between it and the runways, about half of it woods. Yards for helicopters, vehicles, supplies, ammunition, fuel, command and power, and launchers round
  the edge; `site` on a building says which target it belongs to, for later missions. Nothing can be destroyed yet. **Done, approved 2026-12-30.** Over the main gate stands a curved board (`arch`).
  Taxiways and roads are dead straight, parallel or square to the runways, and curve (true arcs) only at corners and turn-offs (`rounded` and `turns` in the tool), by the user's order of 2026-12-30: "strict and disciplined",
  after wavy ones were turned down. A test taxis every jet round a turn. Fewer trees, also by the user's choice. Pushed 2026-12-30.
  The layout is made by `python tools/airbase-layout.py`, which writes `home.json`: change it there, not by hand. It is what the player protects, never a target that scores. Runway numbers follow the compass (`runwayNames`): 36L/18R and 36R/18L.
  Hangars with `open` can be rolled into (`DOORWAY` is what is solid and what is drawn). `boundary`, `supply` and `stands` in the file say where the grass is mown, trees grow and jets park.
- How the base is drawn: `src/render/tarmac.ts` (all pavement, paint, worn edges and the shade things throw: flat shapes in one shader, drawn before everything else without depth, so nothing
  flickers), `markings.ts` (numbers, bars, hold lines, stands), `buildings.ts` (shapes and weathered surfaces, merged by material; `night` lights windows), `trees.ts` (woods, drawn simpler with distance: they cost more than the buildings; outside the base only on plains, `isPlain` in `environment.ts`, by the user's order), `airbase.ts` (lamps,
  wire, signs), `haze.ts` (palette and noise shared with the sky). The shade of buildings and trees is painted, not a shadow map: it falls on the ground only (jets: `sunshade.ts`). Photos in `public/textures` are CC0, in `CREDITS.md`.
  `tests/airfield.test.ts` rolls and drives over the whole base: all joined up, nothing overlaps, walls shut, and what is drawn is what is solid.
- Four squadrons, plainly named by the user's choice, one at each runway end: Su-30 and Rafale (first runway, south and north), F/A-18 and Tejas (second, south and north). The jet
  decides where a flight from the ground starts (`startOf`): on its runway end, or at its shelter. A new jet joins a squadron's `jets`. Practice always starts in the air (`placeOf`),
  because nobody should have to take off or land in a fight, by the user's choice; Free flight chooses.
  **Airbase done, approved 2026-12-30.**
- The land, by the user's order one whole map with the base off its middle and more land across a strait. Steps: 1 shape and map (**done, approved 2026-12-30**), 2 look, 3 life (river, roads,
  villages, harbour). The land stays green, by the user's choice (2026-12-31). The first version was 120 km across and turned down: too big, too flat, canyons too wide. Now about 60 km, mountains and hills close to the base, no empty plains.
  `src/sim/terrain.ts` is all of it: `shapeOf` works out any height from fixed noise, `Terrain` keeps a 16 m grid of triangles. 0 is the base's height, the sea is at `SEA` (-12 m). Level ground is kept
  under the base and `SECOND_BASE`; under the approaches (`APPROACH`) hills stay below half a normal glide path, and the southern one comes in over the water.
- Canyons, by the user's order mostly narrow V's (about 50 m wide at the bottom, 430 m at the top, 350 m deep), as a challenge that a jet can still turn through, with a wide U only as an exception (`valley`).
  Lines, bends and floors are made by `python tools/canyons.py`, which writes `src/sim/canyon-lines.ts`: change them there. `src/sim/canyons.ts` cuts them. `tests/canyon-pilot.ts` flies every jet through
  every canyon with a player's controls: about 5 G at 320 knots, the limit near 490. Between the walls PULL UP waits until the last moment (`timeToImpact`), or it would never be quiet.
- The map (`src/hud/map.ts`, key L, and Map in both menus): in Free flight click where to fly from and drag for the way; a low start near a canyon goes into it (`src/sim/drop.ts`). Starting again returns to
  that spot. In Practice it only shows where both jets are. No small map in the corner, to keep the screen clean. Its picture is painted from the real land by `src/render/map-picture.ts`.
- Controller support comes soon. Phone is far off: the user said not to think about it, design for it or test it now (2026-12-30).
- Mountain base, rebuilt and **approved 2026-12-31**: `src/data/airfields/mountain.json`, written by the same `tools/airbase-layout.py`, at `SECOND_BASE` in the Snow
  mountains. The first version was "way too open", with trees. By the user's order: a wide valley but a compact base, room for a C-17 to land and take off, its own design and never a copy of Leh, one runway only, and no trees anywhere in
  the snow (`isPlain`, `plantTrees`). One runway (01/19, 2,750 m), and everything on its east side between the taxiway and the rock, north to south: power, vehicles and snow ploughs, helicopters, command and tower, fighters
  (four shelters in the rock, `cavern`), cargo, fuel, ammunition; missiles on shelves in the slopes (`LEDGES`). The cargo apron is empty until the user supplies a C-17 (planned with bombing missions, later). It is an `Outpost` in `HOME_BASE.others` with axes of its own, turned with
  the valley: go through `toOutpost` and `fromOutpost`. `BASIN` and `basin` in `terrain.ts`, in the same axes, shape the floor, the cliff and the shelves; `through_base` in `tools/canyons.py` keeps the valley dead straight for 7 km past
  each side of the middle, so nothing stands in the way of a take-off. `COLD` brings the snow down. `drifts` in `buildings.ts` are the ploughed banks, drawn only. Inside a cavern `surfaceAt` gives its floor and `land.ts` leaves a hole in the hillside (`isHollow`).
  `tests/mountain.test.ts` holds all this and rolls every jet out of a shelter. Flights start on its runway or in a shelter, one for each squadron (`startAtBase`), or in the air over it; choose it on the plan page.
- Land kept for drawing (`KEPT` in `land.ts`): patches asked for a moment ago are never dropped (`IN_USE`), or a start from the map could wait for ever in the dark.
- No stops on the way into the game, by the user's order (2027-01-02: it stopped four times, once for each enemy jet that was put together in one go of 0.3 to 0.4 s). So jets are built in `Steps` (`src/render/steps.ts`): put a `yield` between pieces of work, none longer than about 10 ms, and `spread` gives each picture
  only 4 ms of it; tests use `finish`. `drawSlowly` draws an enemy's jet for the first time a few parts at a time. An enemy's cockpit for the seat (`inside`) is taken off before anything is sent: nobody sees it, and its panel's picture is 13 MB. What is painted for the first time while the loading screen melts stops the picture too, so the menu's title lies ready under it. Measure with `lag.mjs`, `lagtrace.mjs` (add `again` for a second visit) and `blocks.mjs` in `D:\flyer-work\pw`.
- Pausing: Escape makes the browser take the mouse back, so the mouse is asked for only once the key is up, losing it within a second of getting it is no pause, and a `blur` counts only without focus (`controller.ts`). `pause.mjs` checks it with a stand-in for the mouse.
- Shade of the jets (**approved 2026-12-31**): `src/render/sunshade.ts`. Each of the two jets is drawn from the sun into a small picture (coverage, and nearness to the sun); land, sea, pavement, buildings, trees and the jets look themselves up in it, so the shade is the real outline, on slopes and roofs too, and on the jet itself.
  Its edge softens with the way behind the jet as the sun's disc makes it (0.0093 rad), so high up only a blur is left: never fake a darker one. No shade on the player's own cockpit from the seat (`inSeat`), and none under a roof (`roofOver`).
  The mere sums in a shader cost a weak card a sixth of a picture, even where no shade falls. So scenery has them only while a beam touches it (`Scenery`, `twinOf`, `JET_SHADE`), and all those shaders are made while the jet loads (`prepare`). A new thing that shade can fall on goes under `Environment.scenery`, and a shader of ours needs `jetGround` or `jetSun` and `shadeUniforms`.
  Measured on the Intel UHD at 1080p: 0 to 2 ms more, the 2 only with shade on the base; loading about 0.5 s longer. Look with `jetshade.mjs`, `shadetitle.mjs`, `shademotion.mjs`, measure with `bench2.mjs` in `D:\flyer-work\pw`.
- Pilots, rebuilt 2026-12-31 after the user found them like mannequins (**approved 2026-12-31**): `Outfit` dresses each air arm in its own way, `cloth` draws folds in the shader instead of triangles, and `Posture` moves them: the head follows the player's look keys, look behind and the tracked target, glances about otherwise (`glance`),
  is pressed down by G and turns slower then; an enemy pilot watches the player. Subtle, by the user's order. Below 26,000 triangles each. Look with `crew.mjs`.
- Pilots: `src/render/crew.ts`, our own, made from simple shapes, one `CrewSpec` for each jet and two people in the Su-30, as in life. Their hands follow the stick and throttle; hidden from the seat (`takeSeat`).
  **Done, approved 2026-12-30.** A new jet needs one (`tests/crew.test.ts`).
- Ask `surfaceAt(field, x, z)` for the ground anywhere, never y = 0: wheels, crashes, rounds, missiles, flares, cameras, HUD and scenery do. Water counts as a crash. Enemies measure height from `landAhead`;
  a lock needs a clear line (`isClear`); PULL UP looks along the path (`timeToImpact`).
- `src/render/land.ts` draws it: patches of 64 x 64 squares, finest near the eye, each melting into the coarser one, worked out in `patch-worker.ts`. Close by they are exactly the solid
  triangles (`tests/terrain.test.ts`). The sea is painted first without depth. Pavement lies on the ground by a hair of depth (`LIFT_GLSL`), so hills hide it.
- Graphics upgrade, `docs/plan-graphics.md` (plan approved 2027-01-02): four phases, each shown to the user before the next, nothing pushed before they have tested. Photorealistic with a restrained film look; no motion blur, no screen space reflections, the land's heights stay.
  Phase 1, film light and jet effects (**approved 2027-01-02**): everything is drawn into `Film` (`src/render/film.ts`), which stays the renderer's target all the time, so call `film.show()` after the last pass, `film.keep` for a pass that another is drawn over, and never `setRenderTarget(null)`. Colours in it are coded as on a screen but go above 1: that keeps the jets' cloud exactly as it was.
  Smoke and fire are `Puffs`, written down once and moved by the graphics card. One broken number (NaN) in a shader turns into a black square through the glow. Look with `effects.mjs` and `burners.mjs`, and check the Graphics setting with `graphics.mjs`, in `D:\flyer-work\pw`.
  Phase 2, sky, light and clouds (**approved 2027-01-02**): the sky is worked out from real scattering (`src/render/air.ts`), and all haze comes from the same table (`throughAir` in `haze.ts`, which also changes the fog of Three.js). `sunAt` in `sunlight.ts` is the shade of mountains and clouds; whatever the sun lights must ask it. The land asks at its corners, not in each pixel: that saved the weak card 2 ms.
  Clouds (`src/render/clouds.ts`) are for show only, the enemy sees through them. They are laid in before all that is see-through, by depth, never nearer than 60 m so that the player always sees their own jet. Both scenes need the same fog and `environment`, or jets' shaders are made in the middle of a flight. Colours below nothing turn into black or blue dots: use `max(c, 0.0)` before any `pow`.
  Look with `views.mjs`, `incloud.mjs`, `deep.mjs`, `moving.mjs`, measure with `cloudcost.mjs` in `D:\flyer-work\pw`. `melt.mjs` needs 70 s: cut off earlier, it looks like a crash of the page.
  Phase 3, land and sea (**approved 2027-01-02**): heights stay as they are; what water carved is only painted (`src/render/relief.ts`) from the heights in `sky-worker.ts`. Rock and stony ground are photos of relief and brightness alone (`tools/ground.py`), the colours are ours. The sea is `waves.ts` and `createSea`; its shallows and surf are drawn by the land's `edged` patches (`CLEAR`).
  High and Medium have `RICH` defined, Low has not. A switch by a uniform does not help a weak card: the mere size of a shader slows every pixel, so keep whatever Low does not need out of it with `#ifdef`, and change defines only through `define` in `sunshade.ts`, which knows the twin.
  Look with `land.sh <folder> <time> <graphics> [views]` in `D:\flyer-work`, measure the weak card with `lowcost.mjs "" "RICH"` in `pw`. Something in full screen covers the check's window, and then pages get one picture a second: `visible.mjs` stops with "covered".
- No limit on the picture rate, by the user's order (2027-01-02): in a flight `runLoop` (`src/render/pace.ts`) draws as fast as the computer can, whatever the screen's refresh rate, with at most two pictures waiting at the graphics card, so that the controls answer at once. Menus and pauses keep to the screen's own rate.
  So nothing may count pictures: always go by time. On the GTX 1660 Ti, 144 Hz: about 300 a second from outside, 216 from the seat, and no refresh missed. Measure with `uncapped.mjs` in `D:\flyer-work\pw`, with nothing else running.
- Speed (**approved 2026-12-31**, measured 2026-12-31 on the GTX 1660 Ti and on the laptop's Intel UHD as a weak PC): almost all of a frame on a weak card is the sums in each pixel, not triangles or draws. So, and never the other way:
  - Shaders skip what counts for nothing in a pixel. Compare neighbouring pixels (`fwidth`, plain `texture`) only before any `if`: inside one, Windows works out every branch for every pixel. Use `textureGrad` or `textureLod` there, and `return` after `discard`. `tests/speed.test.ts` looks for it.
  - `src/render/chance.ts` holds the random numbers of the land, worked out once, the same as `hash`. Only patches with a coast or a shelter are mixed with the sea (`edged`); the sky and sea come after the rest of the land (`ORDER`).
  - Anything new that appears in a fight must be in the scene from the start, hidden, or its shader is made in the middle of the fight (the cloud froze the picture for 0.2 s). Send only what is in use (`sendUsed`), `standStill` for what never moves, `weld` for merged shapes.
  - `cloudBox` tells the cloud's shader where there can be none (`room`); a test proves that none is left out.
  - Turned down after measuring: hiding land behind hills (its hidden pixels cost nothing already), finer culling (nothing to gain), pictures of trees instead of trees (a far one has 20 triangles).
  Measure with `bench.mjs`, `flight.mjs`, `cloud.mjs` in `D:\flyer-work\pw` (port, `fast` or `weak`), and prove the look with `pictures.mjs` and `compare.mjs`. A busy card reports its times almost a second late, so count each for the change it was asked for after (`phase`).
- `src/sim/gear.ts` holds the wheels. `tests/pilot.ts` flies a whole circuit through `FlightInputs`: a start for the AI.
- Landings are forgiving by the user's choice: `gear.maxSinkRate`, `TIP_LEVERAGE` and the tail guard in `flight.ts`.
- `gear.maxSpeed` is the gear's speed limit, by the user's choice: above it the gear will not go down, and comes up if it is out.
- `autoRotate` in the aircraft file is the automatic lift-off, always on by the user's choice. Keep it at 145 to 195 knots.
- `kestrel.json` is not flown: it is the F-16-class reference for the physics tests. `tests/fleet.test.ts` checks the real jets. Sources, assumptions and known differences are in
  `docs/flight-model.md`; `tests/physics.test.ts` holds the tolerances. Never copy GPL data (such as JSBSim's).
- Keep the clean 1 g stall near 125 knots indicated. By the user's choice, a limiter like a real F-16's
  (`limits.gLimitCurve`) stops hard pulls short of the stall; the jet stalls only when slow.
- Cloud round the jets, by the user's order as close to the physics as possible, never toned down for the view: `src/sim/vapour.ts` says when and how much (suction, cooling, dew point) and `coolingAt` where. It follows NASA's
  "Patterns in the Sky" (SP-514): in a turn only above the wing, most at mid-span, over the fuselage only when it is hard, ending at the shock wave before the back edge; in level flight from about Mach 0.9 to just past 1 a cone
  above and below with a sharp back; whirls from the wing roots, hollow, gone where they burst. `tests/vapour.test.ts` holds these. `src/render/vapour.ts` draws it as slices through a 3D cloud with the same sums in its shader:
  change both together. Its density is the grams of water that condense. The shape in `wing` of each aircraft's file is measured from its model (`D:\flyer-work\pw\wingmap.mjs`). All the suction together may carry only the upper side's share of
  the lift (`carrying`, `even`), and the cone never adds to a turn's cloud (`JOIN`): without that it stood 12 m high at Mach 0.9 and the user turned it down. At 9 g the Su-30's is 2 to 3 m at Mach 0.7, 3 to 5 m at 0.95; a height factor is not a fix.
  Its look stays as it is, by the user's order (2026-12-31): a version of thin, see-through threads streaming back was tried and turned down ("keep the previous vapour, the design is good"). Do not restyle it unless the user asks.
  Flat sheets were turned down; one solid dome over the
  Su-30 blinded the user, and was wrong. Pushed 2026-12-30.
- `handling.turnDrag` (0.65) lets the jets off part of a turn's drag, because the user found they lost speed too fast. Top speeds stay as published:
  about Mach 1.1 low down, Mach 2 for the Su-30 at 40,000 ft.
- `handling.turnBoost` (1.35) makes every jet turn quicker than real, because the user found a full circle too slow, and the F/A-18E has 9 G instead of its real 7.5, so that
  somebody picks it. Keep the jets different: the user agreed not to give them all the same turn.
- Fights begin anywhere in a circle of 10 km round the runway (`ARENA` in `airfield.ts`), by the user's choice, not head on: the enemy 3 to 7 km from the player, pointing anywhere, from a
  seed given by `src/main.ts`. A start in the air is random too, and the patrol on the main screen starts somewhere else each time. Only Free flight can start on the ground.
- The HUD shows true airspeed in knots, by the user's choice, so that it moves together with the Mach number. Limits such as the stall and the gear
  are still by indicated airspeed inside the simulation.
- The Playwright plugin needs Google Chrome, which is not installed. Use Edge through `visible.mjs` (see Browser rules).
- In dev builds `window.flyer` exposes the simulation, renderer, camera rig, input and settings for tests.
