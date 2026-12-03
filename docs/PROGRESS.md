# Progress log

A running record of what was built, what was measured, and what was learned. Newest first.

---

## 2026-12-03 — An ending

**Built.** When the fourth mission completes, the run ends on a card: time, experience, abilities earned, people knocked out, distance travelled, and two buttons — run it again, or stay in the world. Restarting clears the save and rebuilds the run; staying closes the card and leaves the world live.

**Why.** The four missions ran out and nothing happened. A game that does not acknowledge its own end is a demo.

**Measured.** Card renders with live stats (`0:11`, `1 / 5` abilities), "Stay in the world" closes it and the world keeps running, no page errors.

---

## 2026-12-03 — The game explains itself

**Built.** An ability bar: five slots, always on screen, showing what you hold, what is selected, what is on cooldown and what is still locked — with one line of plain description above it. Each ability carries a `description` written in the player's words rather than the system's, and a `short` name that fits a 78 px slot.

**Why.** Five abilities, one HUD row and no explanation. The first thing a new player asks is "what does this do", and the game had no answer.

**Found.** Two layout faults in the first pass: the bar sat on top of the help line, and `Kinetic Blast` truncated to `Kinetic B…` in every slot. Names are shortened, the bar lifted, and the truncated "· locked" suffix replaced with a dashed border that reads at a glance.

**Measured.** At boot: slot 1 `Blast` selected, four slots dashed and dimmed, description reading *"Kinetic Blast — A tight cone of force. Shoves crates and staggers people."* No page errors.

---

## 2026-12-03 — Progress survives a reload

**Built.** The save schema goes to v2 and carries what actually matters: finished missions, experience, abilities earned, time of day, weather and health. On boot the run is replayed — missions restored to the right index, abilities re-granted, the clock set to where it was. A v1 save loads as a fresh run, which is the honest reading of "this save predates progress".

**Why.** The save held position and settings but not progress, so a reload put the player back at First Contact with every power locked. The one thing worth persisting was the one thing not persisted.

**Measured.** Complete First Contact → 120 XP, 2 abilities. Save, reload: **completed `[first-contact]`, 120 XP, 2 abilities, active mission "Hold the Line"**.

---

## 2026-12-03 — Comfort

**Built.**

- **Camera** sits further back (8.6 m, was 6.8) and zooms on the wheel, clamped 3.5–16 m.
- **HUD folds.** `H` toggles the debug panel; it starts collapsed on narrow screens and coarse pointers. When it is folded, a one-line strip keeps the three things a player actually needs: health, where to go, and what is in hand.
- **Restart** on `R`: clears the save, returns to the spawn point, resets missions and relocks the powers, re-homes the crowd. No reload.
- Mobile HUD sizing: smaller type, narrower panel, wrapped help bar.

**Found.** The strip rendered but never updated — the update block was inserted before a `profiler.update(` call that the file writes across two lines, so the match silently failed. It now updates from the frame.

**Measured.** Desktop: HUD open, 30 draw calls. Mobile (390×760): HUD collapsed, strip reads `100 · First Contact 38 m · Kinetic Blast`, touch stick present. Restart returns missions to First Contact, XP 0, 1 power, 100 HP.

---

## 2026-12-03 — Combat feel

**Built.**

- **Dodge** on `X`: a 15 m/s burst along the current heading with 0.35 s of invulnerability and a 0.9 s cooldown. The one defensive move the player has.
- **Knockback on the player**: a hit shoves you away from the attacker and lifts you slightly, through a new `push` on both simulation cores.
- **Camera shake** on damage and on a dodge, applied after the camera lerp so it can never accumulate into a permanent offset.
- **Damage vignette**: a red edge flash, one DOM element whose opacity is pulsed.
- **NPC stagger**: anything caught in a blast is staggered for 0.25–0.8 s by distance and cannot swing while staggered; its speed drops to a quarter.

**Found, three layers deep.**

- `KeyX` was never added to `keyToBit`, so the dodge bit never entered the mask. The branch existed and could never run.
- The WASM package in `public/wasm` predates the new `push` export on a clean checkout, so the shove was silently dropped. The call is guarded now — a missing push is a missing shove, not a broken frame — and CI rebuilds the module.
- The first test window was shorter than a single frame on this software renderer, so a working dodge looked like a dead one.

**Verified.** `dodges: 1`, mask bit `256` present, and the player lifted 0.9 m off the `push` — the vertical component is the unambiguous proof the shove reached the physics body.

---

## 2026-12-03 — Steering

**Built.** Context steering replaces the axis-retry: seven candidate headings probed 3.5–5 m ahead, walkable ones scored by how much closer they get to the player minus a penalty for deviating from the desired direction. A crowd now flows around water instead of stalling at the edge of it.

**Found while testing.** The crowd re-homed from the *rendered* position, which lerps across the map during a teleport — so a jump put the population a hundred metres off the destination. It re-homes from the authoritative physics position now.

**Measured.** Player dropped at a shoreline, crowd re-homed 4–33 m out, one shockwave to alert them, 22 seconds: distances closed to **0–29 m**, seven of eight alerted, **zero** below the waterline.

---

## 2026-12-03 — The crowd uses the terrain

**Built.**

- NPCs test the ground before they take a step: below the shoreline or steeper than 1.1 rise-over-run is refused, with an axis-by-axis retry before they turn away. Uphill costs speed; downhill does not pay it back.
- Nobody sinks below the waterline, even when a blast throws them there.
- The crowd re-homes when the player travels more than 220 m from its centre, so a player three kilometres out does not find an empty world.

