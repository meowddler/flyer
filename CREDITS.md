# Credits

The pictures in `public/jets` were made from the models below and carry the same credits.

## F/A-18E

Boeing F/A-18E "Super Hornet" by KOG_THORNS, CC Attribution, via Sketchfab

- Model: https://sketchfab.com/3d-models/boeing-fa-18e-super-hornet-9e852037bf2141dcb3fda17013958131
- Author: https://sketchfab.com/ioai25312
- Licence: Creative Commons Attribution 4.0, https://creativecommons.org/licenses/by/4.0/
- File: `public/models/fa18e.glb`

### Changes

The file itself is as downloaded, apart from its name. The game changes the model when it loads it
(`src/render/super-hornet.ts`):

- Scaled to 18.3 m long, turned to face forward, and centred over the main wheels.
- Landing gear, wheels, flaps, ailerons, leading-edge flaps, rudders, tailplanes and top panels put on hinges so they move.
  The landing gear is moved slightly to meet the ground where the simulation has it.
- A duplicate piece on the left main landing gear leg left out.
- Fixed pieces that share a material merged, to draw faster.
- Paint set to non-metallic.
- Afterburner flames and glowing turbine faces added.

The author does not endorse this game.

### Earlier cockpit, removed

Earlier versions, still in this repository's history, held `public/models/fa18c_animated.glb`: "F/A-18C Hornet Cockpit Photogrammetry"
by VTX (https://sketchfab.com/3d-models/fa18c-hornet-cockpit-photogrammetry-ae1106f58d354c7fb752bd2f513b94f5), animated by this game's
owner, under CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/), not for commercial use. The F/A-18E's cockpit is now
made in code for this game (`src/render/hornet-cockpit.ts`); the scan served only as a reference for its stick and throttle.

## Su-30MKI

