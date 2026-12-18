// Stick has to be pushed at least this far down to count, so running with a
// slightly tilted stick does not crouch.
const DOWN_THRESHOLD = 0.6;
/**
 * Sideways tilt that already counts as full speed. PS2 sticks are imprecise, so a
 * light push should run rather than walk; tilts between the deadzone and this
 * ramp up from a standstill.
 */
const FULL_TILT = 0.5;

export class Controller {
  constructor(pad, deadzone) {
    this.pad = Pads.get(pad);
    this.deadzone = deadzone;
  }

  getLeftStick() {
    return this.readStick(this.pad.lx, this.pad.ly);
  }

  getRightStick() {
    return this.readStick(this.pad.rx, this.pad.ry);
  }

  /**
   * Direction to throw in: the right stick, or the left stick while the right
   * one is centered.
   * @returns {{x: number, y: number} | null} unit vector, or null if both sticks are centered
   */
  getAim() {
    for (const stick of [this.getRightStick(), this.getLeftStick()]) {
      const length = Math.hypot(stick.x, stick.y);
      if (length > 0) return { x: stick.x / length, y: stick.y / length };
    }
    return null;
  }

  readStick(rawX, rawY) {
    let x = rawX / 128;
    let y = rawY / 128;

    const length = Math.hypot(x, y);
    if (length < this.deadzone) return { x: 0, y: 0 };
    if (length > 1) {
      x /= length;
      y /= length;
    }
    return { x, y };
  }

  /** @returns {number} -1 (left) to 1 (right), from the D-pad or the left stick */
  getMoveX() {
    if (this.pad.pressed(Pads.LEFT)) return -1;
    if (this.pad.pressed(Pads.RIGHT)) return 1;
    const x = this.pad.lx / 128;
    const tilt = Math.abs(x);
    if (tilt < this.deadzone) return 0;
    const amount = Math.min(1, (tilt - this.deadzone) / (FULL_TILT - this.deadzone));
    return Math.sign(x) * amount;
  }

  /** @returns {boolean} true while the D-pad or left stick is held down */
  isDownHeld() {
    return this.pad.pressed(Pads.DOWN) || this.pad.ly / 128 > DOWN_THRESHOLD;
  }

  update() {
    this.pad.update();
  }
}