**Why.** The population was fixed at construction around the spawn point and walked through water and up cliffs at the same speed. Both were invisible until you went somewhere.

**Measured.** Player dropped at a shoreline: 8 NPCs re-homed around them, **0 below the waterline**, all standing at 2.1–2.5 m on walkable ground. No page errors.

---

## 2026-12-03 — A marker in the world

**Built.** The active objective now has a beacon: a column of light at the marker with a turning ring at its base, both additive and depth-write-free so it reads through foliage without occluding anything. It fades out as the player arrives, so it does not wash the screen at the moment they reach it.

**Why.** A number in the corner of the HUD tells you how far. A column of light tells you where. One of those is a game explaining itself; the other is a game asking you to read.

**Measured.** Beacon visible at the active objective (38 m ahead), 32 draw calls against a 50 budget, no page errors.

---

## 2026-12-03 — The mix follows the world

**Built.**

- Two more beds: `rain` (noise with the bottom taken out) and `snow` (the same noise through a much heavier filter, which reads as quiet rather than wet).
- The bed is a function of the world rather than a constant per scene: storm → rain at full level, rain → rain, snow → snow, clear → wind that gets louder with altitude, because there is less in the way.
- `setBedLevel` ramps a running bed instead of restarting it, so a change of altitude does not restart the loop.
- Sound occlusion is wired: `sfx.occludeTest` casts through the query world, so anything behind terrain arrives duller and quieter.

**Why.** The engine had an occlusion path and a tension-driven pad, but the beds were fixed per scene, so rain sounded identical on an exposed ridge and under trees.

**Measured.** Bed follows the weather: clear → `wind`, rain → `rain`, storm → `rain`, snow → `snow`. No page errors.

---

## 2026-12-03 — Weather is a lighting condition

**Built.** Weather now grades the light rather than only the fog. Cloud is treated as a diffuser: the key drops and greys, the sky fill comes up to carry the scene, exposure comes down, and the sky dome and fog are tinted towards the weather's own colour.

**Why.** A storm previously greyed the fog and left the sun blazing through it at full intensity, under a blue sky. The illusion broke at exactly the moment it mattered.

**Measured.** Clear, overcast and storm captured at noon: the key falls 2.25 → 0.95 → 0.27, shadows fade out through the sequence, and the storm sky reads overcast rather than blue. No page errors.

---

## 2026-12-02 — Grading the day

**Built.** The day is graded from a table of keyframes rather than a chain of lerps: night, pre-dawn, sunrise, golden hour, morning, noon, afternoon, golden hour, dusk, blue hour. Each row carries a sun colour, a key intensity, a sky colour and an exposure, and everything between rows is smoothstepped. `?setTime` on the debug surface jumps to any moment.

**Found by looking.** The first pass made golden hour and night unusable — nearly black with a warm smudge on the horizon. Two fixes: the fill light was following daylight down to almost nothing, and the night key was so dim there was no moonlight. The fill now has a floor and the night key carries a cool moon.

**Measured.** Four moments captured: noon, golden hour, dusk, night — all legible, no page errors.

---

## 2026-12-02 — Light

**Built.** The key light sits lower — its vertical component is damped so the sun tops out around 45° instead of passing overhead — and it is neutral at noon and warm at the horizon rather than permanently warm. The hemisphere light is stronger and its ground colour is warm, because the terrain is: a cold bounce made every downward-facing surface read as dead. Rock was nudged warmer and exposure raised slightly.

**Why.** A high, warm sun lights every slope almost equally. The terrain had no form because nothing on it was in shadow.

**Measured.** 33 draw calls against a 50 budget · 60 K triangles · shading gradients now visible across every hillside in the frame.

---

## 2026-12-02 — Readability

**Built.**

- One shadow map, cast by the sun, with a frustum tight around the player and the camera following them. This was the single biggest thing missing: without it every surface sat in one lighting band and the world read as grey.
- Shadow budget by preset — 512 on low, 1024 on medium, 2048 on high — because a 512 map over 40 m is cheap and a 2048 map over 80 m is not.
- Per-instance tint on the scatter, so 400 trees are not one flat green.
- `?quality=low|medium|high` overrides everything, for reviewing a specific path without clearing storage.

**Found by looking.** Trees floated in the sky beyond the streamed terrain: the scatter radius was wider than the chunks that had loaded. It is now capped inside the first ring.

**Measured.** Shadows on the low preset: 31 draw calls against a 50 budget, 59 K triangles, no page errors.

---

## 2026-12-02 — Objective flow

**Built.**

- Abilities are earned, not given: you start with Kinetic Blast and one unlocked slot. Each mission unlocks one power — First Contact gives Cryo Field, Hold the Line gives Shockwave, Clear the Square gives Telekinesis, Above It All gives Flight Burst.
- The HUD objective carries a **distance to the marker** for placed objectives, and a percentage for timed or counted ones.
- XP accumulates and is shown against the power count, so progress is visible without a menu.
- A locked power cannot be selected or cast; cycling skips it.
- The first objective moved from 70 m to 38 m from spawn, with a 16 m radius — a ten-second walk, not a hike.

**Measured.** Reaching the marker completed First Contact, granted 120 XP, unlocked Cryo Field (2 of 5 powers available) and advanced to Hold the Line with live progress. No page errors.

---

## 2026-12-02 — A fight, not a diorama

**Built.**