Combined for this game by its owner from two models, both Creative Commons Attribution 4.0
(https://creativecommons.org/licenses/by/4.0/):

- "[PBR] Sukhoi Su-30" by Immersive3D: https://sketchfab.com/3d-models/pbr-sukhoi-su-30-421bd56fd97c4c7196904e778f27aef7
- "SU-30SM" by HappyMexicano7, for the moving parts: https://sketchfab.com/3d-models/su-30sm-85efcbd199844215a171016429a3b4cd
- File: `public/models/su30_animated.glb`

### Changes

The game changes the combined model when it loads it (`src/render/flanker.ts`): the nose gear door and the wheels cut free so they move, the two-piece main gear doors replaced by one door on each side,
fixed pieces merged, the head-up display's plate and rough front stick removed, a new stick and throttle, working screens and dials added, the engine nozzles replaced, and afterburner flames added.
From the pilot's seat, the front cockpit is replaced by this game's own (`src/render/flanker-cockpit.ts`).

The authors do not endorse this game.

## Missile

"PL-15 air-to-air missile" by xFORTUNAx, CC Attribution, via Sketchfab

- Model: https://sketchfab.com/3d-models/pl-15-air-to-air-missile-6d3a86f1b21248f8b49fb4a78327a35a
- Author: https://sketchfab.com/xFORTUNAx
- Licence: Creative Commons Attribution 4.0, https://creativecommons.org/licenses/by/4.0/
- File: `public/models/missile_animated.glb`

### Changes

The game changes the model when it loads it (`src/render/missiles.ts`): made 15% smaller, one tail fin used for all four and turned
as the missile steers, the file's own animation not used, and paint set to non-metallic. The pylons it hangs from are made in code.

The author does not endorse this game.

## Rafale

Combined for this game by its owner from two models, both Creative Commons Attribution 4.0
(https://creativecommons.org/licenses/by/4.0/):

- "Dassault Rafale" by DG2BOSS: https://sketchfab.com/3d-models/dassault-rafale-709ba4ffda4642838baa60a4444a28da
- "Low poly Dassault Rafale" by SIpriv, for the gear motion:
  https://sketchfab.com/3d-models/low-poly-dassault-rafale-1a4be5c0ebaa4e99b1ba2d7ea213818b
- File: `public/models/rafale_animated.glb`

### Changes

The game changes the combined model when it loads it (`src/render/rafale.ts`, `src/render/animated.ts`): wheels cut free so they roll, the
gear legs folded about new hinges, the canopy's front frame, the head-up display, the stick and the throttle replaced by this game's own in the pilot's view, working screens added, fixed pieces merged, and afterburner flames added. The sides and consoles of its cockpit are
repainted dark, and working screens, small levers, switch panels, a card and a seat harness are added.

The authors do not endorse this game.

## Tejas

"Hal Tejas" by DG2BOSS, Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/), taken apart and
animated for this game by its owner.

- Model: https://sketchfab.com/3d-models/hal-tejas-6403ddfecde44bfa884011d2bb89fc1c
- Author: https://sketchfab.com/DG2BOSSSSSS
- File: `public/models/tejas_animated.glb`

### Changes

The game changes the model when it loads it (`src/render/tejas.ts`, `src/render/animated.ts`): wheels cut free so they roll,
the canopy closed, the gear bays closed with flush panels, the cockpit replaced by this game's own in the pilot's view (`src/render/tejas-cockpit.ts`), fixed pieces merged, an afterburner flame added, and a small gun added under the right air intake.

The author does not endorse this game.

## Sounds

All in `public/sounds`. Except for the voices, the missile warning and what is made in code, the recordings are Creative Commons Zero (https://creativecommons.org/publicdomain/zero/1.0/), from Freesound: no credit is
required, and it is given with thanks. They were taken from the site's MP3 previews, cut, evened out and made into loops.

- `engine.mp3`: "F16 fighter jet start up" by ikbenraar, https://freesound.org/s/322178/
- `engine-big.mp3`: "Idle F-22 Jet Plane" by qubodup, https://freesound.org/s/187734/, from a video by a US Government agency
- `howl.mp3`: "Su-57 Howl" by FighterJet_Lover, https://freesound.org/s/682533/
- `gear.mp3`: "Landing Gear" by 77Pacer, https://freesound.org/s/425273/
- `burner.mp3`: "Afterburner sound" (an F-4 Phantom) by StoneyJ, https://freesound.org/s/104883/
- `cabin.mp3`: "G10-07-Constant Jet Noise - Interior" by craigsmith, https://freesound.org/s/437922/
- `rattle.mp3` (the jet shaking): loose panels knocking in uneven jolts, with a soft bump under each made in code, mixed from:
  - "auto truck van int driving bumpy great dirt road to village metal rattle1 +slow down end" by kyles, https://freesound.org/s/404974/
  - "Taiwan Alishan Forest Railway - Train Interior - Moving Uphill - High Rattling & Vibration" by BayTsai, https://freesound.org/s/860227/
  - "Inside the plain" by TeTeNoise, https://freesound.org/s/518552/
- `hull-*.mp3` (rounds going into the player's jet) and `hit-*.mp3` (into the enemy's), each mixed from single hits in:
  - "bullet hits the car" by BorekPL, https://freesound.org/s/399550/
  - "bullets hit EDIT.aif" by Woodingp, https://freesound.org/s/116645/, made for a bullet hitting an aeroplane (`hull` only)
  - "S31-15 Shooting gallery; hitting metal targets" by craigsmith, https://freesound.org/s/675951/
  - "Foley bullet hit metal 02" by martian, https://freesound.org/s/182263/ (`hull` only)
  The `hull` ones are pitched down, dulled and cut short, each behind a sharp crack and a deep punch made in code.
- `voice-*.mp3`: computer speech made for this game with Piper and its voice "kristin", trained on public domain LibriVox recordings:
  https://huggingface.co/rhasspy/piper-voices. Not a recording of any aircraft's warning system.
- `missilelock.mp3` (the enemy's missile warning): added by the project's owner, from Zedge. **Not Creative Commons:** its maker and licence are not known,
  so it is not free to reuse from here. Page: https://www.zedge.net/ringtones/74d2536b-b0f8-45be-ae35-84962dd5326a
- `flare.mp3` (the tone in the cockpit) and `flare-in-*.mp3`, `flare-out-*.mp3` (each flare leaving, from the seat and from outside): made in code for this game (`tools/flare.py`). Its tones and low end are plain maths; the thud (`tools/flare`) was worked out by earshot,
  https://github.com/Leonxlnx/earshot, from public domain recordings, and is free to use.
- `missile.mp3` (a missile being fired): made in code for this game (`tools/missile.py`) from the physics of a rocket. No recording is in it.
- `gun.mp3`, `gun-end.mp3` and `gun-spin.mp3`: made in code for this game (`tools/gun.py`), from two sounds of its own (`tools/gun`, made by `tools/sounds.py`). Their timing follows a recording that the project's owner supplied; nothing of that recording is in them.

Every other sound is made in code (`src/audio/sound.ts`).

## Ground textures

In `public/textures`, from Poly Haven, all CC0 1.0 (public domain). Used for the grain of the ground; the colours, joints, cracks and marks are made in code.

- `asphalt.jpg`: "Aerial Asphalt 01", https://polyhaven.com/a/aerial_asphalt_01
- `concrete.jpg`: "Concrete Floor Worn 001", https://polyhaven.com/a/concrete_floor_worn_001
- `grass.jpg`: "Leafy Grass", https://polyhaven.com/a/leafy_grass
- `cliff.jpg`: "Marble Cliff 04", https://polyhaven.com/a/marble_cliff_04, and `stony.jpg`: "Aerial Rocks 04", https://polyhaven.com/a/aerial_rocks_04. Only their relief and brightness, packed by `tools/ground.py`.

## Menu font

`public/fonts/sofia-sans-extra-condensed.woff2` is Sofia Sans Extra Condensed, copyright 2019 The Sofia Sans Project Authors (https://github.com/lettersoup/Sofia-Sans), under the SIL Open Font License 1.1. The licence is in `public/fonts/OFL.txt`. The name FLYER on the loading screen and the menu is drawn from the same letters.

The pictures on the menu's tiles (`public/menu`) were taken in the game itself. They show the models credited above.
