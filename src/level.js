// A level drawn with tools/map-editor. The file format is described in
// tools/map-editor/README.md. Cells are 1x1 world units, y grows downwards.

<<<<<<< Updated upstream
import { LOG_ENABLED, log } from "./debuglog.js";
=======
import { isLogging } from "./debuglog.js";
>>>>>>> Stashed changes
import { PICKUPS } from "./pickups.js";

/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;
/** Drawn back to front. Every tile on "main" is solid; "back" is scenery without collision. */
const LAYERS = ["back", "main"];
/** Start markers from the editor, in player order. */
const SPAWN_IDS = ["player1", "player2"];
/** Main-layer tiles with names starting with this are slippery ice: the glacier bricks and platforms. */
const ICE_PREFIX = "glacier_";
/** Same sky colour as the map editor, for maps without a background. */
const SKY_COLOR = Color.new(143, 184, 216, 128);
/**
 * Extra sprite sheets besides the map's own. Their sprites are named
 * "<prefix><name>" in a map's palette. Must match SHEETS in tools/map-editor/editor.js.
 */
const EXTRA_SHEETS = [{ prefix: "xmas/", json: "assets/christmas/spritesheet_all.json" }];
/** Sprites that hang from the top of their cell; everything else stands on its bottom. */
const HANGING = /^(?:xmas\/)?(icicles?|garland_|stocking_|bell_)/;

/** @type {Map<string, Map<string, object>>} sprite sheets by JSON path, loaded once and shared by all levels */
const sheetCache = new Map();
/**
 * Sheet images still to be locked in VRAM. Both sheets are drawn interleaved every frame,
 * so locked they aren't evicted and re-uploaded mid-frame. Athena can only lock a texture
 * that is already in VRAM, which happens the first time it's drawn, so they're locked
 * after drawing rather than when loaded. The Christmas sheet is an 8-bit palette PNG
 * (about 230 KB of VRAM instead of 900 KB), so locking it leaves room for the rest.
 * @type {Set<Image>}
 */
const unlockedSheets = new Set();

/**
 * Draws a level's tiles with Athena's TileMap renderer: the tiles sit in one buffer that
 * the PS2's vector unit turns into sprites, so a frame makes one native call for all of
 * them instead of one or more per tile. Set to false to draw every tile with image.draw
 * again, which is also what happens by itself if TileMap can't be set up.
 */
const USE_TILEMAP = true;
/** Sheet images are tinted with this unless told otherwise; 128 per channel leaves them unchanged. */
const NEUTRAL = 128;
let tileMapStarted = false;

/**
 * @typedef {object} LevelTileMap
 * @property {object} instance TileMap.Instance holding the buffer
 * @property {Float32Array} floats the sprite buffer, for positions, sizes and texture coordinates
 * @property {number} step buffer slots per sprite
 * @property {number} X slot of a sprite's x within its step; Y, W, H, U1, V1, U2 and V2 likewise
 */

/**
 * Puts tiles in a TileMap sprite buffer, in drawing order. Texture coordinates and
 * colours are written here once; Level.render writes positions and sizes every frame.
 * @param {{sprite: object}[]} tiles
 * @returns {LevelTileMap | null} null if there is nothing to draw or TileMap isn't in this runtime
 */