- NPCs have health. A blast damages by distance falloff, flashes the figure white, and puts it on the ground for nine seconds before it gets back up.
- NPCs retaliate. Once alert and close, they swing for 7 damage on a 1.1 s cooldown — the crowd notices you *and then does something about it*.
- The player has health, regenerates only after four seconds without being hit, and respawns at the spawn point when it reaches zero.
- A `defeat-count` mission trigger, so knocking people down is a mission objective rather than a side effect.
- Hurt and down voices in the synthesiser.

**Found while testing.** No NPC ever landed a hit: the alert threshold was fine, but an investigating NPC walked at base speed, so it never closed the distance. Investigating now moves at 1.7×.

**Measured.** One shockwave: 8 of 8 alerted, 1 knocked out · crowd closed in and took the player from 100 to **86** HP over twenty seconds · attack state (`4`) observed · no page errors.

---

## 2026-12-02 — Powers reach the crowd

**Built.** A cast now lands on NPCs as well as crates: everyone inside the radius is thrown outward with a decaying knockback and every survivor's alert jumps to maximum. NPCs also bob with a walk cycle instead of gliding across the ground.

**Why it mattered.** Until now a shockwave moved crates and left the crowd standing in it. The powers were weather, not weapons.

**Measured.** One shockwave took the crowd from **2 of 8 alerted to 8 of 8** · 4 000 particles · no page errors.

---

## 2026-12-02 — Play-test fixes

Four things reported, three sign errors and one design mistake:

| Report | Cause | Fix |
| :--- | :--- | :--- |
| Character stares at the camera | visor built at `z = +0.155`; the camera is at +Z | visor moved to -Z |
| Movement feels reversed | same cause — the figure slid away while facing the lens | fixed by the same change |
| Lean tips backwards | positive X rotation tips the top towards +Z | lean applied negative |
| Flight does not work | `F` was a key you had to hold | flight is a toggle |
| Flight pose wrong | arms rotated towards -Z, i.e. forward | swept back with a negative rotation |

The convention is now written down in DECISIONS D15: the figure faces -Z, the camera sits at +Z, a positive X rotation swings a hanging limb forward.

---

## 2026-12-02 — Ocean: adaptive rate

**Built.** The update rate adapts to the machine: if an inversion costs more than 3 ms the rate halves, down to 6 Hz, and climbs back when there is headroom. The spectrum size now follows the quality preset — 32² low, 64² medium, 128² high.

**Why not the compute shader.** The next step in the Blueprint is a GPU transform, and it cannot be built here: this environment has no WebGPU adapter (`No available adapters` on every run), so a compute path would be code that had never executed. Shipping it as the default would risk breaking the sea on the machines that *do* have WebGPU, in exchange for a speed-up that cannot be measured. The CPU path that actually runs was hardened instead.

**Measured.** Rate fell 15 Hz → 7.5 Hz under load and recovered · no page errors.

---

## 2026-12-02 — Ocean: FFT

**Built.** A Phillips spectrum evolved in time and inverted by a 2D FFT into a height field. The plane is displaced from that field each update with normals from neighbouring heights; choppy displacement comes from the height gradient. 64² on low, 128² on high, updated at 15–20 Hz.

**Fixed, all three found by looking at a screenshot or a number:**

- the sea was perfectly flat — the transform's normalisation left the field at 1e-5 m, so the output is now normalised to a target peak;
- the update cost 16 ms — three transforms and 21 000 bilinear samples became one transform and direct indexing, at 2.2 ms;
- the sea ended in mid-air at the horizon — the tile is now 1 500 m against a 620 m view distance.

**Measured.** 2.2–2.5 ms per update · 0.3–0.5 ms amortised per frame · height −0.89 to +0.94 m · no page errors.

---

## 2026-12-02 — Ocean: a displaced wave field

**Built.** Four crossing wave trains displace the surface in the vertex shader; the normal is the analytic derivative of the same four, so lighting follows the shape. Foam on the crests only, deep-to-shallow colour by height, and the mesh follows the player while the waves stay anchored to world coordinates.

**Fixed by looking.** Foam covered the whole sea (threshold at half the wave height); the whole world was blown out (sun 2.35 + exposure 1.05 on 0.28 grey rock). Both were only visible in a screenshot.

**Measured.** 0.00 ms of CPU per frame — it is all vertex work · 128² to 240² quads by preset · draw calls 19–20 · 93 K triangles.

---

## 2026-12-02 — Batch 2 remainder: scatter

**Built.** 630 conifers and rocks placed by rejection sampling on the same height function the renderer draws and the physics worker collides against: no tree floats, none grows in the sea, none grows on a cliff. Two draw calls. Rebuilt when the player travels 120 m.

**Learned.** `@three.ez/instanced-mesh` — the dependency the Blueprint named for exactly this job — throws on every instance under the node renderer, because it patches WebGL shader source that node materials do not have. It took the whole scene down. Replaced with stock `InstancedMesh`; the loss is per-instance culling, recorded as DECISIONS D13.

**Measured.** 405 trees + 225 rocks · 2 draw calls · 28.3 K triangles · 59 ms to build the set · no page errors.

---

## 2026-12-02 — Batch 8, netcode

**Built.**

- `Snapshot` in `crates/apex-net`: 32 bytes, tick, position, velocity, state bits, round-trip tested.
- `set_state` on both simulation cores, so reconciliation can restore velocity as well as position — restoring position alone silently changes where the player is going.
- `NetClient`: input history, prediction, rewind to the acknowledged tick, replay of unacknowledged inputs.
- `LoopbackShard`: a second core in-process with a latency queue and a snapshot cadence, so the whole path is exercised and measurable without a server.
- `?net=1` enables the harness; the HUD reports residual and lead.

