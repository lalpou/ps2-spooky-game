// Gameplay events and state snapshots in debug.log, so a bug seen on the console
// (hits not landing, players stuck) can be traced afterwards from the file.
import { log, logMemory, LOG_ENABLED } from "./debuglog.js";
import { DODGE_INVULNERABLE_TIME } from "./player.js";
import { describeSheets } from "./level.js";

/** Seconds of play between two snapshots of every player and snowball. */
const SNAPSHOT_INTERVAL = 5;
/** Frame times outside this range are logged as they happen. */
const MIN_NORMAL_DT = 0.001;
const MAX_NORMAL_DT = 0.1;
/** A snowball still flying after this many seconds is logged once. */
const LONG_FLIGHT = 5;
const PLAYER_NUMBERS = ["x", "y", "w", "h", "vx", "vy", "health", "invulnerableTime", "throwCooldown", "dodgeCooldown"];

/** @param {number} value */
const num = (value) => (Number.isFinite(value) ? value.toFixed(2) : String(value));

/** @param {{x: number, y: number, w: number, h: number}} box */
const describeBox = (box) => `x=${num(box.x)} y=${num(box.y)} w=${num(box.w)} h=${num(box.h)}`;

/**
 * Distance between the edges of two boxes, 0 when they overlap.
 * @param {{x: number, y: number, w: number, h: number}} a
 * @param {{x: number, y: number, w: number, h: number}} b
 */
function gap(a, b) {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0);
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0);
  return Math.hypot(dx, dy);
}

/** The same test the snowball uses for a hit. */
const overlaps = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * @param {import("./player.js").Player} player
 * @param {number} index
 */
function describePlayer(player, index) {
  return (
    `P${index + 1} ${describeBox(player)} vx=${num(player.vx)} vy=${num(player.vy)}` +
    ` hp=${num(player.health)} alive=${player.alive}` +
    ` inv=${num(player.invulnerableTime)} throwCd=${num(player.throwCooldown)}` +
    ` dodgeCd=${num(player.dodgeCooldown)} balls=${player.snowballs}` +
    ` grounded=${player.grounded} crouch=${player.crouching}`
  );
}

/**
 * @typedef {object} Flight
 * @property {number} id
 * @property {number} thrower index of the player who threw it
 * @property {number} age seconds in the air
 * @property {number[]} closest smallest gap to each player so far
 * @property {boolean[]} overlapped whether it ever overlapped each player, as the hit test sees it
 * @property {boolean} warned
 */

export class Telemetry {
  constructor() {
    /** @type {Map<import("./snowball.js").Snowball, Flight>} */
    this.flights = new Map();
    this.nextId = 1;
    /** @type {{camera: {x: number, y: number, scale: number}, stats: import("./level.js").RenderStats, sheets: string} | null} */
    this.lastRender = null;
    this.renderSignature = "";
    this.startRound();
  }

  startRound() {
    this.flights.clear();
    this.snapshotTime = 0;
    this.minDt = Infinity;
    this.maxDt = 0;
    this.frames = 0;
    this.counts = { throws: 0, hits: 0, refused: 0, tiles: 0, fell: 0 };
    /** @type {Set<string>} anomalies already logged this round */
    this.warned = new Set();
    this.renderSignature = "";
  }

  /** @param {import("./world.js").World} world */
  roundStart(world) {
    if (!LOG_ENABLED) return;
    this.startRound();
    const characters = world.players.map((p, i) => `P${i + 1}=${p.character?.name ?? "box"}`);
    log(
      `ROUND START map=${world.mapPath} practice=${world.practice}` +
        ` wins=${world.roundWins.join("-")} ${characters.join(" ")}`,
    );
    logMemory();
    this.snapshot(world.players, []);
  }

