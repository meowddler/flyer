# Flight model sources

The Kestrel is a fictional jet built on public F-16-class numbers. It aims to be close to real, not a copy.
No data was taken from JSBSim, whose F-16 files are under a GPL-family licence.

## Sources
- **[A] NASA TP-1538** (Nguyen and others, 1979), public US government report:
  https://ntrs.nasa.gov/citations/19800005879. Wing area, lift curve, low-speed drag, thrust table VI, roll command
  limit, speed brake increments.
- **[B] YF-16 flight-test drag polars** at Mach 0.9, 1.2 and 1.6 (Webb, Kent and Webb, AGARD CP-242, 1977), read off
  the plot reproduced in https://archive.aoe.vt.edu/mason/Mason_f/F16S04.pdf. Reading error is a few percent.
- **[C] F-16 fact sheet figures**: 27,000 lb thrust, Mach 2 at altitude, ceiling above 50,000 ft, 9 G
  (https://man.fas.org/dod-101/sys/ac/f-16.htm).
- **[D] Secondary, unverified**: Mach 1.2 at sea level and 50,000 ft/min climb, from aviation reference sites.
- **[E] Forum posts, unverified**: turn rates for a clean 22,000 lb Block 50
  (https://www.f-16.net/forum/viewtopic.php?f=23&t=59982) and pilots' preferred corner speed of 350 to 450 knots
  (https://www.f-16.net/forum/viewtopic.php?t=26829). No manual was available to check them.

## Choices
- Hard pulls follow the G and angle-of-attack schedule in [A], appendix A: 9 G up to 15 degrees, then 0.322 G less per
  degree to 20.4, then 1.322 G less per degree.
- Control response depends on equivalent airspeed, so it weakens in thin air as well as at low speed.
- Weight is 25,000 lb. NASA simulated 20,500 lb, which would stall near 113 knots; 25,000 lb gives the wanted 125.
- NASA's thrust table is for an earlier engine, so it is multiplied by 1.133 to reach 27,000 lb.
- The speed brake follows [A] table III (60 degrees of brake) by angle of attack: 0.010 extra drag at 0 degrees, 0.059
  at 5, 0.130 at 10 and 0.243 at 20. It is therefore strong when slow and weak when fast. The table also adds a
  lot of lift (0.26 to 0.39 below 15 degrees), which is **not modelled**. With it, the nose would sit lower in level
  flight and the brake would add about half as much drag at 200 knots, and little or none above about 300.

## Assumptions, not sourced
- Thrust above Mach 1. The NASA table stops there; the rest was fitted so top speeds match [C] and [D]. Agreement in
  top speed is therefore by design, not evidence.
- The shape of the drag rise between Mach 0.9 and 1.2, and drag above Mach 1.6.
- Pitch, roll and yaw response times, and engine spool-up. NASA's engine is slower to spool up (up to 10 s time
  constant for large increases; 1 s here).

## Known differences
- **Stall.** The real wing keeps gaining lift to about 35 degrees. Here lift falls beyond 25 degrees, because the game
  needs a clear stall. Below about 1.3 G of available lift (roughly 140 knots indicated) the limiter lets go, so a
  slow jet can be stalled; a real F-16's limiter holds on in most cases.
- There is no overspeed limit. A long afterburner dive passes 800 knots indicated, often quoted as the real limit.
- Lift does not change with Mach number, and there is no fuel burn, wind or stores drag.

## Take-off and landing

| | Quoted | Source | Ours |
|---|---|---|---|
| Take-off run, afterburner | 1,750 ft, F-16A with 4,000 lb load | [F] | about 1,320 ft |
| Landing distance | 2,650 ft, F-16A with 4,000 lb load | [F] | about 2,260 ft from touchdown |
| Angle of attack on final | normally 11 degrees | [G], search extract only | 11 to 13 degrees |
| Approach speed at 13 degrees | about 156 kt at our weight, if empty weight is about 20,000 lb | [H], unverified | about 150 kt |

- **[F]** https://aerospaceweb.org/aircraft/fighter/f16/ also gives the 2.37 m wheel track and 4.0 m wheelbase used here.
  How its distances were measured is not stated. Ours has about 13% more thrust and no load, so it should be shorter.
- **[G]** US Air Force Manual 11-2F-16 Volume 3. The page itself could not be opened (403).
- **[H]** A combat-simulator checklist: 136 kt plus 4 kt per 1,000 lb of fuel and stores.
- Turning inertia is from [A]. Ground effect is McCormick's textbook formula, for drag only.
- **Not sourced:** strut stiffness and travel, tyre and brake grip, gear and flap drag, flap lift, gear and flap timing,
  the 6 m/s sink limit, the automatic lift-off, and where the airframe touches first.
- **Kinder than real:** with the throttle above 70% and flaps down, the computer raises the nose to 8 degrees from 150
  knots, so the jet flies itself off near 180. A real F-16 sits flat and its pilot has to pull; tyre forces have 45% of their real tipping leverage; the computer keeps the nose low enough to
  protect the tail near the ground; the nose lowers by itself after landing; the gear has no speed limit.
