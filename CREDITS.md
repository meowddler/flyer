# Credits

## Player jet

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
