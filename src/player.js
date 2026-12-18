import { Snowball } from "./snowball.js";
import { drawFrame } from "./sprite.js";
import { drawStatus } from "./status.js";

// Units are cells and seconds, y grows downwards.
// Movement feel: everything that decides how snappy running and jumping are.

/** Gravity while rising; jump speeds are worked out from it, so heights stay put. */
const RISE_GRAVITY = 70;
/** Heavier gravity on the way down, so jumps leave and land quickly. */
const FALL_GRAVITY = RISE_GRAVITY * 1.5;
// Stays under a cell per step at the slowest step, so falls can't pass through tiles.
const MAX_FALL_SPEED = 22;
const RUN_SPEED = 7;
const CROUCH_SPEED = 3.5;
/**
 * Speed change per second, in cells/s². Starting is slower than stopping, and
 * pushing against your own momentum turns fastest.
 */
const GROUND = { accel: 90, decel: 150, turn: 220 };
/** Less grip in the air, but still enough to steer a jump. */
const AIR = { accel: 65, decel: 30, turn: 110 };
/** Peak of a held ground jump, in cells. */
const JUMP_HEIGHT = 2.5;
/** Height an air jump adds from the top of the first one, in cells. */
const AIR_JUMP_HEIGHT = 1;
/** Upward speed is multiplied by this when jump is released early, for short hops. */
const JUMP_CUT = 0.4;
/** Extra jumps allowed before landing again. */
const AIR_JUMPS = 1;
/** Frame length the jump speeds are tuned for: the game runs vsynced at 60 fps. */
const FRAME_TIME = 1 / 60;

/**
 * Launch speed that peaks at `height`. Each frame adds gravity before moving,
 * which lands v * FRAME_TIME / 2 short of the ideal v² / 2g, so that is added back.
 */
const launchSpeed = (height) => {
  const half = (RISE_GRAVITY * FRAME_TIME) / 2;
  return half + Math.sqrt(half * half + 2 * RISE_GRAVITY * height);
};
const JUMP_SPEED = launchSpeed(JUMP_HEIGHT);
const AIR_JUMP_SPEED = launchSpeed(AIR_JUMP_HEIGHT);
/**
 * Corner forgiveness, standing in for a rounded hitbox while keeping a flat
 * bottom to stand on. Catching a ledge with only this much of the hitbox's
 * bottom lifts the player onto it, in cells.
 */
const LEDGE_LIFT = 0.35;
/** Clipping a ceiling corner with only this much of the head slides the player past it, in cells. */
const HEAD_NUDGE = 0.3;
/** Seconds after walking off a ledge during which a jump still counts. */
const COYOTE_TIME = 0.15;
/** Seconds a jump press is remembered before landing. */
const JUMP_BUFFER = 0.1;

const DODGE_SPEED = 16;
const DODGE_TIME = 0.15;
/** Seconds the player can't be hit, counted from the start of a dodge. */
const DODGE_INVULNERABLE_TIME = 0.3;
const DODGE_COOLDOWN = 0.6;
/**
 * Share of the dash's vertical speed kept when it ends. A little carry makes
 * an upward dash flow into the fall instead of stopping dead in the air.
 */
const DODGE_END_VERTICAL_KEEP = 0.3;

export const MAX_HEALTH = 3;
export const MAX_SNOWBALLS = 3;
const THROW_COOLDOWN = 0.3;
/** Seconds Square has to be held, crouched on the ground, to refill all snowballs. */
const RELOAD_TIME = 1;
/** Seconds the player can't be hit after taking a hit. */
const HIT_INVULNERABLE_TIME = 1;
/**
 * Snowballs leave from this far down the hitbox, as a fraction of its height.
 * From the middle, the default arc stays within the height of a target standing
 * on the same ground; from higher up it flies over their heads at mid range.
 */
