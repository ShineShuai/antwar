#!/usr/bin/env node
// Nest food (or ants alive) over time in one game, or the mean over several: the numbers behind the workshop's chart.
//   node cli/series.ts A.rules B.ant [C ...] [--world FILE | --symmetric | --fair N] [--seed 1] [--games 1] [--rounds 100000] [--every 500]
//                      [--rules R] [--what food|alive] [--json]
// One brain per hill, in hill order. Worlds: without options the contest generator's world of the seed (two brains); --symmetric the point-mirror
// world of the seed (two brains); --fair N the fair world of N colonies of the seed (N brains); --world FILE one given map. The simulator seed is
// --seed either way. The first row is round 0, the last row the last round. With --games G > 1 the games are the seeds --seed .. --seed + G - 1
// (a new world from each seed for a generator, the same map with another simulator seed for --world) and the table is the mean of the games with
// the half-width of the 95% interval of the mean (Student's t over the games: it says how well the mean is known, not how much games differ).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { MATCH_ROUNDS } from '../src/core/match.ts';
import { RULESETS } from '../src/core/rules.ts';
import type { RulesId } from '../src/core/rules.ts';
import type { WorldSpec } from '../src/fairness.ts';
import { averageSeries, playSeries } from '../src/series.ts';
import type { AveragedSeries, Series } from '../src/series.ts';

const { values: o, positionals: files } = parseArgs({ allowPositionals: true, options: {
  world: { type: 'string' }, symmetric: { type: 'boolean', default: false }, fair: { type: 'string' }, seed: { type: 'string', default: '1' }, games: { type: 'string', default: '1' },
  rounds: { type: 'string', default: String(MATCH_ROUNDS) }, every: { type: 'string', default: '500' },
  rules: { type: 'string' }, what: { type: 'string', default: 'food' }, json: { type: 'boolean', default: false },
} });
const die = (m: string): never => { console.error(m); process.exit(2); };
const int = (v: string, lo: number, what: string): number => (/^\d+$/.test(v) && Number(v) >= lo ? Number(v) : die(`${what} must be an integer >= ${lo}`));
const n = files.length;
if (n < 2 || n > 26) die('usage: series.ts A B [C ...] (2 to 26 brains, one per hill) [--world FILE | --symmetric | --fair N] [--seed N] [--games N] [--rounds N] [--every N] [--rules R] [--what food|alive] [--json]');
if ([o.world !== undefined, o.symmetric, o.fair !== undefined].filter(Boolean).length > 1) die('--world, --symmetric and --fair are alternatives: one kind of world');
const fair = o.fair === undefined ? undefined : int(o.fair, 2, '--fair');
if (fair !== undefined && fair !== n) die(`--fair ${fair} needs ${fair} brains, one per colony`);
if (o.world === undefined && fair === undefined && n !== 2) die('without --world or --fair the world is a generator\'s for two colonies: use two brains');
const rulesId = (o.rules ?? 'classic') as RulesId;
if (!Object.hasOwn(RULESETS, rulesId)) die(`unknown ruleset "${rulesId}"; try ${Object.keys(RULESETS).join(', ')}`);
if (o.what !== 'food' && o.what !== 'alive') die('--what is food or alive');
const seed = int(o.seed, 0, '--seed'), rounds = int(o.rounds, 0, '--rounds'), every = int(o.every, 1, '--every'), games = int(o.games, 1, '--games');
if (games > 1000) die('--games is at most 1000');
const names = files.map((f, i) => (files.some((g, j) => j !== i && basename(g) === basename(f)) ? f : basename(f)));
const mapText = o.world === undefined ? undefined : readFileSync(o.world, 'utf8');
const world: WorldSpec | undefined = o.symmetric ? { kind: 'mirror' } : fair !== undefined ? { kind: 'fair', colonies: fair } : undefined;
const texts = files.map((f) => readFileSync(f, 'utf8')), job = { rules: rulesId, rounds, every, ...(mapText !== undefined ? { mapText } : {}), ...(world ? { world } : {}) };
const play = (s: number): Series => {
  try { return playSeries(texts, job, s); } catch (e) { return die(`${e instanceof Error ? e.message : String(e)}`); }
};
const label = o.world ?? (o.symmetric ? 'point-mirror worlds of the seeds' : fair !== undefined ? `fair worlds for ${fair} colonies of the seeds` : 'the contest world of the seed' + (games > 1 ? 's' : ''));
const what = o.what === 'food' ? 'nest food' : 'ants alive';
if (games === 1) {
  const series = play(seed), data = o.what === 'food' ? series.food : series.alive;
  if (o.json) {
    console.log(JSON.stringify({ config: { rules: rulesId, seed, rounds, every, world: o.world ?? (o.symmetric ? 'symmetric' : fair !== undefined ? `fair${fair}` : 'contest') }, entries: names, series }));
  } else {
    console.log(`${n} brains, seed ${seed}, ${label}, ${rounds} rounds sampled every ${every}, rules ${rulesId}; ${what}`);
    console.log(`${'round'.padStart(7)}${names.map((x) => x.slice(0, 12).padStart(13)).join('')}`);
    series.at.forEach((r, k) => console.log(`${String(r).padStart(7)}${data[k].map((v) => String(v).padStart(13)).join('')}`));
  }
} else {
  const avg: AveragedSeries = averageSeries(Array.from({ length: games }, (_, k) => play(seed + k)));
  const data = o.what === 'food' ? avg.food : avg.alive, ci = o.what === 'food' ? avg.foodCi : avg.aliveCi;
  if (o.json) {
    console.log(JSON.stringify({ config: { rules: rulesId, seed, games, rounds, every, world: o.world ?? (o.symmetric ? 'symmetric' : fair !== undefined ? `fair${fair}` : 'contest') }, entries: names, series: avg }));
  } else {
    console.log(`${n} brains, ${games} games (seeds ${seed}..${seed + games - 1}), ${label}, ${rounds} rounds sampled every ${every}, rules ${rulesId}; mean ${what} and the half-width of its 95% interval`);
    console.log(`${'round'.padStart(7)}${names.map((x) => x.slice(0, 12).padStart(13) + '      +-').join('')}`);
    const f1 = (v: number): string => v.toFixed(1);
    avg.at.forEach((r, k) => console.log(`${String(r).padStart(7)}${data[k].map((v, c) => f1(v).padStart(13) + f1(ci[k][c]).padStart(8)).join('')}`));
  }
}
