// Writes what the game is doing to debug.log next to main.js, so a freeze on the
// console can be traced afterwards by reading the file on a computer.
// Every line opens, appends to and closes the file. That is slow, but the line is
// on the USB stick before the next step runs, even if that step hangs the console.

/**
 * Set to true to write debug.log and collect the match telemetry behind it. Off for
 * normal play: every line is a file open, append and close on the USB stick, and with
 * a line per frame after each screen change the game can't hold its frame rate.
 */
export const LOG_ENABLED = false;
const LOG_FILE = "debug.log";
/** Frames after a screen change in which every traced step is written. */
const TRACE_FRAMES = 10;
/** Frames after those in which only one line per frame is written, to see if a later frame hangs. */
const HEARTBEAT_FRAMES = 600;

const startTime = Date.now();
let frame = 0;
let traceLeft = 0;
let heartbeatLeft = 0;
/**
 * False once debug.log can't be opened for writing, which is the case on a disc.
 * Trying again on every line would hit the read-only disc several times a frame.
 */
let writable = true;

/** @returns {boolean} true while lines are actually being written */
export function isLogging() {
  return LOG_ENABLED && writable;
}

/** @param {string} message @param {string} [mode] */
function write(message, mode = "a") {
  if (!writable) return;
  const file = std.open(LOG_FILE, mode);
  if (!file) {
    writable = false;
    return;
  }
  file.puts(`${frame} ${Date.now() - startTime}ms ${message}\n`);
  file.close();
}

/**
 * The runtime on the console may be older than the docs, so a missing stats
 * function must not take the game down with it.
 * @param {() => unknown} read
 */
function safe(read) {
  try {
    return JSON.stringify(read());
  } catch (e) {
    return `unavailable (${e})`;
  }
}

export function logMemory() {
  log(`RAM ${safe(() => System.getMemoryStats())}`);
  log(`VRAM used ${safe(() => Screen.getMemoryStats())} of ${safe(() => Screen.getMemoryStats(Screen.VRAM_SIZE))}`);
}

/** Starts a fresh debug.log and traces the first frames. */
export function startLog() {
  if (!LOG_ENABLED) return;
  write("log started", "w");
  log(`screen ${safe(() => Screen.getMode())}`);
  logMemory();
  traceLeft = TRACE_FRAMES;
  heartbeatLeft = HEARTBEAT_FRAMES;
}

/** Always written. @param {string} message */
export function log(message) {
  if (LOG_ENABLED) write(message);
}

/** Written only in the frames right after a screen change. @param {string} message */
export function trace(message) {
  if (LOG_ENABLED && traceLeft > 0) write(message);
}

/** Logs a change, with memory use, and traces the frames that follow it. @param {string} message */
export function logChange(message) {
  if (!LOG_ENABLED) return;
  traceLeft = TRACE_FRAMES + 1;
  heartbeatLeft = HEARTBEAT_FRAMES;
  log(message);
  logMemory();
}

/** @param {number} from @param {number} to */
export function logScreenChange(from, to) {
  logChange(`screen ${from} -> ${to}`);
}

/** Call once at the start of every frame. */
export function nextFrame() {
  if (!LOG_ENABLED) return;
  frame++;
  if (traceLeft > 0) {
    traceLeft--;
  } else if (heartbeatLeft > 0) {
    heartbeatLeft--;
    write("frame");
  }
}

/** @param {unknown} error */
export function logError(error) {
  if (!LOG_ENABLED) return;
  const stack = error instanceof Error && error.stack ? `\n${error.stack}` : "";
  write(`ERROR ${error}${stack}`);
}
