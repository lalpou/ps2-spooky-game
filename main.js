import { Controller } from "./src/controller.js";
import { GameState } from "./src/gamestate.js";
import { World, PLAYER_COLORS, MAPS, shuffled } from "./src/world.js";
import { CharacterSelect } from "./src/characterselect.js";
import { TitleScreen } from "./src/titlescreen.js";
import { Menu } from "./src/ui/menu.js";
import { Label } from "./src/ui/label.js";
import { Composition } from "./src/ui/composition.js";
import { Grid } from "./src/ui/grid.js";
import { loadScores, saveScore } from "./src/scores.js";
import { startLog, log, trace, nextFrame, logError, LOG_ENABLED } from "./src/debuglog.js";

startLog();

const canvas = Screen.getMode();

Screen.setVSync(true);
Screen.setParam(Screen.DEPTH_TEST_ENABLE, false);
Sound.setVolume(80);

const gamestate = new GameState(0);
let lastState = null;
const controllers = [new Controller(0, 0.25), new Controller(1, 0.25)];
const controllerOne = controllers[0];
const world = new World(controllers);
/** Players in the next round: 1 practises against a player 2 without a controller, 2 play each other. */
let playerCount = 2;
let characterSelect = null;

function startCharacterSelect(count) {
  playerCount = count;
  gamestate.setState(5);
}
let music = null;
let score = 0;

// Set to false to rule out music streaming when testing on real hardware.
const MUSIC_ENABLED = true;

/**
 * Played back to back in a shuffled order that reshuffles after every song has played.
 * Songs are 16-bit stereo WAVs at 22050 Hz with a plain 44-byte header. Athena refills
 * streams 4 KB at a time and audsrv refuses that for formats whose ring buffer is under
 * 8 KB, such as 22050 Hz mono, which then play silence.
 */
const SOUNDTRACK = ["assets/music/all-i-want-for-christmas.wav"];
/** @type {string[]} songs still to come before the soundtrack is shuffled again */
let playlist = [];
let songPath = null;
/** Seconds until the current song is over and the next one starts. */
let songTimeLeft = 0;

function playMusic(path) {
  if (!MUSIC_ENABLED) return;
  if (music) music.free();
  music = null;
  songPath = path;
  // Athena's stream loader doesn't check fopen() for null, so a missing file
  // crashes the EE instead of throwing a JS error.
  if (!std.exists(path)) {
    console.log(`Music not found: ${path}`);
    return;
  }
  if (SHOW_SLOW_FRAMES) frameEvents.push("SONG");
  music = Sound.Stream(path);
  // Reading a WAV stream's length pauses and restarts it, so it is read once
  // here, before playing, and the song's end is timed from it.
  songTimeLeft = music.length / 1000;
  // Looping is the stream setting the game has always used; the next song
  // replaces this one when its time is up.
  music.loop = true;
  music.play();
}

function playNextSong() {
  if (playlist.length === 0) {
    playlist = shuffled(SOUNDTRACK);
    if (playlist[0] === songPath && playlist.length > 1)
      playlist.push(playlist.shift());
  }
  playMusic(playlist.shift());
}

/** @param {number} dt seconds since the last frame */
function updateSoundtrack(dt) {
  if (!music) return;
  songTimeLeft -= dt;
  if (songTimeLeft <= 0) playNextSong();
}

const margin = 20;

const titleScreen = new TitleScreen();
const MENU_OPTION_COLOR = Color.new(170, 200, 255, 128);
const MENU_GAP_BELOW_TITLE = 16;

const menu = new Menu(0, 0, 8);
const menuOptions = [
  menu.addOption("1 Player", () => startCharacterSelect(1)),
  menu.addOption("2 Players", () => startCharacterSelect(2)),
];
for (const option of menuOptions) option.color = MENU_OPTION_COLOR;
menu.setPos({
  x: (canvas.width - menu.size.width) / 2,
  y: titleScreen.titleBottom + MENU_GAP_BELOW_TITLE,
});

