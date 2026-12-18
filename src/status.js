// Health and ammo drawn above a character's head, sized in cells so they scale with the camera.
export const heart = new Image("assets/pixel-platformer/collectibles/heart.png");
const HEART_SIZE = 0.35;
const HEART_SPACING = 0.05;
// Image tints multiply with 128 as 1.0: full hearts are drawn as they are, lost ones darkened.
export const FULL_HEART = Color.new(128, 128, 128, 128);
export const LOST_HEART = Color.new(25, 25, 35, 128);

const AMMO_SIZE = 0.16;
const AMMO_SPACING = 0.08;
const AMMO_COLOR = Color.new(245, 245, 255, 128);
const SPENT_AMMO_COLOR = Color.new(70, 80, 110, 128);

/** Space between the rows, and between the bottom row and the head. */
const ROW_GAP = 0.1;

/**
 * Draws a row of hearts and, below it, a row of snowballs, centered above a head.
 * @param {import("./camera.js").Camera2D} camera
 * @param {number} centerX world x the rows are centered on
 * @param {number} headTop world y of the top of the character
 * @param {{health: number, maxHealth: number, ammo?: number, maxAmmo?: number}} status
 *   ammo is left out for things that don't throw
 * @returns {number} world y of the top of the hearts, for drawing more above them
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

  const top = bottom - HEART_SIZE;
  const left = rowLeft(centerX, maxHealth, HEART_SIZE, HEART_SPACING);
  for (let i = 0; i < maxHealth; i++) {
    const r = camera.toScreenRect(left + i * (HEART_SIZE + HEART_SPACING), top, HEART_SIZE, HEART_SIZE);
    heart.color = i < health ? FULL_HEART : LOST_HEART;
    heart.width = r.w;
    heart.height = r.h;
    heart.draw(r.x, r.y);
  }
  heart.color = FULL_HEART;
  return top;
}

function rowLeft(centerX, count, size, spacing) {
  return centerX - (count * size + (count - 1) * spacing) / 2;
}
