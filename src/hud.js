// In-game HUD: a panel per player in the top corners, player 1 left and player 2
// mirrored on the right. Each has a zoomed-in portrait of their character framed
// in their colour, their health bar, and below the bar the rounds they have won as "2★".
// Sizes are in screen pixels.

import { MAX_HEALTH } from "./player.js";
import { drawFramePart } from "./sprite.js";
import { drawHealthBar } from "./status.js";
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
const HEALTH_BAR_WIDTH = 104;
const HEALTH_BAR_HEIGHT = 14;
/** Between the portrait and the health bar. */
const GAP = 8;
const STAR_SIZE = 16;
const star = new Image("assets/pixel-platformer/collectibles/star.png");
star.width = STAR_SIZE;
star.height = STAR_SIZE;
/** Between the health bar and the wins row, and between the number and the star. */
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
/** Screen width in pixels, read the first time the HUD is drawn. */
let screenWidth = 0;

/**
 * @param {import("./player.js").Player[]} players
 * @param {number[]} wins rounds won per player
 */
export function renderHud(players, wins) {
  if (screenWidth === 0) screenWidth = Screen.getMode().width;
  const width = screenWidth;
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    // Player 1 on the left, the next on the right; each panel grows towards the middle.
    const fromRight = i % 2 === 1;
    const portraitX = fromRight ? width - MARGIN - PORTRAIT_SIZE : MARGIN;
    const contentX = fromRight ? portraitX - GAP : portraitX + PORTRAIT_SIZE + GAP;
    const top = MARGIN;

    renderPortrait(player, portraitX, top, fromRight);

    const barX = fromRight ? contentX - HEALTH_BAR_WIDTH : contentX;
    drawHealthBar(barX, top, HEALTH_BAR_WIDTH, HEALTH_BAR_HEIGHT, player.health / MAX_HEALTH);

    // The number then a star, lined up with the bar's inner edge.
    winsLabel.text = `${wins[i] ?? 0}`;
    const labelSize = winsLabel.size;
    const rowWidth = labelSize.width + WINS_GAP + STAR_SIZE;
    const rowX = fromRight ? contentX - rowWidth : contentX;
    const rowY = top + HEALTH_BAR_HEIGHT + WINS_GAP * 2;
    winsLabel.render(rowX, rowY + (STAR_SIZE - labelSize.height) / 2);
    star.draw(rowX + labelSize.width + WINS_GAP, rowY);
  }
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
