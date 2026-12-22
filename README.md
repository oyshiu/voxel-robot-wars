# Voxel Robot Wars

Browser game about building combat robots from stretchable parts and testing them with real physics.

- `src/`: version 2, the robot editor, physics and test arena
  - `model.js`: grid, materials, motors, hinges and wheels, what is attached to what
  - `parts.js`: frames and stretchable parts, how they turn into cells, symmetry, saving, example robots
  - `sim.js`: physics, damage and breaking; runs without a screen
  - `editor.js`, `arena.js`, `voxels.js`, `main.js`, `index.html`: what you see
- `shapes/`: the newest direction, robots from real shapes instead of cells; its own editor, physics and arena
  - `parts.js`: every part, how parts sit on each other, symmetry, ready-made weapons, example robots, saving
  - `geom.js`, `check.js`: solid shapes and cutting them into chunks; warnings about a robot and which of its moving parts can hit the robot itself
  - A robot is out when its core (the frame) breaks, or after ten seconds without being able to drive. Core health: `coreHealth` in `materials.js`
  - `sim.js`, `arena.js`, `dummy.js`: physics, damage, the test arena and the crash dummy
  - `editor.js`, `view.js`, `main.js`, `index.html`: what you see
- `v0/`: the first prototype, kept playable
- `test/`: automated checks of the physics and the example robots

## Commands

- `npm install`, then `npm run build` writes the whole game to `dist/index.html`. Open that file in a browser.
- `npm run build:shapes` builds the shapes version to `shapes/dist/index.html`.
- `npm run build:v0` builds the old version to `v0/dist/index.html`.
- `npm test` runs the checks.

## Tuning

Material weight, strength and grip are in `MATERIALS` and part weights in `DEVICES`, both in `src/model.js`.
The arena sliders multiply the values in `TUNE` in `src/sim.js`.
