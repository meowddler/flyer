# Flyer

A browser-based 3D jet dogfighting game built with Three.js, TypeScript and Vite.
It is built in layers. Layer 1 (flight) is ready to fly: one jet over flat ground.

## Run it

Needs Node 22.12 or newer and a browser with WebGL 2.

```
npm install
npm run dev
```

Open the address it prints, normally http://localhost:5173, and press **Fly**.

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run typecheck` | Type check, including the simulation without browser types |
| `npm run build` | Production build in `dist/` |

## Controls

| Input | Action |
| --- | --- |
| S / W, or Down / Up | Nose up / nose down |
| A / D, or Left / Right | Roll left / right |
| Q / E | Rudder left / right |
| R / F, or mouse wheel | Throttle up / down. Afterburner above 90% |
| B (hold) | Speed brake: opens while held, shuts on release |
| Hold left mouse button | Mouse joystick. Starts from centre, and centres again on release. A steering key also centres it |
| C | Recentre the mouse stick |
| M | Mouse steering on / off |
| V | Chase / cockpit view |
| Backspace | Start again |
| P or Esc | Pause and settings (mouse sensitivity, invert Y) |
| F3 | Frame rate |

## Reading the HUD

`KIAS` is indicated airspeed, as in a real cockpit. It reads lower than true speed when you are high, and the jet
stalls near 125 on it at any height in level flight. A flight computer limits hard pulls to 9 G and stops them short
of the stall, so expect a `STALL` warning only when you get slow.

## Adding an aircraft

Copy `src/data/aircraft/kestrel.json`, change the numbers, and add it to the list in
`src/data/aircraft/index.ts`. `src/sim/aircraft.ts` describes every field, and a bad
file fails on load with a list of what is wrong.

All models are placeholders built from simple shapes.
