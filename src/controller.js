export class Controller {
  constructor(pad, deadzone) {
    this.pad = Pads.get(pad);
    this.deadzone = deadzone;
  }

  getLeftStick() {
    let x = this.pad.lx / 128;
    let y = this.pad.ly / 128;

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
    if (Math.abs(x) < this.deadzone) return 0;
    return Math.max(-1, Math.min(1, x));
  }

  update() {
    this.pad.update();
  }
}
