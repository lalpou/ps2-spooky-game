const SPEED = 18;
// Scaled with SPEED² so the arcs keep their shape and range, about 17 cells at 45°
// and 5 thrown flat, and are only flown faster.
const GRAVITY = 20;
// Keeps a long fall from moving more than a cell per step and passing through tiles.
const MAX_FALL_SPEED = 25;
const SIZE = 0.25;
const COLOR = Color.new(240, 240, 255, 128);

/** Flies in an arc until it hits a tile or a player. */
export class Snowball {
  /**
   * @param {number} x center it is thrown from, in cells
   * @param {number} y center it is thrown from, in cells
   * @param {{x: number, y: number}} aim unit vector of the throw
   * @param {import("./player.js").Player} owner never hit by its own snowball
   */
  constructor(x, y, aim, owner) {
    this.x = x - SIZE / 2;
    this.y = y - SIZE / 2;
    this.w = SIZE;
    this.h = SIZE;
    this.vx = aim.x * SPEED;
    this.vy = aim.y * SPEED;
    this.owner = owner;
    this.alive = true;
  }

  /**
   * @param {number} dt seconds
   * @param {import("./level.js").Level} level
   * @param {import("./player.js").Player[]} players
   */
  update(dt, level, players) {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (level.overlapsSolid(this.x, this.y, this.w, this.h)) {
      this.alive = false;
      return;
    }
    for (const player of players) {
      if (player === this.owner || !overlaps(this, player)) continue;
      // An invulnerable player is passed through rather than absorbing the snowball.
      if (player.hit()) this.alive = false;
      return;
    }
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const r = camera.toScreenRect(this.x, this.y, this.w, this.h);
    Draw.rect(r.x, r.y, r.w, r.h, COLOR);
  }
}

const overlaps = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
