# Map editor

A tile map editor for the platformer. It runs on your own computer, not on the PS2. `copy-game.sh` never copies `tools/`. Only the maps it saves to `assets/maps/` go to the PS2.

## Run it

Needs Node.js 18 or later, with no packages to install. From the project root:

```sh
node tools/map-editor/server.mjs
```

Then open http://localhost:8080/. Set `PORT=9000` in front of the command to use another port. The server only listens on this machine.

## Using it

Pick a tile in the palette on the left and paint on the grid. The map has two layers:

- **Main**: the level itself. Every tile here is solid in the game. Only terrain and platforms are obstacles.
- **Back**: scenery drawn behind it, with no collision. Decorations (the **ice**, **christmas** and **christmas tiles** sections) can only go here: picking one switches to Back, and painting one on Main is refused. Picking terrain or a platform switches to Main.

The layer you aren't editing is dimmed. Turn that off with "Dim other layer".

The palette only offers tiles whose PNG is still in `assets/pixel-platformer/<category>/`. To drop a tile, delete its PNG and reload the page. If a loaded map uses a deleted tile, those cells are cleared and the map is marked unsaved, so the change reaches the file only when you save.

| Action | Mouse / key |
|---|---|
| Brush: paint, right-drag to erase | B |
| Rect: fill a rectangle, right-drag to clear one | R |
| Eraser | E |
| Place player 1 / player 2 start, right-click removes it | 1 / 2 |
| Pick the tile under the cursor | Middle-click or Alt+click |
| Switch layer | L |
| Undo / redo | Ctrl+Z / Ctrl+Shift+Z |
| Save | Ctrl+S |
| Zoom | + / − |
| Grid on/off | G |

A start has to go on a cell with no main-layer tile, because those tiles are solid in the game. The editor refuses a start placed on one. If you later paint a main-layer tile over a start, the start gets a red outline and the status bar warns about it.

Resize keeps the bottom-left corner in place, so rows are added or removed at the top.

Sprites bigger or smaller than one cell (most Christmas props) are centred on the cell you click and stand on its bottom edge, so click where the prop's base should be. Hanging props (icicles, garlands, ornaments, bells, stockings) hang from the top of the cell instead, so click the cell right under a platform.

The palette's **christmas** and **christmas tiles** sections come from `assets/christmas/spritesheet_all.png`, drawn at 32 px per cell, so a 64×96 pine is 2×3 cells. Animated props (Christmas tree, fireplace, candles, bells, garlands and so on) show their first frame here and animate in the game.

**Pickups** (their own palette section) are collected by touching them in the game and never block anyone. Ornaments come back 15 seconds after being taken; hearts come back next round. Like decorations they go on the Back layer.

| Pickup | Effect |
|---|---|
| Gold ornament | Speed for 5 s: runs 40% faster and reloads in half the time |
| Purple ornament | The snowballs in hand turn to poison: 20% less damage on hit, then 2 damage a second for 5 s |
| Red ornament | The snowballs in hand turn to fire, the same as poison |
| Heart | 50 health back, up to 100 |
| Blue and green ornaments | No effect yet |

A new poison or fire hit restarts its 5 seconds. Penguins take double poison damage and snowmen double fire damage. The effects live in `src/pickups.js` and `src/player.js`.

**Background** in the toolbar picks an image from `assets/backgrounds/` to draw behind the level; "sky colour" means none. Each background there is one scene's parallax layers flattened into a single 576×324 image.

## Map format

Maps are saved as `assets/maps/<name>.json`:

```json
{
  "version": 1,
  "tileSize": 16,
  "width": 40,
  "height": 15,
  "spritesheet": "assets/pixel-platformer/spritesheet.json",
  "background": "assets/backgrounds/winter6.png",
  "palette": ["snowdirt_top", "snowdirt_center", "xmas/christmas_tree_f0"],
  "spawns": { "player1": { "x": 2, "y": 12 }, "player2": null },
  "layers": {
    "back": [[0, 0, 0], ...],
    "main": [[0, 1, 1], ...]
  }
}
```

- `layers.<name>[y][x]` is a row-major grid of numbers: `0` is empty and `n` is `palette[n - 1]`.
- Rows run top to bottom, and cell `(x, y)` covers pixels `x * tileSize` to `(x + 1) * tileSize`.
- `background` is an image path, or `null` for the plain sky colour.
- Palette entries are frame names in `spritesheet.json`, or `xmas/<name>` for sprites in `assets/christmas/spritesheet_all.json`. Each frame there has its position on `spritesheet.png` (`x`, `y`, `w`, `h`) and a `category` (`terrain`, `platforms`, `hazards` and so on).
- `spawns` holds cell positions, or `null` when a start isn't placed. The game starts each player at the top-left of their cell, and unplaced starts default to the bottom-left of the level.
- In the game (`src/level.js`), every main-layer tile is solid and the back layer has no collision. Main-layer `glacier_*` tiles (glacier terrain and platforms) are also slippery ice.

In the game, a map can be loaded with `JSON.parse(std.loadFile("assets/maps/level1.json"))`.
