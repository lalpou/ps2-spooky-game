import { Label } from "./ui/label.js";

import { drawFrame } from "./sprite.js";
import { trace, logChange, LOG_ENABLED } from "./debuglog.js";

const FRAME_SIZE = 16;
const IDLE_FPS = 6;

/**
 * @typedef {{image: Image, frames: number, w: number, h: number}} Animation
 * a sprite sheet of `frames` frames of w x h px laid out horizontally
 * @typedef {object} Character
 * @property {string} name
 * @property {Animation} idle
 * @property {Animation} run
 * @property {{idle: Animation, run: Animation}} flash white silhouettes of idle and run, for hits
 * @property {{r: number, g: number, b: number}} dashTint dash afterimage tint, 128 per channel is unchanged
 * @property {"poison" | "fire"} weakTo takes double damage ticks from this status
 */

const sheet = (path, frames, w, h) => ({ image: new Image(path), frames, w, h });
/** The same sheet's white silhouette, made by tools/make-flash-sprites.py. */
const flashSheet = (path, frames, w, h) => sheet(path.replace(/[^/]*$/, "flash/$&"), frames, w, h);

/** @type {Character[]} */
export const CHARACTERS = [
  {
    name: "PENGUIN",
    weakTo: "poison",
    dashTint: { r: 150, g: 220, b: 255 },
    idle: sheet("assets/snowpack/Players/Penguin/PenguinIdleAnim.png", 4, 16, 16),
    run: sheet("assets/snowpack/Players/Penguin/PenguinRunAnim.png", 4, 16, 18),
    flash: {
      idle: flashSheet("assets/snowpack/Players/Penguin/PenguinIdleAnim.png", 4, 16, 16),
      run: flashSheet("assets/snowpack/Players/Penguin/PenguinRunAnim.png", 4, 16, 18),
    },
  },
  {
    name: "SNOWMAN",
    weakTo: "fire",
    dashTint: { r: 120, g: 128, b: 140 },
    idle: sheet("assets/snowpack/Players/SnowMan/SnowManIdle.png", 4, 16, 16),
    run: sheet("assets/snowpack/Players/SnowMan/SnowManRun.png", 4, 16, 18),
    flash: {
      idle: flashSheet("assets/snowpack/Players/SnowMan/SnowManIdle.png", 4, 16, 16),
      run: flashSheet("assets/snowpack/Players/SnowMan/SnowManRun.png", 4, 16, 18),
    },
  },
];

/** Stick has to be pushed this far sideways to move the selection. */
const PICK_THRESHOLD = 0.5;
const PORTRAIT_SCALE = 6;
const TAG_GAP = 6;
const OUTLINE_GAP = 6;
const OUTLINE_SPACING = 4;
const TEXT_COLOR = Color.new(255, 255, 255, 128);
/**
 * Debugging the hardware freeze: the screen starts empty and adds one part every
 * STAGE_FRAMES frames, so debug.log shows which part's drawing hangs the console.
 */
const STAGED_DRAWING = false;
const STAGE_FRAMES = 60;
const STAGES = ["nothing", "title", "hint", "names and tags", "sprites"];
const HINT_COLOR = Color.new(140, 140, 140, 128);

const title = new Label("CHOOSE YOUR CHARACTER", { scale: 1.5, color: TEXT_COLOR });
const hint = new Label("LEFT/RIGHT PICK  X READY  O BACK", { color: HINT_COLOR });
const nameLabels = CHARACTERS.map((c) => new Label(c.name, { color: TEXT_COLOR }));
const tag = new Label("");

function outline(x, y, w, h, color) {
  Draw.line(x, y, x + w, y, color);
  Draw.line(x + w, y, x + w, y + h, color);
  Draw.line(x + w, y + h, x, y + h, color);
  Draw.line(x, y + h, x, y, color);
}

/** Every player moves a cursor between the characters and locks in with X. */
export class CharacterSelect {
  /** @param {object[]} playerColors from Color.new, one per player */
  constructor(playerColors) {
    this.playerColors = playerColors;
    this.reset();
  }

  reset() {
    /** @type {number[]} index into CHARACTERS per player; players start spread over the characters */
    this.choices = this.playerColors.map((_, i) => i % CHARACTERS.length);
    this.ready = this.playerColors.map(() => false);
    /** @type {number[]} last sideways direction per player, so holding the stick moves once */
    this.lastDirection = this.playerColors.map(() => 0);
    this.time = 0;
    this.frames = 0;
  }

  /** @returns {Character[]} the character each player picked */
  get picks() {
    return this.choices.map((i) => CHARACTERS[i]);
  }

