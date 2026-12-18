export class Camera2D {
  /**
   * @param {number} maxScale pixels per cell when fully zoomed in
   * @param {number} padding cells kept visible around the framed area on every side
   */
  constructor(maxScale, padding) {
    const { width, height } = Screen.getMode();
    this.width = width;
    this.height = height;
    this.halfWidth = width / 2;
    this.halfHeight = height / 2;
    this.maxScale = maxScale;
    this.padding = padding;
    /** @type {number} pixels per cell */
    this.scale = maxScale;
    /** @type {number} world x at the screen center, in cells */
    this.x = 0;
    /** @type {number} world y at the screen center, in cells */
    this.y = 0;
  }

  /**
   * Zooms and centers so every box is on screen, never closer than maxScale
   * and never further out than showing the whole level.
   * @param {{x: number, y: number, w: number, h: number}[]} boxes world rects in cells
   * @param {{width: number, height: number}} bounds level size in cells
   */
  fit(boxes, bounds) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const box of boxes) {
      x0 = Math.min(x0, box.x);
      y0 = Math.min(y0, box.y);
      x1 = Math.max(x1, box.x + box.w);
      y1 = Math.max(y1, box.y + box.h);
    }
    const fitW = x1 - x0 + this.padding * 2;
    const fitH = y1 - y0 + this.padding * 2;
    const minScale = Math.min(this.width / bounds.width, this.height / bounds.height);
    const scale = Math.min(this.width / fitW, this.height / fitH, this.maxScale);
    this.scale = Math.max(minScale, scale);

    const halfW = this.width / 2 / this.scale;
    const halfH = this.height / 2 / this.scale;
    this.x = clampCenter((x0 + x1) / 2, halfW, bounds.width);
    this.y = clampCenter((y0 + y1) / 2, halfH, bounds.height);
  }

  toScreenX(wx) {
    return Math.round((wx - this.x) * this.scale + this.halfWidth);
  }

  toScreenY(wy) {
    return Math.round((wy - this.y) * this.scale + this.halfHeight);
  }

  /**
   * Snaps a world rect to whole pixels. Edges are rounded rather than the size,
   * so neighbouring tiles meet without gaps at fractional zoom levels.
   * @returns {{x: number, y: number, w: number, h: number}} screen rect in pixels
   */
  toScreenRect(x, y, w, h) {
    const sx = this.toScreenX(x);
    const sy = this.toScreenY(y);
    return { x: sx, y: sy, w: this.toScreenX(x + w) - sx, h: this.toScreenY(y + h) - sy };
  }

  /** @returns {{x0: number, y0: number, x1: number, y1: number}} visible world area in cells */
  visibleArea() {
    const halfW = this.width / 2 / this.scale;
    const halfH = this.height / 2 / this.scale;
    return {
      x0: this.x - halfW,
      y0: this.y - halfH,
      x1: this.x + halfW,
      y1: this.y + halfH,
    };
  }
}

function clampCenter(value, half, size) {
  if (size <= half * 2) return size / 2;
  return Math.max(half, Math.min(size - half, value));
}
