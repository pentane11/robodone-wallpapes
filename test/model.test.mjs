import test from 'node:test';
import assert from 'node:assert/strict';
import { Countdown, dateDefault, dateRect, emptyBoard, gifGrid, parseBoard, resized, stroke, formatDate, formatTime } from '../src/model.mjs';

test('Mac-compatible project files round-trip without losing off dots or black ink', () => {
  const board = emptyBoard();
  stroke(board, { x: 0, y: 0 }, { x: 5, y: 3 }, 0);
  assert.equal(board.pixels[0], 0);
  assert.equal(board.pixels[1], null);
  assert.deepEqual(parseBoard(JSON.stringify({ version: 1, board })), board);
  assert.equal(resized(board, 1, 1).pixels[0], 0);
  assert.throws(() => parseBoard({ version: 1, board: { width: 64, height: 36, pixels: [] } }));
});

test('all GIF grid choices maintain an exact 16:9 ratio', () => {
  for (let step = 1; step <= 21; step++) {
    const { width, height } = gifGrid(step);
    assert.equal(width * 9, height * 16);
  }
  assert.deepEqual(gifGrid(21), { width: 336, height: 189 });
});

test('the clock uses local 12-hour time, and the date can move independently', () => {
  const time = new Date(2026, 11, 13, 15, 2, 30);
  assert.match(formatTime(time, true), /^3:02:30\sPM$/);
  assert.equal(formatDate(time), '12/13 (日)');
  const stage = { x: 0, y: 0, width: 192, height: 108 };
  const original = dateRect(stage, dateDefault);
  const moved = dateRect(stage, { x: 0.85, y: 0.85 });
  assert.ok(original.x < 8 && original.y < 10);
  assert.ok(moved.x > 100 && moved.y > 60 && moved.x + moved.width <= 192);
  const large = dateRect(stage, { x: 0.95, y: 0.95, scale: 150 });
  assert.equal(large.width, original.width * 1.5);
  assert.ok(large.x + large.width <= stage.width && large.y + large.height <= stage.height);
});

test('starting, pausing and resuming only emits one completion per countdown', () => {
  const timer = new Countdown(5);
  assert.equal(timer.finish(999_000), false);
  timer.start(1000);
  timer.pause(2500);
  assert.equal(timer.remaining(3000), 3500);
  timer.start(3300);
  assert.equal(timer.finish(6799), false);
  assert.equal(timer.finish(6800), true);
  assert.equal(timer.finish(7000), false);
  assert.equal(timer.remaining(7000), 0);
});
