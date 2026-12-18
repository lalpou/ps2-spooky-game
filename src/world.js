import { Camera2D } from "./camera.js";
import { Level } from "./level.js";
import { Player } from "./player.js";
import { Splash, Splat } from "./snowball.js";
import { placeDummies } from "./dummy.js";

const MAP_PATHS = [
  "assets/maps/level1.json",
  "assets/maps/level2.json",
  "assets/maps/level3.json",
];
/** Rounds a player needs to win the match: best of 5. */
export const ROUNDS_TO_WIN = 3;
/** Tiles are this many pixels square at zoom 1. */
const TILE_SIZE = 16;
/** Closest the camera zooms in on the players; fully zoomed out it shows the whole level. */
const MAX_ZOOM = 2;
const CAMERA_PADDING = 3;
export const PLAYER_COLORS = [
  Color.new(220, 60, 60, 128),
  Color.new(60, 120, 230, 128),
];
// A frame hitch (loading, the first frame) would otherwise move players
// further than one cell in a step and let them pass through tiles.
const MAX_DT = 1 / 30;
const DUMMY_COUNT = 5;
/** Cells kept free of dummies on either side of a spawn point. */
const DUMMY_SPAWN_CLEARANCE = 4;
// Outlines the hitboxes of players, dummies and snowballs with lines, drawn
// separately from the filled boxes so a size mismatch between the two shows up,
// and the outline of the level's solid tiles, with ice in its own colour.
const SHOW_HITBOXES = true;
const HITBOX_COLOR = Color.new(0, 255, 0, 128);
const LEVEL_HITBOX_COLOR = Color.new(255, 60, 60, 128);
const ICE_HITBOX_COLOR = Color.new(0, 255, 255, 128);

/** Round-win dots in the top-left corner, in screen pixels. */
const SCORE_DOT = { margin: 14, radius: 5, gap: 16, rowGap: 16 };
const SCORE_EMPTY_COLOR = Color.new(255, 255, 255, 128);
const SCORE_OUTLINE_COLOR = Color.new(10, 10, 20, 128);

/**
 * @template T
 * @param {T[]} items
 * @returns {T[]} a shuffled copy
 */
function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * @param {import("./camera.js").Camera2D} camera
 * @param {{x: number, y: number, w: number, h: number}} box world rect in cells
 */
function outlineHitbox(camera, box) {
  const x0 = camera.toScreenX(box.x);
  const y0 = camera.toScreenY(box.y);
  const x1 = camera.toScreenX(box.x + box.w) - 1;
  const y1 = camera.toScreenY(box.y + box.h) - 1;
  Draw.line(x0, y0, x1, y0, HITBOX_COLOR);
  Draw.line(x1, y0, x1, y1, HITBOX_COLOR);
  Draw.line(x1, y1, x0, y1, HITBOX_COLOR);
  Draw.line(x0, y1, x0, y0, HITBOX_COLOR);
}

export class World {
  /** @param {import("./controller.js").Controller[]} controllers one per pad */
  constructor(controllers) {
    this.allControllers = controllers;
    /** @type {import("./controller.js").Controller[]} the pads of the players in this round */
    this.controllers = controllers;
    /** Practice: one player against dummies instead of each other. */
    this.practice = false;
    /** @type {import("./characterselect.js").Character[]} picked per player, used from the next reset */
    this.characters = [];
    this.camera = new Camera2D(TILE_SIZE * MAX_ZOOM, CAMERA_PADDING);
    /** @type {Map<string, Level>} each map is loaded once and kept */
    this.levels = new Map();
    /** @type {string[]} maps still to come before they are shuffled again */
    this.mapQueue = [];
    /** @type {string | null} */
    this.mapPath = null;
    this.startMatch();
  }

  /** Clears the round wins and starts the first round on a shuffled map. */
  startMatch() {
    /** @type {number[]} rounds won, per player */
    this.roundWins = this.controllers.map(() => 0);
    this.nextRound();
  }

  /** Starts a fresh round on the next map in the shuffle. */
  nextRound() {
    this.level = this.loadLevel(this.nextMapPath());
    this.reset();
  }

  /**
   * Every map comes up once before any repeats, and a new shuffle never starts
   * with the map that was just played.
   * @returns {string}
   */
  nextMapPath() {
    if (this.mapQueue.length === 0) {
      this.mapQueue = shuffled(MAP_PATHS);
      if (this.mapQueue[0] === this.mapPath && this.mapQueue.length > 1) {
        this.mapQueue.push(this.mapQueue.shift());
      }
    }
    this.mapPath = this.mapQueue.shift();
    return this.mapPath;
  }