const THROW_HEIGHT = 0.5;
/** Radians above horizontal for a throw with the right stick centered. */
const DEFAULT_THROW_ANGLE = (15 * Math.PI) / 180;
// Aim indicator while the right stick is pushed: dots leading out from where the
// snowball leaves, ending in an arrowhead. Distances and sizes are in cells.
const AIM_DOTS = [0.55, 0.85, 1.15];
const AIM_DOT_RADIUS = 0.06;
const AIM_ARROW_TIP = 1.6;
const AIM_ARROW_LENGTH = 0.3;
const AIM_ARROW_WIDTH = 0.3;
/** How fast the box blinks while invulnerable, in blinks per second. */
const BLINK_RATE = 10;

// Reload progress: a pie that fills clockwise from the top, above the player's head.
const RELOAD_RADIUS = 0.25;
const RELOAD_GAP = 0.2;
const RELOAD_SEGMENTS = 16;
const RELOAD_FILL_COLOR = Color.new(240, 240, 255, 128);
const RELOAD_RING_COLOR = Color.new(255, 255, 255, 128);

/** Sprite sheet pixels per cell: the 16px character frames are one cell wide. */
const SPRITE_PIXELS_PER_CELL = 16;
/** The character sheets are drawn facing left, so they are mirrored when facing right. */
const SPRITES_FACE_RIGHT = false;
const IDLE_FPS = 6;
const RUN_FPS = 10;
/** Below this horizontal speed, in cells per second, the idle animation plays. */
const RUN_ANIMATION_SPEED = 0.5;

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

/**
 * @param {Player} player
 * @param {number} moveX stick input, -1 to 1
 * @returns {number} how fast horizontal speed may change this frame, in cells/s²
 */
function horizontalRate(player, moveX) {
  const rates = player.grounded ? GROUND : AIR;
  if (moveX === 0) return rates.decel;
  if (player.vx !== 0 && Math.sign(moveX) !== Math.sign(player.vx)) return rates.turn;
  return rates.accel;
}

/**
 * Sideways part of the right stick's aim that turns the player to face it.
 * Aiming nearly straight up or down keeps the current facing, so it doesn't
 * flicker between sides.
 */
