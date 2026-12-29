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
- The speed brake uses one drag increment, 0.06, which is NASA's value near 5 degrees angle of attack. NASA's table
  runs from about 0.01 at 0 degrees to 0.24 at 20 degrees and also changes lift, which is not modelled.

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
