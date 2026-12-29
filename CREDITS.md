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

### Cockpit

"F/A-18C Hornet Cockpit Photogrammetry" by VTX, with its parts separated and animated for this game by its owner

- Model: https://sketchfab.com/3d-models/fa18c-hornet-cockpit-photogrammetry-ae1106f58d354c7fb752bd2f513b94f5
- Author: https://sketchfab.com/VTX_car
- Licence: Creative Commons Attribution-NonCommercial-ShareAlike 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/
- File: `public/models/fa18c_animated.glb`, under the same licence

**Not for commercial use.** A version of this game that makes money must leave this file out.

The game shows it in the cockpit view, moves its stick, throttle and control surfaces, and leaves out the canopy glass
(`src/render/hornet-cockpit.ts`). The author does not endorse this game.

## Su-30MKI

Combined for this game by its owner from two models, both Creative Commons Attribution 4.0
(https://creativecommons.org/licenses/by/4.0/):

- "[PBR] Sukhoi Su-30" by Immersive3D: https://sketchfab.com/3d-models/pbr-sukhoi-su-30-421bd56fd97c4c7196904e778f27aef7
- "SU-30SM" by HappyMexicano7, for the moving parts: https://sketchfab.com/3d-models/su-30sm-85efcbd199844215a171016429a3b4cd
- File: `public/models/su30_animated.glb`

### Changes

The game changes the combined model when it loads it (`src/render/flanker.ts`): gear doors and wheels cut free so they move,
fixed pieces merged, the front stick put on a hinge, the engine nozzles replaced, and afterburner flames added.

The authors do not endorse this game.

## Rafale

Combined for this game by its owner from two models, both Creative Commons Attribution 4.0
(https://creativecommons.org/licenses/by/4.0/):

- "Dassault Rafale" by DG2BOSS: https://sketchfab.com/3d-models/dassault-rafale-709ba4ffda4642838baa60a4444a28da
- "Low poly Dassault Rafale" by SIpriv, for the gear motion:
  https://sketchfab.com/3d-models/low-poly-dassault-rafale-1a4be5c0ebaa4e99b1ba2d7ea213818b
- File: `public/models/rafale_animated.glb`

### Changes

The game changes the combined model when it loads it (`src/render/rafale.ts`, `src/render/animated.ts`): wheels cut free so they roll, the
gear legs folded about new hinges, the stick and throttle cut free so they move, fixed pieces merged, and afterburner flames added.

The authors do not endorse this game.

## Tejas

"Hal Tejas" by DG2BOSS, Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/), taken apart and
animated for this game by its owner.

- Model: https://sketchfab.com/3d-models/hal-tejas-6403ddfecde44bfa884011d2bb89fc1c
- Author: https://sketchfab.com/DG2BOSSSSSS
- File: `public/models/tejas_animated.glb`

### Changes

The game changes the model when it loads it (`src/render/tejas.ts`, `src/render/animated.ts`): wheels cut free so they roll,
the canopy closed, the gear bays closed with flush panels, the cockpit painted grey with a stick and throttle added, fixed pieces merged, and an afterburner flame added.

The author does not endorse this game.