/** Level picker for 1 player, shown after character select. Built once so it remembers the last pick. */
const levelMenu = new Menu(0, 0, 8);
for (const map of [{ path: null, name: "Random" }, ...MAPS]) {
  levelMenu.addOption(map.name, () => {
    world.pickMap(map.path);
    gamestate.setState(1);
  });
}
const levelPicker = new Composition(0, 0, Composition.VERTICAL, 20);
levelPicker.addItems(new Label("CHOOSE A LEVEL", { scale: 2 }), levelMenu);
levelPicker.setPos({
  x: (canvas.width - levelPicker.size.width) / 2,
  y: (canvas.height - levelPicker.size.height) / 2,
});

let endScreen = null;

/** Title above a Retry/Menu menu, centered as one block. */
/**
 * @param {string} title
 * @param {string} [subtitle]
 */
function buildEndScreen(title, subtitle) {
  const menu = new Menu(0, 0, 10);
  menu.addOption("Retry", () => gamestate.setState(1));
  menu.addOption("Menu", () => gamestate.setState(0));

  const screen = new Composition(0, 0, Composition.VERTICAL, 30);
  screen.addItems(new Label(title, { scale: 2 }));
  if (subtitle) screen.addItems(new Label(subtitle, { scale: 1.5 }));
  screen.addItems(menu);
  screen.setPos({
    x: (canvas.width - screen.size.width) / 2,
    y: (canvas.height - screen.size.height) / 2,
  });
  return { menu, screen };
}

const letters = new Grid(0, 0, 7);
for (let code = 65; code <= 90; code++) {
  letters.addItems(new Label(String.fromCharCode(code), { scale: 1.5 }));
}

const nameLength = 3;
let playerName = "";
const nameLabel = new Label("", { scale: 2 });
const saveHint = new Label("Press START to save");
const hintReady = Color.new(255, 255, 255, 128);
const hintWaiting = Color.new(100, 100, 100, 128);

function setName(name) {
  playerName = name.slice(0, nameLength);
  nameLabel.text = (playerName + "___").slice(0, nameLength);
  saveHint.color = playerName ? hintReady : hintWaiting;
}
setName("");

const nameEntry = new Composition(0, 0, Composition.VERTICAL, 20);
nameEntry.addItems(nameLabel, letters, saveHint);
nameEntry.setPos({
  x: (canvas.width - nameEntry.size.width) / 2,
  y: (canvas.height - nameEntry.size.height) / 2,
});

let scoreboard = null;

function buildScoreboard() {
  const board = new Composition(0, 0, Composition.VERTICAL, 12);
  board.addItems(new Label("HIGH SCORES", { scale: 2 }));

  const top = loadScores().slice(0, 5);
  if (top.length === 0)
    board.addItems(new Label("No scores yet", { color: hintReady }));
  top.forEach((entry, i) => {
    const name = (entry.name + "   ").slice(0, 3);
    const points = ("     " + entry.score).slice(-5);
    board.addItems(
      new Label(`${i + 1}. ${name} ${points}`, { color: hintReady }),
    );
  });

  board.addItems(new Label("Press O to go back", { color: hintWaiting }));
  board.setPos({
    x: (canvas.width - board.size.width) / 2,
    y: (canvas.height - board.size.height) / 2,
  });
  return board;
}

const GAME_BACKGROUND = Color.new(20, 20, 35, 128);
/**
 * Seconds from the end of a round to the next round or the end screen, at least:
 * the knockout plays, and it waits for the winner's star to land if that takes longer.
 */
const ROUND_OVER_TIME = 2.5;
/** The same wait in practice, where there is no star, only the knockout. */
const PRACTICE_OVER_TIME = 1.2;
/** @type {{time: number, label: Label | null} | null} set once a round is decided; the label is for a draw */
let roundOver = null;
/** @type {number | null} who won the last round, from World.getWinner */
let roundWinner = null;

