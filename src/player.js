// Units are cells and seconds, y grows downwards.
const GRAVITY = 45;
const MAX_FALL_SPEED = 18;
const RUN_SPEED = 7;
const GROUND_ACCEL = 60;
const AIR_ACCEL = 35;
// Peak height is JUMP_SPEED² / (2 * GRAVITY), about 2.5 cells.
const JUMP_SPEED = 15;
/** Upward speed is multiplied by this when jump is released early, for short hops. */
const JUMP_CUT = 0.4;
/** Extra jumps allowed before landing again. */
const AIR_JUMPS = 1;
/** Air jumps are a bit weaker, about 1.9 cells high. */
const AIR_JUMP_SPEED = 13;
/** Seconds after walking off a ledge during which a jump still counts. */
const COYOTE_TIME = 0.1;
/** Seconds a jump press is remembered before landing. */
const JUMP_BUFFER = 0.1;
/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;

const WIDTH = 0.75;
const HEIGHT = 1;

const approach = (value, target, maxDelta) =>
  value < target
    ? Math.min(value + maxDelta, target)
    : Math.max(value - maxDelta, target);

export class Player {
  /**
   * @param {number} x left edge in cells
   * @param {number} y top edge in cells
   * @param {object} color from Color.new
   */
  constructor(x, y, color) {
    this.x = x;
    this.y = y;
    this.w = WIDTH;
    this.h = HEIGHT;
    this.vx = 0;
    this.vy = 0;
    this.color = color;
    this.grounded = false;
    this.jumping = false;
    this.coyoteTime = 0;
    this.jumpBuffer = 0;
    this.airJumpsLeft = AIR_JUMPS;
  }

  /**
   * @param {number} dt seconds
   * @param {import("./controller.js").Controller} controller
   * @param {import("./level.js").Level} level
   */
  update(dt, controller, level) {
    const pad = controller.pad;

    const accel = this.grounded ? GROUND_ACCEL : AIR_ACCEL;
    this.vx = approach(this.vx, controller.getMoveX() * RUN_SPEED, accel * dt);

    if (this.grounded) this.airJumpsLeft = AIR_JUMPS;
    this.coyoteTime = this.grounded ? COYOTE_TIME : Math.max(0, this.coyoteTime - dt);
    const jumpPressed = pad.justPressed(Pads.CROSS);
    this.jumpBuffer = jumpPressed ? JUMP_BUFFER : Math.max(0, this.jumpBuffer - dt);

    if (this.jumpBuffer > 0 && this.coyoteTime > 0) {
      this.jump(JUMP_SPEED);
    } else if (jumpPressed && this.airJumpsLeft > 0) {
      this.airJumpsLeft--;
      this.jump(AIR_JUMP_SPEED);
    }
    if (this.jumping && this.vy < 0 && !pad.pressed(Pads.CROSS)) {
      this.vy *= JUMP_CUT;
      this.jumping = false;
    }
    if (this.vy >= 0) this.jumping = false;

    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);

    this.moveX(this.vx * dt, level);
    this.moveY(this.vy * dt, level);
  }

  jump(speed) {
    this.vy = -speed;
    this.jumping = true;
    this.jumpBuffer = 0;
    this.coyoteTime = 0;
  }

  /** Moves horizontally and stops at the first solid column. */
  moveX(dx, level) {
    if (dx === 0) return;
    this.x += dx;
    const top = Math.floor(this.y + EPSILON);
    const bottom = Math.floor(this.y + this.h - EPSILON);
    const edge = dx > 0 ? Math.floor(this.x + this.w - EPSILON) : Math.floor(this.x + EPSILON);
    for (let ty = top; ty <= bottom; ty++) {
      if (!level.isSolid(edge, ty)) continue;
      this.x = dx > 0 ? edge - this.w : edge + 1;
      this.vx = 0;
      return;
    }
  }

  /** Moves vertically, landing on or bumping into the first solid row. */
  moveY(dy, level) {
    this.grounded = false;
    if (dy === 0) return;
    this.y += dy;
    const left = Math.floor(this.x + EPSILON);
    const right = Math.floor(this.x + this.w - EPSILON);
    const edge = dy > 0 ? Math.floor(this.y + this.h - EPSILON) : Math.floor(this.y + EPSILON);
    for (let tx = left; tx <= right; tx++) {
      if (!level.isSolid(tx, edge)) continue;
      if (dy > 0) {
        this.y = edge - this.h;
        this.grounded = true;
      } else {
        this.y = edge + 1;
      }
      this.vy = 0;
      return;
    }
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const r = camera.toScreenRect(this.x, this.y, this.w, this.h);
    Draw.rect(r.x, r.y, r.w, r.h, this.color);
  }
}
