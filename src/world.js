import { Camera2D } from "./camera.js";
import { Level } from "./level.js";
import { Player } from "./player.js";
import { Splash, Splat } from "./snowball.js";
import { renderHud } from "./hud.js";
import { CHARACTERS } from "./characterselect.js";
import { Telemetry } from "./telemetry.js";

const MAP_PATHS = [
  "assets/maps/level1.json",
  "assets/maps/level2.json",
  "assets/maps/level3.json",
  "assets/maps/level4.json", // Summit
  "assets/maps/level5.json", // Glacier Crossing
  "assets/maps/level6.json", // Frost Spire
  "assets/maps/level7.json", // Ice Cavern
  "assets/maps/level8.json", // Snow Village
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
/**
 * Practice opponent's controller: never pressed, so they stand at player 2's
 * start and only move when gravity, ice or a fall moves them.
 */
const IDLE_CONTROLLER = {
  pad: { pressed: () => false, justPressed: () => false },
  getMoveX: () => 0,
  isDownHeld: () => false,
  getAim: () => null,
  getMoveDirection: () => null,
};
// Outlines the hitboxes of players and snowballs with lines, drawn
// separately from the filled boxes so a size mismatch between the two shows up,
// and the outline of the level's solid tiles, with ice in its own colour.
const SHOW_HITBOXES = false;
const HITBOX_COLOR = Color.new(0, 255, 0, 128);
/** PS2 ADPCM, made with tools/make-adpcm.py. */
const HIT_SOUND_PATH = "assets/sfx/snowball-hit.adp";
const LEVEL_HITBOX_COLOR = Color.new(255, 60, 60, 128);
const ICE_HITBOX_COLOR = Color.new(0, 255, 255, 128);


/**
 * @template T
 * @param {T[]} items
 * @returns {T[]} a shuffled copy
 */
export function shuffled(items) {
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
    /** Practice: one player against a player 2 without a controller. */
    this.practice = false;
    /** @type {import("./characterselect.js").Character[]} picked per player, used from the next reset */
    this.characters = [];
    this.camera = new Camera2D(TILE_SIZE * MAX_ZOOM, CAMERA_PADDING);
    this.hitSound = Sound.Sfx(HIT_SOUND_PATH);
    this.telemetry = new Telemetry();
    /**
     * Every map, loaded up front: reading from the disc while the soundtrack
     * streams can starve the stream and make it stutter.
     * @type {Map<string, Level>}
     */
    this.levels = new Map(MAP_PATHS.map((path) => [path, Level.load(path)]));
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
    this.level = this.levels.get(this.nextMapPath());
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
   * @param {boolean} practice against a player 2 without a controller
   */
  setMode(playerCount, practice) {
    this.controllers = this.allControllers.slice(0, playerCount);
    this.practice = practice;
  }

  reset() {
    // Practice adds a player 2 as the character player 1 didn't pick.
    const count = this.practice ? 2 : this.controllers.length;
    this.players = Array.from({ length: count }, (_, i) => {
      const spawn = this.level.spawns[i];
      const player = new Player(spawn.x, spawn.y, PLAYER_COLORS[i]);
      player.character =
        this.practice && i === 1 ? this.otherCharacter() : (this.characters[i] ?? null);
      return player;
    });
    /** @type {import("./snowball.js").Snowball[]} */
    this.snowballs = [];
    /** @type {Splat[]} */
    this.splats = [];
  }

  update(dt) {
    const step = Math.min(dt, MAX_DT);
    this.telemetry.frame(dt, this.players, this.snowballs);
    const thrown = [];
    this.players.forEach((player, i) => {
      const snowball = player.update(step, this.controllers[i] ?? IDLE_CONTROLLER, this.level);
      if (snowball) {
        thrown.push(snowball);
        this.telemetry.thrown(snowball, this.players);
      }
    });
    for (const snowball of this.snowballs) {
      snowball.update(step, this.level, this.players);
      this.telemetry.track(snowball, this.players, step);
      if (!snowball.alive) {
        this.splats.push(new Splat(snowball));
        if (snowball.hitTarget) {
          this.splats.push(new Splash(snowball));
          this.hitSound.play();
        }
      }
    }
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
   * the last player standing, or -1 if nobody is. In practice player 1 wins by
   * knocking out player 2, and loses (-1) by knocking themselves out.
   */
  getWinner() {
    if (this.practice) {
      if (!this.players[0].alive) return -1;
      return this.players[1].alive ? null : 0;
    }
    const alive = this.players.filter((player) => player.alive);
    if (alive.length > 1) return null;
    return alive.length === 1 ? this.players.indexOf(alive[0]) : -1;
  }

  render() {
    // Someone who fell out keeps falling; following them would pull the camera off the map.
    const onMap = this.players.filter((player) => !player.fellOut(this.level));
    this.camera.fit(onMap.length > 0 ? onMap : this.players, this.level);

    this.level.render(this.camera);
    for (const player of this.players) player.render(this.camera);
    for (const snowball of this.snowballs) snowball.render(this.camera);
    for (const splat of this.splats) splat.render(this.camera);
    if (SHOW_HITBOXES) {
      this.level.renderHitboxes(this.camera, LEVEL_HITBOX_COLOR, ICE_HITBOX_COLOR);
      for (const box of [...this.players, ...this.snowballs]) {
        outlineHitbox(this.camera, box);
      }
    }
    // Last, so it stays on top of the level and the players.
    renderHud(this.players, this.players.map((_, i) => this.roundWins[i] ?? 0));
  }

  /** @returns {import("./characterselect.js").Character | null} the character player 1 didn't pick */
  otherCharacter() {
    const picked = this.characters[0];
    return CHARACTERS.find((character) => character !== picked) ?? null;
  }
}