**Measured.** Lead 0.72 m at 60 ms · residual 2.5 × 10⁻⁷ m mean, 4.8 × 10⁻⁷ m max over 10 snapshots and 65 inputs.

**Not built.** A hosted shard and delta world sync. The transport is an interface with one implementation; a WebSocket is one more class.

---

## 2026-12-03 — An ending

**Built.** When the fourth mission completes, the run ends on a card: time, experience, abilities earned, people knocked out, distance travelled, and two buttons — run it again, or stay in the world. Restarting clears the save and rebuilds the run; staying closes the card and leaves the world live.

**Why.** The four missions ran out and nothing happened. A game that does not acknowledge its own end is a demo.

**Measured.** Card renders with live stats (`0:11`, `1 / 5` abilities), "Stay in the world" closes it and the world keeps running, no page errors.

---

## 2026-12-03 — The game explains itself

**Built.** An ability bar: five slots, always on screen, showing what you hold, what is selected, what is on cooldown and what is still locked — with one line of plain description above it. Each ability carries a `description` written in the player's words rather than the system's, and a `short` name that fits a 78 px slot.

**Why.** Five abilities, one HUD row and no explanation. The first thing a new player asks is "what does this do", and the game had no answer.

**Found.** Two layout faults in the first pass: the bar sat on top of the help line, and `Kinetic Blast` truncated to `Kinetic B…` in every slot. Names are shortened, the bar lifted, and the truncated "· locked" suffix replaced with a dashed border that reads at a glance.

**Measured.** At boot: slot 1 `Blast` selected, four slots dashed and dimmed, description reading *"Kinetic Blast — A tight cone of force. Shoves crates and staggers people."* No page errors.

---

## 2026-12-03 — Progress survives a reload

**Built.** The save schema goes to v2 and carries what actually matters: finished missions, experience, abilities earned, time of day, weather and health. On boot the run is replayed — missions restored to the right index, abilities re-granted, the clock set to where it was. A v1 save loads as a fresh run, which is the honest reading of "this save predates progress".

**Why.** The save held position and settings but not progress, so a reload put the player back at First Contact with every power locked. The one thing worth persisting was the one thing not persisted.

**Measured.** Complete First Contact → 120 XP, 2 abilities. Save, reload: **completed `[first-contact]`, 120 XP, 2 abilities, active mission "Hold the Line"**.

---

## 2026-12-03 — Comfort

**Built.**

- **Camera** sits further back (8.6 m, was 6.8) and zooms on the wheel, clamped 3.5–16 m.
- **HUD folds.** `H` toggles the debug panel; it starts collapsed on narrow screens and coarse pointers. When it is folded, a one-line strip keeps the three things a player actually needs: health, where to go, and what is in hand.
- **Restart** on `R`: clears the save, returns to the spawn point, resets missions and relocks the powers, re-homes the crowd. No reload.
- Mobile HUD sizing: smaller type, narrower panel, wrapped help bar.

**Found.** The strip rendered but never updated — the update block was inserted before a `profiler.update(` call that the file writes across two lines, so the match silently failed. It now updates from the frame.

**Measured.** Desktop: HUD open, 30 draw calls. Mobile (390×760): HUD collapsed, strip reads `100 · First Contact 38 m · Kinetic Blast`, touch stick present. Restart returns missions to First Contact, XP 0, 1 power, 100 HP.

---

## 2026-12-03 — Combat feel

**Built.**

- **Dodge** on `X`: a 15 m/s burst along the current heading with 0.35 s of invulnerability and a 0.9 s cooldown. The one defensive move the player has.
- **Knockback on the player**: a hit shoves you away from the attacker and lifts you slightly, through a new `push` on both simulation cores.
- **Camera shake** on damage and on a dodge, applied after the camera lerp so it can never accumulate into a permanent offset.
- **Damage vignette**: a red edge flash, one DOM element whose opacity is pulsed.
- **NPC stagger**: anything caught in a blast is staggered for 0.25–0.8 s by distance and cannot swing while staggered; its speed drops to a quarter.

**Found, three layers deep.**

- `KeyX` was never added to `keyToBit`, so the dodge bit never entered the mask. The branch existed and could never run.
- The WASM package in `public/wasm` predates the new `push` export on a clean checkout, so the shove was silently dropped. The call is guarded now — a missing push is a missing shove, not a broken frame — and CI rebuilds the module.
- The first test window was shorter than a single frame on this software renderer, so a working dodge looked like a dead one.

**Verified.** `dodges: 1`, mask bit `256` present, and the player lifted 0.9 m off the `push` — the vertical component is the unambiguous proof the shove reached the physics body.

---

## 2026-12-03 — Steering

**Built.** Context steering replaces the axis-retry: seven candidate headings probed 3.5–5 m ahead, walkable ones scored by how much closer they get to the player minus a penalty for deviating from the desired direction. A crowd now flows around water instead of stalling at the edge of it.

**Found while testing.** The crowd re-homed from the *rendered* position, which lerps across the map during a teleport — so a jump put the population a hundred metres off the destination. It re-homes from the authoritative physics position now.

**Measured.** Player dropped at a shoreline, crowd re-homed 4–33 m out, one shockwave to alert them, 22 seconds: distances closed to **0–29 m**, seven of eight alerted, **zero** below the waterline.

---

## 2026-12-03 — The crowd uses the terrain

