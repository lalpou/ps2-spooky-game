# AGENTS.md

PS2 game written in JavaScript on AthenaEnv (QuickJS-based PS2 runtime). Entry point is `main.js`, game code lives in `src/`.

## AthenaEnv docs

Local copy of the upstream docs is in `docs/athena/`. Use it instead of guessing APIs or relying on memory: AthenaEnv is niche and its API differs from browser/Node JS.

How to use it:

1. Start at `docs/athena/README.md` (index). It lists every file with a one-line description.
2. Read only the files you need. Do not load the whole folder.
   - Module API (functions, classes, constants): `docs/athena/api/<module>.md`, one file per module (`pads.md`, `screen.md`, `render.md`, `sound.md`, `ode.md`, ...).
   - General concepts, setup, quick start: `docs/athena/overview.md`.
   - `import` / native module loading: `docs/athena/module-system.md`.
   - Tilemaps: `docs/athena/guides/tilemap.md` and `docs/athena/api/tilemap.md`.
   - Native C compilation (`Native.compile`, `Native.struct`): `docs/athena/guides/native-compiler.md`.
   - Building the runtime itself: `docs/athena/guides/building-athena.md`.
3. To find where something is defined, grep: `grep -rn "Pads.update" docs/athena/api`. Module names map to file names in lowercase (`RenderObject module` is `api/renderobject.md`).
4. If a function or constant is not in the docs, say so and check upstream (https://github.com/DanielSant0s/AthenaEnv, sources in `src/js_api/`) before using it. Do not invent API.

## Writing code for AthenaEnv

- Target is a PS2: 32 MB RAM, no browser or Node APIs (no `window`, `document`, `fetch`, `require`). Available globals come from the AthenaEnv modules plus QuickJS `std` and `os`.
- Game loop: either `Screen.display(loopFn)` (auto clear/flip) or manual `Screen.clear()` / `Screen.flip()`. See `docs/athena/api/screen.md` and `api/pads.md` for input polling.
- Memory is tight. Resources like `Image`, `Video` and ODE bodies have `free()` for immediate release; otherwise the garbage collector handles them.

## Map editor

`tools/map-editor/` is a desktop tool (Node + browser) for drawing platformer maps. It never runs on the PS2 and `copy-game.sh` does not copy it, so browser and Node APIs are fine there. The PS2 rules above don't apply to it. It saves maps to `assets/maps/<name>.json`, which the game loads. The format is in `tools/map-editor/README.md`.

## Getting the game onto a PS2

- USB stick: `./copy-game.sh /Volumes/PS2USB` copies the runtime files into `spooky_time/` on the stick.
- ISO: `./build-iso.sh` writes `build/spooky_time.iso` (git-ignored). It runs offline; the image is written by `tools/make-iso.py` (Python standard library only), because `hdiutil` leaves out the `;1` file version suffix and the PS2 BIOS then cannot find the boot file. Names on the disc are upper case, at most 31 characters, and limited to `A-Z 0-9 _ . -`; the script refuses to build otherwise. `SYSTEM.CNF` in the repo root is the disc's boot file and points at `SPKY_000.01`, which is `spooky_time.elf` under a disc-style name; the script does the rename.
- A new top-level file or folder the game needs at runtime must be added to the `include` list in both scripts.
- A disc is read-only, so anything the game writes next to itself (`scores.json`) is not saved when running from ISO.

## Performance and debug logging

- A frame has 20 ms on a PAL console. Native calls from JS (`image.draw`, every `image.startx = ...` setter, `Draw.*`, `Screen.getMode()`) and JS function calls are what cost time, so per-frame loops avoid repeating them: `Level.render` works out screen edges once per grid line and only sets the sheet image's fields when they change.
- Level tiles are drawn by Athena's `TileMap` renderer (one native call for the whole level) when `USE_TILEMAP` in `src/level.js` is true. Set it to false to draw each tile with `image.draw`; both paths put the same sprites in the same places. The docs for `TileMap` are thin, so its buffer layout, colours (128 is unchanged) and pixel offset were read from upstream `src/tile_render.c`, `src/js_api/ath_sprite.c` and `src/vu1/draw_2D_tile_list.vcl`.
- `LOG_ENABLED` in `src/debuglog.js` turns on `debug.log` and the match telemetry. It is off by default because every line is a file write on the USB stick, which alone costs the frame rate. Turn it on only to trace a problem on the console.
- Compare whole numbers, or use `Math.min` / `Math.max`, where a result decides what is drawn or hit: QuickJS on the PS2 gets some comparisons between two non-integer doubles wrong (see `Level.render` and `Pickup.touches`).

## Docs maintenance

- `docs/athena/` was generated from the upstream README and `docs/` on 2026-10-30. Content is verbatim, split per module.
- Do not hand-edit it to add project notes. Put project-specific notes in this file or elsewhere outside `docs/athena/`.
