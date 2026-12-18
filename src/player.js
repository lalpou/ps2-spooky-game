import { Snowball } from "./snowball.js";
import { drawFrame } from "./sprite.js";
import { drawStatus } from "./status.js";
import { STATUS_TIME, EFFECT_COLORS, EFFECT_TINTS } from "./pickups.js";

// PS2 ADPCM, made with tools/make-adpcm.py. Loaded once here: players are made anew every round.
const JUMP_SOUND = Sound.Sfx("assets/sfx/jump.adp");
const DASH_SOUND = Sound.Sfx("assets/sfx/dash.adp");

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
/**
 * Standing on ice (glacier tiles): much less grip than ground. Letting go of
 * the stick at full speed slides about 2.4 cells instead of 0.16, and turning
 * around takes a moment.
 */
const ICE = { accel: 40, decel: 10, turn: 50 };
/** Peak of a held ground jump, in cells. */
const JUMP_HEIGHT = 2.5;
/** Height an air jump adds from the top of the first one, in cells. */
const AIR_JUMP_HEIGHT = 2;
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
export const DODGE_INVULNERABLE_TIME = 0.3;
const DODGE_COOLDOWN = 2;
/** Recharge bar under the feet while the dash cools down, in cells. */
const DASH_BAR = { width: 0.9, height: 0.12, gap: 0.1 };
const DASH_BAR_BACK_COLOR = Color.new(15, 15, 30, 128);
const DASH_BAR_FILL_COLOR = Color.new(140, 220, 255, 128);
/**
 * Share of the dash's vertical speed kept when it ends. A little carry makes
 * an upward dash flow into the fall instead of stopping dead in the air.
 */
const DODGE_END_VERTICAL_KEEP = 0.3;

export const MAX_HEALTH = 100;
export const MAX_SNOWBALLS = 3;
const THROW_COOLDOWN = 0.3;
/** Seconds Square has to be held, crouched on the ground, to refill all snowballs. */
const RELOAD_TIME = 1;

// Pickup effects. Each status lasts STATUS_TIME seconds (see pickups.js).
/** While sped up: running this much faster... */
const SPEED_BOOST = 1.4;
/** ...and reloading in this share of the usual time. */
const SPEED_RELOAD_FACTOR = 0.5;
/** Health a heart gives back, up to MAX_HEALTH. */
const HEART_HEAL = 50;
/** Poisoned or burning players lose this much health every TICK_INTERVAL seconds. */
const TICK_DAMAGE = 2;
const TICK_INTERVAL = 1;
/** A character's weakness (penguin: poison, snowman: fire) multiplies those ticks. */
const WEAKNESS_MULTIPLIER = 2;
/** Seconds of white flash on a poison or fire tick; shorter than a snowball hit's. */
const TICK_FLASH_TIME = 0.06;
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
/** Seconds a hit player is drawn as a solid white silhouette. */
const HIT_FLASH_TIME = 0.12;
// A knocked-out character melts into the ground, then fades away.
const MELT_TIME = 0.5;
const MELT_FADE_TIME = 0.3;
/** Height left at the end of the melt, as a fraction of the sprite's. */
const MELT_HEIGHT = 0.15;
/** How much wider than the sprite the melted puddle gets, as a fraction. */
const MELT_SPREAD = 0.5;
const FLASH_COLOR = Color.new(255, 255, 255, 128);
/** Seconds each afterimage of a dash stays on screen while it fades. */
const DASH_TRAIL_LIFE = 0.2;
/** Alpha of a fresh afterimage; 128 is opaque. */
const DASH_TRAIL_ALPHA = 80;
/** How much the sprite stretches along the dash and thins across it. */
const DASH_STRETCH = 0.35;
/** The run cycle plays this many times faster during a dash, for a scrambling look. */
const DASH_ANIMATION_SPEEDUP = 2.5;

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
/**
 * Below this horizontal speed, in cells per second, the idle animation plays.
 * Above it the run animation plays only while the player steers; sliding with
 * no input (on ice) holds a still pose.
 */
const RUN_ANIMATION_SPEED = 0.5;

/** Keeps edges that exactly touch a tile from counting as overlapping it. */
const EPSILON = 0.0001;

const WIDTH = 0.75;
const HEIGHT = 1;
const CROUCH_HEIGHT = 0.5;

