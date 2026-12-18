import { CHARACTERS } from "./characterselect.js";
import { drawFrame } from "./sprite.js";
import { Label } from "./ui/label.js";

const TITLE_LINES = ["SNOWBALL", "FIGHT!"];
const TITLE_SCALE = 4;
const TITLE_TOP = 24;
const TITLE_LINE_GAP = 8;
const TITLE_BOB_PIXELS = 4;
const TITLE_BOB_SPEED = 2;
const TITLE_COLOR = Color.new(255, 255, 255, 128);
const TITLE_SHADOW = Color.new(30, 50, 110, 128);
const TITLE_SHADOW_OFFSET = 4;

const SKY_TOP = [8, 12, 36];
const SKY_BOTTOM = [70, 100, 160];
const SKY_BANDS = 28;

const MOON = { x: 600, y: 44, radius: 18, color: Color.new(235, 235, 215, 128) };

/** Pixel art is drawn this many times its size. */
const ART_SCALE = 3;
const TILE = 16;
const groundTop = new Image("assets/pixel-platformer/terrain/snowdirt_top.png");
const groundFill = new Image("assets/pixel-platformer/terrain/snowdirt_center.png");
const pine = new Image("assets/pixel-platformer/ice/pine_snowy.png");
/** Pine x positions as fractions of the screen width. */
const PINES = [0.04, 0.25, 0.75, 0.95];

const CHARACTER_SCALE = 4;
/** Character x centers as fractions of the screen width: the penguin left, the snowman right. */
const CHARACTER_SPOTS = [0.15, 0.85];
const IDLE_FPS = 6;

// A snowball tossed back and forth between the characters.
const TOSS_INTERVAL = 2.2;
const TOSS_TIME = 1.1;
const TOSS_HEIGHT = 110;
const TOSS_RADIUS = 5;
const SPLAT_TIME = 0.25;
const SPLAT_RADIUS = 18;
const SNOW_COLOR = Color.new(245, 245, 255, 128);

// Two layers of snowflakes: small slow ones far away, bigger faster ones close by.
const FLAKE_LAYERS = [
  { count: 45, size: 2, speed: 25, sway: 6, color: Color.new(200, 210, 240, 128) },
  { count: 25, size: 3, speed: 55, sway: 12, color: Color.new(255, 255, 255, 128) },
];

const hint = new Label("X SELECT", { color: Color.new(230, 235, 255, 128) });
const titleLabels = TITLE_LINES.map((text) => new Label(text, { scale: TITLE_SCALE }));

const lerp = (a, b, t) => a + (b - a) * t;

// Debugging the hardware freeze: it first appeared with this title screen, and these
// are the two kinds of drawing it introduced. Set one to false to rule it out.
const DRAW_CIRCLES = false;
const MIRROR_CHARACTERS = true;

/** The animated winter scene behind the main menu. */
export class TitleScreen {
  constructor() {
    const { width, height } = Screen.getMode();
    this.width = width;
    this.height = height;
    this.time = 0;
    this.groundY = height - TILE * ART_SCALE * 2;
    this.skyBands = Array.from({ length: SKY_BANDS }, (_, i) => {
      const t = i / (SKY_BANDS - 1);
      const [r, g, b] = SKY_TOP.map((top, c) => Math.round(lerp(top, SKY_BOTTOM[c], t)));
      return Color.new(r, g, b, 128);
    });
    this.flakes = FLAKE_LAYERS.flatMap((layer) =>
      Array.from({ length: layer.count }, () => ({
        layer,
        x: Math.random() * width,
        y: Math.random() * height,
        phase: Math.random() * Math.PI * 2,
      })),
    );
  }

  /** @param {number} dt seconds */
  update(dt) {
    this.time += dt;
    for (const flake of this.flakes) {
      flake.y += flake.layer.speed * dt;
      if (flake.y > this.groundY) {
        flake.y -= this.groundY;
        flake.x = Math.random() * this.width;
      }
    }
  }