  /**
   * @param {number} winner index from getWinner, -1 for a draw
   * @param {import("./player.js").Player[]} players
   */
  roundEnd(winner, players) {
    if (!LOG_ENABLED) return;
    const counts = Object.entries(this.counts).map(([name, n]) => `${name}=${n}`).join(" ");
    log(`ROUND END winner=${winner >= 0 ? `P${winner + 1}` : "none"} ${counts}`);
    players.forEach((player, i) => log(describePlayer(player, i)));
  }

  /**
   * Call every world update, with the frame time before it is clamped.
   * @param {number} dt seconds
   * @param {import("./player.js").Player[]} players
   * @param {import("./snowball.js").Snowball[]} snowballs
   */
  frame(dt, players, snowballs) {
    if (!LOG_ENABLED) return;
    this.frames++;
    if (!(dt >= MIN_NORMAL_DT && dt <= MAX_NORMAL_DT)) log(`DT unusual frame time ${dt}`);
    if (dt < this.minDt) this.minDt = dt;
    if (dt > this.maxDt) this.maxDt = dt;
    players.forEach((player, i) => this.checkPlayer(player, i));
    this.snapshotTime += Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (this.snapshotTime >= SNAPSHOT_INTERVAL) {
      this.snapshotTime = 0;
      this.snapshot(players, snowballs);
    }
  }

  /**
   * @param {import("./player.js").Player} player
   * @param {number} index
   */
  checkPlayer(player, index) {
    const broken = PLAYER_NUMBERS.filter((key) => !Number.isFinite(player[key]));
    if (broken.length) this.warnOnce(`P${index + 1} nan`, `not a number: ${broken.join(", ")}; ${describePlayer(player, index)}`);
    if (player.invulnerableTime > DODGE_INVULNERABLE_TIME) {
      this.warnOnce(`P${index + 1} inv`, `invulnerable longer than a dodge; ${describePlayer(player, index)}`);
    }
  }