/** Shared by every player without a status, which is most frames. Never changed. */
const NO_STATUSES = [];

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
  const rates = !player.grounded ? AIR : player.onIce ? ICE : GROUND;
  if (moveX === 0) return rates.decel;
  if (player.vx !== 0 && Math.sign(moveX) !== Math.sign(player.vx))
    return rates.turn;
  return rates.accel;
}

/**
 * On ice only if every solid tile under the feet is ice, so a foot on snow still grips.
 * @param {import("./level.js").Level} level
 * @returns {boolean}
 */
function standsOnIce(level, left, right, row) {
  let ice = false;
  for (let tx = left; tx <= right; tx++) {
    if (!level.isSolid(tx, row)) continue;
    if (!level.isIce(tx, row)) return false;
    ice = true;
  }
  return ice;
}

/**
 * Sideways part of the right stick's aim that turns the player to face it.
 * Aiming nearly straight up or down keeps the current facing, so it doesn't
 * flicker between sides.
 */
const AIM_TURN_THRESHOLD = 0.2;

/**
 * @typedef {object} SpritePose
 * @property {import("./characterselect.js").Animation} animation
 * @property {"idle" | "run"} kind which of the character's sheets the frame is from
 * @property {number} frame
 * @property {boolean} mirrored
 * @property {number} left in cells
 * @property {number} top in cells
 * @property {number} w in cells
 * @property {number} h in cells
 */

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
    /** Standing only on ice tiles, which have less grip. */
    this.onIce = false;
    this.crouching = false;
    this.jumping = false;
    this.coyoteTime = 0;
    this.jumpBuffer = 0;
    this.airJumpsLeft = AIR_JUMPS;
    this.dodgeTime = 0;
    this.dodgeCooldown = 0;
    this.invulnerableTime = 0;
    /** Seconds left of the white flash after being hit. */
    this.flashTime = 0;
    /** @type {{pose: SpritePose, age: number}[]} afterimages left behind by a dash, oldest first */
    this.dashTrail = [];
    this.health = MAX_HEALTH;
    this.snowballs = MAX_SNOWBALLS;
    this.throwCooldown = 0;
    /** @type {{x: number, y: number} | null} unit vector the right stick aims in, null while centered */
    this.aim = null;
    this.reloadTime = 0;
    /** Seconds of speed boost left, from a gold ornament. */
    this.speedTime = 0;
    /** Poison and fire on this player: damage ticks still to come, and seconds to the next. */
    this.statuses = { poison: { ticksLeft: 0, timer: 0 }, fire: { ticksLeft: 0, timer: 0 } };
    /** @type {"poison" | "fire" | null} what the enhanced snowballs in hand do */
    this.ammoEffect = null;
    /** How many of the snowballs in hand are enhanced; they are thrown first. */
    this.enhancedAmmo = 0;
    /**
     * Damage taken since the world last looked, for the floating numbers.
     * @type {{amount: number, effect: "poison" | "fire" | null}[]}
     */
    this.damageTaken = [];
    /** Seconds since the current animation started. */
    this.animationTime = 0;
    this.running = false;
    this.sliding = false;
    /** Seconds since being knocked out, for the melt. */
    this.knockedOutTime = 0;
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
    if (!this.alive) {
      this.updateKnockedOut(dt, level);
      return null;
    }
    const pad = controller.pad;
    const wasDodging = this.dodgeTime > 0;
    this.dodgeTime = countDown(this.dodgeTime, dt);
    if (wasDodging && this.dodgeTime === 0) this.vy *= DODGE_END_VERTICAL_KEEP;
    this.dodgeCooldown = countDown(this.dodgeCooldown, dt);
    this.invulnerableTime = countDown(this.invulnerableTime, dt);
    this.flashTime = countDown(this.flashTime, dt);
    this.speedTime = countDown(this.speedTime, dt);
    this.updateStatuses(dt);
    const trail = this.dashTrail;
    if (trail.length > 0) {
      let kept = 0;
      for (let i = 0; i < trail.length; i++) {
        const ghost = trail[i];
        ghost.age += dt;
        if (ghost.age < DASH_TRAIL_LIFE) trail[kept++] = ghost;
      }
      trail.length = kept;
    }
    this.throwCooldown = countDown(this.throwCooldown, dt);
    this.animationTime += dt;

    const reloading =
      pad.pressed(Pads.SQUARE) &&
      this.grounded &&
      this.snowballs < MAX_SNOWBALLS;
    this.updateCrouch(
      (controller.isDownHeld() || reloading) && this.grounded,
      level,
    );

    const moveX = reloading ? 0 : controller.getMoveX();
    this.aim = controller.getAim();
    // The right stick wins over walking, so a player can back off while throwing forwards.
    if (this.aim && Math.abs(this.aim.x) > AIM_TURN_THRESHOLD)
      this.facing = this.aim.x > 0 ? 1 : -1;
    else if (moveX !== 0) this.facing = moveX > 0 ? 1 : -1;

    if (!reloading && pad.justPressed(Pads.CIRCLE) && this.dodgeCooldown === 0) {
      this.dodgeDirection = controller.getMoveDirection() ?? {
        x: this.facing,
        y: 0,
      };
      this.dodgeTime = DODGE_TIME;
      DASH_SOUND.play();
      this.dodgeCooldown = DODGE_COOLDOWN;
      this.invulnerableTime = DODGE_INVULNERABLE_TIME;
    }

    if (this.dodgeTime > 0) {
      this.vx = this.dodgeDirection.x * DODGE_SPEED;
      this.vy = this.dodgeDirection.y * DODGE_SPEED;
    } else {
      const boost = this.speedTime > 0 ? SPEED_BOOST : 1;
      const speed = (this.crouching ? CROUCH_SPEED : RUN_SPEED) * boost;
      this.vx = reloading
        ? 0
        : approach(this.vx, moveX * speed, horizontalRate(this, moveX) * dt);
      if (!reloading) this.updateJump(dt, pad);
      const gravity = this.vy < 0 ? RISE_GRAVITY : FALL_GRAVITY;
      this.vy = Math.min(this.vy + gravity * dt, MAX_FALL_SPEED);
    }

    this.moveX(this.vx * dt, level);
    this.moveY(this.vy * dt, level);
    if (this.dodgeTime > 0 && this.character) {
      this.dashTrail.push({ pose: this.spritePose(), age: 0 });
    }
    if (this.fellOut(level)) this.health = 0;

    const moving = this.grounded && Math.abs(this.vx) > RUN_ANIMATION_SPEED;
    const running = moving && moveX !== 0;
    if (running !== this.running) this.animationTime = 0;
    this.running = running;
    /** Gliding along the ground with no input, e.g. after letting go on ice. A dash animates on its own. */
    this.sliding = moving && moveX === 0 && this.dodgeTime === 0;
    // Held still while sliding, so the idle animation starts from its first frame afterwards.
    if (this.sliding) this.animationTime = 0;

    // Letting go of Square before the time is up loses the progress.
    this.reloadTime = reloading ? this.reloadTime + dt : 0;
    if (this.reloadTime >= this.reloadDuration()) {
      this.snowballs = MAX_SNOWBALLS;
      this.reloadTime = 0;
    }

    if (pad.justPressed(Pads.R1)) {
      const aim = this.aim ?? {
        x: this.facing * Math.cos(DEFAULT_THROW_ANGLE),
        y: -Math.sin(DEFAULT_THROW_ANGLE),
      };
      return this.throwSnowball(aim);
    }
    return null;
  }

  /**
   * Knocked out: input is ignored, and the body slides to a stop and falls to the ground.
   * @param {number} dt seconds
   * @param {import("./level.js").Level} level
   */
  updateKnockedOut(dt, level) {
    this.knockedOutTime += dt;
    this.flashTime = countDown(this.flashTime, dt);
    this.dodgeTime = 0;
    this.dashTrail.length = 0;
    this.aim = null;
    this.reloadTime = 0;
    this.running = false;
    this.sliding = false;
    this.vx = approach(this.vx, 0, horizontalRate(this, 0) * dt);
    this.vy = Math.min(this.vy + FALL_GRAVITY * dt, MAX_FALL_SPEED);
    this.moveX(this.vx * dt, level);
    this.moveY(this.vy * dt, level);
  }

  updateJump(dt, pad) {
    if (this.grounded) this.airJumpsLeft = AIR_JUMPS;
    this.coyoteTime = this.grounded
      ? COYOTE_TIME
      : countDown(this.coyoteTime, dt);
    const jumpPressed = pad.justPressed(Pads.CROSS);
    this.jumpBuffer = jumpPressed
      ? JUMP_BUFFER
      : countDown(this.jumpBuffer, dt);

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
    JUMP_SOUND.play();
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
    // Enhanced snowballs go first.
    let effect = null;
    if (this.enhancedAmmo > 0) {
      effect = this.ammoEffect;
      this.enhancedAmmo--;
      if (this.enhancedAmmo === 0) this.ammoEffect = null;
    }
    const origin = this.throwOrigin();
    return new Snowball(origin.x, origin.y, aim, this, effect);
  }

  /** @returns {number} seconds Square has to be held to refill, shorter while sped up */
  reloadDuration() {
    return this.speedTime > 0 ? RELOAD_TIME * SPEED_RELOAD_FACTOR : RELOAD_TIME;
  }

  /**
   * Applies a pickup the player touched.
   * @param {"speed" | "poison" | "fire" | "heal" | null} effect
   */
  collect(effect) {
    if (effect === "speed") {
      this.speedTime = STATUS_TIME;
    } else if (effect === "poison" || effect === "fire") {
      // The snowballs already in hand take on the effect; a later refill adds plain ones.
      this.ammoEffect = effect;
      this.enhancedAmmo = this.snowballs;
    } else if (effect === "heal") {
      this.health = Math.min(MAX_HEALTH, this.health + HEART_HEAL);
    }
  }

  /**
   * Poisoned or set on fire by a snowball. Lasts STATUS_TIME seconds; another hit
   * of the same kind starts it over.
   * @param {"poison" | "fire"} effect
   */
  afflict(effect) {
    const status = this.statuses[effect];
    if (status.ticksLeft === 0) status.timer = TICK_INTERVAL;
    status.ticksLeft = Math.round(STATUS_TIME / TICK_INTERVAL);
  }

  /** Damage ticks from poison and fire. They ignore invulnerability, like a fall does. */
  updateStatuses(dt) {
    const { poison, fire } = this.statuses;
    if (poison.ticksLeft !== 0) this.tickStatus("poison", poison, dt);
    if (fire.ticksLeft !== 0) this.tickStatus("fire", fire, dt);
  }

  /**
   * @param {"poison" | "fire"} effect
   * @param {{ticksLeft: number, timer: number}} status
   * @param {number} dt seconds
   */
  tickStatus(effect, status, dt) {
    status.timer -= dt;
    while (status.timer <= 0 && status.ticksLeft > 0 && this.alive) {
      status.timer += TICK_INTERVAL;
      status.ticksLeft--;
      const weak = this.character?.weakTo === effect ? WEAKNESS_MULTIPLIER : 1;
      const damage = TICK_DAMAGE * weak;
      this.health = Math.max(0, this.health - damage);
      this.flashTime = Math.max(this.flashTime, TICK_FLASH_TIME);
      this.damageTaken.push({ amount: damage, effect });
    }
    if (!this.alive) status.ticksLeft = 0;
  }

  /**
   * Statuses on the player now, for the indicator under the health bar.
   * @returns {{effect: "speed" | "poison" | "fire", fraction: number}[]} fraction of the time left, 0 to 1
   */
  activeStatuses() {
    const { poison, fire } = this.statuses;
    if (this.speedTime <= 0 && poison.ticksLeft === 0 && fire.ticksLeft === 0) return NO_STATUSES;
    const active = [];
    if (this.speedTime > 0) active.push({ effect: "speed", fraction: this.speedTime / STATUS_TIME });
    for (const effect of ["poison", "fire"]) {
      const { ticksLeft, timer } = this.statuses[effect];
      if (ticksLeft === 0) continue;
      const left = (ticksLeft - 1) * TICK_INTERVAL + timer;
      active.push({ effect, fraction: Math.min(1, left / STATUS_TIME) });
    }
    return active;
  }

  /** @returns {object | undefined} sprite tint for the strongest status on the player */
  statusTint() {
    if (this.statuses.fire.ticksLeft > 0) return EFFECT_TINTS.fire;
    if (this.statuses.poison.ticksLeft > 0) return EFFECT_TINTS.poison;
    if (this.speedTime > 0) return EFFECT_TINTS.speed;
    return undefined;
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
   * Takes a hit, unless invulnerable from a dodge.
   * @param {number} damage health lost
   * @returns {boolean} true if the hit landed
   */
  hit(damage) {
    if (this.invulnerable || !this.alive) return false;
    this.health = Math.max(0, this.health - damage);
    this.flashTime = HIT_FLASH_TIME;
    this.damageTaken.push({ amount: damage, effect: null });
    return true;
  }

  /** Moves horizontally and stops at the first solid column. */
  moveX(dx, level) {
    if (dx === 0) return;
    this.x += dx;
    const top = Math.floor(this.y + EPSILON);
    const bottom = Math.floor(this.y + this.h - EPSILON);
    const edge =
      dx > 0
        ? Math.floor(this.x + this.w - EPSILON)
        : Math.floor(this.x + EPSILON);
    for (let ty = top; ty <= bottom; ty++) {
      if (!level.isSolid(edge, ty)) continue;
      const lift = this.y + this.h - ty;
      if (
        lift <= LEDGE_LIFT &&
        !level.overlapsSolid(this.x, this.y - lift, this.w, this.h)
      ) {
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
    if (level.overlapsSolid(this.x + shift, this.y, this.w, this.h))
      return false;
    this.x += shift;
    return true;
  }

  /** Moves vertically, landing on or bumping into the first solid row. */
  moveY(dy, level) {
    this.grounded = false;
    this.onIce = false;
    if (dy === 0) return;
    this.y += dy;
    const left = Math.floor(this.x + EPSILON);
    const right = Math.floor(this.x + this.w - EPSILON);
    const edge =
      dy > 0
        ? Math.floor(this.y + this.h - EPSILON)
        : Math.floor(this.y + EPSILON);
    if (dy < 0 && this.nudgePastCorner(level, left, right, edge)) return;
    for (let tx = left; tx <= right; tx++) {
      if (!level.isSolid(tx, edge)) continue;
      if (dy > 0) {
        this.y = edge - this.h;
        this.grounded = true;
        this.onIce = standsOnIce(level, left, right, edge);
      } else {
        this.y = edge + 1;
      }
      this.vy = 0;
      return;
    }
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    if (!this.alive) {
      this.renderKnockedOut(camera);
      return;
    }
    const flashing = this.flashTime > 0;
    let top = this.y;
    if (this.character) {
      top = this.renderCharacter(camera, flashing);
    } else {
      const r = camera.toScreenRect(this.x, this.y, this.w, this.h);
      Draw.rect(r.x, r.y, r.w, r.h, flashing ? FLASH_COLOR : this.color);
    }

    const statusTop = drawStatus(camera, this.x + this.w / 2, top, {
      health: this.health,
      maxHealth: MAX_HEALTH,
      ammo: this.snowballs,
      maxAmmo: MAX_SNOWBALLS,
      enhancedAmmo: this.enhancedAmmo,
      enhancedColor: this.ammoEffect ? EFFECT_COLORS[this.ammoEffect] : undefined,
      statuses: this.activeStatuses(),
    });
    if (this.reloadTime > 0) this.renderReload(camera, statusTop);
    if (this.dodgeCooldown > 0) this.renderDashCooldown(camera);
    if (this.aim) this.renderAim(camera);
  }

  /**
   * The melt: squashed flat onto the ground over MELT_TIME, then faded out.
   * @param {import("./camera.js").Camera2D} camera
   */
  renderKnockedOut(camera) {
    const time = this.knockedOutTime;
    if (time >= MELT_TIME + MELT_FADE_TIME) return;
    const melted = Math.min(1, time / MELT_TIME);
    const squash = melted * melted;
    const alpha = Math.round(128 * Math.min(1, (MELT_TIME + MELT_FADE_TIME - time) / MELT_FADE_TIME));
    const flashing = this.flashTime > 0;
    const animation = this.character?.idle;
    const fullW = animation ? animation.w / SPRITE_PIXELS_PER_CELL : this.w;
    const fullH = animation ? animation.h / SPRITE_PIXELS_PER_CELL : this.h;
    const w = fullW * (1 + MELT_SPREAD * squash);
    const h = fullH * (1 - (1 - MELT_HEIGHT) * squash);
    const r = camera.toScreenRect(this.x + this.w / 2 - w / 2, this.y + this.h - h, w, h);
    if (r.h < 1) return;
    if (!animation) {
      const color = flashing ? FLASH_COLOR : this.color;
      Draw.rect(r.x, r.y, r.w, r.h, Color.new(Color.getR(color), Color.getG(color), Color.getB(color), alpha));
      return;
    }
    const mirrored = SPRITES_FACE_RIGHT ? this.facing < 0 : this.facing > 0;
    drawFrame(
      flashing ? this.character.flash.idle : animation,
      0,
      r.x,
      r.y,
      r.w,
      r.h,
      mirrored,
      alpha < 128 ? Color.new(128, 128, 128, alpha) : undefined,
    );
  }

  /** @param {import("./camera.js").Camera2D} camera */
  renderDashCooldown(camera) {
    const { width, height, gap } = DASH_BAR;
    const x = this.x + this.w / 2 - width / 2;
    const y = this.y + this.h + gap;
    const back = camera.toScreenRect(x, y, width, height);
    const barHeight = Math.max(2, back.h);
    Draw.rect(back.x, back.y, back.w, barHeight, DASH_BAR_BACK_COLOR);
    const charged = 1 - this.dodgeCooldown / DODGE_COOLDOWN;
    const fill = Math.round(back.w * charged);
    if (fill > 0)
      Draw.rect(back.x, back.y, fill, barHeight, DASH_BAR_FILL_COLOR);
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
   * @param {boolean} flashing drawn as a white silhouette, for a fresh hit
   * @returns {number} world y of the sprite's top edge
   */
  /**
   * Which frame to draw and where, in cells. While dashing the run cycle plays
   * fast and the sprite stretches along the dash, centred on the hitbox.
   * @returns {SpritePose}
   */
  spritePose() {
    const dashing = this.dodgeTime > 0;
    const kind = this.running || dashing ? "run" : "idle";
    const animation = this.character[kind];
    let fps = this.running ? RUN_FPS : IDLE_FPS;
    if (dashing) fps = RUN_FPS * DASH_ANIMATION_SPEEDUP;
    // A slide with no input (on ice) is held on the first idle frame, so nothing animates.
    const frame =
      this.sliding && !dashing ? 0 : Math.floor(this.animationTime * fps) % animation.frames;
    let w = animation.w / SPRITE_PIXELS_PER_CELL;
    let h =
      (animation.h / SPRITE_PIXELS_PER_CELL) *
      (this.crouching ? CROUCH_HEIGHT / HEIGHT : 1);
    const mirrored = SPRITES_FACE_RIGHT ? this.facing < 0 : this.facing > 0;
    if (!dashing) {
      return {
        animation,
        kind,
        frame,
        mirrored,
        w,
        h,
        left: this.x + this.w / 2 - w / 2,
        top: this.y + this.h - h,
      };
    }
    const across = Math.abs(this.dodgeDirection.x);
    const along = Math.abs(this.dodgeDirection.y);
    w *= 1 + DASH_STRETCH * across - (DASH_STRETCH / 2) * along;
    h *= 1 + DASH_STRETCH * along - (DASH_STRETCH / 2) * across;
    const centerX = this.x + this.w / 2;
    const centerY = this.y + this.h / 2;
    return {
      animation,
      kind,
      frame,
      mirrored,
      w,
      h,
      left: centerX - w / 2,
      top: centerY - h / 2,
    };
  }

  /**
   * @param {import("./camera.js").Camera2D} camera
   * @param {SpritePose} pose
   * @param {number} [tint]
   * @param {boolean} [flash] drawn as a white silhouette instead
   */
  drawPose(camera, pose, tint, flash = false) {
    const r = camera.toScreenRect(pose.left, pose.top, pose.w, pose.h);
    drawFrame(
      flash ? this.character.flash[pose.kind] : pose.animation,
      pose.frame,
      r.x,
      r.y,
      r.w,
      r.h,
      pose.mirrored,
      tint,
    );
  }

  /** @param {import("./camera.js").Camera2D} camera */
  renderDashTrail(camera) {
    if (this.dashTrail.length === 0) return;
    const { r, g, b } = this.character.dashTint;
    for (const ghost of this.dashTrail) {
      const alpha = Math.round(
        DASH_TRAIL_ALPHA * (1 - ghost.age / DASH_TRAIL_LIFE),
      );
      this.drawPose(camera, ghost.pose, Color.new(r, g, b, alpha));
    }
  }

  renderCharacter(camera, flashing) {
    const pose = this.spritePose();
    this.renderDashTrail(camera);
    this.drawPose(camera, pose, flashing ? undefined : this.statusTint(), flashing);
    return Math.min(pose.top, this.y + this.h - pose.h);
  }

  /**
   * @param {import("./camera.js").Camera2D} camera
   * @param {number} bottom world y the indicator sits above
   */
  renderReload(camera, bottom) {
    const cx = camera.toScreenX(this.x + this.w / 2);
    const cy = camera.toScreenY(bottom - RELOAD_GAP - RELOAD_RADIUS);
    const radius = Math.max(2, RELOAD_RADIUS * camera.scale);
    const progress = Math.min(1, this.reloadTime / this.reloadDuration());
    const segments = Math.ceil(progress * RELOAD_SEGMENTS);
    const pointAt = (fraction) => {
      const angle = fraction * Math.PI * 2 - Math.PI / 2;
      return {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      };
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
