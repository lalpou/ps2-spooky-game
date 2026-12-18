/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;
const TILE_COLOR = Color.new(110, 110, 130, 128);
/** Cells per random block, so bigger levels get proportionally more blocks. */
const CELLS_PER_BLOCK = 24;
const MAX_BLOCK_WIDTH = 4;
const MAX_BLOCK_HEIGHT = 2;
/** Cells kept free of random blocks around the spawn points, in the bottom-left corner. */
const SPAWN_CLEARANCE = { width: 8, height: 4 };

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/**
 * Test level: a solid border with random rectangular blocks inside.
 * Cells are 1x1 world units, y grows downwards.
 */
export class Level {
  /**
   * @param {number} width in cells
   * @param {number} height in cells
   */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    /** @type {Uint8Array} 1 = solid, row-major */
    this.tiles = new Uint8Array(width * height);
    /** @type {{x: number, y: number}[]} top-left of the cell each player starts in */
    this.spawns = [
      { x: 2, y: height - 2 },
      { x: 4, y: height - 2 },
    ];

    for (let x = 0; x < width; x++) {
      this.setSolid(x, 0);
      this.setSolid(x, height - 1);
    }
    for (let y = 0; y < height; y++) {
      this.setSolid(0, y);
      this.setSolid(width - 1, y);
    }

    const blockCount = Math.round((width * height) / CELLS_PER_BLOCK);
    for (let i = 0; i < blockCount; i++) {
      const w = randomInt(1, MAX_BLOCK_WIDTH);
      const h = randomInt(1, MAX_BLOCK_HEIGHT);
      const bx = randomInt(1, width - 1 - w);
      const by = randomInt(3, height - 1 - h);
      const nearSpawn =
        bx < SPAWN_CLEARANCE.width && by + h > height - 1 - SPAWN_CLEARANCE.height;
      if (nearSpawn) continue;
      for (let y = by; y < by + h; y++) {
        for (let x = bx; x < bx + w; x++) this.setSolid(x, y);
      }
    }
  }

  setSolid(x, y) {
    this.tiles[y * this.width + x] = 1;
  }

  /** Cells outside the level count as solid, so nothing can leave it. */
  isSolid(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return true;
    return this.tiles[y * this.width + x] === 1;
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
    const area = camera.visibleArea();
    const x0 = Math.max(0, Math.floor(area.x0));
    const y0 = Math.max(0, Math.floor(area.y0));
    const x1 = Math.min(this.width - 1, Math.ceil(area.x1) - 1);
    const y1 = Math.min(this.height - 1, Math.ceil(area.y1) - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!this.isSolid(x, y)) continue;
        const r = camera.toScreenRect(x, y, 1, 1);
        Draw.rect(r.x, r.y, r.w, r.h, TILE_COLOR);
      }
    }
  }
}
