export class BitmapFont {
  constructor(path) {
    this.image = new Image(path);
    this.cell = this.image.width / 16;
    // What the image is set to. Only print() draws it, so text of the same size and
    // colour as the last doesn't set them again.
    this.setSize = -1;
    this.setColor = null;
    this.setRow = -1;
  }

  measure(text, scale) {
    const size = this.cell * scale;
    return { width: text.length * size, height: size };
  }

  print(x, y, text, scale, color) {
    const { image, cell } = this;
    const size = cell * scale;
    if (color !== this.setColor) {
      image.color = color;
      this.setColor = color;
    }
    if (size !== this.setSize) {
      image.width = size;
      image.height = size;
      this.setSize = size;
    }

    x = Math.round(x);
    y = Math.round(y);
    let row = this.setRow;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code !== 32 && code < 256) {
        const left = (code & 15) * cell;
        image.startx = left;
        image.endx = left + cell;
        // A line of text is mostly one row of the font sheet: digits, or capitals A to O.
        if (code >> 4 !== row) {
          row = code >> 4;
          image.starty = row * cell;
          image.endy = row * cell + cell;
        }
        image.draw(x + i * size, y);
      }
    }
    this.setRow = row;
  }
}
