import { Camera2D } from "./camera.js";
import { Level, findSprite } from "./level.js";
import { Player } from "./player.js";
import { Splash, Splat } from "./snowball.js";
import { renderControls, renderHud, AWARD_FLIGHT_TIME, AWARD_LANDING_TIME } from "./hud.js";
import { CHARACTERS } from "./characterselect.js";
import { Telemetry } from "./telemetry.js";
import { Pickup, RESPAWN_KINDS } from "./pickups.js";
import { DamageNumber } from "./damage.js";
import { log, LOG_ENABLED } from "./debuglog.js";
import { Label } from "./ui/label.js";

/** Every map, with the name the level picker shows. */
export const MAPS = [
  { path: "assets/maps/level1.json", name: "Level 1" },
  { path: "assets/maps/level2.json", name: "Level 2" },
  { path: "assets/maps/level3.json", name: "Level 3" },
  { path: "assets/maps/level4.json", name: "Summit" },
  { path: "assets/maps/level5.json", name: "Glacier Crossing" },
  { path: "assets/maps/level6.json", name: "Frost Spire" },
  { path: "assets/maps/level7.json", name: "Ice Cavern" },
  { path: "assets/maps/level8.json", name: "Snow Village" },
];
/** Every round plays this map instead of the shuffle while set; null shuffles MAP_PATHS. */
const FORCED_MAP = null;
const MAP_PATHS = MAPS.map((map) => map.path);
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
/** Seconds a player's pad rumbles when a snowball hits them. */
const HIT_RUMBLE_TIME = 0.25;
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

/**
 * Temporary, to find why a pickup sometimes isn't collected on the console: while a
 * player is within NEAR_DISTANCE cells of a pickup that's out, debug.log gets a line
 * about them twice a second. Set to false once that's solved.
 */
const LOG_PICKUPS_NEAR = true;
const NEAR_DISTANCE = 1.5;
const NEAR_LOG_INTERVAL = 0.5;

// Pickups dropped from the sky during a round.
/** Seconds into a round before the first drop... */
const DROP_START = 15;
/** ...and between drops after that. */
const DROP_INTERVAL = 5;
/** What can drop, picked at random. At most one of each is out at a time. */
const DROPS = ["xmas/ornament_gold", "xmas/ornament_purple", "xmas/ornament_red", "heart"];
/** Drops start this many cells above the top of the screen, so they fall into view. */
const DROP_ABOVE_SCREEN = 0.5;

/** Seconds counted down at the start of a round, during which nobody can act. */
const COUNTDOWN_TIME = 3;
/** Seconds "GO!" stays up once the round is on. */
const GO_TIME = 0.6;
const COUNTDOWN_STYLE = { scale: 4, color: Color.new(255, 255, 255, 128) };
/** One label per second left, counted down from the last; made once, not every frame. */
const COUNTDOWN_LABELS = Array.from(
  { length: COUNTDOWN_TIME },
  (_, i) => new Label(`${i + 1}`, COUNTDOWN_STYLE),
);
const GO_LABEL = new Label("GO!", COUNTDOWN_STYLE);
/** The countdown sits this far down the screen, as a fraction of its height. */
const COUNTDOWN_Y = 1 / 3;

/**
 * Drops the items that are no longer alive, keeping the order of the rest. In place,
 * so a frame doesn't build a new array for every list of effects.
 * @param {{alive: boolean}[]} items
 */
function removeDead(items) {
  let kept = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.alive) items[kept++] = item;
  }
  items.length = kept;
}

