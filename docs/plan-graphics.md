# Graphics upgrade (plan approved 2027-01-02)

Goal: photorealistic military aviation with a restrained film look. Nothing in `src/sim`, the sounds, the controls or the cameras changes.
After each phase: pictures next to the old ones, timings, the game in the browser, then STOP for the user's test. Nothing is pushed before that.

## Measured today, 1920x1080, time the graphics card needs for one picture
| Scene | GTX 1660 Ti | Intel UHD |
|---|---|---|
| Low over the main base | 2.5 ms | 19.8 ms |
| Mountain base | 3.0 ms | 22.8 ms |
| Sea and coast | 2.0 ms | 16.7 ms |
| Hard turn, two jets, cloud | 3.0 ms | 32.9 ms |
| Near the speed of sound | 3.7 ms | 43.8 ms |
| From the seat | 2.1 ms | 23.1 ms |

60 pictures a second allow 16.7 ms, 144 allow 6.9 ms.

## What looks weak, worst first
| | Weakness | Seen | Cost to mend |
|---|---|---|---|
| 1 | No film light: brightness is cut off at white, so flames and blasts are flat white blobs; no tone curve, no glow | everywhere | low |
| 2 | Afterburner: two hard-edged cones with a pointed tip | always, chase view | very low |
| 3 | Explosion and smoke: one round spot used for everything; no light and shade, no debris | every kill | low |
| 4 | Sky: a colour ramp, no clouds at all, distant land hardly turns blue, the evening is flat pink | half of every picture | medium to high |
| 5 | Mountains throw no shadow, on themselves or on the valleys | everywhere | low, worked out once |
| 6 | Jets reflect nothing: paint, metal and canopy look like matt plastic | always | low |
| 7 | Rock in straight stripes, smooth wax-like hills, blurred grass, fields as a chessboard | low flying | medium |
| 8 | Sea: one small even pattern, no foam, no shallows | coast | low |
| 9 | Trees as round balls, buildings as plain boxes | near the bases | medium |

## Phase 1: film light and jet effects
- The picture is worked out with real brightness (half-float, smooth edges kept), then a film tone curve, fixed exposure for each time of day, and a small glow on really bright things only.
- Afterburner as a soft volume with shock diamonds, blue-violet at the nozzle and orange behind, one shape for each engine; heat shimmer if it costs little. Nozzle and tail lit by it in the evening.
- Explosions: flash, rolling fireball that cools, dark smoke lit by the sun, glowing pieces with trails, lasting smoke. Missile and flare smoke lit in the same way.
- Particles move on the graphics card instead of 10,000 in a loop on the processor.

## Phase 2: sky, light and clouds
- Sky from real scattering of light (Rayleigh and Mie), worked out into small tables once for each time of day; the haze over the land comes from the same tables.
- Jets, canopies and sea reflect that sky (image-based lighting).
- Shadows of mountains, worked out once for each of the three suns. Cloud shadows drift over the land.
- Volumetric clouds: fair-weather cumulus, convincing from below, above and inside, drawn at a quarter of the pixels and spread over pictures. Sun rays where clouds or peaks cut the light.
- Clouds are for show: the enemy, locks and missiles behave as before.

## Phase 3: land and sea
- The shape of the land stays exactly as it is, so canyons, approaches and crashes do not change. Erosion is worked out on it and shown as gullies, scree, ridges and colour in the surface.
- Rock, grass, scree, earth and snow as mixed materials with relief, no repeating. Natural fields instead of squares.
- Sea: waves of many sizes, foam at the coast, shallows that turn lighter, a proper sun track.

## Phase 4: jets, bases, trees, and speed
- Paint, bare metal, glass and rubber tuned on all four jets; cockpits too. No shape, size or layout changes.
- Trees with real crowns, no more of them than now. Buildings, roads and launchers with better surfaces and edges, in the same places.
- Last round of profiling: low flight, two jets, full combat, both graphics cards, memory.

## Budget
- High: at most 6.5 ms on the GTX 1660 Ti in every scene above, so that a 144 Hz screen keeps up. Far above the wanted 60.
- A Graphics setting (Low, Medium, High). Low must not be slower than today on the Intel UHD: no volumetric clouds, no glow.
- At most 400 MB more graphics memory, 5 MB more download, no new library.