  render() {
    this.renderBackground();
    this.renderCharacters();
    this.renderToss();
    this.renderTitle();
    hint.render((this.width - hint.size.width) / 2, this.height - hint.size.height - 12);
  }

  /** Sky, snowfall and ground, without the title, characters or hint. */
  renderBackground() {
    this.renderSky();
    this.renderFlakes();
    this.renderGround();
  }

  renderSky() {
    const bandHeight = Math.ceil(this.groundY / SKY_BANDS);
    this.skyBands.forEach((color, i) => {
      Draw.rect(0, i * bandHeight, this.width, bandHeight, color);
    });
    if (DRAW_CIRCLES) Draw.circle(MOON.x, MOON.y, MOON.radius, MOON.color, true);
  }

  renderFlakes() {
    for (const flake of this.flakes) {
      const { size, sway, color } = flake.layer;
      const x = flake.x + Math.sin(this.time * 1.5 + flake.phase) * sway;
      Draw.rect(Math.round(x), Math.round(flake.y), size, size, color);
    }
  }

  renderGround() {
    const size = TILE * ART_SCALE;
    for (const fraction of PINES) {
      drawImage(pine, fraction * this.width - size / 2, this.groundY - size, size);
    }
    for (let x = 0; x < this.width; x += size) {
      drawImage(groundTop, x, this.groundY, size);
      for (let y = this.groundY + size; y < this.height; y += size) {
        drawImage(groundFill, x, y, size);
      }
    }
  }

  renderCharacters() {
    CHARACTERS.forEach((character, i) => {
      const { idle } = character;
      const size = TILE * CHARACTER_SCALE;
      const frame = Math.floor(this.time * IDLE_FPS) % idle.frames;
      const x = this.characterX(i) - size / 2;
      // The sheets face left, so the character on the left is mirrored to face right.
      drawFrame(idle, frame, Math.round(x), this.groundY - size, size, size, MIRROR_CHARACTERS && i === 0);
    });
  }

  characterX(i) {
    return CHARACTER_SPOTS[i] * this.width;
  }

  /** A snowball arcs from one character to the other, then splats; they take turns. */
  renderToss() {
    if (!DRAW_CIRCLES) return;
    const toss = Math.floor(this.time / TOSS_INTERVAL);
    const elapsed = this.time - toss * TOSS_INTERVAL;
    const from = toss % 2;
    const handY = this.groundY - TILE * CHARACTER_SCALE * 0.6;
    const x0 = this.characterX(from);
    const x1 = this.characterX(1 - from);

    if (elapsed < TOSS_TIME) {
      const t = elapsed / TOSS_TIME;
      const x = lerp(x0, x1, t);
      const y = handY - TOSS_HEIGHT * 4 * t * (1 - t);
      Draw.circle(x, y, TOSS_RADIUS, SNOW_COLOR, true);
    } else if (elapsed < TOSS_TIME + SPLAT_TIME) {
      const t = (elapsed - TOSS_TIME) / SPLAT_TIME;
      Draw.circle(x1, handY, lerp(TOSS_RADIUS, SPLAT_RADIUS, t), SNOW_COLOR, false);
    }
  }

  renderTitle() {
    let y = TITLE_TOP + Math.sin(this.time * TITLE_BOB_SPEED) * TITLE_BOB_PIXELS;
    for (const label of titleLabels) {
      const x = (this.width - label.size.width) / 2;
      label.render(x + TITLE_SHADOW_OFFSET, y + TITLE_SHADOW_OFFSET, TITLE_SHADOW);
      label.render(x, y, TITLE_COLOR);
      y += label.size.height + TITLE_LINE_GAP;
    }
  }

  /** @returns {number} screen y just below the title, where the menu can start */
  get titleBottom() {
    const lines = titleLabels.reduce((sum, label) => sum + label.size.height + TITLE_LINE_GAP, 0);
    return TITLE_TOP + lines + TITLE_BOB_PIXELS;
  }
}

/** Draws a whole image scaled to a square. */
function drawImage(image, x, y, size) {
  image.width = size;
  image.height = size;
  image.draw(Math.round(x), Math.round(y));
}