/** @param {{x: number, y: number, w: number, h: number}} b @returns {string} a hitbox for the log */
const box = (b) => `x ${b.x.toFixed(3)} y ${b.y.toFixed(3)} w ${b.w.toFixed(3)} h ${b.h.toFixed(3)}`;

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
    /** @type {string | null} map picked in the level picker, played every round instead of the shuffle */
    this.pickedMapPath = null;
    this.startMatch();
  }

  /** Clears the round wins and starts the first round on a shuffled map. */
  startMatch() {
    /** @type {number[]} rounds won, per player */
    this.roundWins = this.controllers.map(() => 0);
    /**
     * The star given for the round just won: seconds since it appeared, and whether it
     * has reached the winner's score yet.
     * @type {{winner: number, time: number, landed: boolean} | null}
     */
    this.award = null;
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
    if (this.pickedMapPath) {
      this.mapPath = this.pickedMapPath;
      return this.mapPath;
    }
    if (FORCED_MAP) return (this.mapPath = FORCED_MAP);
    if (this.mapQueue.length === 0) {
      this.mapQueue = shuffled(MAP_PATHS);
      if (this.mapQueue[0] === this.mapPath && this.mapQueue.length > 1) {
        this.mapQueue.push(this.mapQueue.shift());
      }
    }
    this.mapPath = this.mapQueue.shift();
    return this.mapPath;
  }

  /**
   * Starts a star on its way to the winner's score. The round counts as won when it lands.
   * @param {number} winner index from getWinner; a draw (-1) scores nobody
   */
  scoreRound(winner) {
    if (winner >= 0) this.award = { winner, time: 0, landed: false };
  }

  /** @returns {boolean} true while a star is still on its way to a player's score */
  get awarding() {
    return this.award !== null && !this.award.landed;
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
    this.pickedMapPath = null;
  }

  /**
   * Plays this map every round until the mode changes; null goes back to the shuffle.
   * @param {string | null} path
   */
  pickMap(path) {
    this.pickedMapPath = path;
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
    /** @type {Player[]} reused every frame for the players the camera follows */
    this.onMap = [];
    /** @type {Splat[]} */
    this.splats = [];
    /** Fresh every round: the level keeps where they start, the round which are taken. */
    this.pickups = this.level.pickups.map((spawn) => new Pickup(spawn));
    /** @type {DamageNumber[]} */
    this.damageNumbers = [];
    /**
     * Seconds into the round, for animation. Small numbers on purpose: Date.now() is so
     * large that sin() and frame maths on it lose their precision on the PS2.
     */
    this.time = 0;
    /** Seconds until the round starts; players can't act before then. */
    this.countdown = COUNTDOWN_TIME;
    /** Seconds "GO!" still shows. */
    this.goTime = 0;
    /** Round time of the next pickup dropped from the sky. */
    this.nextDropAt = COUNTDOWN_TIME + DROP_START;
    /** @type {string | null} kind of the last dropped pickup a player took, so the next drop differs */
    this.lastTakenDrop = null;
    /** @type {string | null} kind of the last drop, so the next one differs */
    this.lastDrop = null;
  }

  update(dt) {
    const step = Math.min(dt, MAX_DT);
    this.time += step;
    const { players, pickups, snowballs, splats, damageNumbers, level, telemetry } = this;
    telemetry.frame(dt, players, snowballs);
    // Snowballs thrown this frame go on the end and start moving next frame, so even a
    // point-blank throw is drawn at least once before it can hit.
    const flying = snowballs.length;
    const counting = this.countdown > 0;
    if (counting) {
      this.countdown -= step;
      if (this.countdown <= 0) this.goTime = GO_TIME;
    } else if (this.goTime > 0) {
      this.goTime -= step;
    }
    this.updateAward(step);
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      const controller = counting ? IDLE_CONTROLLER : (this.controllers[i] ?? IDLE_CONTROLLER);
      const snowball = player.update(step, controller, level);
      if (snowball) {
        snowballs.push(snowball);
        telemetry.thrown(snowball, players);
      }
      if (!player.alive) continue;
      for (let p = 0; p < pickups.length; p++) {
        const pickup = pickups[p];
        if (pickup.taken || !pickup.touches(player)) continue;
        pickup.take();
        player.collect(pickup.effect);
        if (pickup.dropped) this.lastTakenDrop = pickup.name;
        if (LOG_ENABLED) log(`pickup ${pickup.name} taken by P${i + 1}: pickup ${box(pickup)}, player ${box(player)}`);
      }
    }
    // Dropped pickups that were taken are gone for good, so they are removed as the rest update.
    let kept = 0;
    for (let p = 0; p < pickups.length; p++) {
      const pickup = pickups[p];
      const wasTaken = pickup.taken;
      pickup.update(step, level);
      if (wasTaken && !pickup.taken) {
        this.reshuffle(pickup);
        if (LOG_ENABLED) log(`pickup ${pickup.name} back: ${box(pickup)}`);
      }
      if (!pickup.gone) pickups[kept++] = pickup;
    }
    pickups.length = kept;
    if (this.time >= this.nextDropAt) {
      this.nextDropAt += DROP_INTERVAL;
      this.dropPickup();
    }
    if (LOG_ENABLED) {
      if (LOG_PICKUPS_NEAR) this.logPickupsNear();
      // Debugging pickups that won't be collected: SELECT writes them all to debug.log.
      if (this.controllers.some((controller) => controller.pad.justPressed(Pads.SELECT))) this.logPickups();
    }
    for (let i = 0; i < flying; i++) {
      const snowball = snowballs[i];
      snowball.update(step, level, players);
      telemetry.track(snowball, players, step);
      if (!snowball.alive) {
        splats.push(new Splat(snowball));
        if (snowball.hitTarget) {
          splats.push(new Splash(snowball));
          this.hitSound.play();
        }
      }
    }
    removeDead(snowballs);
    // Damage from snowball hits and poison or fire ticks this frame becomes floating numbers.
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      const taken = player.damageTaken;
      if (taken.length === 0) continue;
      for (let t = 0; t < taken.length; t++) {
        damageNumbers.push(new DamageNumber(player, taken[t].amount, taken[t].effect));
        // Only a snowball's hit, not a poison or fire tick. Practice's player 2 has no pad.
        if (taken[t].effect === null) this.controllers[i]?.rumble(HIT_RUMBLE_TIME);
      }
      taken.length = 0;
    }
    if (damageNumbers.length > 0) {
      for (let i = 0; i < damageNumbers.length; i++) damageNumbers[i].update(step);
      removeDead(damageNumbers);
    }
    if (splats.length > 0) {
      for (let i = 0; i < splats.length; i++) splats[i].update(step);
      removeDead(splats);
    }
  }

  /** @param {number} dt seconds */
  updateAward(dt) {
    const { award } = this;
    if (!award) return;
    award.time += dt;
    if (!award.landed && award.time >= AWARD_FLIGHT_TIME) {
      award.landed = true;
      this.roundWins[award.winner]++;
    }
    if (award.time >= AWARD_FLIGHT_TIME + AWARD_LANDING_TIME) this.award = null;
  }

  /**
   * @returns {number | null} null while the round is on. Otherwise the index of
   * the last player standing, or -1 if nobody is. In practice player 1 wins by
   * knocking out player 2, and loses (-1) by knocking themselves out.
   */
  getWinner() {
    const { players } = this;
    if (this.practice) {
      if (!players[0].alive) return -1;
      return players[1].alive ? null : 0;
    }
    let alive = 0;
    let last = -1;
    for (let i = 0; i < players.length; i++) {
      if (!players[i].alive) continue;
      alive++;
      last = i;
    }
    if (alive > 1) return null;
    return last;
  }

  render() {
    const { players, camera, level, snowballs, splats, damageNumbers, pickups, onMap } = this;
    // Someone who fell out keeps falling; following them would pull the camera off the map.
    onMap.length = 0;
    for (let i = 0; i < players.length; i++) {
      if (!players[i].fellOut(level)) onMap.push(players[i]);
    }
    camera.fit(onMap.length > 0 ? onMap : players, level);

    level.render(camera, this.time);
    for (let i = 0; i < pickups.length; i++) pickups[i].render(camera, this.time);
    this.telemetry.render(camera, level.renderStats);
    for (let i = 0; i < players.length; i++) players[i].render(camera);
    for (let i = 0; i < snowballs.length; i++) snowballs[i].render(camera);
    for (let i = 0; i < splats.length; i++) splats[i].render(camera);
    for (let i = 0; i < damageNumbers.length; i++) damageNumbers[i].render(camera);
    if (SHOW_HITBOXES) {
      level.renderHitboxes(camera, LEVEL_HITBOX_COLOR, ICE_HITBOX_COLOR);
      for (const box of [...players, ...snowballs]) {
        outlineHitbox(camera, box);
      }
    }
    // Last, so it stays on top of the level and the players.
    renderHud(players, this.roundWins, this.award);
    renderControls();
    this.renderCountdown();
  }

  renderCountdown() {
    let label = null;
    if (this.countdown > 0) {
      label = COUNTDOWN_LABELS[Math.min(COUNTDOWN_TIME, Math.ceil(this.countdown)) - 1];
    } else if (this.goTime > 0) {
      label = GO_LABEL;
    }
    if (!label) return;
    const { width, height } = label.size;
    label.render(
      Math.round((this.camera.width - width) / 2),
      Math.round(this.camera.height * COUNTDOWN_Y - height / 2),
    );
  }

  /** A respawning ornament comes back as a random other kind, so a spot isn't always the same. */
  reshuffle(pickup) {
    const kinds = RESPAWN_KINDS.filter((name) => name !== pickup.name);
    if (!RESPAWN_KINDS.includes(pickup.name) || kinds.length === 0) return;
    const name = kinds[Math.floor(Math.random() * kinds.length)];
    const sprite = findSprite(name);
    if (sprite) pickup.become(name, sprite);
  }

  /**
   * Drops a random pickup from above the screen into a random free column with
   * something to land on. It's a kind that isn't out already (one of each at most),
   * isn't the previous drop and isn't the one a player just took. When no kind fits,
   * this drop is skipped. Pickups never change once they're out.
   */
  dropPickup() {
    const dropped = this.pickups.filter((pickup) => pickup.dropped);
    const kinds = DROPS.filter(
      (name) =>
        name !== this.lastDrop &&
        name !== this.lastTakenDrop &&
        !dropped.some((pickup) => pickup.name === name),
    );
    if (kinds.length === 0) return;
    const name = kinds[Math.floor(Math.random() * kinds.length)];
    const sprite = findSprite(name);
    if (!sprite) return;
    const { level } = this;
    // Not on top of a drop that's already there or on its way down.
    const used = new Set(this.pickups.filter((pickup) => pickup.dropped).map((pickup) => Math.floor(pickup.x + pickup.w / 2)));
    const columns = [];
    for (let x = 0; x < level.width; x++) {
      if (used.has(x)) continue;
      let top = 0;
      while (top < level.height && level.isSolid(x, top)) top++;
      let ground = top;
      while (ground < level.height && !level.isSolid(x, ground)) ground++;
      if (ground < level.height) columns.push({ x, top, ground });
    }
    if (columns.length === 0) return;
    const { x, top, ground } = columns[Math.floor(Math.random() * columns.length)];
    const w = sprite.cw;
    const h = sprite.ch;
    // Just above what the camera shows, and never below the open gap it falls into.
    const startY = Math.min(this.camera.visibleArea().y0, top) - h - DROP_ABOVE_SCREEN;
    const spawn = { name, sprite, x: x + 0.5 - w / 2, y: startY, w, h };
    this.pickups.push(new Pickup(spawn, { landY: ground - h }));
    this.lastDrop = name;
    if (LOG_ENABLED) log(`drop ${name} in column ${x} at ${this.time.toFixed(2)}s`);
  }

  /** See LOG_PICKUPS_NEAR. */
  logPickupsNear() {
    for (const pickup of this.pickups) {
      if (pickup.taken) continue;
      if (this.time - (pickup.nearLoggedAt ?? -Infinity) < NEAR_LOG_INTERVAL) continue;
      this.players.forEach((player, i) => {
        const dx = player.x + player.w / 2 - (pickup.x + pickup.w / 2);
        const dy = player.y + player.h / 2 - (pickup.y + pickup.h / 2);
        if (Math.abs(dx) > NEAR_DISTANCE || Math.abs(dy) > NEAR_DISTANCE) return;
        pickup.nearLoggedAt = this.time;
        // Each edge check as 1/0, raw and as float32: shows whether the float32 fix matters.
        const raw = pickup.overlapChecks(player, false).map(Number).join("");
        const f32 = pickup.overlapChecks(player, true).map(Number).join("");
        log(
          `near ${pickup.name} P${i + 1} at ${this.time.toFixed(2)}s: touches ${pickup.touches(player)} ` +
            `(edges raw ${raw}, float32 ${f32}), alive ${player.alive}, pickup ${box(pickup)}, player ${box(player)}`,
        );
      });
    }
  }

  /** Writes every pickup and player to debug.log, to see why a pickup isn't collected. */
  logPickups() {
    log(`SELECT: round time ${this.time.toFixed(2)}s, ${this.pickups.length} pickups`);
    for (const pickup of this.pickups) {
      const state = pickup.taken ? `taken, back in ${pickup.respawnIn.toFixed(2)}s` : "out";
      log(`  pickup ${pickup.name} effect ${pickup.effect} ${state}: ${box(pickup)}`);
    }
    this.players.forEach((player, i) => {
      const touching = this.pickups.filter((pickup) => pickup.touches(player)).map((pickup) => pickup.name);
      log(`  P${i + 1} alive ${player.alive} ${box(player)} touching [${touching.join(", ")}]`);
    });
  }

  /** @returns {import("./characterselect.js").Character | null} the character player 1 didn't pick */
  otherCharacter() {
    const picked = this.characters[0];
    return CHARACTERS.find((character) => character !== picked) ?? null;
  }
}