/** @type {import("./controller.js").Controller | null} the pad that paused the match and works the pause menu */
let pausedBy = null;
const PAUSE_DIM_COLOR = Color.new(0, 0, 0, 80);
const pauseMenu = new Menu(0, 0, 10);
pauseMenu.addOption("Resume", () => {
  pausedBy = null;
});
pauseMenu.addOption("Main menu", () => gamestate.setState(0));
const pauseScreen = new Composition(0, 0, Composition.VERTICAL, 30);
pauseScreen.addItems(new Label("PAUSED", { scale: 2 }), pauseMenu);
pauseScreen.setPos({
  x: (canvas.width - pauseScreen.size.width) / 2,
  y: (canvas.height - pauseScreen.size.height) / 2,
});

/** Draws the pause menu over the match and lets the pad that paused work it; START resumes too. */
function updatePause() {
  const { pad } = pausedBy;
  Draw.rect(0, 0, canvas.width, canvas.height, PAUSE_DIM_COLOR);
  pauseScreen.render();
  if (pad.justPressed(Pads.START)) pausedBy = null;
  else pauseMenu.update(pad);
}

// Shows each pad's raw state during play, to debug controller setups.
const SHOW_INPUT_READOUT = false;
const inputLabels = controllers.map(
  (_, i) => new Label("", { color: Color.new(255, 255, 255, 128) }),
);

function renderInputReadout() {
  world.players.forEach((player, i) => {
    const { pad } = controllers[i];
    const label = inputLabels[i];
    const active = Pads.isActive(i) ? "ON " : "OFF";
    const btns = ("0000" + pad.btns.toString(16).toUpperCase()).slice(-4);
    const cross = pad.pressed(Pads.CROSS) ? "X" : "-";
    const grounded = player.grounded ? "GND" : "AIR";
    label.text = `P${i + 1} ${active} ${btns} LX${pad.lx} ${cross} ${grounded}`;
    label.render(margin, margin + i * (label.size.height + 4));
  });
}
// Frames per second in the top-right corner, to check the game holds 60 on the console.
const SHOW_FPS = true;
/** Seconds the FPS is averaged over before the number updates. */
const FPS_WINDOW = 0.5;
const fpsLabel = new Label("", { color: Color.new(255, 255, 255, 128) });
let fpsFrames = 0;
let fpsTime = 0;

// Logs every frame slower than SLOW_FRAME_MS to the console, and shows the latest
// one on screen, to find what makes the music stream stutter.
const SHOW_SLOW_FRAMES = false;
/** audsrv's buffer holds about 107 ms of music; frames well under that are harmless. */
const SLOW_FRAME_MS = 40;
const slowLabel = new Label("", { color: Color.new(255, 120, 120, 128) });
const slowDetailLabel = new Label("", { color: Color.new(255, 120, 120, 128) });
let slowFrameCount = 0;
/** @type {string[]} what happened this frame beyond the usual update and draw */
let frameEvents = [];
/** @type {Record<string, number>} microseconds per part of this frame */
let frameParts = {};

/**
 * Runs fn and adds its time to this frame's part called name.
 * @template T
 * @param {string} name
 * @param {() => T} fn
 * @returns {T}
 */
function timed(name, fn) {
  if (!SHOW_SLOW_FRAMES) return fn();
  const start = Timer.getTime(frameTimer);
  const result = fn();
  frameParts[name] =
    (frameParts[name] ?? 0) + Timer.getTime(frameTimer) - start;
  return result;
}

const toMs = (us) => Math.round(us / 1000);

