// The library's thumbnails (web/mapthumb.ts): a map as a few pixels, and what the pixels keep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SYMMETRIC_WORLD, generateFairWorld, generateWorld } from '../src/core/gen.ts';
import { EMPTY, FOOD, HILL, ROCK, describeMap, displaySize, thumbnail } from '../web/mapthumb.ts';
import { mapOf, newDoc } from '../web/mapedit.ts';
import type { Doc } from '../web/mapedit.ts';

const at = (d: Doc, x: number, y: number): number => y * d.W + x;
const rows = (t: ReturnType<typeof thumbnail>): number[][] => Array.from({ length: t.h }, (_, y) => [...t.px.slice(y * t.w, (y + 1) * t.w)]);

test('thumbnail: a small map is one pixel a cell, never enlarged; hills, food and rock have their codes', () => {
  const d = newDoc(6, 4);
  d.hill[at(d, 0, 0)] = 0; d.hill[at(d, 5, 3)] = 1; d.food[at(d, 2, 1)] = 4; d.rock[at(d, 3, 2)] = 1; d.hill[at(d, 4, 0)] = 2;
  const t = thumbnail(mapOf(d), 48);
  assert.deepEqual([t.w, t.h], [6, 4]);
  assert.deepEqual(rows(t), [[HILL, 0, 0, 0, HILL + 2, 0], [0, 0, FOOD, 0, 0, 0], [0, 0, 0, ROCK, 0, 0], [0, 0, 0, 0, 0, HILL + 1]]);
  assert.deepEqual([EMPTY, ROCK, FOOD, HILL], [0, 1, 2, 3]);
});

test('thumbnail: a big map is scaled down to the side, keeping the proportions; every pixel is a block of cells', () => {
  const a = thumbnail(mapOf(newDoc(100, 100)), 48), b = thumbnail(mapOf(newDoc(200, 50)), 48), c = thumbnail(mapOf(newDoc(4, 200)), 48);
  assert.deepEqual([a.w, a.h, a.px.length], [48, 48, 2304]); assert.deepEqual([b.w, b.h], [48, 12]); assert.deepEqual([c.w, c.h], [1, 48]);
  assert.deepEqual([...thumbnail(mapOf(newDoc(30, 30)), 8).px.slice(0, 3)], [0, 0, 0]);
  assert.deepEqual([thumbnail(mapOf(newDoc(30, 30)), 8).w, thumbnail(mapOf(newDoc(3, 4)), 1).w], [8, 1], 'at least one pixel, whatever the side');
});

test('thumbnail: a hill beats food beats rock beats nothing in a block, and the most frequent hill wins its block', () => {
  const d = newDoc(8, 4);   // 4 x 2 pixels at side 4: every pixel is 2 x 2 cells
  const cell = (x: number, y: number, set: (p: number) => void): void => set(at(d, x, y));
  cell(0, 0, (p) => { d.rock[p] = 1; }); cell(1, 1, (p) => { d.food[p] = 1; });                       // block 0: rock and food -> food
  cell(2, 0, (p) => { d.rock[p] = 1; });                                                              // block 1: rock only -> rock
  cell(4, 0, (p) => { d.rock[p] = 1; }); cell(5, 0, (p) => { d.food[p] = 9; }); cell(4, 1, (p) => { d.hill[p] = 1; }); // block 2: rock, food, hill -> hill B
  cell(6, 0, (p) => { d.hill[p] = 0; }); cell(7, 0, (p) => { d.hill[p] = 1; }); cell(6, 1, (p) => { d.hill[p] = 1; }); // block 3: A once, B twice -> B
  cell(0, 2, (p) => { d.hill[p] = 2; }); cell(1, 2, (p) => { d.hill[p] = 0; });                      // block 4: a tie -> the lower label, A
  const t = thumbnail(mapOf(d), 4);
  assert.deepEqual([t.w, t.h], [4, 2]);
  assert.deepEqual(rows(t), [[FOOD, ROCK, HILL + 1, HILL + 1], [HILL, 0, 0, 0]]);
});

test('thumbnail: nothing is lost that matters: every hill label, and food and rock, of a generated world show', () => {
  for (const [name, m] of [['contest', generateWorld(3)], ['mirror', generateWorld(3, SYMMETRIC_WORLD)], ['fair 4', generateFairWorld(4, 2)]] as const) {
    const t = thumbnail(m, 48), codes = new Set(t.px);
    const labels = new Set(Array.from(m.hill).filter((h) => h >= 0));
    for (const l of labels) assert.ok(codes.has(HILL + l), `${name}: hill ${l} shows`);
    assert.ok(codes.has(FOOD), `${name}: food shows`); assert.ok(codes.has(ROCK), `${name}: rock shows`);
    // no pixel invents a hill: a hill pixel has a hill cell in its block (counted: the hill pixels are no more than the hill cells)
    assert.ok([...t.px].filter((c) => c >= HILL).length <= Array.from(m.hill).filter((h) => h >= 0).length, `${name}: not more hill pixels than hill cells`);
  }
});

test('describeMap and displaySize', () => {
  const d = newDoc(10, 6); d.hill[0] = 0; d.hill[1] = 0; d.hill[7] = 1; d.food[3] = 4; d.food[5] = 9;
  assert.equal(describeMap(mapOf(d)), '10 x 6, 2 hills, food 13'); assert.equal(describeMap(mapOf(newDoc(4, 4))), '4 x 4, 0 hills, food 0');
  const one = newDoc(4, 4); one.hill[0] = 0; assert.equal(describeMap(mapOf(one)), '4 x 4, 1 hill, food 0');
  assert.deepEqual(displaySize(thumbnail(mapOf(newDoc(24, 20)))), { width: 48, height: 40 }, 'a small map is enlarged by whole pixels');
  assert.deepEqual(displaySize(thumbnail(mapOf(newDoc(100, 100)))), { width: 48, height: 48 });
  assert.deepEqual(displaySize(thumbnail(mapOf(newDoc(40, 30)))), { width: 40, height: 30 }, '40 does not go into 48 twice');
});
