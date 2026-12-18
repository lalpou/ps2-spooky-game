import { Controller } from "./src/controller.js";
import { GameState } from "./src/gamestate.js";
import { World, PLAYER_COLORS } from "./src/world.js";
import { CharacterSelect } from "./src/characterselect.js";
import { TitleScreen } from "./src/titlescreen.js";
import { Menu } from "./src/ui/menu.js";
import { Label } from "./src/ui/label.js";
import { Composition } from "./src/ui/composition.js";
import { Grid } from "./src/ui/grid.js";
import { loadScores, saveScore } from "./src/scores.js";

const canvas = Screen.getMode();

Screen.setVSync(true);
Screen.setParam(Screen.DEPTH_TEST_ENABLE, false);
Sound.setVolume(80);

const gamestate = new GameState(0);
let lastState = null;
const controllers = [new Controller(0, 0.25), new Controller(1, 0.25)];
const controllerOne = controllers[0];
const world = new World(controllers);
const characterSelect = new CharacterSelect(PLAYER_COLORS.slice(0, controllers.length));
let music = null;
let score = 0;

// Set to false to rule out music streaming when testing on real hardware.
const MUSIC_ENABLED = true;

function playMusic(path) {
  if (!MUSIC_ENABLED) return;
  if (music) music.free();
  music = null;
  // Athena's stream loader doesn't check fopen() for null, so a missing file
  // crashes the EE instead of throwing a JS error.
  if (!std.exists(path)) {
    console.log(`Music not found: ${path}`);
    return;
  }
  music = Sound.Stream(path);
  music.loop = true;
  music.play();
}

const margin = 20;

const titleScreen = new TitleScreen();
const MENU_OPTION_COLOR = Color.new(170, 200, 255, 128);
const MENU_GAP_BELOW_TITLE = 30;

const menu = new Menu(0, 0, 14);
const menuOptions = [
  menu.addOption("Play", () => gamestate.setState(5)),
  menu.addOption("Scoreboard", () => gamestate.setState(4)),
  menu.addOption("Exit"),
];
for (const option of menuOptions) option.color = MENU_OPTION_COLOR;
menu.setPos({
  x: (canvas.width - menu.size.width) / 2,
  y: titleScreen.titleBottom + MENU_GAP_BELOW_TITLE,
});

let endScreen = null;

/** Title above a Retry/Menu menu, centered as one block. */
function buildEndScreen(title) {
  const menu = new Menu(0, 0, 10);
  menu.addOption("Retry", () => gamestate.setState(1));
  menu.addOption("Menu", () => gamestate.setState(0));

  const screen = new Composition(0, 0, Composition.VERTICAL, 30);
  screen.addItems(new Label(title, { scale: 2 }), menu);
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

// Shows each pad's raw state during play, to debug controller setups.
const SHOW_INPUT_READOUT = true;
const inputLabels = controllers.map(
  (_, i) => new Label("", { color: Color.new(255, 255, 255, 128) }),
);

const hudLabels = controllers.map(() => new Label(""));

/** Health and snowballs per player, along the bottom: odd players left, even right. */
function renderHud() {
  world.players.forEach((player, i) => {
    const label = hudLabels[i];
    label.text = `P${i + 1} HP ${player.health} SNOW ${player.snowballs}`;
    const row = Math.floor(i / 2);
    const x = i % 2 === 0 ? margin : canvas.width - label.size.width - margin;
    const y = canvas.height - margin - (row + 1) * (label.size.height + 4);
    label.render(x, y, player.color);
  });
}

function renderInputReadout() {
  controllers.forEach((controller, i) => {
    const { pad } = controller;
    const label = inputLabels[i];
    const active = Pads.isActive(i) ? "ON " : "OFF";
    const btns = ("0000" + pad.btns.toString(16).toUpperCase()).slice(-4);
    const cross = pad.pressed(Pads.CROSS) ? "X" : "-";
    const grounded = world.players[i].grounded ? "GND" : "AIR";
    label.text = `P${i + 1} ${active} ${btns} LX${pad.lx} ${cross} ${grounded}`;
    label.render(margin, margin + i * (label.size.height + 4));
  });
}
const frameTimer = Timer.new();
let t = Timer.getTime(frameTimer);

while (true) {
  main_loop();
}

function main_loop() {
  for (const controller of controllers) controller.update();
  const now = Timer.getTime(frameTimer);
  const dt = (now - t) / 1000000;
  t = now;

  const state = gamestate.getState();
  Screen.clear(state === 1 ? GAME_BACKGROUND : undefined);
  const gameStateChanged = state !== lastState;
  lastState = state;
  switch (state) {
    case 0:
      if (gameStateChanged) playMusic("assets/_old/halloween-start-music.wav");
      titleScreen.update(dt);
      titleScreen.render();
      menu.update(controllerOne.pad);
      menu.render();
      break;
    case 1:
      if (gameStateChanged) {
        playMusic("assets/_old/halloween-maze-song.wav");
        world.reset();
        score = 0;
      }
      world.update(dt);
      world.render();
      renderHud();
      if (SHOW_INPUT_READOUT) renderInputReadout();
      if (world.getWinner() !== null) gamestate.setState(2);
      if (controllerOne.pad.justPressed(Pads.START)) gamestate.setState(0);
      break;
    case 2:
      if (gameStateChanged) {
        const winner = world.getWinner();
        endScreen = buildEndScreen(winner >= 0 ? `PLAYER ${winner + 1} WINS` : "DRAW");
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
      if (gameStateChanged) characterSelect.reset();
      const result = characterSelect.update(dt, controllers);
      if (result === "start") {
        world.characters = characterSelect.picks;
        gamestate.setState(1);
      } else if (result === "back") {
        gamestate.setState(0);
      }
      characterSelect.render();
      break;
    }
  }

  Screen.flip();
}
