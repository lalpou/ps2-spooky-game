const SPEED = 14;
const SIZE = 0.25;
const COLOR = Color.new(240, 240, 255, 128);

/** Flies straight until it hits a tile or a player, so ducking dodges a standing throw. */
export class Snowball {
  /**
   * @param {number} x edge of the thrower it leaves from, in cells
   * @param {number} y vertical center, in cells
   * @param {1 | -1} direction
   * @param {import("./player.js").Player} owner never hit by its own snowball
   */
  constructor(x, y, direction, owner) {
    this.x = direction > 0 ? x : x - SIZE;
    this.y = y - SIZE / 2;
    this.w = SIZE;
    this.h = SIZE;
    this.vx = direction * SPEED;
    this.owner = owner;
    this.alive = true;
  }

  /**
   * @param {number} dt seconds
   * @param {import("./level.js").Level} level
   * @param {import("./player.js").Player[]} players
   */
  update(dt, level, players) {
    this.x += this.vx * dt;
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
