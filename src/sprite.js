const WHITE = Color.new(255, 255, 255, 128);

/**
 * Draws one frame of a horizontal sprite sheet.
 * @param {import("./characterselect.js").Animation} animation
 * @param {number} frame
 * @param {number} x screen left edge
 * @param {number} y screen top edge
 * @param {number} width drawn size in pixels
 * @param {number} height drawn size in pixels
 * @param {boolean} [mirrored] flipped horizontally
 * @param {number} [tint] multiplies the sprite's colors; its alpha fades it (128 is opaque)
 */
export function drawFrame(animation, frame, x, y, width, height, mirrored = false, tint = WHITE) {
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
  if (tint !== WHITE) image.color = WHITE;
}