**Built.**

- NPCs test the ground before they take a step: below the shoreline or steeper than 1.1 rise-over-run is refused, with an axis-by-axis retry before they turn away. Uphill costs speed; downhill does not pay it back.
- Nobody sinks below the waterline, even when a blast throws them there.
- The crowd re-homes when the player travels more than 220 m from its centre, so a player three kilometres out does not find an empty world.

**Why.** The population was fixed at construction around the spawn point and walked through water and up cliffs at the same speed. Both were invisible until you went somewhere.

**Measured.** Player dropped at a shoreline: 8 NPCs re-homed around them, **0 below the waterline**, all standing at 2.1–2.5 m on walkable ground. No page errors.

---

## 2026-12-03 — A marker in the world

**Built.** The active objective now has a beacon: a column of light at the marker with a turning ring at its base, both additive and depth-write-free so it reads through foliage without occluding anything. It fades out as the player arrives, so it does not wash the screen at the moment they reach it.

**Why.** A number in the corner of the HUD tells you how far. A column of light tells you where. One of those is a game explaining itself; the other is a game asking you to read.

**Measured.** Beacon visible at the active objective (38 m ahead), 32 draw calls against a 50 budget, no page errors.

---

## 2026-12-03 — The mix follows the world

**Built.**

- Two more beds: `rain` (noise with the bottom taken out) and `snow` (the same noise through a much heavier filter, which reads as quiet rather than wet).
- The bed is a function of the world rather than a constant per scene: storm → rain at full level, rain → rain, snow → snow, clear → wind that gets louder with altitude, because there is less in the way.
- `setBedLevel` ramps a running bed instead of restarting it, so a change of altitude does not restart the loop.
- Sound occlusion is wired: `sfx.occludeTest` casts through the query world, so anything behind terrain arrives duller and quieter.

**Why.** The engine had an occlusion path and a tension-driven pad, but the beds were fixed per scene, so rain sounded identical on an exposed ridge and under trees.

**Measured.** Bed follows the weather: clear → `wind`, rain → `rain`, storm → `rain`, snow → `snow`. No page errors.

---

## 2026-12-03 — Weather is a lighting condition

**Built.** Weather now grades the light rather than only the fog. Cloud is treated as a diffuser: the key drops and greys, the sky fill comes up to carry the scene, exposure comes down, and the sky dome and fog are tinted towards the weather's own colour.

**Why.** A storm previously greyed the fog and left the sun blazing through it at full intensity, under a blue sky. The illusion broke at exactly the moment it mattered.

**Measured.** Clear, overcast and storm captured at noon: the key falls 2.25 → 0.95 → 0.27, shadows fade out through the sequence, and the storm sky reads overcast rather than blue. No page errors.

---

## 2026-12-02 — Grading the day

**Built.** The day is graded from a table of keyframes rather than a chain of lerps: night, pre-dawn, sunrise, golden hour, morning, noon, afternoon, golden hour, dusk, blue hour. Each row carries a sun colour, a key intensity, a sky colour and an exposure, and everything between rows is smoothstepped. `?setTime` on the debug surface jumps to any moment.

**Found by looking.** The first pass made golden hour and night unusable — nearly black with a warm smudge on the horizon. Two fixes: the fill light was following daylight down to almost nothing, and the night key was so dim there was no moonlight. The fill now has a floor and the night key carries a cool moon.

**Measured.** Four moments captured: noon, golden hour, dusk, night — all legible, no page errors.

---

## 2026-12-02 — Light

**Built.** The key light sits lower — its vertical component is damped so the sun tops out around 45° instead of passing overhead — and it is neutral at noon and warm at the horizon rather than permanently warm. The hemisphere light is stronger and its ground colour is warm, because the terrain is: a cold bounce made every downward-facing surface read as dead. Rock was nudged warmer and exposure raised slightly.

**Why.** A high, warm sun lights every slope almost equally. The terrain had no form because nothing on it was in shadow.

**Measured.** 33 draw calls against a 50 budget · 60 K triangles · shading gradients now visible across every hillside in the frame.

---

## 2026-12-02 — Readability

**Built.**

- One shadow map, cast by the sun, with a frustum tight around the player and the camera following them. This was the single biggest thing missing: without it every surface sat in one lighting band and the world read as grey.
- Shadow budget by preset — 512 on low, 1024 on medium, 2048 on high — because a 512 map over 40 m is cheap and a 2048 map over 80 m is not.
- Per-instance tint on the scatter, so 400 trees are not one flat green.
- `?quality=low|medium|high` overrides everything, for reviewing a specific path without clearing storage.

**Found by looking.** Trees floated in the sky beyond the streamed terrain: the scatter radius was wider than the chunks that had loaded. It is now capped inside the first ring.

**Measured.** Shadows on the low preset: 31 draw calls against a 50 budget, 59 K triangles, no page errors.

---

## 2026-12-02 — Objective flow

**Built.**

- Abilities are earned, not given: you start with Kinetic Blast and one unlocked slot. Each mission unlocks one power — First Contact gives Cryo Field, Hold the Line gives Shockwave, Clear the Square gives Telekinesis, Above It All gives Flight Burst.
- The HUD objective carries a **distance to the marker** for placed objectives, and a percentage for timed or counted ones.
- XP accumulates and is shown against the power count, so progress is visible without a menu.
- A locked power cannot be selected or cast; cycling skips it.
- The first objective moved from 70 m to 38 m from spawn, with a 16 m radius — a ten-second walk, not a hike.

