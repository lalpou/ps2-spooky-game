// In-game HUD: a panel per player in the top corners, player 1 left and player 2
// mirrored on the right. Each has a zoomed-in portrait of their character framed
// in their colour, their hearts, and below the hearts the rounds they have won as "2★".
// Sizes are in screen pixels.

import { MAX_HEALTH } from "./player.js";
import { drawFramePart } from "./sprite.js";
import { heart, FULL_HEART, LOST_HEART } from "./status.js";
import { Label } from "./ui/label.js";

const MARGIN = 12;
/** Head and shoulders, cut from the first idle frame, in sprite pixels. */
const PORTRAIT_CROP = { x: 2, y: 0, w: 12, h: 12 };
/** Whole screen pixels per sprite pixel keeps the pixel art sharp. */
const PORTRAIT_ZOOM = 4;
const PORTRAIT_SIZE = PORTRAIT_CROP.w * PORTRAIT_ZOOM;
const BORDER = 2;
/** The portrait's background is the player's colour, this many times darker. */
const BACKGROUND_DARKEN = 3;
/** Knocked-out players' portraits are drawn this dark (128 would be unchanged). */
const KNOCKED_OUT_TINT = Color.new(45, 45, 55, 128);
/** Hearts at twice their 16px size. */
const HEART_SIZE = 32;
const HEART_GAP = 4;
/** Between the portrait and the hearts. */
const GAP = 8;
const star = new Image("assets/pixel-platformer/collectibles/star.png");
const STAR_SIZE = 16;
/** Between the hearts and the wins row, and between the number and the star. */
const WINS_GAP = 4;
const winsLabel = new Label("", { color: Color.new(255, 255, 255, 128) });

const darkened = (color) =>
  Color.new(
    Math.round(Color.getR(color) / BACKGROUND_DARKEN),
    Math.round(Color.getG(color) / BACKGROUND_DARKEN),
    Math.round(Color.getB(color) / BACKGROUND_DARKEN),
    128,
  );
/** One darkened colour per player colour, made once instead of every frame. */
const backgrounds = new Map();

/**
 * @param {import("./player.js").Player[]} players
 * @param {number[]} wins rounds won per player
 */
export function renderHud(players, wins) {
  const { width } = Screen.getMode();
  players.forEach((player, i) => {
    // Player 1 on the left, the next on the right; each panel grows towards the middle.
    const fromRight = i % 2 === 1;
    const portraitX = fromRight ? width - MARGIN - PORTRAIT_SIZE : MARGIN;
    const contentX = fromRight ? portraitX - GAP : portraitX + PORTRAIT_SIZE + GAP;
    const top = MARGIN;

    renderPortrait(player, portraitX, top, fromRight);

    for (let h = 0; h < MAX_HEALTH; h++) {
      const offset = h * (HEART_SIZE + HEART_GAP);
      const x = fromRight ? contentX - offset - HEART_SIZE : contentX + offset;
      heart.color = h < player.health ? FULL_HEART : LOST_HEART;
      heart.width = HEART_SIZE;
      heart.height = HEART_SIZE;
      heart.draw(x, top);
    }
    heart.color = FULL_HEART;

    // The number then a star, lined up with the hearts' inner edge.
    winsLabel.text = `${wins[i] ?? 0}`;
    const rowWidth = winsLabel.size.width + WINS_GAP + STAR_SIZE;
    const rowX = fromRight ? contentX - rowWidth : contentX;
    const rowY = top + HEART_SIZE + WINS_GAP;
    winsLabel.render(rowX, rowY + (STAR_SIZE - winsLabel.size.height) / 2);
    star.width = STAR_SIZE;
    star.height = STAR_SIZE;
    star.draw(rowX + winsLabel.size.width + WINS_GAP, rowY);
  });
}

/**
 * The character's head in a frame of the player's colour, facing the middle of the screen.
 * @param {import("./player.js").Player} player
 * @param {boolean} onRight the panel is on the right side of the screen
 */
function renderPortrait(player, x, y, onRight) {
  const size = PORTRAIT_SIZE;
  Draw.rect(x - BORDER, y - BORDER, size + BORDER * 2, size + BORDER * 2, player.color);
  if (!backgrounds.has(player.color)) backgrounds.set(player.color, darkened(player.color));
  Draw.rect(x, y, size, size, backgrounds.get(player.color));
  if (!player.character) return;
  // The sheets face left, so the left panel's portrait is mirrored to face right.
  drawFramePart(
    player.character.idle,
    0,
    PORTRAIT_CROP,
    x,
    y,
    size,
    size,
    !onRight,
    player.alive ? undefined : KNOCKED_OUT_TINT,
  );
}
