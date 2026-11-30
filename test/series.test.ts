// Food over time: src/series.ts, cli/series.ts, web/chart.ts and the batch kind 'series' agree with each other and with a plain game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYMMETRIC_WORLD, generateFairWorld, generateWorld } from '../src/core/gen.ts';
import { formatMap } from '../src/core/map.ts';
import { playColonies } from '../src/core/match.ts';
import { RULESETS } from '../src/core/rules.ts';
import { loadAnyBrain } from '../src/lang/index.ts';
import { averageSeries, playSeries, seriesCommand, seriesGame } from '../src/series.ts';
import type { Series } from '../src/series.ts';
import { tCritical95 } from '../src/stats.ts';
import { createBatchEngine } from '../web/batch-engine.ts';
import type { BatchReply, SeriesOut } from '../web/batch-protocol.ts';
import { chartModel, niceScale } from '../web/chart.ts';
import { chartWorld } from '../web/matchchart.ts';
import { runBatch } from '../web/pool.ts';
import type { WorkerLike } from '../web/pool.ts';

const read = (f: string): string => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
const TRAIL = read('ants/trail.rules'), FORAGER = read('ants/forager.rules');

test('seriesGame: samples at round 0, every k rounds and the last round; the last sample is the game', () => {
  const job = { rules: 'classic' as const, rounds: 1100, every: 500 };
  const s = playSeries([TRAIL, FORAGER], job, 3);
  assert.deepEqual(s.at, [0, 500, 1000, 1100]);
  assert.equal(s.food.length, 4); assert.deepEqual(s.food[0], [0, 0]);
  assert.deepEqual(s.alive[0], s.alive[0].map(() => s.alive[0][0]), 'the colonies start alike');
  const programs = [TRAIL, FORAGER].map((t) => loadAnyBrain(t, RULESETS.classic).program);
  assert.deepEqual(s.food[3], playColonies(generateWorld(3), programs, 3, 1100, RULESETS.classic), 'the last sample is what a plain game gives');
  // nest food never falls without a thief in this pair? not promised: only check the shape and that sampling does not change the game
  const coarse = playSeries([TRAIL, FORAGER], { ...job, every: 1100 }, 3);
  assert.deepEqual(coarse.food[1], s.food[3], 'sampling does not disturb the game');
  assert.deepEqual(playSeries([TRAIL, FORAGER], { ...job, rounds: 0 }, 3).at, [0]);
  assert.throws(() => playSeries([TRAIL, FORAGER], { ...job, every: 0 }, 3), RangeError);
  assert.throws(() => playSeries([TRAIL, FORAGER], { ...job, rounds: -1 }, 3), RangeError);
  assert.throws(() => playSeries([TRAIL, FORAGER, TRAIL], job, 3), /hills|colonies/, 'the contest world has two hills');
});

test('seriesGame: a given map, three colonies', () => {
  const map = generateFairWorld(3, 2), mapText = formatMap(map);
  const s = playSeries([TRAIL, FORAGER, TRAIL], { rules: 'altorder', rounds: 600, every: 300, mapText }, 9);
  assert.deepEqual(s.at, [0, 300, 600]); assert.ok(s.food.every((r) => r.length === 3));
  const programs = [TRAIL, FORAGER, TRAIL].map((t) => loadAnyBrain(t, RULESETS.altorder).program);
  assert.deepEqual(s.food[2], playColonies(map, programs, 9, 600, RULESETS.altorder));
});

test('chart: nice scales and the model', () => {
  assert.deepEqual(niceScale(42), { step: 20, top: 60 });
  assert.deepEqual(niceScale(7), { step: 2, top: 8 });
  assert.deepEqual(niceScale(100), { step: 50, top: 100 });
  assert.deepEqual(niceScale(0), { step: 1, top: 4 });
  const m = chartModel({ x: [0, 500, 1000], lines: [{ label: 'A', color: '#f00', y: [0, 10, 20] }, { label: 'B', color: '#00f', y: [0, 0, 0] }] }, 320, 170);
  assert.equal(m.paths.length, 2);
  const { x0, y0, x1, y1 } = m.plot;
  assert.ok(m.paths[0].startsWith(`M${x0.toFixed(1)} ${y1.toFixed(1)} L`), 'a line starts at the origin');
  assert.ok(m.paths[0].endsWith(`${x1.toFixed(1)} ${(y1 - (20 / 20) * (y1 - y0)).toFixed(1)}`), 'and the highest value of a 0..20 axis reaches the top');
  assert.deepEqual(m.yTicks.map((t) => t.label), ['0', '5', '10', '15', '20']);
  assert.deepEqual(m.xTicks.map((t) => t.label), ['0', '500', '1k']);
  assert.ok(chartModel({ x: [0], lines: [{ label: 'A', color: '#000', y: [0] }] }).paths[0].startsWith('M'), 'one point, all zeros: no division by zero');
});

