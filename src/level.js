// A level drawn with tools/map-editor. The file format is described in
// tools/map-editor/README.md. Cells are 1x1 world units, y grows downwards.

/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;
/** Drawn back to front. */
const LAYERS = ["back", "main"];
/** Main-layer tiles in these sprite sheet categories are solid; everything else is scenery. */
const SOLID_CATEGORIES = new Set(["terrain", "platforms"]);
/** Start markers from the editor, in player order. */
const SPAWN_IDS = ["player1", "player2"];
/** Same sky colour as the map editor. */
const SKY_COLOR = Color.new(143, 184, 216, 128);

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

    const sheetText = std.loadFile(data.spritesheet);
    if (!sheetText) throw new Error(`Sprite sheet not found: ${data.spritesheet}`);
    const sheet = JSON.parse(sheetText);
    // The sheet's image sits next to its JSON file.
    this.image = new Image(data.spritesheet.replace(/[^/]*$/, sheet.meta.image));

    // Index n in a layer is palette[n - 1]. Looked up once here so drawing
    // doesn't search the sprite sheet every frame. Unknown names are skipped.
    /** @type {({x: number, y: number, w: number, h: number, category: string} | null)[]} */
    this.frames = [null, ...data.palette.map((name) => sheet.frames[name] ?? null)];
    /** @type {number[][][]} back to front, each [y][x] */
    this.layers = LAYERS.map((name) => data.layers[name]).filter(Boolean);

    /** @type {Uint8Array} 1 = solid, row-major */
    this.solid = new Uint8Array(width * height);
    const main = data.layers.main ?? [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const frame = this.frames[main[y]?.[x] ?? 0];
        if (frame && SOLID_CATEGORIES.has(frame.category)) this.solid[y * width + x] = 1;
      }
    }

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
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return true;
    return this.solid[y * this.width + x] === 1;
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

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const sky = camera.toScreenRect(0, 0, this.width, this.height);
    Draw.rect(sky.x, sky.y, sky.w, sky.h, SKY_COLOR);

    const area = camera.visibleArea();
    // One extra column and row on the top-left catch tiles bigger than one cell.
    const x0 = Math.max(0, Math.floor(area.x0) - 1);
    const y0 = Math.max(0, Math.floor(area.y0) - 1);
    const x1 = Math.min(this.width - 1, Math.ceil(area.x1) - 1);
    const y1 = Math.min(this.height - 1, Math.ceil(area.y1) - 1);
    const { image, frames, tileSize } = this;

    for (const grid of this.layers) {
      for (let y = y0; y <= y1; y++) {
        const row = grid[y];
        for (let x = x0; x <= x1; x++) {
          const frame = frames[row[x]];
          if (!frame) continue;
          const r = camera.toScreenRect(x, y, frame.w / tileSize, frame.h / tileSize);
          image.startx = frame.x;
          image.starty = frame.y;
          image.endx = frame.x + frame.w;
          image.endy = frame.y + frame.h;
          image.width = r.w;
          image.height = r.h;
          image.draw(r.x, r.y);
        }
      }
    }
  }
}
