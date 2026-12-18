import { Camera2D } from "./camera.js";
import { Level } from "./level.js";
import { Player } from "./player.js";

const CAMERA_MAX_SCALE = 32;
const CAMERA_PADDING = 3;
const LEVEL_WIDTH = 48;
const LEVEL_HEIGHT = 20;
const PLAYER_COLORS = [Color.new(220, 60, 60, 128), Color.new(60, 120, 230, 128)];
// A frame hitch (loading, the first frame) would otherwise move players
// further than one cell in a step and let them pass through tiles.
const MAX_DT = 1 / 30;

export class World {
  /** @param {import("./controller.js").Controller[]} controllers one per player */
  constructor(controllers) {
    this.controllers = controllers;
    this.camera = new Camera2D(CAMERA_MAX_SCALE, CAMERA_PADDING);
    this.reset();
  }

  reset() {
    this.level = new Level(LEVEL_WIDTH, LEVEL_HEIGHT);
    this.players = this.controllers.map((_, i) => {
      const spawn = this.level.spawns[i];
      return new Player(spawn.x, spawn.y, PLAYER_COLORS[i]);
    });
  }

  update(dt) {
    const step = Math.min(dt, MAX_DT);
    this.players.forEach((player, i) =>
      player.update(step, this.controllers[i], this.level),
    );
  }

  render() {
    this.camera.fit(this.players, this.level);

    this.level.render(this.camera);
    for (const player of this.players) player.render(this.camera);
  }
}
