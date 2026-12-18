// A level drawn with tools/map-editor. The file format is described in
// tools/map-editor/README.md. Cells are 1x1 world units, y grows downwards.

/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;
/** Drawn back to front. Every tile on "main" is solid; "back" is scenery without collision. */
const LAYERS = ["back", "main"];
/** Start markers from the editor, in player order. */
const SPAWN_IDS = ["player1", "player2"];
/** Main-layer tiles with names starting with this are slippery ice: the glacier bricks and platforms. */
const ICE_PREFIX = "glacier_";
/** Same sky colour as the map editor. */
const SKY_COLOR = Color.new(143, 184, 216, 128);

/** @type {Map<string, {sheet: any, image: Image}>} sprite sheets by path, shared by every level using them */
const sheets = new Map();

/** @param {string} path the sheet's JSON; its image sits next to it */
function loadSheet(path) {
  let loaded = sheets.get(path);
  if (!loaded) {
    const text = std.loadFile(path);
    if (!text) throw new Error(`Sprite sheet not found: ${path}`);
    const sheet = JSON.parse(text);
    const image = new Image(path.replace(/[^/]*$/, sheet.meta.image));
    // Drawn every frame between the character sheets, so it stays in VRAM instead of being re-uploaded.
    image.lock();
    loaded = { sheet, image };
    sheets.set(path, loaded);
  }
  return loaded;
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

    const { sheet, image } = loadSheet(data.spritesheet);
    this.image = image;

    // Index n in a layer is palette[n - 1]. Looked up once here so drawing
    // doesn't search the sprite sheet every frame. Unknown names are skipped.
    /** @type {({x: number, y: number, w: number, h: number, category: string} | null)[]} */
    this.frames = [null, ...data.palette.map((name) => sheet.frames[name] ?? null)];
    /** @type {number[][][]} back to front, each [y][x] */
    this.layers = LAYERS.map((name) => data.layers[name]).filter(Boolean);

    /** @type {Uint8Array} 1 = solid, row-major */
    this.solid = new Uint8Array(width * height);
    /** @type {Uint8Array} 1 = slippery ice, row-major */
    this.ice = new Uint8Array(width * height);
    const isIceIndex = [false, ...data.palette.map((name) => name.startsWith(ICE_PREFIX))];
    const main = data.layers.main ?? [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = main[y]?.[x] ?? 0;
        if (this.frames[index]) this.solid[y * width + x] = 1;
        if (isIceIndex[index]) this.ice[y * width + x] = 1;
      }
    }

    /**
     * Every non-empty tile, back to front, so drawing doesn't walk the empty cells of each layer.
     * @type {{x: number, y: number, w: number, h: number, frame: {x: number, y: number, w: number, h: number}}[]}
     */
    this.tiles = [];
    for (const grid of this.layers) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const frame = this.frames[grid[y]?.[x] ?? 0];
          if (frame) this.tiles.push({ x, y, w: frame.w / this.tileSize, h: frame.h / this.tileSize, frame });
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

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const sky = camera.toScreenRect(0, 0, this.width, this.height);
    Draw.rect(sky.x, sky.y, sky.w, sky.h, SKY_COLOR);

    const { image } = this;
    const area = camera.visibleArea();
    for (const tile of this.tiles) {
      const { x, y, w, h, frame } = tile;
      if (x + w <= area.x0 || x >= area.x1 || y + h <= area.y0 || y >= area.y1) continue;
      const left = camera.toScreenX(x);
      const top = camera.toScreenY(y);
      image.startx = frame.x;
      image.starty = frame.y;
      image.endx = frame.x + frame.w;
      image.endy = frame.y + frame.h;
      image.width = camera.toScreenX(x + w) - left;
      image.height = camera.toScreenY(y + h) - top;
      image.draw(left, top);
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
