/**
 * Image tints multiply the texture on the PS2 with 128 as 1.0, so this leaves a
 * sprite unchanged; 255 would draw it about twice as bright.
 */
export const NEUTRAL_TINT = Color.new(128, 128, 128, 128);

/**
 * Draws one frame of a horizontal sprite sheet.
 * @param {import("./characterselect.js").Animation} animation
 * @param {number} frame
 * @param {number} x screen left edge
 * @param {number} y screen top edge
 * @param {number} width drawn size in pixels
 * @param {number} height drawn size in pixels
 * @param {boolean} [mirrored] flipped horizontally
 * @param {number} [tint] multiplies the sprite's colors, 128 per channel leaving them as they
 *   are; its alpha fades it (128 is opaque)
 */
export function drawFrame(animation, frame, x, y, width, height, mirrored = false, tint = NEUTRAL_TINT) {
  const { image, w, h } = animation;
  const left = frame * w;
  // Athena passes these straight to the GS as texture coordinates, so swapping them mirrors the sprite.
  image.startx = mirrored ? left + w : left;
  image.endx = mirrored ? left : left + w;
  image.starty = 0;
  image.endy = h;
  image.width = width;
  image.height = height;
  image.color = tint;
  image.draw(x, y);
  if (tint !== NEUTRAL_TINT) image.color = NEUTRAL_TINT;
}

/**
 * Draws part of one frame of a horizontal sprite sheet, e.g. a character's head.
 * @param {import("./characterselect.js").Animation} animation
 * @param {number} frame
 * @param {{x: number, y: number, w: number, h: number}} crop sprite pixels within the frame
 * @param {number} x screen left edge
 * @param {number} y screen top edge
 * @param {number} width drawn size in pixels
 * @param {number} height drawn size in pixels
 * @param {boolean} [mirrored] flipped horizontally; the crop is taken from the unflipped frame
 * @param {number} [tint] as for drawFrame
 */
export function drawFramePart(animation, frame, crop, x, y, width, height, mirrored = false, tint = NEUTRAL_TINT) {
  const { image, w } = animation;
  const left = frame * w + crop.x;
  image.startx = mirrored ? left + crop.w : left;
  image.endx = mirrored ? left : left + crop.w;
  image.starty = crop.y;
  image.endy = crop.y + crop.h;
  image.width = width;
  image.height = height;
  image.color = tint;
  image.draw(x, y);
  if (tint !== NEUTRAL_TINT) image.color = NEUTRAL_TINT;
}

/**
 * Draws a sprite sheet entry ({image, x, y, w, h} in sheet pixels) into a screen rect.
 * @param {number} [tint] as for drawFrame
 */
export function drawSprite(sprite, x, y, width, height, tint = NEUTRAL_TINT) {
  const { image } = sprite;
  image.startx = sprite.x;
  image.starty = sprite.y;
  image.endx = sprite.x + sprite.w;
  image.endy = sprite.y + sprite.h;
  image.width = width;
  image.height = height;
  image.color = tint;
  image.draw(x, y);
  if (tint !== NEUTRAL_TINT) image.color = NEUTRAL_TINT;
}