  /**
   * @param {number} dt seconds
   * @param {import("./controller.js").Controller[]} controllers one per player
   * @returns {"start" | "back" | null} "start" once everyone is ready, "back" when player 1 backs out
   */
  update(dt, controllers) {
    this.time += dt;
    for (let i = 0; i < controllers.length; i++) {
      const pad = controllers[i].pad;
      const moveX = controllers[i].getMoveX();
      const direction = moveX > PICK_THRESHOLD ? 1 : moveX < -PICK_THRESHOLD ? -1 : 0;
      const moved = direction !== 0 && direction !== this.lastDirection[i];
      this.lastDirection[i] = direction;

      if (this.ready[i]) {
        if (pad.justPressed(Pads.CIRCLE)) this.ready[i] = false;
        continue;
      }
      if (moved) this.moveToFree(i, direction);
      if (pad.justPressed(Pads.CROSS) && !this.isTaken(this.choices[i], i)) {
        this.ready[i] = true;
        this.clearFrom(this.choices[i], i);
      } else if (i === 0 && pad.justPressed(Pads.CIRCLE)) {
        return "back";
      }
    }
    return this.ready.every(Boolean) ? "start" : null;
  }

  /** @returns {boolean} true if a player other than `player` has locked in `character` */
  isTaken(character, player) {
    return this.choices.some((c, p) => p !== player && c === character && this.ready[p]);
  }

  /**
   * Steps the player's cursor in `direction` to the next character nobody else has
   * locked in. Stays put if every other character is taken.
   */
  moveToFree(player, direction) {
    const count = CHARACTERS.length;
    let choice = this.choices[player];
    for (let step = 0; step < count; step++) {
      choice = (choice + direction + count) % count;
      if (!this.isTaken(choice, player)) {
        this.choices[player] = choice;
        return;
      }
    }
  }

  /** Moves players still choosing off a character someone just locked in. */
  clearFrom(character, owner) {
    this.choices.forEach((c, p) => {
      if (p !== owner && c === character && !this.ready[p]) this.moveToFree(p, 1);
    });
  }

  /** @returns {number} how many of STAGES are drawn this frame */
  stage() {
    if (!STAGED_DRAWING) return STAGES.length;
    const stage = Math.min(STAGES.length - 1, Math.floor(this.frames / STAGE_FRAMES));
    if (this.frames % STAGE_FRAMES === 0 && this.frames <= STAGE_FRAMES * (STAGES.length - 1))
      logChange(`character select: stage ${stage}, drawing up to ${STAGES[stage]}`);
    this.frames++;
    return stage;
  }

  render() {
    const { width, height } = Screen.getMode();
    const size = FRAME_SIZE * PORTRAIT_SCALE;
    const top = height / 2 - size / 2 - 30;
    const stage = this.stage();
    const drawn = (part) => STAGES.indexOf(part) <= stage;

    if (drawn("title")) {
      trace("character select: render title");
      title.render((width - title.size.width) / 2, 50);
    }

    CHARACTERS.forEach((character, c) => {
      const cx = (width * (c + 1)) / (CHARACTERS.length + 1);
      const x = Math.round(cx - size / 2);
      const frame = Math.floor(this.time * IDLE_FPS) % character.idle.frames;
      if (drawn("sprites")) {
        if (LOG_ENABLED) trace(`character select: sprite ${character.name} frame ${frame} at ${x},${top} size ${size}`);
        drawFrame(character.idle, frame, x, top, size, size);
      }
      if (!drawn("names and tags")) return;

      const name = nameLabels[c];
      if (LOG_ENABLED) trace(`character select: name ${character.name}`);
      name.render(cx - name.size.width / 2, top + size + 12);

      let tagY = top + size + 12 + name.size.height + TAG_GAP;
      let outlines = 0;
      this.choices.forEach((choice, p) => {
        if (choice !== c) return;
        const color = this.playerColors[p];
        tag.text = this.ready[p] ? `P${p + 1} READY` : `P${p + 1}`;
        if (LOG_ENABLED) trace(`character select: tag ${tag.text}`);
        tag.render(cx - tag.size.width / 2, tagY, color);
        tagY += tag.size.height + TAG_GAP;
        if (this.ready[p]) {
          const gap = OUTLINE_GAP + outlines * OUTLINE_SPACING;
          if (LOG_ENABLED) trace(`character select: outline P${p + 1}`);
          outline(x - gap, top - gap, size + gap * 2, size + gap * 2, color);
          outlines++;
        }
      });
    });

    if (drawn("hint")) {
      trace("character select: render hint");
      hint.render((width - hint.size.width) / 2, height - 50);
    }
  }
}