function buildTileMap(tiles) {
  const count = tiles.length;
  if (count === 0 || typeof TileMap === "undefined") return null;
  if (!tileMapStarted) {
    TileMap.init();
    tileMapStarted = true;
  }
  const { stride, offsets } = TileMap.layout;
  const buffer = TileMap.SpriteBuffer.create(count);
  const floats = new Float32Array(buffer);
  const ints = new Uint32Array(buffer);
  const step = stride >> 2;
  const slot = (name) => offsets[name] >> 2;
  const map = {
    instance: null, floats, step,
    X: slot("x"), Y: slot("y"), W: slot("w"), H: slot("h"),
    U1: slot("u1"), V1: slot("v1"), U2: slot("u2"), V2: slot("v2"),
  };

  // The blending image.draw uses, so tiles look the same either way.
  const blend = Screen.getParam(Screen.ALPHA_BLEND_EQUATION);
  const blendMode = typeof blend === "number" ? blend : Screen.alphaEquation(blend.a, blend.b, blend.c, blend.d, blend.fix);
  // A material is a run of tiles from the same sheet, so the drawing order stays as it is.
  const textures = [];
  const materials = [];
  let image = null;
  for (let i = 0; i < count; i++) {
    const { sprite } = tiles[i];
    if (sprite.image !== image) {
      image = sprite.image;
      if (!textures.includes(image)) textures.push(image);
      materials.push({ texture_index: textures.indexOf(image), blend_mode: blendMode, end_offset: i });
    }
    materials[materials.length - 1].end_offset = i;
    const at = i * step;
    floats[at + map.U1] = sprite.x;
    floats[at + map.V1] = sprite.y;
    floats[at + map.U2] = sprite.x2;
    floats[at + map.V2] = sprite.y2;
    ints[at + slot("r")] = NEUTRAL;
    ints[at + slot("g")] = NEUTRAL;
    ints[at + slot("b")] = NEUTRAL;
    ints[at + slot("a")] = NEUTRAL;
  }
  const descriptor = new TileMap.Descriptor({ textures, materials });
  map.instance = new TileMap.Instance({ descriptor, spriteBuffer: buffer });
  return map;
}
/** @type {Map<string, Image>} every sprite sheet image by JSON path, for render logging */
const sheetImages = new Map();
/** @type {Map<string, {image: Image, overflowX: number, top: number}>} backgrounds by path, sized to cover the screen */
const backgroundCache = new Map();

/**
 * Loads a sprite sheet once. Handles both the Pixel Platformer format
 * ({meta: {image, tile_size}, frames}) and the Christmas one ({image, grid_px, sprites, animations}).
 * @returns {Map<string, {image: Image, x: number, y: number, w: number, h: number, cw: number, ch: number,
 *   category: string, hanging: boolean, animation: object[] | null, fps: number}>} sprites by palette name
 */
function loadSheet(jsonPath, prefix) {
  if (sheetCache.has(jsonPath)) return sheetCache.get(jsonPath);
  const text = std.loadFile(jsonPath);
  if (!text) throw new Error(`Sprite sheet not found: ${jsonPath}`);
  const sheet = JSON.parse(text);
  // The sheet's image sits next to its JSON file.
  const image = new Image(jsonPath.replace(/[^/]*$/, sheet.meta?.image ?? sheet.image));
  unlockedSheets.add(image);
  sheetImages.set(jsonPath, image);
  const cellPixels = sheet.meta?.tile_size ?? sheet.grid_px;
  const sprites = new Map();
  for (const [name, f] of Object.entries(sheet.frames ?? sheet.sprites)) {
    const key = prefix + name;
    sprites.set(key, {
      image, x: f.x, y: f.y, w: f.w, h: f.h, x2: f.x + f.w, y2: f.y + f.h,
      cw: f.w / cellPixels, ch: f.h / cellPixels,
      category: f.category ?? "", hanging: HANGING.test(key), animation: null, fps: 0,
      name: key, decoration: prefix !== "",
    });
  }
  // An animation plays when its first frame is placed.
  for (const anim of Object.values(sheet.animations ?? {})) {
    const first = sprites.get(prefix + anim.frames[0]);
    if (first) {
      first.animation = anim.frames.map((name) => sprites.get(prefix + name));
      first.fps = anim.fps;
    }
  }
  sheetCache.set(jsonPath, sprites);
  return sprites;
}

/**
 * A sprite from the sheets levels have loaded, by palette name, e.g. "xmas/ornament_red".
 * @returns {object | null} null before any level has loaded its sheets
 */
export function findSprite(name) {
  for (const sprites of sheetCache.values()) {
    const sprite = sprites.get(name);
    if (sprite) return sprite;
  }
  return null;
}

function loadBackground(path) {
  if (!backgroundCache.has(path)) {
    const image = new Image(path);
    // Backgrounds are opaque; 16 bits per pixel halves their video memory.
    if (image.bpp === 24) image.optimize();
    // It's drawn at a size that isn't a whole multiple, so smooth beats blocky here.
    image.filter = LINEAR;
    // Scaled to cover the screen. Nothing else draws this image, so its size is set once.
    const { width, height } = Screen.getMode();
    const scale = Math.max(width / image.width, height / image.height);
    const drawW = Math.ceil(image.width * scale);
    const drawH = Math.ceil(image.height * scale);
    image.width = drawW;
    image.height = drawH;
    backgroundCache.set(path, { image, overflowX: drawW - width, top: Math.round((height - drawH) / 2) });
  }
  return backgroundCache.get(path);
}