## Left out, and why
- Motion blur: makes the enemy harder to see and aim at. Screen-space reflections: costly and breaks at the edges of the picture; sea and jets reflect the sky instead.
- Hiding land behind hills, and pictures instead of far trees: measured on 2026-12-31, nothing to gain.
- Changing the land's heights: it would move the ground that jets crash into, and the canyons.
- Any change to the cloud and vapour round the jets, wingtips included. Its shape, size and timing are not touched, and its look is compared picture by picture, because the new light falls on it too.
- Civilian homes.

## Record
### Phase 1, 2027-01-02 (approved)
- `film.ts`: the picture in half-float with 4 samples, a glow in five halvings, a film curve that changes nothing below the knee, fine grain against bands. Colours stay coded as on a screen, so see-through things (the cloud round the jets) mix as before.
- `flames.ts`: the afterburner added up along each line of sight, 14 steps, with shock diamonds. `puffs.ts`: up to 16,000 puffs that live on the graphics card, lit by the sun, fire that cools into soot. Blasts throw burning pieces. Missiles, flares and burning jets leave trails without gaps.
- Graphics setting: Low and High; weak cards start with Low. Medium comes with the clouds.
- Cost on the GTX 1660 Ti: 0.2 ms for the film; the scenes took 1.6 to 3.4 ms (before 1.7 to 3.7, so no difference beyond the noise). Ten blasts round the player in 5 s: 286 pictures a second at 1280x720, slowest 1% 6 ms. Intel UHD on Low: the same pictures a second as before.
- Not done: heat shimmer, and the tail lit by the flame. Both need extra work in every picture or every jet material.
### Phase 2, 2027-01-02 (approved)
- `air.ts`: the sky from scattering of light by air, mist and ozone, one table for each time of day. `haze.ts`: the haze over land, sea and everything Three.js draws comes from the same table; far land turns blue.
- `sky-worker.ts`, `sky-maps.ts`: where mountains keep the sun away (1024 x 1024, for each of the three suns) and the shapes of the clouds, worked out in two background workers in about 5 s; then they come in softly.
- `sunlight.ts`: one `sunAt` for mountains and clouds, asked by land, sea, pavement, buildings, trees and jets; `reaches` for the cockpit. `clouds.ts`: volumetric fair-weather clouds between 2,300 and 3,900 m.
- Jets reflect the sky (High and Medium). Sun rays in `film.ts`. Graphics setting: Low (no clouds, no reflections), Medium, High.
- Cost at 1920x1080: clouds at most 1.6 ms on High and 0.6 ms on Medium on the GTX 1660 Ti; the scenes themselves 1.4 to 3.2 ms. Intel UHD on Low: about 1 ms more than before (up to 2.3 at the mountain base), 0 to 4 pictures a second fewer, and the first seconds after loading are slower while the workers run.
- Loading takes about 2 s longer on a first visit (new shaders).
- Clouds are for show: the enemy and the locks see through them.
### Phase 3, 2027-01-02 (approved)
- The land's heights are untouched. `relief.ts`: gullies, ribs and streams, painted once into a picture of the whole map (4096 x 4096, about 85 MB) from the heights that `sky-worker.ts` works out, a piece in each picture of the game.
- `land.ts`: rock and stony ground from two CC0 photos that hold only relief and brightness (`tools/ground.py`, 1.2 MB together), in several sizes that give way to each other with distance. Farmland in crooked strips and plots with hedges, lanes and rows. Scree, bushes where water runs, snow that stays in gullies.
- `waves.ts`: 56 waves in one picture, laid over the sea in three sizes. Waves too small to be seen spread the sun's light, which makes its track. Shallow water shows its bottom, drawn by the land's own patches down to 9 m, with surf.
- Sun rays now come from above the horizon only, or the sun's track threw a pale band over the land.
- Low has a smaller shader of its own (`RICH` is not defined): no gullies or stony ground, one size of rock, plain fields, two sizes of waves.
- Cost at 1920x1080: GTX 1660 Ti 1.8 to 3.7 ms for the scenes, on average 0.1 ms more than before the upgrade. Intel UHD on Low: five views -1.7 to +1.7 ms against phase 2, the same on average. The way into a flight is as smooth as before.
- Not done: the pictures on the menu's tiles still show the old land.
