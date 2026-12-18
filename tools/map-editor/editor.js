// Tile map editor for the platformer. Paints tiles from the Pixel Platformer
// sprite sheet onto a grid and saves maps as JSON in assets/maps/.
// See README.md for the file format.

/** The map's own sprite sheet. Its tiles are offered only while their PNG is in its category folder. */
const SPRITESHEET = "assets/pixel-platformer/spritesheet.json";
/**
 * Extra sprite sheets, named "<prefix><name>" in a map's palette. Must match
 * EXTRA_SHEETS in src/level.js, which draws them the same way.
 */
const EXTRA_SHEETS = [{ prefix: "xmas/", json: "assets/christmas/spritesheet_all.json" }];
/** Sprites that hang from the top of their cell; everything else stands on its bottom. Same as src/level.js. */
const HANGING = /^(?:xmas\/)?(icicles?|garland_|stocking_|bell_)/;
/**
 * Sprites the game turns into pickups a player collects by touching them. Shown in
 * their own palette section. Must match PICKUPS in src/pickups.js, which says what each does.
 */
const PICKUPS = new Set(["xmas/ornament_gold", "xmas/ornament_purple", "xmas/ornament_red",
  "xmas/ornament_blue", "xmas/ornament_green", "heart"]);
// "back" is drawn behind everything (scenery), "main" is the level itself.
const LAYERS = ["back", "main"];
// Start positions the game reads from `spawns`. Add more here if needed.
const SPAWNS = [
  { id: "player1", label: "Player 1", mark: "1", key: "1", color: "#3fc1ff" },
  { id: "player2", label: "Player 2", mark: "2", key: "2", color: "#ff5a5a" },
];
const DEFAULT_SIZE = { width: 40, height: 15 };
// In the game every main-layer tile is solid, so a start needs an empty main-layer cell.
const SOLID_LAYER = "main";
/** Palette categories that are only decoration: they go on the back layer, never the solid one. */
const DECORATION_CATEGORIES = new Set(["ice", "christmas", "christmas tiles", "pickups"]);
/** Palette categories that are obstacles: they go on the solid layer. */
const OBSTACLE_CATEGORIES = new Set(["terrain", "platforms"]);
const isDecoration = (name) => DECORATION_CATEGORIES.has(frames[name]?.category);
const ZOOMS = [1, 2, 3, 4, 6, 8];
const MAX_UNDO = 200;
const SKY = "#8fb8d8";
const MAP_NAME = /^[A-Za-z0-9_-]{1,64}$/;

const $ = (selector) => document.querySelector(selector);
const canvas = $("#canvas");
const ctx = canvas.getContext("2d");

/**
 * Every sprite that can be placed, by palette name. Pixel Platformer frames
 * only while their PNG is still in its category folder
 * (assets/pixel-platformer/<category>/<name>.png); deleting a PNG there
 * removes that tile from the editor. cw and ch are the size in cells.
 * @type {Record<string, {img: HTMLImageElement, x: number, y: number, w: number, h: number,
 *   cw: number, ch: number, category: string, hanging: boolean, inPalette: boolean}>}
 */
let frames = {};
/** Pixels per cell in the map's own sheet. */
let tileSize = 16;
/** @type {Map<string, HTMLImageElement>} loaded backgrounds by path */
const backgroundImages = new Map();

const state = {
  map: null,
  name: "level1",
  /** Name of the map as last loaded or saved, to warn before overwriting another one. */
  savedName: null,
  layer: "main",
  tool: "paint",
  tile: null,
  zoom: 3,
  grid: true,
  dim: true,
  dirty: false,
  hover: null,
  drag: null,
  undo: [],
  redo: [],
  message: null,
};

// ---------------------------------------------------------------- map model

const emptyGrid = (width, height) =>
  Array.from({ length: height }, () => Array(width).fill(null));

function newMap(width, height) {
  return {
    width,
    height,
    layers: Object.fromEntries(LAYERS.map((l) => [l, emptyGrid(width, height)])),
    spawns: Object.fromEntries(SPAWNS.map((s) => [s.id, null])),
    /** @type {string | null} image path drawn behind the level */
    background: null,
  };
}