/**
 * @typedef {object} RenderStats
 * @property {number} draws tiles drawn
 * @property {number} switches times the drawn sheet changed from the tile before
 * @property {{id: number, name: string, left: number, top: number, width: number, height: number}[]} decorations
 *   drawn sprites from the extra sheets, with their index in Level.tiles and screen rect
 * @property {{x0: number, y0: number, x1: number, y1: number}} area visible world area, for reference
 * @property {{id: number, x: number, y: number, w: number, h: number, tests: boolean[]}[]} culls
 *   every decoration tile with the result of each culling test: left of, right of, above, below the area
 */

/** @returns {string} each sprite sheet's file and whether Athena has it locked in VRAM */
export function describeSheets() {
  return [...sheetImages]
    .map(([path, image]) => `${path.replace(/^.*\//, "")}:${image.locked() ? "locked" : "UNLOCKED"}`)
    .join(" ");
}

export class Level {
  /**
   * @param {string} path e.g. "assets/maps/level1.json"
   * @returns {Level}
   */
  static load(path) {
    const text = std.loadFile(path);
    if (!text) throw new Error(`Level not found: ${path}`);
    return new Level(JSON.parse(text));
  }

  constructor(data) {
    if (data.version !== 1) throw new Error(`Unsupported level version ${data.version}`);
    const { width, height } = data;
    this.width = width;
    this.height = height;
    this.tileSize = data.tileSize;

    const sheets = [loadSheet(data.spritesheet, ""), ...EXTRA_SHEETS.map((s) => loadSheet(s.json, s.prefix))];
    const lookup = (name) => sheets.find((sheet) => sheet.has(name))?.get(name) ?? null;
    // Index n in a layer is palette[n - 1]. Looked up once here so drawing
    // doesn't search the sprite sheets every frame. Unknown names are skipped.
    this.frames = [null, ...data.palette.map(lookup)];
    /** @type {{image: Image, overflowX: number, top: number} | null} drawn behind everything, filling the screen */
    this.background = data.background ? loadBackground(data.background) : null;
    /** @type {number[][][]} back to front, each [y][x] */
    this.layers = LAYERS.map((name) => data.layers[name]).filter(Boolean);

    /** @type {Uint8Array} 1 = solid, row-major */
    this.solid = new Uint8Array(width * height);
    /** @type {Uint8Array} 1 = slippery ice, row-major */
    this.ice = new Uint8Array(width * height);
    const isIceIndex = [false, ...data.palette.map((name) => name.startsWith(ICE_PREFIX))];
    // Pickups are collected rather than drawn as part of the level, and never block anyone.
    const pickupName = [null, ...data.palette.map((name) => (name in PICKUPS ? name : null))];
    const main = data.layers.main ?? [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = main[y]?.[x] ?? 0;
        if (this.frames[index] && !pickupName[index]) this.solid[y * width + x] = 1;
        if (isIceIndex[index]) this.ice[y * width + x] = 1;
      }
    }

