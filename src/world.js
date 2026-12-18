import { Camera2D } from "./camera.js";
import { Level } from "./level.js";
import { Player } from "./player.js";
import { Splat } from "./snowball.js";
import { placeDummies } from "./dummy.js";

const LEVEL_PATH = "assets/maps/level1.json";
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
// Outlines the hitboxes of players and snowballs with lines, drawn separately
// from the filled boxes so a size mismatch between the two shows up.
const SHOW_HITBOXES = false;
const HITBOX_COLOR = Color.new(0, 255, 0, 128);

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
    this.reset();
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
    // Nothing changes the level during a round, so it is loaded only once.
    this.level ??= Level.load(LEVEL_PATH);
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
      if (!snowball.alive) this.splats.push(new Splat(snowball));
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

  render() {
    this.camera.fit(this.players, this.level);

    this.level.render(this.camera);
    for (const dummy of this.dummies) dummy.render(this.camera);
    for (const player of this.players) player.render(this.camera);
    for (const snowball of this.snowballs) snowball.render(this.camera);
    for (const splat of this.splats) splat.render(this.camera);
    if (SHOW_HITBOXES) {
      for (const box of [...this.players, ...this.dummies, ...this.snowballs]) {
        outlineHitbox(this.camera, box);
      }
    }
  }
}
