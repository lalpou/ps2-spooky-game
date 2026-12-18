// Health, statuses and ammo drawn above a character's head, sized in cells so they scale with the camera.

import { findSprite } from "./level.js";
import { drawSprite } from "./sprite.js";
import { EFFECT_COLORS, STATUS_ICONS } from "./pickups.js";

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

// Status indicators under the health bar: the ornament that caused each status,
// with a bar under it that shrinks as the status runs out.
const STATUS_ICON_SIZE = 0.32;
const STATUS_SPACING = 0.08;
const STATUS_TIMER_HEIGHT = 0.05;
const STATUS_TIMER_GAP = 0.03;
const STATUS_TIMER_BACK_COLOR = Color.new(20, 20, 35, 128);
/** @type {Record<string, object | null>} each status's icon sprite, looked up once the sheets are loaded */
const statusIcons = {};

/** @param {string} effect @returns {object | null} */
function statusIcon(effect) {
  if (!(effect in statusIcons)) statusIcons[effect] = findSprite(STATUS_ICONS[effect]);
  return statusIcons[effect];
}

/**
 * Draws a health bar and, below it, a row of snowballs, centered above a head.
 * @param {import("./camera.js").Camera2D} camera
 * @param {number} centerX world x the rows are centered on
 * @param {number} headTop world y of the top of the character
 * @param {{health: number, maxHealth: number, ammo?: number, maxAmmo?: number,
 *   enhancedAmmo?: number, enhancedColor?: object,
 *   statuses?: {effect: string, fraction: number}[]}} status ammo is left out for things that
 *   don't throw; the first enhancedAmmo snowballs are drawn in enhancedColor; statuses are
 *   shown as icons between the ammo and the health bar
 * @returns {number} world y of the top of the health bar, for drawing more above them
 */
export function drawStatus(camera, centerX, headTop, { health, maxHealth, ammo, maxAmmo, enhancedAmmo = 0, enhancedColor, statuses = [] }) {
  let bottom = headTop - ROW_GAP;
  if (maxAmmo !== undefined) {
    const top = bottom - AMMO_SIZE;
    const left = rowLeft(centerX, maxAmmo, AMMO_SIZE, AMMO_SPACING);
    // The whole row shares its top and bottom edge.
    const y = camera.toScreenY(top);
    const h = camera.toScreenY(top + AMMO_SIZE) - y;
    for (let i = 0; i < maxAmmo; i++) {
      const ammoLeft = left + i * (AMMO_SIZE + AMMO_SPACING);
      const x = camera.toScreenX(ammoLeft);
      const color = i >= ammo ? SPENT_AMMO_COLOR : i < enhancedAmmo && enhancedColor ? enhancedColor : AMMO_COLOR;
      Draw.rect(x, y, camera.toScreenX(ammoLeft + AMMO_SIZE) - x, h, color);
    }
    bottom = top - ROW_GAP;
  }

  if (statuses.length > 0) {
    const top = bottom - STATUS_TIMER_HEIGHT - STATUS_TIMER_GAP - STATUS_ICON_SIZE;
    const left = rowLeft(centerX, statuses.length, STATUS_ICON_SIZE, STATUS_SPACING);
    statuses.forEach(({ effect, fraction }, i) => {
      const x = left + i * (STATUS_ICON_SIZE + STATUS_SPACING);
      const sprite = statusIcon(effect);
      if (sprite) {
        // Keeps the ornament's shape, centred in its square.
        const w = (STATUS_ICON_SIZE * sprite.w) / sprite.h;
        const r = camera.toScreenRect(x + (STATUS_ICON_SIZE - w) / 2, top, w, STATUS_ICON_SIZE);
        drawSprite(sprite, r.x, r.y, r.w, r.h);
      } else {
        const r = camera.toScreenRect(x, top, STATUS_ICON_SIZE, STATUS_ICON_SIZE);
        Draw.rect(r.x, r.y, r.w, r.h, EFFECT_COLORS[effect]);
      }
      const timerTop = top + STATUS_ICON_SIZE + STATUS_TIMER_GAP;
      const back = camera.toScreenRect(x, timerTop, STATUS_ICON_SIZE, STATUS_TIMER_HEIGHT);
      Draw.rect(back.x, back.y, back.w, Math.max(1, back.h), STATUS_TIMER_BACK_COLOR);
      Draw.rect(back.x, back.y, Math.round(back.w * fraction), Math.max(1, back.h), EFFECT_COLORS[effect]);
    });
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
