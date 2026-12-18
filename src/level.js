// A level drawn with tools/map-editor. The file format is described in
// tools/map-editor/README.md. Cells are 1x1 world units, y grows downwards.

import { LOG_ENABLED } from "./debuglog.js";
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
/** @type {Map<string, Image>} every sprite sheet image by JSON path, for render logging */
const sheetImages = new Map();
/** @type {Map<string, {image: Image, w: number, h: number}>} backgrounds by path */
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
      image, x: f.x, y: f.y, w: f.w, h: f.h,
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
    backgroundCache.set(path, { image, w: image.width, h: image.height });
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
    /** @type {{image: Image, w: number, h: number} | null} drawn behind everything, filling the screen */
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
     * Every non-empty tile, back to front, so drawing doesn't walk the empty cells of each layer.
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
    for (const grid of this.layers) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = grid[y]?.[x] ?? 0;
          const sprite = this.frames[index];
          if (!sprite) continue;
          const placed = {
            x: x + 0.5 - sprite.cw / 2,
            y: sprite.hanging ? y : y + 1 - sprite.ch,
            w: sprite.cw,
            h: sprite.ch,
            sprite,
          };
          if (pickupName[index]) this.pickups.push({ name: pickupName[index], ...placed });
          else this.tiles.push(placed);
        }
      }
    }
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
    const { image, w, h } = this.background;
    const { width, height } = Screen.getMode();
    const scale = Math.max(width / w, height / h);
    const drawW = Math.ceil(w * scale);
    const drawH = Math.ceil(h * scale);
    const pan = Math.min(1, Math.max(0, camera.x / this.width));
    image.width = drawW;
    image.height = drawH;
    image.draw(-Math.round((drawW - width) * pan), Math.round((height - drawH) / 2));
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
    const stats = LOG_ENABLED ? { draws: 0, switches: 0, decorations: [], area: camera.visibleArea(), culls: [] } : null;
    let lastImage = null;
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      const { x, y, w, h } = tile;
      // QuickJS on the PS2 gets some comparisons between two non-integer doubles wrong,
      // which culled on-screen decorations, so the test only compares whole screen pixels.
      const left = camera.toScreenX(x) | 0;
      const top = camera.toScreenY(y) | 0;
      const right = camera.toScreenX(x + w) | 0;
      const bottom = camera.toScreenY(y + h) | 0;
      const left0 = right <= 0;
      const right0 = left >= screenW;
      const above0 = bottom <= 0;
      const below0 = top >= screenH;
      if (stats && tile.sprite.decoration) {
        stats.culls.push({ id: i, x, y, w, h, tests: [left0, right0, above0, below0] });
      }
      if (left0 || right0 || above0 || below0) continue;
      let { sprite } = tile;
      if (sprite.animation) {
        sprite = sprite.animation[Math.floor(time * sprite.fps) % sprite.animation.length];
      }
      const { image } = sprite;
      image.startx = sprite.x;
      image.starty = sprite.y;
      image.endx = sprite.x + sprite.w;
      image.endy = sprite.y + sprite.h;
      image.width = right - left;
      image.height = bottom - top;
      image.draw(left, top);
      if (stats) {
        stats.draws++;
        if (image !== lastImage) stats.switches++;
        lastImage = image;
        if (sprite.decoration) {
          stats.decorations.push({ id: i, name: sprite.name, left, top, width: image.width, height: image.height });
        }
      }
    }
    /** @type {RenderStats | null} what the last render drew, when logging is on */
    this.renderStats = stats;
    for (const image of unlockedSheets) {
      if (image.lock()) unlockedSheets.delete(image);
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