function fakeWorker(): WorkerLike {
  const engine = createBatchEngine();
  let dead = false;
  const w: WorkerLike = {
    onmessage: null, onerror: null,
    postMessage(m) { const r = engine.handle(m); setTimeout(() => { if (!dead) w.onmessage?.({ data: r }); }, 0); },
    terminate() { dead = true; },
  };
  return w;
}

test('the batch kind series: the pool returns the series of seriesGame; errors come back at init', async () => {
  const job = { rules: 'classic' as const, rounds: 800, every: 400 };
  const expect = playSeries([TRAIL, FORAGER], job, 5);
  const outs = await runBatch(fakeWorker, 3, { kind: 'series', texts: [TRAIL, FORAGER], ...job }, [{ seed: 5 }]).done;
  assert.deepEqual(outs[0].series, expect);
  const e = createBatchEngine(), setup = { kind: 'series' as const, texts: [TRAIL, FORAGER], ...job };
  assert.equal(e.handle({ type: 'init', setup }).type, 'ready');
  const bad = e.handle({ type: 'init', setup: { ...setup, texts: [TRAIL, 'nope'] } }) as Extract<BatchReply, { type: 'error' }>;
  assert.equal(bad.type, 'error'); assert.equal(bad.brain, 1);
  assert.equal(e.handle({ type: 'init', setup: { ...setup, every: 0 } }).type, 'error');
  assert.equal(e.handle({ type: 'init', setup: { ...setup, mapText: 'not a map' } }).type, 'error');
  assert.equal(e.handle({ type: 'init', setup: { ...setup, texts: [TRAIL, FORAGER, TRAIL] } }).type, 'error', 'three brains on the contest world');
});