/** Resizes keeping the bottom-left corner in place, since the ground is at the bottom. */
function resizeMap(map, width, height) {
  const dy = height - map.height;
  const moved = (y) => y + dy;
  const layers = {};
  for (const l of LAYERS) {
    const grid = emptyGrid(width, height);
    for (let y = 0; y < map.height; y++) {
      const ny = moved(y);
      if (ny < 0 || ny >= height) continue;
      for (let x = 0; x < Math.min(width, map.width); x++) grid[ny][x] = map.layers[l][y][x];
    }
    layers[l] = grid;
  }
  const spawns = {};
  for (const [id, p] of Object.entries(map.spawns)) {
    const inside = p && p.x < width && moved(p.y) >= 0 && moved(p.y) < height;
    spawns[id] = inside ? { x: p.x, y: moved(p.y) } : null;
  }
  return { width, height, layers, spawns, background: map.background };
}

/**
 * Tiles are stored as numbers: 0 is empty, n is palette[n - 1]. Each row is
 * written on its own line so maps diff well in git.
 */
function serialize(map) {
  const palette = [];
  const index = new Map();
  const encode = (name) => {
    if (!name) return 0;
    if (!index.has(name)) {
      palette.push(name);
      index.set(name, palette.length);
    }
    return index.get(name);
  };
  const layerText = LAYERS.map((l) => {
    const rows = map.layers[l].map((row) => `      ${JSON.stringify(row.map(encode))}`);
    return `    ${JSON.stringify(l)}: [\n${rows.join(",\n")}\n    ]`;
  }).join(",\n");

  return `{
  "version": 1,
  "tileSize": ${tileSize},
  "width": ${map.width},
  "height": ${map.height},
  "spritesheet": ${JSON.stringify(SPRITESHEET)},
  "background": ${JSON.stringify(map.background ?? null)},
  "palette": ${JSON.stringify(palette)},
  "spawns": ${JSON.stringify(map.spawns)},
  "layers": {
${layerText}
  }
}
`;
}

/**
 * Cells using a tile whose PNG has been removed are left empty.
 * @returns {{map: object, removed: number}} the map and how many cells were emptied
 */
function deserialize(data) {
  if (data.version !== 1) throw new Error(`unsupported map version ${data.version}`);
  const { width, height } = data;
  const palette = data.palette ?? [];
  const map = newMap(width, height);
  let removed = 0;
  for (const l of LAYERS) {
    const rows = data.layers?.[l];
    if (!rows) continue;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const value = rows[y]?.[x] ?? 0;
        const tile = value ? (palette[value - 1] ?? null) : null;
        if (tile && !frames[tile]) removed++;
        else map.layers[l][y][x] = tile;
      }
    }
  }
  for (const s of SPAWNS) map.spawns[s.id] = data.spawns?.[s.id] ?? null;
  map.background = data.background ?? null;
  return { map, removed };
}

// ------------------------------------------------------------------ history

function beginEdit() {
  return JSON.stringify(state.map);
}

/** Records an undo step only if the edit changed something. */
function commitEdit(before) {
  if (before === JSON.stringify(state.map)) return;
  state.undo.push(before);
  if (state.undo.length > MAX_UNDO) state.undo.shift();
  state.redo = [];
  markDirty();
}

function stepHistory(from, to) {
  if (from.length === 0) return;
  to.push(JSON.stringify(state.map));
  setMap(JSON.parse(from.pop()));
  markDirty();
}

const undo = () => stepHistory(state.undo, state.redo);
const redo = () => stepHistory(state.redo, state.undo);

function markDirty() {
  state.dirty = true;
  requestRender();
}

// ---------------------------------------------------------------- rendering

let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

const cellPx = () => tileSize * state.zoom;

function setMap(map) {
  state.map = map;
  $("#width").value = map.width;
  $("#height").value = map.height;
  $("#background").value = map.background ?? "";
  sizeCanvas();
}

/** @returns {HTMLImageElement | null} the map's background once it has loaded */
function backgroundImage() {
  const path = state.map.background;
  if (!path) return null;
  if (!backgroundImages.has(path)) {
    const img = new Image();
    img.onload = requestRender;
    img.src = `/${path}`;
    backgroundImages.set(path, img);
  }
  const img = backgroundImages.get(path);
  return img.complete && img.naturalWidth ? img : null;
}

