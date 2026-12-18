import { drawStatus } from "./status.js";

// The level's scenery uses the snowman tile, so dummies are polar bears to stand out.
const sprite = new Image("assets/pixel-platformer/ice/polar_bear.png");
/** White silhouette of the sprite, made by tools/make-flash-sprites.py. */
const flashSprite = new Image("assets/pixel-platformer/ice/flash/polar_bear.png");
/** Seconds a hit dummy is drawn as a solid white silhouette. */
const HIT_FLASH_TIME = 0.12;
const SPRITE_SIZE = 1;
const WIDTH = 0.75;
const HEIGHT = 1;
const MAX_HEALTH = 100;
/** Seconds a dummy can't be hit again after a hit, so one snowball counts once. */
const HIT_INVULNERABLE_TIME = 0.3;
/** Cells on each side of a dummy kept clear on its row, so props on the ground don't shield it. */
const SIDE_CLEARANCE = 2;

/** A target that stands still and takes hits, for practising alone. */
export class Dummy {
  /**
   * @param {number} x left edge in cells
   * @param {number} y top edge in cells
   */
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.w = WIDTH;
    this.h = HEIGHT;
    this.health = MAX_HEALTH;
    this.invulnerableTime = 0;
  }

  get alive() {
    return this.health > 0;
  }

  /**
   * @param {number} damage health lost
   * @returns {boolean} true if the hit landed
   */
  hit(damage) {
    if (this.invulnerableTime > 0 || !this.alive) return false;
    this.health = Math.max(0, this.health - damage);
    this.invulnerableTime = HIT_INVULNERABLE_TIME;
    return true;
  }

  update(dt) {
    this.invulnerableTime = Math.max(0, this.invulnerableTime - dt);
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const top = this.y + this.h - SPRITE_SIZE;
    const flashing = this.invulnerableTime > HIT_INVULNERABLE_TIME - HIT_FLASH_TIME;
    const image = flashing ? flashSprite : sprite;
    const r = camera.toScreenRect(this.x + this.w / 2 - SPRITE_SIZE / 2, top, SPRITE_SIZE, SPRITE_SIZE);
    image.width = r.w;
    image.height = r.h;
    image.draw(r.x, r.y);
    drawStatus(camera, this.x + this.w / 2, top, { health: this.health, maxHealth: MAX_HEALTH });
  }
}

/**
 * Spots for dummies: empty cells with room above, solid ground below and nothing
 * solid right beside them, spread evenly from left to right and kept away from
 * where the players start.
 * @param {import("./level.js").Level} level
 * @param {number} count
 * @param {number} clearance cells kept free around each spawn
 * @returns {Dummy[]}
 */
export function placeDummies(level, count, clearance) {
  const spots = [];
  for (let x = 0; x < level.width; x++) {
    if (level.spawns.some((spawn) => Math.abs(spawn.x - x) < clearance)) continue;
    for (let y = 1; y < level.height - 1; y++) {
      if (level.isSolid(x, y) || level.isSolid(x, y - 1) || !level.isSolid(x, y + 1)) continue;
      if (level.overlapsSolid(x - SIDE_CLEARANCE, y, SIDE_CLEARANCE * 2 + 1, 1)) continue;
      spots.push({ x, y });
    }
  }
  const picked = Math.min(count, spots.length);
  return Array.from({ length: picked }, (_, i) => {
    const spot = spots[Math.floor(((i + 0.5) * spots.length) / picked)];
    return new Dummy(spot.x + (1 - WIDTH) / 2, spot.y + 1 - HEIGHT);
  });
}