test('the panel and cli/series.ts: the same numbers (the contest world of the seed; a given map with three colonies), and the command runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'series-'));
  try {
    for (const [name, text] of [['A', TRAIL], ['B', FORAGER], ['C', TRAIL]] as const) writeFileSync(join(dir, `${name}.brain`), text);
    const mapText = formatMap(generateFairWorld(3, 2));
    writeFileSync(join(dir, 'W.world'), mapText);
    const cases = [
      { names: ['A', 'B'], job: { rules: 'classic' as const, rounds: 900, every: 300 }, seed: 4 },
      { names: ['A', 'B', 'C'], job: { rules: 'altorder' as const, rounds: 700, every: 350, mapText }, seed: 6 },
    ];
    for (const { names, job, seed } of cases) {
      const files = names.map((x) => join(dir, `${x}.brain`));
      const argv = seriesCommand({ files, seed, job, worldFile: join(dir, 'W.world') }).split(' ').slice(2);
      const run = (...extra: string[]) => spawnSync(process.execPath, [root('cli/series.ts'), ...argv, ...extra], { encoding: 'utf8' });
      const j = run('--json'), table = run(), alive = run('--what', 'alive');
      assert.equal(j.status, 0, j.stderr); assert.equal(table.status, 0, table.stderr); assert.equal(alive.status, 0, alive.stderr);
      const mine: Series = playSeries(names.map((x) => read(`ants/${x === 'B' ? 'forager' : 'trail'}.rules`)), job, seed);
      assert.deepEqual((JSON.parse(j.stdout) as { series: Series }).series, JSON.parse(JSON.stringify(mine)));
      const rows = table.stdout.trimEnd().split('\n').slice(2).map((l) => l.trim().split(/\s+/).map(Number));
      assert.deepEqual(rows, mine.at.map((r, k) => [r, ...mine.food[k]]), 'the table is the food series');
      const arows = alive.stdout.trimEnd().split('\n').slice(2).map((l) => l.trim().split(/\s+/).map(Number));
      assert.deepEqual(arows, mine.at.map((r, k) => [r, ...mine.alive[k]]), '--what alive');
    }
    const cli = (...a: string[]) => spawnSync(process.execPath, [root('cli/series.ts'), ...a], { encoding: 'utf8' });
    assert.equal(cli(join(dir, 'A.brain'), join(dir, 'B.brain'), join(dir, 'C.brain')).status, 2, 'three brains need --world');
    assert.equal(cli(join(dir, 'A.brain'), join(dir, 'B.brain'), '--every', '0').status, 2);
    assert.equal(cli(join(dir, 'A.brain'), join(dir, 'B.brain'), '--what', 'x').status, 2);
    assert.equal(cli(join(dir, 'A.brain')).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('seriesCommand: with and without a map', () => {
  const c = (mapText?: string) => seriesCommand({ files: ['A.brain', 'B.brain'], seed: 7, job: { rules: 'classic', rounds: 100000, every: 500, mapText }, worldFile: 'W.world' });
  assert.equal(c(), 'node cli/series.ts A.brain B.brain --seed 7 --rounds 100000 --every 500 --rules classic');
  assert.equal(c('MAP'), 'node cli/series.ts A.brain B.brain --world W.world --seed 7 --rounds 100000 --every 500 --rules classic');
});

// ---------- the mean of several games
const mk = (food: number[][], alive: number[][] = food.map((r) => r.map(() => 91))): Series => ({ every: 500, rounds: 1000, at: [0, 500, 1000], food, alive });

test('averageSeries: the mean and the half-width of the 95% interval (Student t) at every sample', () => {
  const games = [mk([[0, 0], [2, 10], [6, 10]]), mk([[0, 0], [4, 10], [8, 30]]), mk([[0, 0], [6, 10], [10, 20]])];
  const a = averageSeries(games);
  assert.deepEqual([a.every, a.rounds, a.at, a.games], [500, 1000, [0, 500, 1000], 3]);
  assert.deepEqual(a.food.map((r) => r.map((v) => Math.round(v * 1e9) / 1e9)), [[0, 0], [4, 10], [8, 20]]);
  const t = tCritical95(2), near = (x: number, y: number): void => assert.ok(Math.abs(x - y) < 1e-9, `${x} is not ${y}`);
  near(a.foodCi[1][0], (t * 2) / Math.sqrt(3)); near(a.foodCi[1][1], 0); near(a.foodCi[2][1], (t * 10) / Math.sqrt(3)); near(a.foodCi[0][0], 0);
  assert.deepEqual(a.alive[2], [91, 91]); assert.deepEqual(a.aliveCi[2], [0, 0]);
  // one game: its own numbers, no interval
  const one = averageSeries([games[1]]); assert.deepEqual(one.food, games[1].food); assert.deepEqual(one.foodCi.flat(), [0, 0, 0, 0, 0, 0]); assert.equal(one.games, 1);
  assert.throws(() => averageSeries([]), /no games/);
  assert.throws(() => averageSeries([games[0], { ...games[1], at: [0, 500, 999] }]), /sampled the same way/);
  assert.throws(() => averageSeries([games[0], { ...games[1], every: 250 }]), /sampled the same way/);
  assert.throws(() => averageSeries([games[0], mk([[0], [1], [2]])]), /sampled the same way/);
});

test('seriesGame with a world spec: a given map, a new mirrored or fair world from each seed', () => {
  const programs = [TRAIL, FORAGER].map((t) => loadAnyBrain(t).program), job = { rules: 'classic' as const, rounds: 600, every: 300 };
  const mapText = formatMap(generateWorld(3, SYMMETRIC_WORLD));
  assert.deepEqual(seriesGame(programs, { ...job, world: { kind: 'map', mapText } }, 5), seriesGame(programs, { ...job, mapText }, 5), 'a given map, both ways');
  for (const seed of [2, 7]) {
    assert.deepEqual(seriesGame(programs, { ...job, world: { kind: 'mirror' } }, seed), seriesGame(programs, { ...job, mapText: formatMap(generateWorld(seed, SYMMETRIC_WORLD)) }, seed), `mirrored world of seed ${seed}`);
    assert.deepEqual(seriesGame(programs, { ...job, world: { kind: 'contest' } }, seed), seriesGame(programs, job, seed), `the contest world of seed ${seed}`);
  }
  assert.notDeepEqual(seriesGame(programs, { ...job, world: { kind: 'mirror' } }, 2), seriesGame(programs, { ...job, world: { kind: 'mirror' } }, 7), 'another seed, another world');
  const three = [TRAIL, FORAGER, TRAIL].map((t) => loadAnyBrain(t).program);
  assert.deepEqual(seriesGame(three, { ...job, world: { kind: 'fair', colonies: 3 } }, 4), seriesGame(three, { ...job, mapText: formatMap(generateFairWorld(3, 4)) }, 4), 'fair world for 3 colonies');
  assert.throws(() => seriesGame(programs, { ...job, world: { kind: 'fair', colonies: 3 } }, 4), /3 colonies but 2 brains/);
});

test('seriesCommand with several games: the seeds go on from --seed, and the world flag says where the worlds come from', () => {
  const c = (world?: Parameters<typeof seriesCommand>[0]['job']['world'], games?: number, mapText?: string) =>
    seriesCommand({ files: ['A.brain', 'B.brain'], seed: 7, job: { rules: 'altorder', rounds: 50000, every: 250, world, mapText }, worldFile: 'W.world', games });
  assert.equal(c({ kind: 'contest' }, 5), 'node cli/series.ts A.brain B.brain --seed 7 --games 5 --rounds 50000 --every 250 --rules altorder');
  assert.equal(c({ kind: 'mirror' }, 5), 'node cli/series.ts A.brain B.brain --symmetric --seed 7 --games 5 --rounds 50000 --every 250 --rules altorder');
  assert.equal(c({ kind: 'fair', colonies: 3 }, 5), 'node cli/series.ts A.brain B.brain --fair 3 --seed 7 --games 5 --rounds 50000 --every 250 --rules altorder');
  assert.equal(c({ kind: 'map', mapText: 'M' }, 5), 'node cli/series.ts A.brain B.brain --world W.world --seed 7 --games 5 --rounds 50000 --every 250 --rules altorder');
  assert.equal(c({ kind: 'mirror' }, 1), 'node cli/series.ts A.brain B.brain --symmetric --seed 7 --rounds 50000 --every 250 --rules altorder', 'one game: no --games');
  assert.equal(c(undefined, undefined, 'M'), 'node cli/series.ts A.brain B.brain --world W.world --seed 7 --rounds 50000 --every 250 --rules altorder', 'as before');
});

test('cli/series.ts --games: the table is the mean of the games, the same numbers as the library; the worlds follow the flags', () => {
  const dir = mkdtempSync(join(tmpdir(), 'series-'));
  try {
    for (const [name, text] of [['A', TRAIL], ['B', FORAGER], ['C', TRAIL]] as const) writeFileSync(join(dir, `${name}.brain`), text);
    const f = (x: string): string => join(dir, `${x}.brain`), cli = (...a: string[]) => spawnSync(process.execPath, [root('cli/series.ts'), ...a], { encoding: 'utf8' });
    const job = { rules: 'classic' as const, rounds: 800, every: 400 };
    for (const [flags, world, brains] of [[['--symmetric'], { kind: 'mirror' as const }, ['A', 'B']], [['--fair', '3'], { kind: 'fair' as const, colonies: 3 }, ['A', 'B', 'C']], [[], { kind: 'contest' as const }, ['A', 'B']]] as const) {
      const args = [...brains.map(f), ...flags, '--seed', '3', '--games', '3', '--rounds', '800', '--every', '400'];
      const j = cli(...args, '--json'), table = cli(...args);
      assert.equal(j.status, 0, j.stderr); assert.equal(table.status, 0, table.stderr);
      const texts = brains.map((x) => (x === 'B' ? FORAGER : TRAIL)), mine = averageSeries([3, 4, 5].map((s) => playSeries(texts, { ...job, world }, s)));
      const got = JSON.parse(j.stdout) as { config: { games: number; world: string }; series: typeof mine };
      assert.deepEqual(got.series, JSON.parse(JSON.stringify(mine)), flags.join(' ') || 'contest'); assert.equal(got.config.games, 3);
      const rows = table.stdout.trimEnd().split('\n').slice(2).map((l) => l.trim().split(/\s+/).map(Number));
      assert.deepEqual(rows, mine.at.map((r, k) => [r, ...mine.food[k].flatMap((v, c) => [Math.round(v * 10) / 10, Math.round(mine.foodCi[k][c] * 10) / 10])]), 'mean and half-width, one decimal');
      assert.match(table.stdout, /^\d brains, 3 games \(seeds 3\.\.5\)/);
    }
    assert.equal(cli(f('A'), f('B'), '--games', '1', '--seed', '3', '--rounds', '800', '--every', '400').stdout, cli(f('A'), f('B'), '--seed', '3', '--rounds', '800', '--every', '400').stdout, '--games 1 is the one game');
    const a = f('A'), b = f('B'), c = f('C');
    for (const [args, re] of [
      [[a, b, '--symmetric', '--fair', '2'], /alternatives/], [[a, b, '--world', join(dir, 'x'), '--symmetric'], /alternatives/], [[a, b, '--fair', '3'], /needs 3 brains/], [[a, b, c, '--symmetric'], /use two brains/],
      [[a, b, '--games', '0'], /--games must be an integer >= 1/], [[a, b, '--games', '1001'], /at most 1000/], [[a, b, c, '--fair', '1'], /--fair must be an integer >= 2/],
    ] as [string[], RegExp][]) { const r = cli(...args); assert.equal(r.status, 2, args.join(' ')); assert.match(r.stderr, re, args.join(' ')); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the batch kind series with a world spec: a new world from each seed, the pool gives the same series as the library', async () => {
  const world = { kind: 'mirror' as const }, setup = { kind: 'series' as const, texts: [TRAIL, FORAGER], rules: 'classic' as const, rounds: 600, every: 300, world };
  const batch = runBatch(fakeWorker, 2, setup, [{ seed: 2 }, { seed: 3 }, { seed: 4 }]), outs = await batch.done;
  const programs = [TRAIL, FORAGER].map((t) => loadAnyBrain(t).program);
  assert.deepEqual(outs.map((o) => o.series), [2, 3, 4].map((seed) => JSON.parse(JSON.stringify(seriesGame(programs, setup, seed)))));
  assert.notDeepEqual(outs[0].series, outs[1].series);
});

test('chartModel with a band: a closed area behind the line, the axis reaches the top of the band, the other lines have none', () => {
  const m = chartModel({ x: [0, 500, 1000], lines: [{ label: 'A', color: '#f00', y: [0, 10, 20], band: { lo: [0, 6, 15], hi: [0, 14, 30] } }, { label: 'B', color: '#00f', y: [0, 1, 2] }] }, 320, 170);
  assert.equal(m.bands[1], null); assert.equal(m.paths.length, 2);
  const band = m.bands[0] as string;
  assert.ok(band.startsWith('M') && band.endsWith(' Z') && (band.match(/L/g) ?? []).length === 5, 'three points up, three down, closed');
  assert.deepEqual(m.yTicks.map((t) => t.label), ['0', '10', '20', '30'], 'the axis is made for the top of the band, 30, not the line, 20');
  const { x0, y1 } = m.plot; assert.ok(band.startsWith(`M${x0.toFixed(1)} ${y1.toFixed(1)}`), 'it starts at the origin, where the upper edge is 0');
  const c = chartModel({ x: [0, 1], lines: [{ label: 'A', color: '#000', y: [5, 5], band: { lo: [-3, -3], hi: [50, 50] } }] }), ys = [...(c.bands[0] as string).matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => Number(m[2]));
  assert.ok(ys.every((y) => y >= c.plot.y0 - 1e-9 && y <= c.plot.y1 + 1e-9), `a lower edge below 0 stays inside the plot, and the axis reaches the upper edge: ${ys.join(' ')}`);
});

test('chartWorld: a generated world is new from every seed, a map stays', () => {
  assert.deepEqual(chartWorld({ kind: '', mapText: '' }), { kind: 'contest' });
  assert.deepEqual(chartWorld({ kind: 'mirror', mapText: 'M' }), { kind: 'mirror' });
  assert.deepEqual(chartWorld({ kind: 'fair4', mapText: 'M' }), { kind: 'fair', colonies: 4 });
  assert.deepEqual(chartWorld({ kind: 'custom', mapText: 'M' }), { kind: 'map', mapText: 'M' });
  assert.deepEqual(chartWorld({ kind: '6', mapText: 'RING' }), { kind: 'map', mapText: 'RING' }, 'a ring example is one fixed map');
});