    /**
     * Every non-empty tile in drawing order, so drawing doesn't walk the empty cells of each layer.
     * x, y, w, h is where it's drawn, in cells: centred on its cell and standing on the
     * cell's bottom, or hanging from its top. Same as the map editor.
     * @type {{x: number, y: number, w: number, h: number, sprite: object}[]}
     */
    this.tiles = [];
    /**
     * Where each pickup starts, placed like a tile. The world makes the actual pickups
     * from these each round, since a level is loaded once and reused.
     * @type {{name: string, x: number, y: number, w: number, h: number, sprite: object}[]}
     */
    this.pickups = [];
    /**
     * Tiles that exactly fill their cell, by sprite, waiting to go into this.tiles. They
     * can't overlap each other, so within a layer they are drawn sprite by sprite: the
     * sheet image is then set up once per sprite instead of once per tile. Anything of
     * another size may overlap its neighbours, so it keeps its place in the order.
     * @type {Map<object, object[]>}
     */
    const cellTiles = new Map();
    const flushCellTiles = () => {
      for (const group of cellTiles.values()) this.tiles.push(...group);
      cellTiles.clear();
    };
    for (const grid of this.layers) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = grid[y]?.[x] ?? 0;
          const sprite = this.frames[index];
          if (!sprite) continue;
          const left = x + 0.5 - sprite.cw / 2;
          const top = sprite.hanging ? y : y + 1 - sprite.ch;
          const placed = {
            x: left,
            y: top,
            w: sprite.cw,
            h: sprite.ch,
            x2: left + sprite.cw,
            y2: top + sprite.ch,
            col: x,
            row: y,
            fillsCell: sprite.cw === 1 && sprite.ch === 1,
            sprite,
          };
          if (pickupName[index]) {
            this.pickups.push({ name: pickupName[index], ...placed });
          } else if (placed.fillsCell) {
            if (!cellTiles.has(sprite)) cellTiles.set(sprite, []);
            cellTiles.get(sprite).push(placed);
          } else {
            flushCellTiles();
            this.tiles.push(placed);
          }
        }
      }
      flushCellTiles();
    }
    // Drawing reads these instead of the tile objects: typed array reads are much
    // cheaper than property lookups in QuickJS, and this loop is most of a frame.
    const count = this.tiles.length;
    /** @type {object[]} each tile's sprite */
    this.tileSprites = this.tiles.map((tile) => tile.sprite);
    /** Cell column of every tile that exactly fills its cell, -1 for the rest (props of other sizes). */
    this.tileCol = new Int16Array(count);
    this.tileRow = new Int16Array(count);
    for (let i = 0; i < count; i++) {
      const tile = this.tiles[i];
      this.tileCol[i] = tile.fillsCell ? tile.col : -1;
      this.tileRow[i] = tile.row;
    }
    /** Screen x of every column edge and y of every row edge, refilled each frame. */
    this.colX = new Int32Array(width + 1);
    this.rowY = new Int32Array(height + 1);
    /**
     * Built the first time the level is drawn, when the screen's blending is what
     * image.draw uses too. null draws every tile with image.draw instead.
     * @type {LevelTileMap | null | undefined}
     */
    this.tileMap = USE_TILEMAP ? undefined : null;
    /** @type {HitboxEdge[] | null} built the first time hitboxes are drawn */
    this.hitboxEdges = null;

    /**
     * Top-left of the cell each player starts in. Starts not placed in the
     * editor default to the bottom-left, one row above the bottom.
     * @type {{x: number, y: number}[]}
     */
    this.spawns = SPAWN_IDS.map(
      (id, i) => data.spawns?.[id] ?? { x: 2 + i * 2, y: height - 2 },
    );
  }

  /** Cells outside the level count as solid, so nothing can leave it. */
  isSolid(x, y) {
    // The sides and top are walls, but the bottom is open: a gap in the floor is a pit.
    if (x < 0 || y < 0 || x >= this.width) return true;
    if (y >= this.height) return false;
    return this.solid[y * this.width + x] === 1;
  }

  /** @returns {boolean} true for a slippery ice tile */
  isIce(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
    return this.ice[y * this.width + x] === 1;
  }

  /**
   * @returns {boolean} true if the rect overlaps any solid cell; touching edges don't count
   */
  overlapsSolid(x, y, w, h) {
    const x1 = Math.floor(x + w - EPSILON);
    const y1 = Math.floor(y + h - EPSILON);
    for (let ty = Math.floor(y + EPSILON); ty <= y1; ty++) {
      for (let tx = Math.floor(x + EPSILON); tx <= x1; tx++) {
        if (this.isSolid(tx, ty)) return true;
      }
    }
    return false;
  }

  /**
   * Fills the screen with the background, scaled to cover it. Whatever is
   * wider than the screen pans slowly with the camera, for a little depth.
   * @param {import("./camera.js").Camera2D} camera
   */
  renderBackground(camera) {
    const { image, overflowX, top } = this.background;
    const pan = Math.min(1, Math.max(0, camera.x / this.width));
    image.draw(-Math.round(overflowX * pan), top);
  }

  /**
   * @param {import("./camera.js").Camera2D} camera
   * @param {number} [time] seconds into the round, for animated sprites. Not Date.now():
   *   its huge values lose too much precision on the PS2 for the animation maths.
   */
  render(camera, time = 0) {
    if (this.background) {
      this.renderBackground(camera);
    } else {
      const sky = camera.toScreenRect(0, 0, this.width, this.height);
      Draw.rect(sky.x, sky.y, sky.w, sky.h, SKY_COLOR);
    }

    const screenW = camera.width | 0;
    const screenH = camera.height | 0;
<<<<<<< Updated upstream
    const cx = camera.x;
    const cy = camera.y;
    const { scale, halfWidth, halfHeight } = camera;
    // Same sums as camera.toScreenX/Y, done once per grid line instead of four times per tile.
    const { colX, rowY, tiles, tileSprites, tileCol, tileRow } = this;
    for (let c = 0; c <= this.width; c++) colX[c] = Math.round((c - cx) * scale + halfWidth);
    for (let r = 0; r <= this.height; r++) rowY[r] = Math.round((r - cy) * scale + halfHeight);

    const stats = LOG_ENABLED ? { draws: 0, switches: 0, decorations: [], area: camera.visibleArea(), culls: [] } : null;
    // What the sheet image is set to, so a run of the same sprite or size skips the setters.
    let image = null;
    let setSprite = null;
    let setW = -1;
    let setH = -1;
    if (this.tileMap === undefined) {
      try {
        this.tileMap = buildTileMap(tiles);
      } catch (e) {
        this.tileMap = null;
        log(`TileMap unavailable, drawing tiles one by one: ${e}`);
      }
    }
    const map = this.tileMap;
    const floats = map ? map.floats : null;
    const count = tiles.length;
    for (let i = 0; i < count; i++) {
=======
    const stats = isLogging() ? { draws: 0, switches: 0, decorations: [], area: camera.visibleArea(), culls: [] } : null;
    let lastImage = null;
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      const { x, y, w, h } = tile;
>>>>>>> Stashed changes
      // QuickJS on the PS2 gets some comparisons between two non-integer doubles wrong,
      // which culled on-screen decorations, so the test only compares whole screen pixels.
      let left, top, right, bottom;
      const col = tileCol[i];
      if (col >= 0) {
        const row = tileRow[i];
        left = colX[col];
        right = colX[col + 1];
        top = rowY[row];
        bottom = rowY[row + 1];
      } else {
        const tile = tiles[i];
        left = Math.round((tile.x - cx) * scale + halfWidth) | 0;
        top = Math.round((tile.y - cy) * scale + halfHeight) | 0;
        right = Math.round((tile.x2 - cx) * scale + halfWidth) | 0;
        bottom = Math.round((tile.y2 - cy) * scale + halfHeight) | 0;
      }
      const culled = right <= 0 || left >= screenW || bottom <= 0 || top >= screenH;
      let sprite = tileSprites[i];
      if (stats && sprite.decoration) {
        const { x, y, w, h } = tiles[i];
        stats.culls.push({ id: i, x, y, w, h, tests: [right <= 0, left >= screenW, bottom <= 0, top >= screenH] });
      }
      if (map) {
        const at = i * map.step;
        // A sprite without a size draws nothing, which is how a tile off screen is left out.
        floats[at + map.W] = culled ? 0 : right - left;
        floats[at + map.H] = culled ? 0 : bottom - top;
        if (culled) continue;
        floats[at + map.X] = left;
        floats[at + map.Y] = top;
        if (sprite.animation) {
          sprite = sprite.animation[Math.floor(time * sprite.fps) % sprite.animation.length];
          floats[at + map.U1] = sprite.x;
          floats[at + map.V1] = sprite.y;
          floats[at + map.U2] = sprite.x2;
          floats[at + map.V2] = sprite.y2;
        }
        if (stats) {
          stats.draws++;
          if (sprite.decoration) {
            stats.decorations.push({ id: i, name: sprite.name, left, top, width: right - left, height: bottom - top });
          }
        }
        continue;
      }
      if (culled) continue;
      if (sprite.animation) {
        sprite = sprite.animation[Math.floor(time * sprite.fps) % sprite.animation.length];
      }
      if (sprite !== setSprite) {
        if (sprite.image !== image) {
          image = sprite.image;
          setW = -1;
          setH = -1;
          if (stats) stats.switches++;
        }
        image.startx = sprite.x;
        image.starty = sprite.y;
        image.endx = sprite.x2;
        image.endy = sprite.y2;
        setSprite = sprite;
      }
      const w = right - left;
      const h = bottom - top;
      if (w !== setW) {
        image.width = w;
        setW = w;
      }
      if (h !== setH) {
        image.height = h;
        setH = h;
      }
      image.draw(left, top);
      if (stats) {
        stats.draws++;
        if (sprite.decoration) {
          stats.decorations.push({ id: i, name: sprite.name, left, top, width: w, height: h });
        }
      }
    }
    if (map) {
      TileMap.begin();
      map.instance.render(0, 0);
    }
    /** @type {RenderStats | null} what the last render drew, when logging is on */
    this.renderStats = stats;
    if (unlockedSheets.size > 0) {
      for (const sheet of unlockedSheets) {
        if (sheet.lock()) unlockedSheets.delete(sheet);
      }
    }
  }

  /**
   * Outlines the solid tiles, drawing only edges that face open space, so
   * neighbouring tiles read as one collision shape.
   * @param {import("./camera.js").Camera2D} camera
   * @param {object} color from Color.new, for solid tiles
   * @param {object} iceColor from Color.new, for ice tiles
   */
  renderHitboxes(camera, color, iceColor) {
    if (!this.hitboxEdges) this.hitboxEdges = this.buildHitboxEdges();
    const area = camera.visibleArea();
    for (const edge of this.hitboxEdges) {
      if (edge.x1 < area.x0 || edge.x0 > area.x1 || edge.y1 < area.y0 || edge.y0 > area.y1) continue;
      Draw.line(
        camera.toScreenX(edge.x0) - edge.insetX0,
        camera.toScreenY(edge.y0) - edge.insetY0,
        camera.toScreenX(edge.x1) - edge.insetX1,
        camera.toScreenY(edge.y1) - edge.insetY1,
        edge.ice ? iceColor : color,
      );
    }
  }

  /**
   * Joins the open-facing edges of neighbouring solid tiles into one line per
   * straight run, so a platform is a handful of lines instead of several per tile.
   * @returns {HitboxEdge[]}
   */
  buildHitboxEdges() {
    /** @type {HitboxEdge[]} */
    const edges = [];
    const { width, height } = this;

    // A horizontal run of cells [a, b] on row y; side -1 is its top edge, 1 its bottom.
    for (const side of [-1, 1]) {
      const inset = side === 1 ? 1 : 0;
      for (let y = 0; y < height; y++) {
        const lineY = side === 1 ? y + 1 : y;
        for (let x = 0; x < width; ) {
          const ice = this.isIce(x, y);
          if (!this.isSolid(x, y) || this.isSolid(x, y + side)) {
            x++;
            continue;
          }
          let end = x;
          while (end + 1 < width && this.isSolid(end + 1, y) && !this.isSolid(end + 1, y + side) && this.isIce(end + 1, y) === ice) end++;
          edges.push({ x0: x, y0: lineY, x1: end + 1, y1: lineY, insetX0: 0, insetY0: inset, insetX1: 1, insetY1: inset, ice });
          x = end + 1;
        }
      }
    }

    // A vertical run of cells [a, b] in column x; side -1 is its left edge, 1 its right.
    for (const side of [-1, 1]) {
      const inset = side === 1 ? 1 : 0;
      for (let x = 0; x < width; x++) {
        const lineX = side === 1 ? x + 1 : x;
        for (let y = 0; y < height; ) {
          const ice = this.isIce(x, y);
          if (!this.isSolid(x, y) || this.isSolid(x + side, y)) {
            y++;
            continue;
          }
          let end = y;
          while (end + 1 < height && this.isSolid(x, end + 1) && !this.isSolid(x + side, end + 1) && this.isIce(x, end + 1) === ice) end++;
          edges.push({ x0: lineX, y0: y, x1: lineX, y1: end + 1, insetX0: inset, insetY0: 0, insetX1: inset, insetY1: 1, ice });
          y = end + 1;
        }
      }
    }
    return edges;
  }
}

/**
 * An outline segment in cells. Insets are pixels pulled back from the end
 * points, so lines stay inside the tile like the per-tile outlines did.
 * @typedef {{x0: number, y0: number, x1: number, y1: number,
 *   insetX0: number, insetY0: number, insetX1: number, insetY1: number, ice: boolean}} HitboxEdge
 */
