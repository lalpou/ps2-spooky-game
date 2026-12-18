import { EFFECT_COLORS } from "./pickups.js";

const SPEED = 18;
// Scaled with SPEED² so the arcs keep their shape and range, about 17 cells at 45°
// and 5 thrown flat, and are only flown faster.
const GRAVITY = 20;
// Keeps a long fall from moving more than a cell per step and passing through tiles.
const MAX_FALL_SPEED = 25;
const SIZE = 0.25;
/** Health a hit takes, so five hits knock out a full-health player. */
const DAMAGE = 10;
/** Poison and fire snowballs hit 20% softer; their damage over time makes up for it. */
const EFFECT_DAMAGE_FACTOR = 0.8;
const COLOR = Color.new(240, 240, 255, 128);
// Splat: a ring that grows from the snowball's size where it hit something.
const SPLAT_TIME = 0.2;
const SPLAT_RADIUS = 0.6;
// Splash: a burst of snow flecks where a snowball hits a player or dummy.
const SPLASH = {
  count: 20,
  minSpeed: 4,
  maxSpeed: 10,
  /** Extra upward kick, so the snow sprays up before it falls. */
  lift: 4,
  /** Share of the snowball's own speed the flecks carry on with. */
  carry: 0.15,
  gravity: 30,
  minLife: 0.35,
  maxLife: 0.6,
  minSize: 0.18,
  maxSize: 0.32,
};
// Two blue tones next to the white keep the burst visible against snow and the pale sky.
const SPLASH_COLORS = [
  Color.new(255, 255, 255, 128),
  Color.new(170, 205, 255, 128),
  Color.new(110, 160, 230, 128),
];

/** Flies in an arc until it hits a tile or a player. */
export class Snowball {
  /**
   * @param {number} x center it is thrown from, in cells
   * @param {number} y center it is thrown from, in cells
   * @param {{x: number, y: number}} aim unit vector of the throw
   * @param {import("./player.js").Player} owner can be hit by it too, once it has left them
   * @param {"poison" | "fire" | null} [effect] poisons or sets fire to whoever it hits
   */
  constructor(x, y, aim, owner, effect = null) {
    this.x = x - SIZE / 2;
    this.y = y - SIZE / 2;
    this.w = SIZE;
    this.h = SIZE;
    this.vx = aim.x * SPEED;
    this.vy = aim.y * SPEED;
    this.owner = owner;
    this.effect = effect;
    /** Snowballs start inside their thrower, so they only count as a hit on them after leaving. */
    this.leftOwner = false;
    /** What it hit, so the world can splash it; stays null when it hits a tile. */
    this.hitTarget = null;
    /** @type {"tile" | "fell" | "hit" | null} why it stopped, for the debug log */
    this.endedBy = null;
    /** @type {Set<object>} targets it overlapped that turned the hit down, for the debug log */
    this.refusedBy = new Set();
    this.alive = true;
  }

  /**
   * @param {number} dt seconds
   * @param {import("./level.js").Level} level
   * @param {{x: number, y: number, w: number, h: number, hit: (damage: number) => boolean,
   *   afflict?: (effect: string) => void}[]} targets players
   */
  update(dt, level, targets) {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.y >= level.height) {
      this.alive = false;
      this.endedBy = "fell";
      return;
    }
    if (level.overlapsSolid(this.x, this.y, this.w, this.h)) {
      this.alive = false;
      this.endedBy = "tile";
      return;
    }
    if (!this.leftOwner && !overlaps(this, this.owner)) this.leftOwner = true;
    for (const target of targets) {
      if (target === this.owner && !this.leftOwner) continue;
      if (!overlaps(this, target)) continue;
      // An invulnerable target is passed through rather than absorbing the snowball.
      const damage = this.effect ? DAMAGE * EFFECT_DAMAGE_FACTOR : DAMAGE;
      if (target.hit(damage)) {
        this.alive = false;
        this.endedBy = "hit";
        this.hitTarget = target;
        if (this.effect) target.afflict?.(this.effect);
      } else {
        this.refusedBy.add(target);
      }
      return;
    }
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const r = camera.toScreenRect(this.x, this.y, this.w, this.h);
    Draw.rect(r.x, r.y, r.w, r.h, this.effect ? EFFECT_COLORS[this.effect] : COLOR);
  }
}

const overlaps = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** A short ring where a snowball hit a player or a tile. */
const between = (min, max) => min + Math.random() * (max - min);

/** Snow flecks bursting off a hit target, flying up and out before falling away. */
export class Splash {
  /** @param {Snowball} snowball the snowball that hit */
  constructor(snowball) {
    const x = snowball.x + snowball.w / 2;
    const y = snowball.y + snowball.h / 2;
    this.flecks = Array.from({ length: SPLASH.count }, (_, i) => {
      const angle = Math.random() * Math.PI * 2;
      const speed = between(SPLASH.minSpeed, SPLASH.maxSpeed);
      const life = between(SPLASH.minLife, SPLASH.maxLife);
      return {
        x,
        y,
        vx: Math.cos(angle) * speed + snowball.vx * SPLASH.carry,
        vy: Math.sin(angle) * speed - SPLASH.lift + snowball.vy * SPLASH.carry,
        size: between(SPLASH.minSize, SPLASH.maxSize),
        age: 0,
        life,
        color: SPLASH_COLORS[i % SPLASH_COLORS.length],
      };
    });
  }

  get alive() {
    return this.flecks.length > 0;
  }

  update(dt) {
    const { flecks } = this;
    const gravity = SPLASH.gravity * dt;
    let kept = 0;
    for (let i = 0; i < flecks.length; i++) {
      const fleck = flecks[i];
      fleck.age += dt;
      fleck.vy += gravity;
      fleck.x += fleck.vx * dt;
      fleck.y += fleck.vy * dt;
      if (fleck.age < fleck.life) flecks[kept++] = fleck;
    }
    flecks.length = kept;
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const { flecks } = this;
    for (let i = 0; i < flecks.length; i++) {
      const fleck = flecks[i];
      // Full size for the first half of its life, then shrinking away.
      const size = fleck.size * Math.min(1, 2 * (1 - fleck.age / fleck.life));
      const left = fleck.x - size / 2;
      const top = fleck.y - size / 2;
      const x = camera.toScreenX(left);
      const y = camera.toScreenY(top);
      Draw.rect(x, y, Math.max(1, camera.toScreenX(left + size) - x), Math.max(1, camera.toScreenY(top + size) - y), fleck.color);
    }
  }
}

export class Splat {
  /** @param {Snowball} snowball */
  constructor(snowball) {
    this.x = snowball.x + snowball.w / 2;
    this.y = snowball.y + snowball.h / 2;
    this.time = 0;
  }

  get alive() {
    return this.time < SPLAT_TIME;
  }

  update(dt) {
    this.time += dt;
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    const progress = this.time / SPLAT_TIME;
    const radius =
      (SIZE / 2 + (SPLAT_RADIUS - SIZE / 2) * progress) * camera.scale;
    const x = camera.toScreenX(this.x);
    const y = camera.toScreenY(this.y);
    Draw.circle(x, y, radius, COLOR, false);
    if (progress < 0.5) Draw.circle(x, y, radius / 2, COLOR, true);
  }
}
