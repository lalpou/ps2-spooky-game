// Floating damage numbers: "-10" pops up where a player takes damage, rises and fades.

import { Label } from "./ui/label.js";

/** Seconds a number stays on screen. */
const LIFE = 0.8;
/** Cells per second it rises at first; it slows as it fades. */
const RISE_SPEED = 1.6;
/** Numbers start up to half this far to either side, so quick ticks don't stack exactly. */
const SPREAD = 0.5;
/**
 * Text tints, 128 per channel being the font's own white: white for snowball hits,
 * purple and red for poison and fire ticks.
 */
const TINTS = {
  hit: [128, 128, 128],
  poison: [110, 60, 128],
  fire: [128, 55, 30],
};

const label = new Label("", { scale: 1 });

export class DamageNumber {
  /**
   * @param {{x: number, y: number, w: number}} target who took the damage, in cells
   * @param {number} amount health lost
   * @param {"poison" | "fire" | null} effect what caused it; null for a snowball hit
   */
  constructor(target, amount, effect) {
    this.x = target.x + target.w / 2 + (Math.random() - 0.5) * SPREAD;
    this.y = target.y;
    this.text = `-${Math.round(amount)}`;
    this.tint = TINTS[effect ?? "hit"];
    this.age = 0;
    this.alive = true;
  }

  /** @param {number} dt seconds */
  update(dt) {
    this.age += dt;
    this.y -= RISE_SPEED * (1 - this.age / LIFE) * dt;
    this.alive = this.age < LIFE;
  }

  /** @param {import("./camera.js").Camera2D} camera */
  render(camera) {
    // Fully visible for the first half, then fades out.
    const alpha = Math.round(128 * Math.min(1, 2 * (1 - this.age / LIFE)));
    const [r, g, b] = this.tint;
    label.text = this.text;
    const { width, height } = label.size;
    label.render(camera.toScreenX(this.x) - width / 2, camera.toScreenY(this.y) - height, Color.new(r, g, b, alpha));
  }
}