/** @param {number} state @param {number} totalUs @param {number} flipUs */
function logFrame(state, totalUs, flipUs) {
  if (!SHOW_SLOW_FRAMES) return;
  if (toMs(totalUs) >= SLOW_FRAME_MS) {
    slowFrameCount++;
    const measured = Object.values(frameParts).reduce((sum, us) => sum + us, 0);
    frameParts.OTHER = totalUs - flipUs - measured;
    const parts = Object.entries(frameParts)
      .map(([name, us]) => `${name} ${toMs(us)}`)
      .join(" ");
    const effects =
      state === 1
        ? ` SNOWBALLS ${world.snowballs.length} SPLATS ${world.splats.length}` +
          ` TRAIL ${world.players.reduce((sum, p) => sum + (p.dashTrail?.length ?? 0), 0)}`
        : "";
    const events = frameEvents.length ? ` [${frameEvents.join(", ")}]` : "";
    console.log(
      `SLOW FRAME ${toMs(totalUs)} ms: ${parts} FLIP ${toMs(flipUs)}; SCREEN ${state}${effects}${events}`,
    );
    // The screen fits about 37 characters, so it only names the parts that took real time.
    const bigParts = Object.entries(frameParts)
      .filter(([, us]) => toMs(us) >= 2)
      .map(([name, us]) => `${name} ${toMs(us)}`)
      .join(" ");
    slowLabel.text = `SLOW ${slowFrameCount}: ${toMs(totalUs)}MS ${bigParts}`;
    slowDetailLabel.text = frameEvents.length
      ? frameEvents.join(" ")
      : `SCREEN ${state}${effects}`;
  }
  frameEvents = [];
  frameParts = {};
}

function renderSlowFrames() {
  if (slowFrameCount === 0) return;
  const lineHeight = slowLabel.size.height + 4;
  slowLabel.render(margin, canvas.height - margin - lineHeight * 2);
  slowDetailLabel.render(margin, canvas.height - margin - lineHeight);
}

function renderFps(dt) {
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime >= FPS_WINDOW) {
    fpsLabel.text = `${Math.round(fpsFrames / fpsTime)} FPS`;
    fpsFrames = 0;
    fpsTime = 0;
  }
  fpsLabel.render(canvas.width - fpsLabel.size.width - margin, margin);
}

playNextSong();

const frameTimer = Timer.new();
let t = Timer.getTime(frameTimer);

log("main loop starting");
while (true) {
  try {
    main_loop();
  } catch (e) {
    logError(e);
    throw e;
  }
}