**Measured.** Reaching the marker completed First Contact, granted 120 XP, unlocked Cryo Field (2 of 5 powers available) and advanced to Hold the Line with live progress. No page errors.

---

## 2026-12-02 — A fight, not a diorama

**Built.**

- NPCs have health. A blast damages by distance falloff, flashes the figure white, and puts it on the ground for nine seconds before it gets back up.
- NPCs retaliate. Once alert and close, they swing for 7 damage on a 1.1 s cooldown — the crowd notices you *and then does something about it*.
- The player has health, regenerates only after four seconds without being hit, and respawns at the spawn point when it reaches zero.
- A `defeat-count` mission trigger, so knocking people down is a mission objective rather than a side effect.
- Hurt and down voices in the synthesiser.

**Found while testing.** No NPC ever landed a hit: the alert threshold was fine, but an investigating NPC walked at base speed, so it never closed the distance. Investigating now moves at 1.7×.

**Measured.** One shockwave: 8 of 8 alerted, 1 knocked out · crowd closed in and took the player from 100 to **86** HP over twenty seconds · attack state (`4`) observed · no page errors.

---

## 2026-12-02 — Powers reach the crowd

**Built.** A cast now lands on NPCs as well as crates: everyone inside the radius is thrown outward with a decaying knockback and every survivor's alert jumps to maximum. NPCs also bob with a walk cycle instead of gliding across the ground.

**Why it mattered.** Until now a shockwave moved crates and left the crowd standing in it. The powers were weather, not weapons.

**Measured.** One shockwave took the crowd from **2 of 8 alerted to 8 of 8** · 4 000 particles · no page errors.

---

## 2026-12-02 — Play-test fixes

Four things reported, three sign errors and one design mistake:

| Report | Cause | Fix |
| :--- | :--- | :--- |
| Character stares at the camera | visor built at `z = +0.155`; the camera is at +Z | visor moved to -Z |
| Movement feels reversed | same cause — the figure slid away while facing the lens | fixed by the same change |
| Lean tips backwards | positive X rotation tips the top towards +Z | lean applied negative |
| Flight does not work | `F` was a key you had to hold | flight is a toggle |
| Flight pose wrong | arms rotated towards -Z, i.e. forward | swept back with a negative rotation |

The convention is now written down in DECISIONS D15: the figure faces -Z, the camera sits at +Z, a positive X rotation swings a hanging limb forward.

---

## 2026-12-02 — Ocean: adaptive rate

**Built.** The update rate adapts to the machine: if an inversion costs more than 3 ms the rate halves, down to 6 Hz, and climbs back when there is headroom. The spectrum size now follows the quality preset — 32² low, 64² medium, 128² high.

**Why not the compute shader.** The next step in the Blueprint is a GPU transform, and it cannot be built here: this environment has no WebGPU adapter (`No available adapters` on every run), so a compute path would be code that had never executed. Shipping it as the default would risk breaking the sea on the machines that *do* have WebGPU, in exchange for a speed-up that cannot be measured. The CPU path that actually runs was hardened instead.

**Measured.** Rate fell 15 Hz → 7.5 Hz under load and recovered · no page errors.

---

## 2026-12-02 — Ocean: FFT

**Built.** A Phillips spectrum evolved in time and inverted by a 2D FFT into a height field. The plane is displaced from that field each update with normals from neighbouring heights; choppy displacement comes from the height gradient. 64² on low, 128² on high, updated at 15–20 Hz.

**Fixed, all three found by looking at a screenshot or a number:**

- the sea was perfectly flat — the transform's normalisation left the field at 1e-5 m, so the output is now normalised to a target peak;
- the update cost 16 ms — three transforms and 21 000 bilinear samples became one transform and direct indexing, at 2.2 ms;
- the sea ended in mid-air at the horizon — the tile is now 1 500 m against a 620 m view distance.

**Measured.** 2.2–2.5 ms per update · 0.3–0.5 ms amortised per frame · height −0.89 to +0.94 m · no page errors.

---

## 2026-12-02 — Ocean: a displaced wave field

**Built.** Four crossing wave trains displace the surface in the vertex shader; the normal is the analytic derivative of the same four, so lighting follows the shape. Foam on the crests only, deep-to-shallow colour by height, and the mesh follows the player while the waves stay anchored to world coordinates.

**Fixed by looking.** Foam covered the whole sea (threshold at half the wave height); the whole world was blown out (sun 2.35 + exposure 1.05 on 0.28 grey rock). Both were only visible in a screenshot.

**Measured.** 0.00 ms of CPU per frame — it is all vertex work · 128² to 240² quads by preset · draw calls 19–20 · 93 K triangles.

---

## 2026-12-02 — Batch 2 remainder: scatter

**Built.** 630 conifers and rocks placed by rejection sampling on the same height function the renderer draws and the physics worker collides against: no tree floats, none grows in the sea, none grows on a cliff. Two draw calls. Rebuilt when the player travels 120 m.

**Learned.** `@three.ez/instanced-mesh` — the dependency the Blueprint named for exactly this job — throws on every instance under the node renderer, because it patches WebGL shader source that node materials do not have. It took the whole scene down. Replaced with stock `InstancedMesh`; the loss is per-instance culling, recorded as DECISIONS D13.

**Measured.** 405 trees + 225 rocks · 2 draw calls · 28.3 K triangles · 59 ms to build the set · no page errors.

---

## 2026-12-02 — Batch 8, netcode

**Built.**

