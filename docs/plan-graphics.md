# Graphics and terrain (Layer 8, brought forward)

Now: the ground is an endless flat plane with painted patches, cone trees and box sheds. The sky is a colour gradient, and nothing casts a shadow.
Goal: a real landscape to fly through, at 60 FPS on your GTX 1660 Ti (6 GB). I stop for your test flight after each step.

## Step 1: Shape of the land (done 2026-12-30)

One map about 60 km across, sea all round, a strait about 4 km wide, the airbase in a valley in the western half, V canyons to fly through, and a map to start anywhere from. The Graphics setting is left for a later step: a frame costs 2 to 3 ms.
- One region about 100 km across: the airbase on a coastal plain, hills, a mountain range with valleys to fly through, and sea all round, so the world has no visible edge.
- It is generated in code from a fixed seed: nothing to download, no licences, the same every time.
- The heights live in `src/sim/terrain.ts`, so what you see is what you hit. Mountains and sea are solid for jets, rounds and rockets.
- The ground under and around the runway stays level, with clear approaches, so take-off and landing feel the same.
- Everything that assumes ground at height 0 changes: crashes, wheels, "pull up", cameras, enemy starting places and `ace.ts`, which must look ahead for mountains.
- The altimeter still shows height above sea level. Drawing: fine ground near you, coarser far away, without visible jumps.

## Step 2: Look of the land
- Grass, fields, forest, rock on steep slopes, snow on peaks, beaches; fine detail close up, no obvious repeating from high up.
- Better trees in real forests, small villages and roads, for a sense of speed low down. Sea with waves and sun glitter.

## Step 3: Sky, light and clouds
- A physically based sky and matching haze for morning, afternoon and evening, so far mountains turn blue.
- Shadows: sharp ones from the jet and airbase, soft ones on mountainsides. Jets reflect the sky around them.
- Clouds you can fly through, made of soft layered sprites, which are cheap. Volumetric clouds only if you ask.

## Step 4: Jets, effects and airbase
- Metal, paint and canopy glass retuned for the new light. Bloom on the sun, afterburners and explosions.
- Afterburners with shock diamonds, heat glow, wingtip trails, vapour over the wings in hard turns, better smoke and fire.
- Airbase: worn asphalt, tyre marks, better hangars and tower, lights that glow in the evening.

## Checks at every step
- Tests: land the same on every run, base level, no flying through mountains, enemy pilots clear the ridges. Existing tests stay green.
- Playwright screenshots at all three times of day, from low, high and the cockpit. Frame rate and graphics memory measured before and after.
- A Graphics setting (Low, Medium, High) comes in with step 1. HUD and cockpit must stay readable against the new scenery.

## Parked: the rest of Layer 3
- 1 to 3 enemies in groups that take turns attacking, target selection, menu choice, HUD and radar for all. I will save it in `docs/` when we start here.

## Please decide, or I use the first choice
- Landscape: green coast with mountains, desert with canyons, or snowy mountains?
- Look: realistic but clean, or more stylised and colourful?
- All made in code, or may I also use free CC0 ground textures (sharper up close, a few MB to download)?
