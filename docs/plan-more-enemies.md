# Rest of Layer 3: more than one enemy

Guns, one fighting enemy, sound and rockets are done. This is the last piece: you alone against 1, 2 or 3 enemies.
I stop for your test flight after each step, and commit only what you approve.

## Step A: the fight itself (`src/sim`)
- `combat.ts`: the single `foe` becomes a list, each with its own health, rounds, pilot and respawn. More rounds may be in the air at once.
- Enemies arrive as a group, spread out sideways and in height. One shot down stays down; a new group comes when all are down.
- Your rounds, rockets and health are refilled when the whole group is down, not after each kill. With one enemy, nothing changes.
- Fair fight: only one enemy presses its attack at a time. The others circle wide, then take over when it breaks off, is hit or goes down.
- `ace.ts`: a waiting role, and enemies keep clear of each other as well as of you. Their rounds do not hurt each other.
- The rocket sight and gun circle work on one selected enemy. Rounds and rockets can hit any of them.
- Harmless to Hard stay as they are and apply to the whole group.

## Step B: seeing and hearing them
- Menu: "Enemies: 1, 2, 3" under the difficulty, saved, 1 at first. Changing it in a paused flight brings a new group.
- Selecting: automatically the enemy nearest your nose, held until it goes down or is far off to the side. A new key, Tab, picks the next one.
- T still tracks: the selected enemy, then the runway, then nothing.
- HUD: full frame, distance and health bar on the selected enemy, a small plain mark on the others. Nothing passes the edge of the glass.
- Radar and map show all of them, the selected one marked.
- Models: all enemies are of one type and share its geometry and textures, so extra jets cost little memory.
- Sound: engine of the nearest enemy only, gun of whichever is firing, and the buzz if any of them is behind you.

## Step C: balance and checks
- Simulated fights on Node for each level and group size: the same result every run, no enemies colliding, never two pressing at once.
- Tests for waves, refills, selection, hits on the right jet, saved settings and HUD edges. The existing tests stay green.
- Playwright: 3 enemies from chase and cockpit views, frame rate against 1 enemy (target 60 FPS), restart, jet change, mode change.
- Then I update `CLAUDE.md`, give you the controls, and Layer 3 is ready for your approval.

## Left out unless you want it
- Enemy rockets: only you have them now. I suggest keeping it so, since several enemies are already harder.
- Friendly wingmen (they fit Layer 5, missions), mixed enemy types (more memory), guided missiles.

## Please decide, or I use the first choice
- Most enemies: 3, or only 2?
- Refill after the whole group, or after every kill as now?
- Enemies take turns attacking, or all attack at once on Hard?
