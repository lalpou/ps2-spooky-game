// Pickups are placed in the map editor like any other sprite. The level takes them
// out of the map drawing and the world turns them into things a player collects by
// touching them. They never block anyone. Ornaments come back RESPAWN_TIME seconds
// after being taken; everything comes back at the start of each round.

/** Seconds every status lasts: speed, and being poisoned or set on fire. */
export const STATUS_TIME = 5;
/** Seconds until a taken ornament appears again in the same place. */
const RESPAWN_TIME = 15;
/** Pickups that respawn; the rest (the heart) stay gone until the next round. */
const RESPAWNS = /^xmas\/ornament_/;
/**
 * A respawning ornament comes back as one of these, never the kind just taken, so a
 * spot doesn't always give the same effect.
 */
export const RESPAWN_KINDS = ["xmas/ornament_gold", "xmas/ornament_purple", "xmas/ornament_red"];

/**
 * What each pickup does, by its sprite name in the map. Blue and green ornaments
 * are pickups too but have no effect yet. Must match PICKUPS in tools/map-editor/editor.js.
 * @type {Record<string, "speed" | "poison" | "fire" | "heal" | null>}
 */
export const PICKUPS = {
  "xmas/ornament_gold": "speed",
  "xmas/ornament_purple": "poison",
  "xmas/ornament_red": "fire",
  "xmas/ornament_blue": null,
  "xmas/ornament_green": null,
  heart: "heal",
};

/**
 * Colours for the statuses: poison and fire snowballs, the ammo row above a head, and
 * tints on a player who is poisoned, burning or sped up. Tints multiply the sprite with
 * 128 as 1.0, so they are kept close to 128.
 */
export const EFFECT_COLORS = {
  poison: Color.new(190, 110, 235, 128),
  fire: Color.new(245, 95, 55, 128),
  speed: Color.new(250, 210, 70, 128),
};
/** The ornament each status came from, shown as its icon under the health bar. */
export const STATUS_ICONS = {
  speed: "xmas/ornament_gold",
  poison: "xmas/ornament_purple",
  fire: "xmas/ornament_red",
};
export const EFFECT_TINTS = {
  poison: Color.new(140, 85, 165, 128),
  fire: Color.new(175, 85, 60, 128),
  speed: Color.new(165, 150, 80, 128),
};

/**
 * How far around a pickup still counts as touching it, in cells. Player sprites are
 * drawn a tile wide but their hitbox is 0.75, so without this a player can visibly
 * stand on a pickup without their hitbox reaching it.
 */
const REACH = 0.2;

/** Cells per second a pickup dropped from the sky falls: slowly. */
const FALL_SPEED = 2;

/** Pickups bob this many screen pixels up and down, so they read as something to grab... */
const BOB_PIXELS = 5;
/** ...slowly: one full wave every 2 seconds. */
const BOB_SPEED = Math.PI;
/** Phase step per cell, so a row of pickups ripples instead of bobbing together. */
const BOB_WAVE = 0.6;

export class Pickup {
  /**
   * @param {{name: string, sprite: object, x: number, y: number, w: number, h: number}} spawn
   *   where the level drew it, in cells
   * @param {{landY?: number}} [options] dropped from the sky: falls until its y reaches
   *   landY, and is gone for good once taken
   */
  constructor(spawn, { landY } = {}) {
    const dropped = landY !== undefined;
    this.name = spawn.name;
    this.sprite = spawn.sprite;
    this.x = spawn.x;
    this.y = spawn.y;
    this.w = spawn.w;
    this.h = spawn.h;
    this.effect = PICKUPS[spawn.name] ?? null;
    this.taken = false;
    /** Seconds until it is back after being taken; Infinity if it doesn't come back. */
    this.respawnIn = 0;
    // Neighbouring pickups bob out of step, so a row of them ripples like a wave.
    this.phase = spawn.x * BOB_WAVE;
    this.dropped = dropped;
    /** Still falling from the sky. */
    this.falling = dropped;
    /** Where a dropped pickup stops, standing on the ground found when it was dropped. */
    this.landY = landY;
    /** Taken or fallen out of the map, for good: the world removes it. */
    this.gone = false;
  }