function sizeCanvas() {
  canvas.width = state.map.width * cellPx();
  canvas.height = state.map.height * cellPx();
  $("#zoom-label").textContent = `${state.zoom}x`;
  requestRender();
}

/** Centred on its cell and standing on the cell's bottom, or hanging from its top, as in the game. */
function drawTile(name, x, y, alpha = 1) {
  const s = cellPx();
  const f = frames[name];
  if (!f) return; // removed from the tile folders
  const left = x + 0.5 - f.cw / 2;
  const top = f.hanging ? y : y + 1 - f.ch;
  ctx.globalAlpha = alpha;
  ctx.drawImage(f.img, f.x, f.y, f.w, f.h, left * s, top * s, f.cw * s, f.ch * s);
  ctx.globalAlpha = 1;
}

function rectBetween(a, b) {
  return {
    x0: Math.min(a.x, b.x),
    y0: Math.min(a.y, b.y),
    x1: Math.max(a.x, b.x),
    y1: Math.max(a.y, b.y),
  };
}

function render() {
  if (!state.map) return;
  const { map } = state;
  const s = cellPx();
  ctx.imageSmoothingEnabled = false;
  const bg = backgroundImage();
  if (bg) {
    // Covers the canvas like the game covers the screen, centred.
    const scale = Math.max(canvas.width / bg.naturalWidth, canvas.height / bg.naturalHeight);
    const w = bg.naturalWidth * scale;
    const h = bg.naturalHeight * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bg, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    ctx.imageSmoothingEnabled = false;
  } else {
    ctx.fillStyle = SKY;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  for (const l of LAYERS) {
    const alpha = state.dim && l !== state.layer ? 0.35 : 1;
    const grid = map.layers[l];
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (grid[y][x]) drawTile(grid[y][x], x, y, alpha);
      }
    }
  }

  const drag = state.drag;
  if (drag?.rect) {
    const r = rectBetween(drag.start, drag.last);
    const clearing = drag.erase || !state.tile;
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        if (clearing) {
          ctx.fillStyle = "rgba(255, 80, 80, 0.35)";
          ctx.fillRect(x * s, y * s, s, s);
        } else {
          drawTile(state.tile, x, y, 0.6);
        }
      }
    }
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x0 * s + 1, r.y0 * s + 1, (r.x1 - r.x0 + 1) * s - 2, (r.y1 - r.y0 + 1) * s - 2);
  }

  for (const spawn of SPAWNS) {
    const p = map.spawns[spawn.id];
    if (!p) continue;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = spawn.color;
    ctx.fillRect(p.x * s + 2, p.y * s + 2, s - 4, s - 4);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.font = `bold ${Math.max(8, Math.floor(s * 0.55))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(spawn.mark, p.x * s + s / 2, p.y * s + s / 2 + 1);
    if (isBlocked(p)) {
      ctx.strokeStyle = "#ff2020";
      ctx.lineWidth = 3;
      ctx.strokeRect(p.x * s + 1.5, p.y * s + 1.5, s - 3, s - 3);
    }
  }

  if (state.grid) {
    ctx.strokeStyle = "rgba(0, 0, 0, 0.15)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < map.width; x++) {
      ctx.moveTo(x * s + 0.5, 0);
      ctx.lineTo(x * s + 0.5, canvas.height);
    }
    for (let y = 1; y < map.height; y++) {
      ctx.moveTo(0, y * s + 0.5);
      ctx.lineTo(canvas.width, y * s + 0.5);
    }
    ctx.stroke();
  }

  if (state.hover && !drag?.rect) {
    const { x, y } = state.hover;
    if (state.tool === "paint" && state.tile && !drag) drawTile(state.tile, x, y, 0.5);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(x * s + 1, y * s + 1, s - 2, s - 2);
  }

  renderStatus();
}

function renderStatus() {
  const parts = [];
  if (state.hover) {
    const { x, y } = state.hover;
    const under = LAYERS.map((l) => state.map.layers[l][y][x])
      .map((t, i) => (t ? `${LAYERS[i]}: ${t}` : null))
      .filter(Boolean);
    parts.push(`${x}, ${y}${under.length ? `  (${under.join(", ")})` : ""}`);
  }
  parts.push(`layer: ${state.layer}`);
  parts.push(`tile: ${state.tile ?? "none"}`);
  parts.push(`${state.map.width}×${state.map.height}`);
  const status = $("#status");
  status.textContent = parts.join("   |   ");
  const blocked = SPAWNS.filter((sp) => state.map.spawns[sp.id] && isBlocked(state.map.spawns[sp.id]));
  if (blocked.length) {
    const warning = document.createElement("span");
    warning.className = "error";
    warning.textContent = `   |   ${blocked.map((sp) => sp.label).join(" and ")} start inside a solid tile`;
    status.append(warning);
  }
  if (state.dirty) {
    const dirty = document.createElement("span");
    dirty.className = "dirty";
    dirty.textContent = "   |   unsaved changes";
    status.append(dirty);
  }
  if (state.message) {
    const msg = document.createElement("span");
    msg.className = state.message.error ? "error" : "";
    msg.textContent = `   |   ${state.message.text}`;
    status.append(msg);
  }
}

function flash(text, error = false) {
  state.message = { text, error };
  requestRender();
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => {
    state.message = null;
    requestRender();
  }, 4000);
}

// ------------------------------------------------------------------ editing

/** @returns {boolean} true if a player starting in this cell would be inside a solid tile */
function isBlocked({ x, y }) {
  return Boolean(state.map.layers[SOLID_LAYER][y]?.[x]);
}

const spawnLabel = (id) => SPAWNS.find((sp) => sp.id === id)?.label ?? id;

function cellAt(event, clamp = false) {
  const rect = canvas.getBoundingClientRect();
  const s = cellPx();
  let x = Math.floor((event.clientX - rect.left) / s);
  let y = Math.floor((event.clientY - rect.top) / s);
  const { width, height } = state.map;
  if (clamp) {
    x = Math.min(width - 1, Math.max(0, x));
    y = Math.min(height - 1, Math.max(0, y));
  }
  return x >= 0 && y >= 0 && x < width && y < height ? { x, y } : null;
}

function setCell({ x, y }, tile) {
  state.map.layers[state.layer][y][x] = tile;
}

/** Visits every cell on the line from a to b, so fast drags leave no gaps. */
function forLine(a, b, visit) {
  let { x, y } = a;
  const dx = Math.abs(b.x - x);
  const dy = -Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1;
  const sy = y < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    visit({ x, y });
    if (x === b.x && y === b.y) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Picks the tile under the cursor, preferring the active layer. */
function pick({ x, y }) {
  const other = LAYERS.find((l) => l !== state.layer);
  const tile = state.map.layers[state.layer][y][x] ?? state.map.layers[other][y][x];
  if (tile) selectTile(tile);
}

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
// Stops middle-click from starting the browser's auto-scroll, so it can pick tiles.
canvas.addEventListener("mousedown", (e) => {
  if (e.button === 1) e.preventDefault();
});

canvas.addEventListener("pointerdown", (e) => {
  const cell = cellAt(e);
  if (!cell || state.drag) return;
  if (e.button === 1 || (e.button === 0 && e.altKey)) {
    e.preventDefault();
    pick(cell);
    return;
  }
  if (e.button !== 0 && e.button !== 2) return;

  const erase = e.button === 2 || state.tool === "erase";
  const before = beginEdit();

  if (state.tool.startsWith("spawn:")) {
    const id = state.tool.slice("spawn:".length);
    if (!erase && isBlocked(cell)) {
      flash(`${spawnLabel(id)} can't start inside a ${SOLID_LAYER}-layer tile, it's solid`, true);
      return;
    }
    state.map.spawns[id] = erase ? null : cell;
    commitEdit(before);
    return;
  }
  if (!erase && !state.tile) {
    flash("Pick a tile from the palette first", true);
    return;
  }
  if (!erase && state.layer === SOLID_LAYER && isDecoration(state.tile)) {
    flash("Decorations and pickups go on the Back layer (L); only terrain and platforms are obstacles", true);
    return;
  }

  canvas.setPointerCapture(e.pointerId);
  state.drag = { before, erase, rect: state.tool === "rect", start: cell, last: cell };
  if (!state.drag.rect) setCell(cell, erase ? null : state.tile);
  requestRender();
});

canvas.addEventListener("pointermove", (e) => {
  state.hover = cellAt(e);
  const drag = state.drag;
  if (drag) {
    const cell = cellAt(e, true);
    if (!drag.rect) forLine(drag.last, cell, (c) => setCell(c, drag.erase ? null : state.tile));
    drag.last = cell;
  }
  requestRender();
});

function endDrag() {
  const drag = state.drag;
  if (!drag) return;
  if (drag.rect) {
    const r = rectBetween(drag.start, drag.last);
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) setCell({ x, y }, drag.erase ? null : state.tile);
    }
  }
  state.drag = null;
  commitEdit(drag.before);
  requestRender();
}

canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
canvas.addEventListener("pointerleave", () => {
  state.hover = null;
  requestRender();
});

// ------------------------------------------------------------------- tools

function setTool(tool) {
  state.tool = tool;
  for (const b of document.querySelectorAll("[data-tool]")) {
    b.classList.toggle("active", b.dataset.tool === tool);
  }
  requestRender();
}

function setLayer(layer) {
  state.layer = layer;
  for (const b of document.querySelectorAll("[data-layer]")) {
    b.classList.toggle("active", b.dataset.layer === layer);
  }
  requestRender();
}

function selectTile(name) {
  state.tile = name;
  if (state.tool !== "paint" && state.tool !== "rect") setTool("paint");
  // Decorations belong on the back layer and obstacles on the solid one, so switch for them.
  const category = frames[name]?.category;
  if (DECORATION_CATEGORIES.has(category)) setLayer("back");
  else if (OBSTACLE_CATEGORIES.has(category)) setLayer(SOLID_LAYER);
  for (const b of document.querySelectorAll(".tile")) {
    b.classList.toggle("selected", b.dataset.tile === name);
  }
  requestRender();
}

function setZoom(direction) {
  const i = ZOOMS.indexOf(state.zoom) + direction;
  if (i < 0 || i >= ZOOMS.length) return;
  state.zoom = ZOOMS[i];
  sizeCanvas();
}

async function buildBackgroundPicker() {
  const select = $("#background");
  const paths = await (await fetch("/api/backgrounds")).json();
  select.replaceChildren(
    ...["", ...paths].map((path) => {
      const option = document.createElement("option");
      option.value = path;
      option.textContent = path ? path.split("/").pop().replace(/\.png$/, "") : "sky colour";
      return option;
    }),
  );
  select.addEventListener("change", () => {
    const before = beginEdit();
    state.map.background = select.value || null;
    commitEdit(before);
  });
}

function buildToolbar() {
  const tools = $("#tools");
  for (const spawn of SPAWNS) {
    const b = document.createElement("button");
    b.dataset.tool = `spawn:${spawn.id}`;
    b.title = `Place the ${spawn.label} start (${spawn.key}). Right-click removes it.`;
    b.textContent = spawn.label;
    b.style.borderBottom = `3px solid ${spawn.color}`;
    tools.append(b);
  }
  for (const b of document.querySelectorAll("[data-tool]")) {
    b.addEventListener("click", () => setTool(b.dataset.tool));
  }

  const layers = $("#layers");
  for (const l of LAYERS) {
    const b = document.createElement("button");
    b.dataset.layer = l;
    b.textContent = l[0].toUpperCase() + l.slice(1);
    b.addEventListener("click", () => setLayer(l));
    layers.append(b);
  }

  $("#undo").addEventListener("click", undo);
  $("#redo").addEventListener("click", redo);
  $("#zoom-in").addEventListener("click", () => setZoom(1));
  $("#zoom-out").addEventListener("click", () => setZoom(-1));
  $("#grid").addEventListener("change", (e) => {
    state.grid = e.target.checked;
    requestRender();
  });
  $("#dim").addEventListener("change", (e) => {
    state.dim = e.target.checked;
    requestRender();
  });

  $("#resize").addEventListener("click", () => {
    const size = readSize();
    if (!size) return;
    const before = beginEdit();
    setMap(resizeMap(state.map, size.width, size.height));
    commitEdit(before);
  });
  $("#new").addEventListener("click", () => {
    const size = readSize();
    if (!size || !confirmDiscard()) return;
    const before = beginEdit();
    setMap(newMap(size.width, size.height));
    commitEdit(before);
  });

  $("#map-name").value = state.name;
  $("#map-name").addEventListener("input", (e) => (state.name = e.target.value.trim()));
  $("#save").addEventListener("click", save);
  $("#load").addEventListener("click", () => {
    const name = $("#map-list").value;
    if (name && confirmDiscard()) load(name);
  });
}

function readSize() {
  const width = Number($("#width").value);
  const height = Number($("#height").value);
  const ok = (n) => Number.isInteger(n) && n >= 1 && n <= 1000;
  if (ok(width) && ok(height)) return { width, height };
  flash("Width and height must be whole numbers from 1 to 1000", true);
  return null;
}

function buildPalette() {
  const byCategory = new Map();
  for (const [name, f] of Object.entries(frames)) {
    if (!f.inPalette) continue;
    if (!byCategory.has(f.category)) byCategory.set(f.category, []);
    byCategory.get(f.category).push(name);
  }

  const root = $("#palette-tiles");
  for (const [category, names] of byCategory) {
    const section = document.createElement("details");
    section.open = true;
    const summary = document.createElement("summary");
    summary.textContent = category.replace(/_/g, " ");
    const tiles = document.createElement("div");
    tiles.className = "tiles";

    for (const name of names) {
      const f = frames[name];
      // 32 px per cell, shrunk to fit 64 px for big props.
      const scale = 32 * Math.min(1, 64 / (32 * Math.max(f.cw, f.ch)));
      const preview = document.createElement("canvas");
      preview.width = Math.max(1, Math.round(f.cw * scale));
      preview.height = Math.max(1, Math.round(f.ch * scale));
      const pctx = preview.getContext("2d");
      pctx.imageSmoothingEnabled = false;
      pctx.drawImage(f.img, f.x, f.y, f.w, f.h, 0, 0, preview.width, preview.height);

      const button = document.createElement("button");
      button.className = "tile";
      button.title = name;
      button.dataset.tile = name;
      button.append(preview);
      button.addEventListener("click", () => selectTile(name));
      tiles.append(button);
    }
    section.append(summary, tiles);
    root.append(section);
  }

  $("#filter").addEventListener("input", (e) => {
    const query = e.target.value.trim().toLowerCase();
    for (const section of root.children) {
      let visible = 0;
      for (const b of section.querySelectorAll(".tile")) {
        const match = !query || b.dataset.tile.includes(query);
        b.hidden = !match;
        if (match) visible++;
      }
      section.hidden = visible === 0;
    }
  });
}

// ---------------------------------------------------------------- files

function confirmDiscard() {
  return !state.dirty || confirm("Discard unsaved changes?");
}

async function refreshMapList(selected) {
  const names = await (await fetch("/api/maps")).json();
  const list = $("#map-list");
  list.replaceChildren(
    ...names.map((n) => {
      const option = document.createElement("option");
      option.value = option.textContent = n;
      return option;
    }),
  );
  if (selected && names.includes(selected)) list.value = selected;
  return names;
}

async function load(name) {
  try {
    const res = await fetch(`/assets/maps/${encodeURIComponent(name)}.json`);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const { map, removed } = deserialize(await res.json());
    setMap(map);
    state.name = state.savedName = name;
    $("#map-name").value = name;
    state.undo = [];
    state.redo = [];
    // Emptied cells only reach the file when the map is saved.
    state.dirty = removed > 0;
    flash(
      removed
        ? `Loaded ${name}. Emptied ${removed} cell${removed === 1 ? "" : "s"} using removed tiles; save to keep that.`
        : `Loaded ${name}`,
    );
  } catch (err) {
    flash(`Could not load ${name}: ${err.message}`, true);
  }
}

async function save() {
  const name = state.name;
  if (!MAP_NAME.test(name)) {
    flash("Map names may only use letters, digits, - and _", true);
    return;
  }
  const existing = [...$("#map-list").options].map((o) => o.value);
  if (name !== state.savedName && existing.includes(name) && !confirm(`Overwrite the map "${name}"?`)) {
    return;
  }
  try {
    const res = await fetch(`/api/maps/${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: serialize(state.map),
    });
    if (!res.ok) throw new Error(await res.text());
    state.savedName = name;
    state.dirty = false;
    await refreshMapList(name);
    flash(`Saved assets/maps/${name}.json`);
  } catch (err) {
    flash(`Save failed: ${err.message}`, true);
  }
}