- `Snapshot` in `crates/apex-net`: 32 bytes, tick, position, velocity, state bits, round-trip tested.
- `set_state` on both simulation cores, so reconciliation can restore velocity as well as position — restoring position alone silently changes where the player is going.
- `NetClient`: input history, prediction, rewind to the acknowledged tick, replay of unacknowledged inputs.
- `LoopbackShard`: a second core in-process with a latency queue and a snapshot cadence, so the whole path is exercised and measurable without a server.
- `?net=1` enables the harness; the HUD reports residual and lead.

**Measured.** Lead 0.72 m at 60 ms · residual 2.5 × 10⁻⁷ m mean, 4.8 × 10⁻⁷ m max over 10 snapshots and 65 inputs.

**Not built.** A hosted shard and delta world sync. The transport is an interface with one implementation; a WebSocket is one more class.

---

## 2026-12-02 — Batch 7, content and NPCs

**Built.**

- `crates/apex-ai`: an NPC decision machine and a world director, both pure and both tested — sight range, attack range, flee threshold, alert decay, and the director's spawn curve all have unit tests.
- Exported through the same WASM binary as the simulation core, with a TypeScript mirror for clean clones.
- 8–16 NPCs in a single `InstancedMesh` — one draw call for the whole settlement — moving on the terrain with turn-rate-limited headings.
- Missions: four, data-driven, evaluated by trigger (`enter-radius`, `survive-seconds`, `reach-altitude`, `alert-npcs`) with live progress in the HUD.
- Director wired to audio tension, so the mix follows how much trouble the player is in.

**Measured.** AI 0.68 ms for 8 NPCs · 5 of 8 alerted while walking through the settlement · draw calls 21–26 · no page errors.

**Fixed.** Boot time was reported as time-since-load rather than time-to-ready, so it climbed forever; it is now captured once when the loop starts.

---

## 2026-12-02 — Batch 6, hardening

**Built.**

- Three quality profiles as a table every system reads, not `isMobile` branches: pixel ratio, terrain view distance, chunk resolution, particle capacity, per-cast ceiling, bloom, weather scale, draw-call budget.
- Auto-detection from pointer type, viewport, device memory and core count, with a saved override on `L`.
- Touch controls: an analogue stick under the left thumb and a drag surface on the right, both feeding the same input bitmask the keyboard feeds.
- `EffectTimings`: per-subsystem stopwatch with an exponential average, surfaced in the HUD as the single worst effect.
- Boot timer, reported in the HUD and over `__APEX.bootMs()`.

**Measured.** Mobile emulation: low preset auto-selected, 17 draw calls against a 50 budget, 11.1 s cold start, every effect under 1 ms.

**Fixed.** Sky cost 1.12 ms → 0.27 ms: `scene.background` was replaced every frame instead of mutated.

---

## 2026-12-02 — Batch 5, atmosphere

**Built.**

- Day/night cycle from a single 0..1 clock, in the shape of `eldervale/DayNight.ts`: sun angle drives light colour, intensity, fog and sky tint.
- Weather with five presets — clear, overcast, rain, storm, snow — driving fog, wind, lightning and a rain rate. Rain is drawn by the same stateless particle pool the powers use, spawned at the terrain height under each drop.
- Sea level: a flat plane with an animated TSL surface, one draw call, following the player.
- Bloom via the node `RenderPipeline` and `BloomNode`, with a documented fallback to a direct render.
- `N` cycles weather; the HUD reports phase, weather and post state.

**Fixed.** The static props were generated around the world origin while the player spawned 430 m away — a cluster of boxes floating on a distant hill. Spawn is now decided once, before the scene and the worker, and everything takes its positions from it.

**Measured.** 25–29 draw calls with bloom and weather · storm spawns ~5 200 drops/s · no page errors.

---

## 2026-12-02 — Batch 4, superpower VFX

**Built.**

- Stateless GPU particle pool: 100 000 particles, each integrated analytically in the vertex shader from origin, velocity, birth and lifetime. No CPU stepping, no readback, and the same code runs on WebGPU and the WebGL2 fallback because there is no compute pass to port.
- Ability runtime over the existing schema: cooldown, energy, regen, selection, and a single cast path that every power goes through.
- Radial impulse in the physics worker: falloff by distance, upward bias for shockwaves, and every body it touches is woken out of sleep first.
- Five powers wired to `1`–`5`, `Q`/`E` to cycle, click to cast.
- HUD rows for power, energy and particles spawned.

**Measured.** 24 000 particles per cast · 108 000 spawned across seven casts · 16–20 draw calls · one shockwave moved 5 of 48 bodies · no page errors.

**Not claimed.** Frame rate and per-effect milliseconds: both are dominated by the software rasteriser here.

---

## 2026-12-02 — Batch 3, character feel

**Built.**

- Coyote time (0.12 s) and jump buffering (0.14 s) in both cores, mirrored exactly and covered by the parity test. A jump pressed a frame early or late now lands.
- Animation state machine: seven named states (`idle`, `walk`, `run`, `sprint`, `air`, `fly`, `land`) cross-faded at 12/s, driven by the state bitmask the core already emits.
- 48 dynamic crates with a 55 m activation radius: woken near the player, slept outside it, with 15% hysteresis so a body on the boundary cannot flicker.
- Jitter meter: per-frame disagreement between rendered and simulated position, with teleports and rebases excluded as discontinuities.

**Measured.** Jitter 1.45 mm sprinting, 2.04 mm flying, peak 8.3 mm · 0 active / 48 sleeping after a 1.5 km teleport · 15 draw calls · no page errors.

