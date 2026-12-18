import { Snowball } from "./snowball.js";

// Units are cells and seconds, y grows downwards.
const GRAVITY = 45;
const MAX_FALL_SPEED = 18;
const RUN_SPEED = 7;
const CROUCH_SPEED = 3.5;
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

const DODGE_SPEED = 16;
const DODGE_TIME = 0.15;
/** Seconds the player can't be hit, counted from the start of a dodge. */
const DODGE_INVULNERABLE_TIME = 0.3;
const DODGE_COOLDOWN = 0.6;

export const MAX_HEALTH = 3;
export const MAX_SNOWBALLS = 3;
const THROW_COOLDOWN = 0.3;
/** Seconds of crouching without moving that refill all snowballs. */
const REFILL_TIME = 1;
/** Seconds the player can't be hit after taking a hit. */
const HIT_INVULNERABLE_TIME = 1;
/** Snowballs leave from this far down the hitbox, as a fraction of its height. */
const THROW_HEIGHT = 0.3;
/** Radians above horizontal for a throw with both sticks centered. */
const DEFAULT_THROW_ANGLE = (15 * Math.PI) / 180;
/** How fast the box blinks while invulnerable, in blinks per second. */
const BLINK_RATE = 10;

/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;

const WIDTH = 0.75;
const HEIGHT = 1;
const CROUCH_HEIGHT = 0.5;

const approach = (value, target, maxDelta) =>
  value < target
    ? Math.min(value + maxDelta, target)
    : Math.max(value - maxDelta, target);

const countDown = (value, dt) => Math.max(0, value - dt);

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
    /** @type {1 | -1} */
    this.facing = 1;
    this.grounded = false;
    this.crouching = false;
    this.jumping = false;
    this.coyoteTime = 0;
    this.jumpBuffer = 0;
    this.airJumpsLeft = AIR_JUMPS;
    this.dodgeTime = 0;
    this.dodgeCooldown = 0;
    this.invulnerableTime = 0;
    this.health = MAX_HEALTH;
    this.snowballs = MAX_SNOWBALLS;
    this.throwCooldown = 0;
    this.refillTime = 0;
  }

  get alive() {
    return this.health > 0;
  }

  get invulnerable() {
    return this.invulnerableTime > 0;
  }

  /**
   * @param {number} dt seconds
   * @param {import("./controller.js").Controller} controller
   * @param {import("./level.js").Level} level
   * @returns {Snowball | null} a snowball thrown this frame
   */
  update(dt, controller, level) {
    const pad = controller.pad;
    this.dodgeTime = countDown(this.dodgeTime, dt);
    this.dodgeCooldown = countDown(this.dodgeCooldown, dt);
    this.invulnerableTime = countDown(this.invulnerableTime, dt);
    this.throwCooldown = countDown(this.throwCooldown, dt);

    this.updateCrouch(controller.isDownHeld() && this.grounded, level);

    const moveX = controller.getMoveX();
    if (moveX !== 0) this.facing = moveX > 0 ? 1 : -1;

    if (pad.justPressed(Pads.L2) && this.dodgeCooldown === 0) {
      this.dodgeTime = DODGE_TIME;
      this.dodgeCooldown = DODGE_COOLDOWN;
      this.invulnerableTime = Math.max(this.invulnerableTime, DODGE_INVULNERABLE_TIME);
    }

    if (this.dodgeTime > 0) {
      this.vx = this.facing * DODGE_SPEED;
      this.vy = 0;
    } else {
      const accel = this.grounded ? GROUND_ACCEL : AIR_ACCEL;
      const speed = this.crouching ? CROUCH_SPEED : RUN_SPEED;
      this.vx = approach(this.vx, moveX * speed, accel * dt);
      this.updateJump(dt, pad);
      this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    }

    this.moveX(this.vx * dt, level);
    this.moveY(this.vy * dt, level);

    // No input as well as no speed, so pushing into a wall doesn't count as standing still.
    const standingStill = this.crouching && this.grounded && moveX === 0 && this.vx === 0;
    this.refillTime = standingStill ? this.refillTime + dt : 0;
    if (this.refillTime >= REFILL_TIME) {
      this.snowballs = MAX_SNOWBALLS;
      this.refillTime = 0;
    }

    if (pad.justPressed(Pads.R2)) {
      const aim = controller.getAim() ?? {
        x: this.facing * Math.cos(DEFAULT_THROW_ANGLE),
        y: -Math.sin(DEFAULT_THROW_ANGLE),
      };
      return this.throwSnowball(aim);
    }
    return null;
  }

  updateJump(dt, pad) {
    if (this.grounded) this.airJumpsLeft = AIR_JUMPS;
    this.coyoteTime = this.grounded ? COYOTE_TIME : countDown(this.coyoteTime, dt);
    const jumpPressed = pad.justPressed(Pads.CROSS);
    this.jumpBuffer = jumpPressed ? JUMP_BUFFER : countDown(this.jumpBuffer, dt);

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
  }

  jump(speed) {
    this.vy = -speed;
    this.jumping = true;
    this.jumpBuffer = 0;
    this.coyoteTime = 0;
  }

  /**
   * Shrinks the hitbox to crouch height, keeping the feet in place. A crouching
   * player stays crouched while a tile above leaves no room to stand up.
   */
  updateCrouch(wantsCrouch, level) {
    if (wantsCrouch === this.crouching) return;
    const height = wantsCrouch ? CROUCH_HEIGHT : HEIGHT;
    const y = this.y + this.h - height;
    if (!wantsCrouch && level.overlapsSolid(this.x, y, this.w, height)) return;
    this.y = y;
    this.h = height;
    this.crouching = wantsCrouch;
  }

  /**
   * @param {{x: number, y: number}} aim unit vector to throw along
   * @returns {Snowball | null}
   */
  throwSnowball(aim) {
    if (this.snowballs === 0 || this.throwCooldown > 0) return null;
    this.snowballs--;
    this.throwCooldown = THROW_COOLDOWN;
    return new Snowball(this.x + this.w / 2, this.y + this.h * THROW_HEIGHT, aim, this);
  }

  /**
   * Takes one hit, unless still invulnerable from a dodge or the last hit.
   * @returns {boolean} true if the hit landed
   */
  hit() {
    if (this.invulnerable || !this.alive) return false;
    this.health--;
    this.invulnerableTime = HIT_INVULNERABLE_TIME;
    return true;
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
    const blinkedOut = Math.floor(this.invulnerableTime * BLINK_RATE * 2) % 2 === 1;
    if (blinkedOut) return;
    const r = camera.toScreenRect(this.x, this.y, this.w, this.h);
    Draw.rect(r.x, r.y, r.w, r.h, this.color);
  }
}