// ------------------------------------------------------------ keyboard

document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === "s") {
    e.preventDefault();
    save();
    return;
  }
  if (e.target.matches("input, select, textarea")) return;
  if (mod && key === "z") {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (mod && key === "y") {
    e.preventDefault();
    redo();
    return;
  }
  if (mod || e.altKey) return;

  const spawn = SPAWNS.find((s) => s.key === key);
  if (spawn) return setTool(`spawn:${spawn.id}`);
  switch (key) {
    case "b":
      return setTool("paint");
    case "r":
      return setTool("rect");
    case "e":
      return setTool("erase");
    case "l":
      return setLayer(LAYERS[(LAYERS.indexOf(state.layer) + 1) % LAYERS.length]);
    case "g":
      $("#grid").checked = state.grid = !state.grid;
      return requestRender();
    case "+":
    case "=":
      return setZoom(1);
    case "-":
      return setZoom(-1);
  }
});

window.addEventListener("beforeunload", (e) => {
  if (state.dirty) e.preventDefault();
});

// ---------------------------------------------------------------- start

/**
 * Loads a sprite sheet in either format: Pixel Platformer ({meta: {image, tile_size}, frames})
 * or Christmas ({image, grid_px, sprites, animations}). Animated sprites show their first frame.
 * @returns {Promise<{cellPixels: number, frames: Record<string, object>}>}
 */