  /** @param {string} key @param {string} message */
  warnOnce(key, message) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    log(`WARN ${message}`);
  }

  /**
   * @param {import("./player.js").Player[]} players
   * @param {import("./snowball.js").Snowball[]} snowballs
   */
  snapshot(players, snowballs) {
    const counts = Object.entries(this.counts).map(([name, n]) => `${name}=${n}`).join(" ");
    log(
      `SNAPSHOT frames=${this.frames} dt=${this.frames ? `${num(this.minDt)}..${num(this.maxDt)}` : "-"}` +
        ` snowballs=${snowballs.length} ${counts}`,
    );
    players.forEach((player, i) => log(`  ${describePlayer(player, i)}`));
    this.logRender("  render");
    for (const snowball of snowballs) {
      const flight = this.flights.get(snowball);
      log(`  ball #${flight?.id ?? "?"} ${describeBox(snowball)} vx=${num(snowball.vx)} vy=${num(snowball.vy)} age=${num(flight?.age ?? NaN)}`);
    }
    this.frames = 0;
    this.minDt = Infinity;
    this.maxDt = 0;
  }

  /**
   * Call after the level is drawn. Logs the camera and every decoration drawn
   * whenever the set of drawn decorations or the sheets' VRAM locks change, so a
   * decoration missing on screen can be checked against what was sent to Athena.
   * @param {import("./camera.js").Camera2D} camera
   * @param {import("./level.js").RenderStats | null} stats
   */
  render(camera, stats) {
    if (!stats) return;
    const sheets = describeSheets();
    this.lastRender = { camera: { x: camera.x, y: camera.y, scale: camera.scale }, stats, sheets };
    const signature = `${sheets} ${stats.decorations.map((d) => d.id).join(",")}`;
    if (signature === this.renderSignature) return;
    this.renderSignature = signature;
    this.logRender("RENDER changed");
  }

  /** Logs the last render in full; for a button to press the moment something looks wrong. */
  mark() {
    if (!LOG_ENABLED) return;
    log("MARK pressed");
    this.logRender("  render");
    logMemory();
  }

  /** @param {string} label */
  logRender(label) {
    if (!this.lastRender) return;
    const { camera, stats, sheets } = this.lastRender;
    log(
      `${label} camera x=${camera.x.toFixed(3)} y=${camera.y.toFixed(3)} scale=${camera.scale.toFixed(3)}` +
        ` draws=${stats.draws} switches=${stats.switches} decorations=${stats.decorations.length} ${sheets}`,
    );
    for (const d of stats.decorations) {
      log(`    deco #${d.id} ${d.name} at ${d.left},${d.top} size ${d.width}x${d.height}`);
    }
    const { area } = stats;
    log(`    area x0=${area.x0} y0=${area.y0} x1=${area.x1} y1=${area.y1}`);
    for (const c of stats.culls) {
      const tests = c.tests.map((t) => (t ? 1 : 0)).join("");
      log(`    cull #${c.id} x=${c.x} y=${c.y} w=${c.w} h=${c.h} x+w=${c.x + c.w} y+h=${c.y + c.h} tests(LRAB)=${tests}`);
    }
  }

  /**
   * @param {import("./snowball.js").Snowball} snowball
   * @param {import("./player.js").Player[]} players
   */
  thrown(snowball, players) {
    if (!LOG_ENABLED) return;
    const thrower = players.indexOf(snowball.owner);
    const flight = { id: this.nextId++, thrower, age: 0, closest: players.map(() => Infinity), overlapped: players.map(() => false), warned: false };
    this.flights.set(snowball, flight);
    this.counts.throws++;
    log(
      `THROW #${flight.id} by P${thrower + 1} ${describeBox(snowball)}` +
        ` vx=${num(snowball.vx)} vy=${num(snowball.vy)} balls left=${snowball.owner.snowballs}`,
    );
  }

  /**
   * Call after the snowball has moved this frame, whether or not it is still alive.
   * @param {import("./snowball.js").Snowball} snowball
   * @param {import("./player.js").Player[]} players
   * @param {number} dt seconds
   */
  track(snowball, players, dt) {
    if (!LOG_ENABLED) return;
    const flight = this.flights.get(snowball);
    if (!flight) return;
    flight.age += dt;
    players.forEach((player, i) => {
      flight.closest[i] = Math.min(flight.closest[i], gap(snowball, player));
      if (overlaps(snowball, player)) flight.overlapped[i] = true;
    });
    if (!flight.warned && (flight.age > LONG_FLIGHT || !Number.isFinite(snowball.x + snowball.y))) {
      flight.warned = true;
      log(`WARN ball #${flight.id} still flying after ${num(flight.age)} s ${describeBox(snowball)} vx=${num(snowball.vx)} vy=${num(snowball.vy)}`);
    }
    if (snowball.alive) return;
    this.flights.delete(snowball);
    this.counts[snowball.endedBy === "hit" ? "hits" : snowball.endedBy === "fell" ? "fell" : "tiles"]++;
    this.counts.refused += snowball.refusedBy.size;
    const target = snowball.hitTarget ? `P${players.indexOf(snowball.hitTarget) + 1}` : "-";
    const health = snowball.hitTarget ? ` hp now=${num(snowball.hitTarget.health)}` : "";
    const refused = [...snowball.refusedBy]
      .map((p) => `P${players.indexOf(p) + 1}(inv=${num(p.invulnerableTime)} alive=${p.alive})`)
      .join(",");
    const closest = flight.closest.map((g, i) => `P${i + 1}=${num(g)}`).join(" ");
    log(
      `BALL END #${flight.id} by P${flight.thrower + 1} ${snowball.endedBy} target=${target}${health}` +
        ` age=${num(flight.age)} at ${describeBox(snowball)} closest ${closest}` +
        (refused ? ` refused by ${refused}` : ""),
    );
    if (snowball.endedBy !== "hit" && !refused && flight.overlapped.some((hit, i) => hit && i !== flight.thrower)) {
      log(`WARN ball #${flight.id} overlapped a player but neither hit nor was refused`);
    }
  }
}
