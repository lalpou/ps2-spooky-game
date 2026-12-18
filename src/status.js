// Health and ammo drawn above a character's head, sized in cells so they scale with the camera.
const HEALTH_BAR_WIDTH = 1.1;
const HEALTH_BAR_HEIGHT = 0.16;
const HEALTH_BAR_BORDER = 1;
const HEALTH_BAR_BORDER_COLOR = Color.new(10, 10, 20, 128);
const HEALTH_BAR_EMPTY_COLOR = Color.new(50, 50, 70, 128);
const HEALTH_HIGH_COLOR = Color.new(90, 220, 90, 128);
const HEALTH_MID_COLOR = Color.new(240, 200, 60, 128);
const HEALTH_LOW_COLOR = Color.new(230, 60, 50, 128);

const AMMO_SIZE = 0.16;
const AMMO_SPACING = 0.08;
const AMMO_COLOR = Color.new(245, 245, 255, 128);
const SPENT_AMMO_COLOR = Color.new(70, 80, 110, 128);

/** Space between the rows, and between the bottom row and the head. */
const ROW_GAP = 0.1;

/**
 * Draws a health bar and, below it, a row of snowballs, centered above a head.
 * @param {import("./camera.js").Camera2D} camera
 * @param {number} centerX world x the rows are centered on
 * @param {number} headTop world y of the top of the character
 * @param {{health: number, maxHealth: number, ammo?: number, maxAmmo?: number}} status
 *   ammo is left out for things that don't throw
 * @returns {number} world y of the top of the health bar, for drawing more above them
 */
export function drawStatus(camera, centerX, headTop, { health, maxHealth, ammo, maxAmmo }) {
  let bottom = headTop - ROW_GAP;
  if (maxAmmo !== undefined) {
    const top = bottom - AMMO_SIZE;
    const left = rowLeft(centerX, maxAmmo, AMMO_SIZE, AMMO_SPACING);
    for (let i = 0; i < maxAmmo; i++) {
      const r = camera.toScreenRect(left + i * (AMMO_SIZE + AMMO_SPACING), top, AMMO_SIZE, AMMO_SIZE);
      Draw.rect(r.x, r.y, r.w, r.h, i < ammo ? AMMO_COLOR : SPENT_AMMO_COLOR);
    }
    bottom = top - ROW_GAP;
  }

  const top = bottom - HEALTH_BAR_HEIGHT;
  const r = camera.toScreenRect(centerX - HEALTH_BAR_WIDTH / 2, top, HEALTH_BAR_WIDTH, HEALTH_BAR_HEIGHT);
  drawHealthBar(r.x, r.y, r.w, Math.max(3, r.h), health / maxHealth);
  return top;
}

/**
 * A bordered bar filled from the left, green when healthy, yellow then red as it drops.
 * Sizes are in screen pixels; the border is drawn outside them.
 * @param {number} fraction health left, 0 to 1
 */
export function drawHealthBar(x, y, w, h, fraction) {
  const b = HEALTH_BAR_BORDER;
  Draw.rect(x - b, y - b, w + b * 2, h + b * 2, HEALTH_BAR_BORDER_COLOR);
  Draw.rect(x, y, w, h, HEALTH_BAR_EMPTY_COLOR);
  const fill = Math.round(w * Math.max(0, Math.min(1, fraction)));
  if (fill <= 0) return;
  const color = fraction > 0.5 ? HEALTH_HIGH_COLOR : fraction > 0.25 ? HEALTH_MID_COLOR : HEALTH_LOW_COLOR;
  Draw.rect(x, y, fill, h, color);
}

function rowLeft(centerX, count, size, spacing) {
  return centerX - (count * size + (count - 1) * spacing) / 2;
}
