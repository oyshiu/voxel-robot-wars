# Voxel Robot Wars

Browser game about building combat robots from stretchable parts and testing them with real physics.

- `src/`: version 2, the robot editor, physics and test arena
  - `model.js`: grid, materials, motors, hinges and wheels, what is attached to what
  - `parts.js`: frames and stretchable parts, how they turn into cells, symmetry, saving, example robots
  - `sim.js`: physics, damage and breaking; runs without a screen
  - `editor.js`, `arena.js`, `voxels.js`, `main.js`, `index.html`: what you see
- `shapes/`: the newest direction, robots from real shapes instead of cells; its own editor, physics and arena
  - `roster.js`, `picker.js`: the ready-built robots and the screen for choosing one (`npm run fights -- --roster` fights them)
  - `parts.js`: every part, how parts sit on each other, symmetry, ready-made weapons, example robots, saving
  - `geom.js`, `check.js`: solid shapes and cutting them into chunks; warnings about a robot and which of its moving parts can hit the robot itself
  - `links.js`: which chunks touch each other. When one breaks, `prune` in `sim.js` lets everything fall off that is no longer connected to the core or to the motor or hinge that carries it
  - A robot is out when its core (the frame) breaks, or after ten seconds without being able to drive. Core health: `coreHealth` in `materials.js`
  - A robot that was thrown, punched or carried also takes core damage when it lands or meets a wall, so lifters, flippers, grabbers and pushers can finish a fight. Limits per throw: `LANDING` in `sim.js`
  - `livery.js`: each robot's colours and pattern (looks only). `view.js` bakes them, worn edges and bolts into one mesh per part
  - `sim.js`, `arena.js`, `dummy.js`: physics, damage, the test arena and the crash dummy
  - `editor.js`, `view.js`, `main.js`, `index.html`: what you see
  - `jaws.js`: how grabbers and crushers take hold, bite and let go. A mover either spins (`motor`), swings (`hinge`, which can swing, flip, crush or grab) or punches (`slide`); see `move` in `TYPES` and `ACTS` in `parts.js`
  - `traps.js`: the arena traps, what an arena is made of, and how the computer driver gets round them. `trapview.js` draws them, `maker.js` is the arena editor. A simulator without an arena does not touch any of it
  - `pilot.js`, `share.js`: drives a robot by itself; robots as a text code to share or back up
  - `match.js`: the rules of a 3-round match as plain data: picks, counter-picks, the secret round, the referee, and `play()`, which runs a match between any two players and any way of fighting. It knows nothing about screens or who controls a side. `summary()` is what a finished match reports; `finish` in `main.js` receives it
  - `coach.js`, `matchups.js`: which robots the computer brings and sends in, and the test fights it learned that from
  - `matchview.js`: the screens of a match
  - `pieces.js`: the pieces players earn, what a robot needs from them, what a finished match pays, and the saved collection. Only matches ask for pieces; the workshop, test drives and practice matches have everything open. A new kind of part or weapon that players should earn gets an entry in `PIECES`
- `tools/fights.mjs`: the fight simulator
- `v0/`: the first prototype, kept playable
- `test/`: automated checks of the physics and the example robots

## Commands

- `npm install`, then `npm run build` writes the whole game to `dist/index.html`. Open that file in a browser.
- `npm run build:shapes` builds the shapes version to `shapes/dist/index.html`.
- `npm run build:v0` builds the old version to `v0/dist/index.html`.
- `npm test` runs the checks.
- `npm run fights` lets the example robots of the shapes version fight each other and shows who wins. Add `-- --weapons` to compare every ready-made weapon on the same frame. Add `--wedge` too to give every open nose a wedge. Run them after adding or changing a part. Add `-- --arena classic` to fight in an arena with traps.
- `npm run matchups` fights the ready-built robots and writes `matchups.js`. Run it after tuning robots or weapons, or the computer picks by old results.
- `npm run speed` measures one heavy fight against a budget for a mid-range phone. Add `-- --page` after a build to also count what there is to draw. Add `-- --traps` for an arena full of traps. Run it after changing the physics or the look.
- `npm run hits` checks that what you see is what happens: weapons drawn inside the other robot without a hit, how deep they get, and hits where nothing touches. Add `-- --examples` for the example robots.
- `npm run online` checks what online play needs: the same fight has to end exactly the same in Node and in Chromium, and two copies that only send each other their controls over a bad connection have to stay the same. Run it after changing the physics. Add `-- --as-is` to use the browser's own `Math`, which shows why `tools/samemath.js` is needed. `tools/lockstep.js` is the trial version of the connection rules.

## Tuning

Material weight, strength and grip are in `MATERIALS` and part weights in `DEVICES`, both in `src/model.js`.
The arena sliders multiply the values in `TUNE` in `src/sim.js`.
