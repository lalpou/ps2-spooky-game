// Stick has to be pushed at least this far down to count, so running with a
// slightly tilted stick does not crouch.
const DOWN_THRESHOLD = 0.6;
/**
 * Sideways tilt that already counts as full speed. PS2 sticks are imprecise, so a
 * light push should run rather than walk; tilts between the deadzone and this
 * ramp up from a standstill.
 */
const FULL_TILT = 0.5;

/** Both rumble motors at full strength. */
const RUMBLE_ON = 255;

export class Controller {
  /**
   * @param {number} pad port, 0 or 1
   * @param {number} deadzone stick tilt below this counts as centred, 0 to 1
   */
  constructor(pad, deadzone) {
    this.port = pad;
    this.pad = Pads.get(pad);
    /** Seconds of rumble left; the motors run until they are told to stop. */
    this.rumbleTime = 0;
    this.deadzone = deadzone;
    /** The deadzone in raw stick units, squared, to test a resting stick without a square root. */
    this.rawDeadzoneSquared = deadzone * 128 * (deadzone * 128);
  }

  getLeftStick() {
    return this.readStick(this.pad.lx, this.pad.ly);
  }

  getRightStick() {
    return this.readStick(this.pad.rx, this.pad.ry);
  }

  /**
   * Direction to throw in, from the right stick.
   * @returns {{x: number, y: number} | null} unit vector, or null while the right stick is centered
   */
  getAim() {
    const { rx, ry } = this.pad;
    // The right stick rests most of the time, and this runs for every player every frame.
    if (rx * rx + ry * ry < this.rawDeadzoneSquared) return null;
    const stick = this.getRightStick();
    const length = Math.hypot(stick.x, stick.y);
    return length > 0 ? { x: stick.x / length, y: stick.y / length } : null;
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

  /**
   * Direction the D-pad or left stick points, for dashing.
   * @returns {{x: number, y: number} | null} unit vector, or null while both are centered
   */
  getMoveDirection() {
    const dx = (this.pad.pressed(Pads.RIGHT) ? 1 : 0) - (this.pad.pressed(Pads.LEFT) ? 1 : 0);
    const dy = (this.pad.pressed(Pads.DOWN) ? 1 : 0) - (this.pad.pressed(Pads.UP) ? 1 : 0);
    const stick = dx !== 0 || dy !== 0 ? { x: dx, y: dy } : this.getLeftStick();
    const length = Math.hypot(stick.x, stick.y);
    return length > 0 ? { x: stick.x / length, y: stick.y / length } : null;
  }

  /** @returns {boolean} true while the D-pad or left stick is held down */
  isDownHeld() {
    return this.pad.pressed(Pads.DOWN) || this.pad.ly / 128 > DOWN_THRESHOLD;
  }

  /**
   * Rumbles for this long. A rumble already going carries on until the later of the two ends.
   * @param {number} seconds
   */
  rumble(seconds) {
    if (this.rumbleTime <= 0) Pads.rumble(this.port, RUMBLE_ON, RUMBLE_ON);
    this.rumbleTime = Math.max(this.rumbleTime, seconds);
  }

  /** @param {number} dt seconds since the last frame, on every screen so a rumble always ends */
  update(dt) {
    this.pad.update();
    if (this.rumbleTime > 0) {
      this.rumbleTime -= dt;
      if (this.rumbleTime <= 0) {
        this.rumbleTime = 0;
        Pads.rumble(this.port, 0, 0);
      }
    }
  }
}
