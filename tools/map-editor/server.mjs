#!/usr/bin/env node
// Local server for the map editor. Runs on your own machine, never on the PS2.
// Serves the editor and the game's assets, and saves maps to assets/maps/.
//
// Usage: node tools/map-editor/server.mjs   (PORT=9000 to change the port)

import http from "node:http";
import { readFile, writeFile, readdir, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EDITOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(EDITOR_DIR, "../..");
const ASSETS_DIR = path.join(ROOT, "assets");
const MAPS_DIR = path.join(ASSETS_DIR, "maps");
// One folder per sprite sheet category. Only sprites still in these folders are offered.
const TILES_DIR = path.join(ASSETS_DIR, "pixel-platformer");
const BACKGROUNDS_DIR = path.join(ASSETS_DIR, "backgrounds");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 8080;
const MAX_BODY = 10 * 1024 * 1024;
const MAP_NAME = /^[A-Za-z0-9_-]{1,64}$/;
// Only answer requests addressed to this machine (blocks DNS rebinding).
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

function send(res, status, body = "", type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

/** Serves `relative` from `base`, refusing anything that resolves outside it. */
async function serveFile(res, base, relative) {
  let file;
  try {
    file = path.join(base, decodeURIComponent(relative));
  } catch {
    return send(res, 400, "Bad path");
  }
  if (!file.startsWith(base + path.sep)) return send(res, 403, "Forbidden");
  try {
    const body = await readFile(file);
    send(res, 200, body, TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "EISDIR") return send(res, 404, "Not found");
    throw err;
  }
}

async function listMaps() {
  try {
    const files = await readdir(MAPS_DIR);
    return files
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -".json".length))
      .sort();
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

/** @returns {Promise<string[]>} "category/name" for every PNG in a category folder */
async function listTiles() {
  const tiles = [];
  for (const entry of await readdir(TILES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const file of await readdir(path.join(TILES_DIR, entry.name))) {
      if (file.toLowerCase().endsWith(".png")) tiles.push(`${entry.name}/${file.slice(0, -".png".length)}`);
    }
  }
  return tiles.sort();
}

/** @returns {Promise<string[]>} paths of the background images, as maps refer to them */
async function listBackgrounds() {
  try {
    const files = await readdir(BACKGROUNDS_DIR);
    return files.filter((f) => f.toLowerCase().endsWith(".png")).sort().map((f) => `assets/backgrounds/${f}`);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Map too large"), { status: 413 }));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function saveMap(req, res, name) {
  if (!MAP_NAME.test(name)) return send(res, 400, "Map names may only use letters, digits, - and _");
  const text = await readBody(req);
  let map;
  try {
    map = JSON.parse(text);
  } catch {
    return send(res, 400, "Body is not valid JSON");
  }
  if (map.version !== 1 || !Number.isInteger(map.width) || !Number.isInteger(map.height)) {
    return send(res, 400, "Not a version 1 map");
  }
  await mkdir(MAPS_DIR, { recursive: true });
  const file = path.join(MAPS_DIR, `${name}.json`);
  // Write then rename, so a failed save never leaves a half-written map.
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
  console.log(`Saved ${path.relative(ROOT, file)}`);
  send(res, 200, JSON.stringify({ name }), TYPES[".json"]);
}

async function handle(req, res) {
  if (!ALLOWED_HOSTS.has(req.headers.host)) return send(res, 403, "Forbidden host");
  const { pathname } = new URL(req.url, `http://${req.headers.host}`);

  if (pathname === "/api/backgrounds" && req.method === "GET") {
    return send(res, 200, JSON.stringify(await listBackgrounds()), TYPES[".json"]);
  }
  if (pathname === "/api/tiles" && req.method === "GET") {
    return send(res, 200, JSON.stringify(await listTiles()), TYPES[".json"]);
  }
  if (pathname === "/api/maps" && req.method === "GET") {
    return send(res, 200, JSON.stringify(await listMaps()), TYPES[".json"]);
  }
  const mapRoute = pathname.match(/^\/api\/maps\/([^/]+)$/);
  if (mapRoute && req.method === "PUT") return saveMap(req, res, mapRoute[1]);

  if (req.method !== "GET") return send(res, 405, "Method not allowed");
  if (pathname.startsWith("/assets/")) {
    return serveFile(res, ASSETS_DIR, pathname.slice("/assets/".length));
  }
  return serveFile(res, EDITOR_DIR, pathname === "/" ? "index.html" : pathname.slice(1));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, err.status ?? 500, err.message);
  });
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is in use. Try: PORT=${PORT + 1} node tools/map-editor/server.mjs`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`Map editor: http://localhost:${PORT}/`);
  console.log(`Maps are saved to ${path.relative(ROOT, MAPS_DIR)}/`);
});