  /**
   * Turns into another kind of pickup in the same spot, e.g. on respawn.
   * @param {string} name
   * @param {object} sprite
   */
  become(name, sprite) {
    const centerX = this.x + this.w / 2;
    const bottom = this.y + this.h;
    const oldH = this.h;
    this.name = name;
    this.sprite = sprite;
    this.effect = PICKUPS[name] ?? null;
    this.w = sprite.cw;
    this.h = sprite.ch;
    this.x = centerX - this.w / 2;
    this.y = bottom - this.h;
    // A falling pickup still lands with its bottom on the same ground.
    if (this.landY !== undefined) this.landY += oldH - this.h;
  }

  /** Taken by a player: hidden until it respawns, or for the rest of the round. */
  take() {
    this.taken = true;
    this.gone = this.dropped;
    this.respawnIn = !this.dropped && RESPAWNS.test(this.name) ? RESPAWN_TIME : Infinity;
  }

  /**
   * @param {number} dt seconds
   * @param {import("./level.js").Level} level
   */
  update(dt, level) {
    if (this.falling) this.fall(dt);
    if (!this.taken) return;
    this.respawnIn -= dt;
    if (this.respawnIn <= 0) this.taken = false;
  }

  /**
   * Falls straight down to its landing spot. It starts above the screen, so on a map
   * with a ceiling it passes through the ceiling on the way in.
   */
  fall(dt) {
    this.y += FALL_SPEED * dt;
    if (this.y >= this.landY) {
      this.y = this.landY;
      this.falling = false;
    }
  }

  /**
   * True when a player's hitbox is within REACH of the pickup, which covers how far
   * their sprite is drawn past the hitbox.
   * @param {{x: number, y: number, w: number, h: number}} box a player's hitbox
   */
  touches(box) {
    // The same comparisons as overlapChecks(box, true), without building an array for
    // every pickup and player each frame.
    const f = Math.fround;
    return (
      f(box.x) < f(this.x + this.w + REACH) &&
      f(box.x + box.w) > f(this.x - REACH) &&
      f(box.y) < f(this.y + this.h + REACH) &&
      f(box.y + box.h) > f(this.y - REACH)
    );
  }

  /**
   * The four edge comparisons of touches(). AthenaEnv has a separate 32-bit float type,
   * and comparing one with an ordinary number gives wrong results on the console: a
   * player standing on a pickup was logged as not touching it. The old maze code hit
   * the same and forced both sides to float32, so this does too.
   * @param {{x: number, y: number, w: number, h: number}} box
   * @param {boolean} asFloat32 compare as float32 (the fix); false compares the raw values, for the debug log
   * @returns {boolean[]} left, right, top, bottom edges overlap
   */
  overlapChecks(box, asFloat32) {
    const f = asFloat32 ? Math.fround : (v) => v;
    return [
      f(box.x) < f(this.x + this.w + REACH),
      f(box.x + box.w) > f(this.x - REACH),
      f(box.y) < f(this.y + this.h + REACH),
      f(box.y + box.h) > f(this.y - REACH),
    ];
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera, time) {
    if (this.taken) return;
    const { sprite } = this;
    // In screen pixels, so the bob is the same size however far the camera zooms.
    const y = this.y + (Math.sin(time * BOB_SPEED + this.phase) * BOB_PIXELS) / camera.scale;
    const r = camera.toScreenRect(this.x, y, this.w, this.h);
    const { image } = sprite;
    image.startx = sprite.x;
    image.starty = sprite.y;
    image.endx = sprite.x2;
    image.endy = sprite.y2;
    image.width = r.w;
    image.height = r.h;
    image.draw(r.x, r.y);
  }
}