  /** @param {string} path */
  loadLevel(path) {
    let level = this.levels.get(path);
    if (!level) {
      level = Level.load(path);
      this.levels.set(path, level);
    }
    return level;
  }

  /** @param {number} winner index from getWinner; a draw (-1) scores nobody */
  scoreRound(winner) {
    if (winner >= 0) this.roundWins[winner]++;
  }

  /** @returns {number | null} index of the player who has won the match, if any */
  getMatchWinner() {
    const index = this.roundWins.findIndex((wins) => wins >= ROUNDS_TO_WIN);
    return index >= 0 ? index : null;
  }

  /**
   * Sets who plays; takes effect at the next reset.
   * @param {number} playerCount
   * @param {boolean} practice dummies to hit instead of an opponent
   */
  setMode(playerCount, practice) {
    this.controllers = this.allControllers.slice(0, playerCount);
    this.practice = practice;
  }

  reset() {
    this.players = this.controllers.map((_, i) => {
      const spawn = this.level.spawns[i];
      const player = new Player(spawn.x, spawn.y, PLAYER_COLORS[i]);
      player.character = this.characters[i] ?? null;
      return player;
    });
    /** @type {import("./snowball.js").Snowball[]} */
    this.snowballs = [];
    /** @type {Splat[]} */
    this.splats = [];
    /** @type {import("./dummy.js").Dummy[]} */
    this.dummies = this.practice
      ? placeDummies(this.level, DUMMY_COUNT, DUMMY_SPAWN_CLEARANCE)
      : [];
  }

  update(dt) {
    const step = Math.min(dt, MAX_DT);
    const thrown = [];
    this.players.forEach((player, i) => {
      const snowball = player.update(step, this.controllers[i], this.level);
      if (snowball) thrown.push(snowball);
    });
    for (const dummy of this.dummies) dummy.update(step);
    const targets = [...this.players, ...this.dummies];
    for (const snowball of this.snowballs) {
      snowball.update(step, this.level, targets);
      if (!snowball.alive) {
        this.splats.push(new Splat(snowball));
        if (snowball.hitTarget) this.splats.push(new Splash(snowball));
      }
    }
    for (const dummy of this.dummies) {
      if (!dummy.alive) this.splats.push(new Splat(dummy));
    }
    this.dummies = this.dummies.filter((dummy) => dummy.alive);
    // Snowballs start moving the frame after they are thrown, so even a point-blank
    // throw is drawn at least once before it can hit.
    this.snowballs = this.snowballs
      .filter((snowball) => snowball.alive)
      .concat(thrown);
    for (const splat of this.splats) splat.update(step);
    this.splats = this.splats.filter((splat) => splat.alive);
  }

  /**
   * @returns {number | null} null while the round is on. Otherwise the index of
   * the last player standing, or -1 if nobody is. In practice player 1 wins once
   * every dummy is down, and loses (-1) by knocking themselves out.
   */
  getWinner() {
    if (this.practice) {
      if (!this.players[0].alive) return -1;
      return this.dummies.length === 0 ? 0 : null;
    }
    const alive = this.players.filter((player) => player.alive);
    if (alive.length > 1) return null;
    return alive.length === 1 ? this.players.indexOf(alive[0]) : -1;
  }

  /** One row of dots per player: filled in their color for each round won, white otherwise. */
  renderRoundWins() {
    const { margin, radius, gap, rowGap } = SCORE_DOT;
    this.roundWins.forEach((wins, player) => {
      const y = margin + radius + player * rowGap;
      for (let round = 0; round < ROUNDS_TO_WIN; round++) {
        const x = margin + radius + round * gap;
        Draw.circle(x, y, radius + 1, SCORE_OUTLINE_COLOR, true);
        Draw.circle(x, y, radius, round < wins ? PLAYER_COLORS[player] : SCORE_EMPTY_COLOR, true);
      }
    });
  }

  render() {
    // Someone who fell out keeps falling; following them would pull the camera off the map.
    const onMap = this.players.filter((player) => !player.fellOut(this.level));
    this.camera.fit(onMap.length > 0 ? onMap : this.players, this.level);

    this.level.render(this.camera);
    for (const dummy of this.dummies) dummy.render(this.camera);
    for (const player of this.players) player.render(this.camera);
    for (const snowball of this.snowballs) snowball.render(this.camera);
    for (const splat of this.splats) splat.render(this.camera);
    if (!this.practice) this.renderRoundWins();
    if (SHOW_HITBOXES) {
      this.level.renderHitboxes(this.camera, LEVEL_HITBOX_COLOR, ICE_HITBOX_COLOR);
      for (const box of [...this.players, ...this.dummies, ...this.snowballs]) {
        outlineHitbox(this.camera, box);
      }
    }
  }
}