function main_loop() {
  nextFrame();
  const frameStart = Timer.getTime(frameTimer);
  const now = Timer.getTime(frameTimer);
  // Timer.getTime is a 32-bit signed microsecond count that flips to negative
  // after about 36 minutes. Taking the difference as 32-bit keeps that frame's
  // step small instead of a huge negative one, which pushed every countdown up
  // by over an hour (players invulnerable, unable to throw or dash).
  const dt = ((now - t) | 0) / 1000000;
  t = now;
  trace("pads");
  timed("PADS", () => {
    for (const controller of controllers) controller.update(dt);
  });
  trace("music");
  timed("MUSIC", () => updateSoundtrack(dt));

  const state = gamestate.getState();
  if (LOG_ENABLED) trace(`clear, screen ${state}`);
  Screen.clear(state === 1 ? GAME_BACKGROUND : undefined);
  const gameStateChanged = state !== lastState;
  lastState = state;
  if (SHOW_SLOW_FRAMES && gameStateChanged) frameEvents.push(`NEW SCREEN ${state}`);
  switch (state) {
    case 0:
      trace("title update");
      titleScreen.update(dt);
      trace("title render");
      titleScreen.render();
      trace("menu update");
      menu.update(controllerOne.pad);
      trace("menu render");
      menu.render();
      break;
    case 1:
      if (gameStateChanged) {
        timed("START", () => world.startMatch());
        world.telemetry.roundStart(world);
        score = 0;
        roundOver = null;
        pausedBy = null;
      }
      // A frame that starts paused never updates the world, so the button that
      // resumes isn't also read by the players as a jump.
      if (pausedBy) {
        timed("DRAW", () => world.render());
        updatePause();
        break;
      }
      timed("UPDATE", () => world.update(dt));
      timed("DRAW", () => world.render());
      if (LOG_ENABLED && controllerOne.pad.justPressed(Pads.SELECT)) world.telemetry.mark();
      if (SHOW_INPUT_READOUT) renderInputReadout();
      if (roundOver) {
        if (roundOver.label) {
          roundOver.label.render(
            (canvas.width - roundOver.label.size.width) / 2,
            (canvas.height - roundOver.label.size.height) / 3,
          );
        }
        roundOver.time -= dt;
        if (roundOver.time <= 0 && !world.awarding) {
          roundOver = null;
          if (world.practice || world.getMatchWinner() !== null) gamestate.setState(2);
          else {
            if (SHOW_SLOW_FRAMES) frameEvents.push("NEXT ROUND");
            timed("START", () => world.nextRound());
            world.telemetry.roundStart(world);
          }
        }
      } else {
        const winner = world.getWinner();
        if (winner !== null) {
          world.telemetry.roundEnd(winner, world.players);
          roundWinner = winner;
          if (world.practice) {
            roundOver = { time: PRACTICE_OVER_TIME, label: null };
          } else {
            world.scoreRound(winner);
            if (SHOW_SLOW_FRAMES) frameEvents.push("ROUND OVER");
            roundOver = {
              time: ROUND_OVER_TIME,
              label: winner < 0 ? new Label("DRAW!", { scale: 2 }) : null,
            };
          }
        }
      }
      pausedBy = world.controllers.find((controller) => controller.pad.justPressed(Pads.START)) ?? null;
      break;
    case 2:
      if (gameStateChanged) {
        if (world.practice) {
          const cleared = roundWinner === 0;
          endScreen = buildEndScreen(
            cleared ? "PLAYER 2 DOWN!" : "KNOCKED OUT!",
          );
        } else {
          const winner = world.getMatchWinner();
          endScreen = buildEndScreen(
            `PLAYER ${winner + 1} WINS`,
            world.roundWins.join(" - "),
          );
        }
      }
      endScreen.menu.update(controllerOne.pad);
      endScreen.screen.render();
      break;
    case 3: {
      const pad = controllerOne.pad;
      if (gameStateChanged) setName("");
      letters.update(pad);
      if (pad.justPressed(Pads.CROSS))
        setName(playerName + letters.active.text);
      if (pad.justPressed(Pads.CIRCLE)) setName(playerName.slice(0, -1));
      if (pad.justPressed(Pads.START) && playerName) {
        saveScore(playerName, score);
        gamestate.setState(4);
      }
      nameEntry.render();
      break;
    }
    case 4:
      if (gameStateChanged) scoreboard = buildScoreboard();
      if (controllerOne.pad.justPressed(Pads.CIRCLE)) gamestate.setState(0);
      scoreboard.render();
      break;
    case 5: {
      if (gameStateChanged) {
        if (LOG_ENABLED) trace(`character select: new, ${playerCount} players`);
        characterSelect = new CharacterSelect(
          PLAYER_COLORS.slice(0, playerCount),
        );
      }
      trace("character select: update");
      const result = characterSelect.update(
        dt,
        controllers.slice(0, playerCount),
      );
      if (result === "start") {
        world.characters = characterSelect.picks;
        world.setMode(playerCount, playerCount === 1);
        gamestate.setState(playerCount === 1 ? 6 : 1);
      } else if (result === "back") {
        gamestate.setState(0);
      }
      if (LOG_ENABLED) trace(`character select: update returned ${result}`);
      // Testing a theory: on real hardware Screen.flip hung from the second frame of
      // this screen even when it drew nothing, while the busy title screen never did.
      titleScreen.update(dt);
      trace("character select: background");
      titleScreen.renderBackground();
      characterSelect.render();
      break;
    }
    case 6:
      levelMenu.update(controllerOne.pad);
      if (controllerOne.pad.justPressed(Pads.CIRCLE)) gamestate.setState(5);
      titleScreen.update(dt);
      titleScreen.renderBackground();
      levelPicker.render();
      break;
  }

  if (SHOW_FPS) renderFps(dt);
  if (SHOW_SLOW_FRAMES) renderSlowFrames();
  trace("flip");
  const flipStart = Timer.getTime(frameTimer);
  Screen.flip();
  trace("flip done");
  const frameEnd = Timer.getTime(frameTimer);
  logFrame(state, frameEnd - frameStart, frameEnd - flipStart);
}