async function loadSheet(jsonPath, prefix) {
  const sheet = await (await fetch(`/${jsonPath}`)).json();
  const imagePath = jsonPath.replace(/[^/]*$/, sheet.meta?.image ?? sheet.image);
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${imagePath}`));
    image.src = `/${imagePath}`;
  });
  const cellPixels = sheet.meta?.tile_size ?? sheet.grid_px;
  const laterFrames = new Set(Object.values(sheet.animations ?? {}).flatMap((a) => a.frames.slice(1)));
  const out = {};
  for (const [name, f] of Object.entries(sheet.frames ?? sheet.sprites)) {
    const key = prefix + name;
    const category = PICKUPS.has(key)
      ? "pickups"
      : (f.category ?? (name.startsWith("tile_") ? "christmas tiles" : "christmas"));
    out[key] = {
      img, x: f.x, y: f.y, w: f.w, h: f.h, cw: f.w / cellPixels, ch: f.h / cellPixels,
      category, hanging: HANGING.test(key), inPalette: !laterFrames.has(name),
      // The sheet's own category: the folder its PNG sits in, for the availability check.
      folder: f.category ?? "",
    };
  }
  return { cellPixels, frames: out };
}

async function start() {
  const available = new Set(await (await fetch("/api/tiles")).json());
  const own = await loadSheet(SPRITESHEET, "");
  tileSize = own.cellPixels;
  for (const [name, f] of Object.entries(own.frames)) {
    if (available.has(`${f.folder}/${name}`)) frames[name] = f;
  }
  for (const extra of EXTRA_SHEETS) Object.assign(frames, (await loadSheet(extra.json, extra.prefix)).frames);

  buildToolbar();
  await buildBackgroundPicker();
  buildPalette();
  setTool("paint");
  setLayer("main");

  const names = await refreshMapList();
  const first = names.includes(state.name) ? state.name : names[0];
  if (first) {
    await load(first);
  } else {
    setMap(newMap(DEFAULT_SIZE.width, DEFAULT_SIZE.height));
  }
}

start().catch((err) => {
  document.body.textContent = `Map editor failed to start: ${err.message}`;
  console.error(err);
});