const AIM_TURN_THRESHOLD = 0.2;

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
    /** @type {import("./characterselect.js").Character | null} drawn as a plain box when null */
    this.character = null;
    /** @type {1 | -1} */
    this.facing = 1;
    /** Dashes go the way the left stick points, which can be away from where they face. */
    this.dodgeDirection = { x: 1, y: 0 };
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
    /** @type {{x: number, y: number} | null} unit vector the right stick aims in, null while centered */
    this.aim = null;
    this.reloadTime = 0;
    /** Seconds since the current animation started. */
    this.animationTime = 0;
    this.running = false;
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
    const wasDodging = this.dodgeTime > 0;
    this.dodgeTime = countDown(this.dodgeTime, dt);
    if (wasDodging && this.dodgeTime === 0) this.vy *= DODGE_END_VERTICAL_KEEP;
    this.dodgeCooldown = countDown(this.dodgeCooldown, dt);
    this.invulnerableTime = countDown(this.invulnerableTime, dt);
    this.throwCooldown = countDown(this.throwCooldown, dt);
    this.animationTime += dt;

    const reloading =
      pad.pressed(Pads.SQUARE) && this.grounded && this.snowballs < MAX_SNOWBALLS;
    this.updateCrouch((controller.isDownHeld() || reloading) && this.grounded, level);

    const moveX = reloading ? 0 : controller.getMoveX();
    this.aim = controller.getAim();
    // The right stick wins over walking, so a player can back off while throwing forwards.
    if (this.aim && Math.abs(this.aim.x) > AIM_TURN_THRESHOLD) this.facing = this.aim.x > 0 ? 1 : -1;
    else if (moveX !== 0) this.facing = moveX > 0 ? 1 : -1;

    if (!reloading && pad.justPressed(Pads.L2) && this.dodgeCooldown === 0) {
      this.dodgeDirection = controller.getMoveDirection() ?? { x: this.facing, y: 0 };
      this.dodgeTime = DODGE_TIME;
      this.dodgeCooldown = DODGE_COOLDOWN;
      this.invulnerableTime = Math.max(this.invulnerableTime, DODGE_INVULNERABLE_TIME);
    }

    if (this.dodgeTime > 0) {
      this.vx = this.dodgeDirection.x * DODGE_SPEED;
      this.vy = this.dodgeDirection.y * DODGE_SPEED;
    } else {
      const speed = this.crouching ? CROUCH_SPEED : RUN_SPEED;
      this.vx = reloading ? 0 : approach(this.vx, moveX * speed, horizontalRate(this, moveX) * dt);
      if (!reloading) this.updateJump(dt, pad);
      const gravity = this.vy < 0 ? RISE_GRAVITY : FALL_GRAVITY;
      this.vy = Math.min(this.vy + gravity * dt, MAX_FALL_SPEED);
    }

    this.moveX(this.vx * dt, level);
    this.moveY(this.vy * dt, level);
    if (this.fellOut(level)) this.health = 0;

    const running = this.grounded && Math.abs(this.vx) > RUN_ANIMATION_SPEED;
    if (running !== this.running) this.animationTime = 0;
    this.running = running;

    // Letting go of Square before the time is up loses the progress.
    this.reloadTime = reloading ? this.reloadTime + dt : 0;
    if (this.reloadTime >= RELOAD_TIME) {
      this.snowballs = MAX_SNOWBALLS;
      this.reloadTime = 0;
    }

    if (pad.justPressed(Pads.R2)) {
      const aim = this.aim ?? {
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
    const origin = this.throwOrigin();
    return new Snowball(origin.x, origin.y, aim, this);
  }

  /** @returns {{x: number, y: number}} where snowballs leave from, in cells */
  throwOrigin() {
    return { x: this.x + this.w / 2, y: this.y + this.h * THROW_HEIGHT };
  }

  /**
   * Fully below the bottom of the map, which knocks the player out whatever
   * their health or invulnerability.
   * @param {import("./level.js").Level} level
   */
  fellOut(level) {
    return this.y >= level.height;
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
      const lift = this.y + this.h - ty;
      if (lift <= LEDGE_LIFT && !level.overlapsSolid(this.x, this.y - lift, this.w, this.h)) {
        this.y -= lift;
        this.vy = Math.min(this.vy, 0);
        return;
      }
      this.x = dx > 0 ? edge - this.w : edge + 1;
      this.vx = 0;
      return;
    }
  }

  /**
   * When only one side of the head clips a ceiling tile, and only by a little,
   * slides sideways out from under it so the jump carries on.
   * @returns {boolean} true if the player was nudged clear
   */
  nudgePastCorner(level, left, right, row) {
    if (left === right) return false;
    const leftHit = level.isSolid(left, row);
    if (leftHit === level.isSolid(right, row)) return false;
    const shift = leftHit ? left + 1 - this.x : right - (this.x + this.w);
    if (Math.abs(shift) > HEAD_NUDGE) return false;
    if (level.overlapsSolid(this.x + shift, this.y, this.w, this.h)) return false;
    this.x += shift;
    return true;
  }

  /** Moves vertically, landing on or bumping into the first solid row. */
  moveY(dy, level) {
    this.grounded = false;
    if (dy === 0) return;
    this.y += dy;
    const left = Math.floor(this.x + EPSILON);
    const right = Math.floor(this.x + this.w - EPSILON);
    const edge = dy > 0 ? Math.floor(this.y + this.h - EPSILON) : Math.floor(this.y + EPSILON);
    if (dy < 0 && this.nudgePastCorner(level, left, right, edge)) return;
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
    let top = this.y;
    if (this.character) {
      top = this.renderCharacter(camera, blinkedOut);
    } else if (!blinkedOut) {
      const r = camera.toScreenRect(this.x, this.y, this.w, this.h);
      Draw.rect(r.x, r.y, r.w, r.h, this.color);
    }

    const statusTop = drawStatus(camera, this.x + this.w / 2, top, {
      health: this.health,
      maxHealth: MAX_HEALTH,
      ammo: this.snowballs,
      maxAmmo: MAX_SNOWBALLS,
    });
    if (this.reloadTime > 0) this.renderReload(camera, statusTop);
    if (this.aim) this.renderAim(camera);
  }

  /**
   * Dots and an arrowhead pointing where a throw would go, in the player's colour.
   * @param {import("./camera.js").Camera2D} camera
   */
  renderAim(camera) {
    const origin = this.throwOrigin();
    const { x: dx, y: dy } = this.aim;
    const at = (distance, side = 0) => ({
      x: camera.toScreenX(origin.x + dx * distance - dy * side),
      y: camera.toScreenY(origin.y + dy * distance + dx * side),
    });
    const radius = Math.max(1.5, AIM_DOT_RADIUS * camera.scale);
    for (const distance of AIM_DOTS) {
      const dot = at(distance);
      Draw.circle(dot.x, dot.y, radius, this.color, true);
    }
    const tip = at(AIM_ARROW_TIP);
    const back = AIM_ARROW_TIP - AIM_ARROW_LENGTH;
    const left = at(back, AIM_ARROW_WIDTH / 2);
    const right = at(back, -AIM_ARROW_WIDTH / 2);
    Draw.triangle(tip.x, tip.y, left.x, left.y, right.x, right.y, this.color);
  }

  /**
   * Draws the character's sprite, centered on the hitbox and standing on its
   * bottom edge. Crouching squashes it to the crouched hitbox height.
   * @param {import("./camera.js").Camera2D} camera
   * @param {boolean} hidden skip drawing, only work out where the top is
   * @returns {number} world y of the sprite's top edge
   */
  renderCharacter(camera, hidden) {
    const animation = this.running ? this.character.run : this.character.idle;
    const fps = this.running ? RUN_FPS : IDLE_FPS;
    const frame = Math.floor(this.animationTime * fps) % animation.frames;
    const squash = this.crouching ? CROUCH_HEIGHT / HEIGHT : 1;
    const w = animation.w / SPRITE_PIXELS_PER_CELL;
    const h = (animation.h / SPRITE_PIXELS_PER_CELL) * squash;
    const left = this.x + this.w / 2 - w / 2;
    const top = this.y + this.h - h;
    if (!hidden) {
      const r = camera.toScreenRect(left, top, w, h);
      const mirrored = SPRITES_FACE_RIGHT ? this.facing < 0 : this.facing > 0;
      drawFrame(animation, frame, r.x, r.y, r.w, r.h, mirrored);
    }
    return top;
  }

  /**
   * @param {import("./camera.js").Camera2D} camera
   * @param {number} bottom world y the indicator sits above
   */
  renderReload(camera, bottom) {
    const cx = camera.toScreenX(this.x + this.w / 2);
    const cy = camera.toScreenY(bottom - RELOAD_GAP - RELOAD_RADIUS);
    const radius = Math.max(2, RELOAD_RADIUS * camera.scale);
    const progress = Math.min(1, this.reloadTime / RELOAD_TIME);
    const segments = Math.ceil(progress * RELOAD_SEGMENTS);
    const pointAt = (fraction) => {
      const angle = fraction * Math.PI * 2 - Math.PI / 2;
      return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
    };
    let from = pointAt(0);
    for (let i = 1; i <= segments; i++) {
      const to = pointAt(Math.min(progress, i / RELOAD_SEGMENTS));
      Draw.triangle(cx, cy, from.x, from.y, to.x, to.y, RELOAD_FILL_COLOR);
      from = to;
    }
    Draw.circle(cx, cy, radius, RELOAD_RING_COLOR, false);
  }
}
