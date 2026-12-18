// In-game HUD: a panel per player in the top corners, player 1 left and player 2
// mirrored on the right. Each has a zoomed-in portrait of their character framed
// in their colour, their health bar, and below the bar the rounds they have won as "2★".
// renderControls draws a bar along the bottom showing which button does what.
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

// Controls bar along the bottom: a button symbol in its PlayStation colour, then what it does.
const CONTROLS_TEXT_SCALE = 0.5;
const CONTROLS_ICON = 10;
const CONTROLS_BAR_HEIGHT = 20;
/** Between an icon and its text, and between one control and the next. */
const CONTROLS_ICON_GAP = 5;
const CONTROLS_ITEM_GAP = 18;
const CONTROLS_BAR_COLOR = Color.new(0, 0, 0, 64);
const STICK_LETTER_COLOR = Color.new(40, 40, 40, 128);
/** The R1 key is this much wider than a face button, growing to the left. */
const R1_EXTRA = 8;
const CONTROLS = [
  { icon: "cross", color: Color.new(124, 178, 232, 128), text: "Jump" },
  { icon: "r1", color: Color.new(200, 200, 200, 128), text: "Throw" },
  { icon: "circle", color: Color.new(255, 102, 102, 128), text: "Dash" },
  { icon: "square", color: Color.new(255, 105, 248, 128), text: "Reload (hold)" },
  { icon: "stick", color: Color.new(200, 200, 200, 128), text: "Aim" },
];
const controlsText = new Label("", { color: Color.new(255, 255, 255, 128), scale: CONTROLS_TEXT_SCALE });
/** Where each control goes, worked out once from the screen size. */
let controlsLayout = null;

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

/** The controls bar along the bottom of the screen. */
export function renderControls() {
  if (!controlsLayout) controlsLayout = layoutControls();
  const { barY, iconY, textY, items } = controlsLayout;
  Draw.rect(0, barY, screenWidth || Screen.getMode().width, CONTROLS_BAR_HEIGHT, CONTROLS_BAR_COLOR);
  for (let i = 0; i < items.length; i++) {
    const { control, x, textX } = items[i];
    drawButton(control.icon, x, iconY, control.color);
    controlsText.text = control.text;
    controlsText.render(textX, textY);
  }
}

function layoutControls() {
  const mode = Screen.getMode();
  const items = [];
  let total = 0;
  for (const control of CONTROLS) {
    controlsText.text = control.text;
    const extra = control.icon === "r1" ? R1_EXTRA : 0;
    const width = extra + CONTROLS_ICON + CONTROLS_ICON_GAP + controlsText.size.width;
    items.push({ control, width, extra });
    total += width;
  }
  total += CONTROLS_ITEM_GAP * (items.length - 1);
  let x = Math.round((mode.width - total) / 2);
  for (const item of items) {
    item.x = x + item.extra;
    item.textX = item.x + CONTROLS_ICON + CONTROLS_ICON_GAP;
    x += item.width + CONTROLS_ITEM_GAP;
  }
  const barY = mode.height - CONTROLS_BAR_HEIGHT;
  const textHeight = controlsText.size.height;
  return {
    barY,
    iconY: barY + Math.round((CONTROLS_BAR_HEIGHT - CONTROLS_ICON) / 2),
    textY: barY + Math.round((CONTROLS_BAR_HEIGHT - textHeight) / 2),
    items,
  };
}

/** A face button symbol, or the right stick, in a CONTROLS_ICON-sized box at x, y. */
function drawButton(icon, x, y, color) {
  const s = CONTROLS_ICON;
  const half = s / 2;
  if (icon === "cross") {
    Draw.line(x, y, x + s, y + s, color);
    Draw.line(x + s, y, x, y + s, color);
  } else if (icon === "square") {
    Draw.line(x, y, x + s, y, color);
    Draw.line(x + s, y, x + s, y + s, color);
    Draw.line(x + s, y + s, x, y + s, color);
    Draw.line(x, y + s, x, y, color);
  } else if (icon === "circle") {
    Draw.circle(x + half, y + half, half, color, false);
  } else if (icon === "r1") {
    // A shoulder button: "R1" on a grey key, wider than the face buttons, so the text starts after it.
    Draw.rect(x - R1_EXTRA, y, s + R1_EXTRA, s, color);
    controlsText.text = "R1";
    controlsText.render(x - R1_EXTRA + 1, y + 1, STICK_LETTER_COLOR);
  } else {
    // The right stick: a filled thumbstick with an "R" on it.
    Draw.circle(x + half, y + half, half, color, true);
    controlsText.text = "R";
    controlsText.render(x + 1, y + 1, STICK_LETTER_COLOR);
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
