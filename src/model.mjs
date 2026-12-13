export const months = Object.freeze([
  'お正月', '節分', '卒業式', '桜', 'こどもの日', '梅雨', '海', '夏休み', 'お月見', 'ハロウィン', '紅葉', 'クリスマス'
]);
export const stageSize = { width: 1920, height: 1080 };
export const dotScales = 21;
export const timeColors = [0x67E8BE, 0x72AAFF, 0xBF9BFF, 0xF28BC2, 0xFF6D6E, 0xFFBD61, 0xF9E67C, 0xF5FAFF];
export const dateDefault = { x: -0.686, y: -0.784 };

export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function gifGrid(scale) {
  const multiplier = clamp(Math.round(scale) || 1, 1, dotScales);
  return { width: multiplier * 16, height: multiplier * 9 };
}

export function validSize(width, height) {
  return Number.isInteger(width) && width >= 1 && width <= 256
    && Number.isInteger(height) && height >= 1 && height <= 144;
}

export function emptyBoard(width = 64, height = 36) {
  if (!validSize(width, height)) throw new Error('列は1〜256、行は1〜144で指定してください。');
  return { width, height, pixels: Array(width * height).fill(null) };
}

export function parseBoard(source) {
  const drawing = typeof source === 'string' ? JSON.parse(source) : source;
  const board = drawing?.board;
  if (drawing?.version !== 1 || !board || !validSize(board.width, board.height)
    || !Array.isArray(board.pixels) || board.pixels.length !== board.width * board.height
    || !board.pixels.every(p => p === null || (Number.isInteger(p) && p >= 0 && p <= 0xFFFFFF))) {
    throw new Error('作品データの形式が正しくありません。');
  }
  return { width: board.width, height: board.height, pixels: [...board.pixels] };
}

export function resized(board, width, height) {
  const result = emptyBoard(width, height);
  for (let y = 0; y < Math.min(height, board.height); y++) {
    for (let x = 0; x < Math.min(width, board.width); x++) result.pixels[y * width + x] = board.pixels[y * board.width + x];
  }
  return result;
}

export function stroke(board, from, to, color) {
  let { x, y } = from;
  const dx = Math.abs(to.x - x), dy = -Math.abs(to.y - y);
  const sx = x < to.x ? 1 : -1, sy = y < to.y ? 1 : -1;
  let error = dx + dy, changed = false;
  while (true) {
    const i = y * board.width + x;
    if (board.pixels[i] !== color) {
      board.pixels[i] = color;
      changed = true;
    }
    if (x === to.x && y === to.y) return changed;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}

export function fit(width, height, into) {
  const scale = Math.min(into.width / width, into.height / height);
  const fittedWidth = width * scale, fittedHeight = height * scale;
  return { x: into.x + (into.width - fittedWidth) / 2, y: into.y + (into.height - fittedHeight) / 2,
    width: fittedWidth, height: fittedHeight };
}

export function placedLayer(stage, placement, aspectWidth = 16, aspectHeight = 9) {
  const size = fit(aspectWidth, aspectHeight, stage);
  const width = size.width * placement.scale / 100, height = size.height * placement.scale / 100;
  return { width, height, x: stage.x + stage.width * (1 + placement.x) / 2 - width / 2,
    y: stage.y + stage.height * (1 + placement.y) / 2 - height / 2 };
}

export function dateRect(stage, { x, y, scale = 100 }) {
  const width = stage.width * 0.26 * scale / 100, height = width * 28 / 104;
  const margin = stage.width * 0.018;
  return { width, height,
    x: clamp(stage.x + stage.width * (1 + x) / 2 - width / 2, stage.x + margin, stage.x + stage.width - margin - width),
    y: clamp(stage.y + stage.height * (1 + y) / 2 - height / 2, stage.y + margin, stage.y + stage.height - margin - height) };
}

export function contains(rect, point) {
  return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
}

export function formatTime(date, seconds = false) {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true,
    ...(seconds ? { second: '2-digit' } : {}) }).format(date);
}

export function formatDate(date) {
  return `${date.getMonth() + 1}/${date.getDate()} (${'日月火水木金土'[date.getDay()]})`;
}

export function countdownLabel(seconds) {
  const left = Math.max(0, Math.ceil(seconds));
  return [Math.floor(left / 60), left % 60].map(n => String(n).padStart(2, '0')).join(':');
}

export class Countdown {
  constructor(seconds = 60) { this.reset(seconds); }
  reset(seconds = this.duration) {
    this.duration = seconds;
    this.held = seconds * 1000;
    this.deadline = null;
  }
  get running() { return this.deadline !== null; }
  remaining(now) { return this.running ? Math.max(0, this.deadline - now) : this.held; }
  start(now) {
    if (this.running) return;
    this.held ||= this.duration * 1000;
    this.deadline = now + this.held;
  }
  pause(now) {
    this.held = this.remaining(now);
    this.deadline = null;
  }
  finish(now) {
    if (!this.running || this.remaining(now) > 0) return false;
    this.pause(now);
    return true;
  }
}