**Note on CCD.** Rapier's kinematic character controller resolves movement with a shape cast every step, so at the flight ceiling (26 m/s) the capsule advances 0.43 m per tick — well inside its own radius. Dynamic-body CCD is not needed for the player and is not enabled.

---

## 2026-12-02 — mining pass and persistence

**Read.** 204 repositories scanned; 16 cloned and read in full — `eldervale`, `neon-engine`, `game-kit`, `audio-kit`, `art-kit`, `motion-kit`, `ml-kit`, `frame-kit`, `export-kit`, `ui-kit`, `Hellgate`, `INDIA`, `neon-games`, `aethelgard-rpg-engine`, `dance-fight`, `retro-strike`.

**Adopted.** `eldervale`'s SaveSystem became `src/core/save.ts` — versioned, every field coerced, unreadable blob returns null, a foreign seed keeps settings but drops position. Auto-saves every 15 s, restores on boot, `Backspace` clears.

**Recorded.** `docs/MINING.md`: what was taken, 24 repos queued with target batches, 5 categories rejected with reasons.

---

## 2026-12-02 — landing page, audio, character

**Built.**

- Landing page at `/`, game moved to `/play.html`, multi-page Vite build.
- Audio engine ported from `drsamonline/Hellgate`: master limiter, positional panning with occlusion, a breathing drone, ambient beds. Footsteps are distance-driven, flight swaps the bed, altitude drives the pad.
- Player figure built from primitives — merged body plus four animated limbs, five draw calls — with a gait that follows speed, a flight pose and a lean.
- README rebuilt with badges, screenshots and a sponsor block; docs index added.
- `REPOS.md` now records what was mined from each of the author's repositories and what was rejected, with reasons.

**Measured.** Draw calls 15–19 with character and terrain · 15.3K triangles · no page errors · audio bed starts on the first gesture.

---

## 2026-12-02 — Batch 2, terrain

**Built.**

- `crates/apex-terrain` is now real: seeded fBm with a continent mask, ridged mountains, river valleys, and a biome classifier. Exported through the same WASM binary as the simulation core, so the page loads one module.
- TypeScript mirror of the generator, kept honest by the same pattern as the core.
- Quadtree chunk streamer: chunks double in size with distance, are built nearest-first against a 2.5 ms per-frame budget, and recycle their geometry buffers through a pool.
- Analytic normals from a padded height sample, so chunk boundaries do not crease.
- Floating-origin rebase: at 4 km the world translates under the player, in the renderer and in every Rapier body.
- The physics worker carries a Rapier heightfield that follows the player and is rebuilt when they leave the middle of the region.
- The main-thread query world carries a coarser heightfield for camera pull-in.
- Props are seated on the terrain from the same height function the renderer draws.
- Spawn point chosen by searching outwards for flat, habitable ground.

**Measured.** Draw calls 16–24 with terrain · terrain/physics agreement 0.03–0.34 m · 26 chunks resident after streaming · chunk build 1.3–8 ms of real work.

**Not done.** InstancedMesh2 scatter. It is the one item of Batch 2 still open, and it needs the asset pipeline from Batch 7 to be worth anything beyond boxes on a hill.

---

## 2026-12-02 — Batch 1 complete

**Built.** The rendering spine and the hybrid runtime.

- Vite + TypeScript + Rust/WASM scaffold; `wasm-pack` build script; GitHub Actions that compile the crate and publish the module.
- Fixed-timestep clock at 60 Hz with a spiral-of-death clamp and an interpolation factor for rendering.
- `crates/apex-core`: deterministic simulation core behind `wasm-bindgen`, plus a TypeScript mirror kept honest by a differential parity test.
- Rapier kinematic character controller in a Web Worker: page owns time, worker steps only on request, three steps in flight maximum.
- Renderer capability ladder with a WebGPU adapter probe before any context is claimed.
- TSL ground material, procedurally generated; standard-material fallback if TSL cannot start.
- Deterministic obstacle layout consumed by both the physics worker and the renderer.
- Profiler HUD, metric collector with p50/p95/max, and a headless Chromium smoke test.

**Measured.** CPU 2.8 ms p50 · 7 draw calls typical, 14 worst · 45 colliders · capsule settles at y = 1.015 with no creep · parity delta 5.95e-5 over 600 ticks · WASM core confirmed running in-browser.

**Fixed after measuring, not before.**

- The node renderer's `info.render.calls` is a lifetime counter. The HUD was reporting a number that climbed forever. Now read through `readRenderInfo()`.
- The character sank ~5 cm/s into the floor: gravity was pushing the capsule down every step and the controller translated it by the full amount. Suppressed when grounded.
- A `u32` overflow in `apex-terrain` that only panics under `cargo test`. Caught by CI, invisible on a machine without Rust.

**Deferred.** 60 FPS and mobile cold start need real hardware; no GPU in the measurement environment.

---

## Repo audit — 2026-12-02

Every link in the Blueprint was checked against the GitHub API.

- `KayKit-Game-Assets` **does not exist** as a repository; the packs are on itch.io.
- `aiira-co/three-particles` has **no licence file** — rejected, see DECISIONS D6.
- `larvuz2/physics-character-controller-3d` has **no licence file** — reference only.
- `dimforge/rapier.js` is marked **migrated**; the live package is `@dimforge/rapier3d-compat`.
- `rustwasm/wasm-bindgen` **301-redirects** to the `wasm-bindgen` org.

Full table with stars and licences: [REPOS.md](REPOS.md).
