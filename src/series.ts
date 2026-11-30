// Nest food (and ants alive) over time in one game, sampled every `every` rounds: what the workshop's Evaluate panel charts, and what
// `cli/series.ts` prints. Outside core: it takes no part in a game, it only watches one.
import { generateWorld } from './core/gen.ts';
import { worldMaker } from './fairness.ts';
import type { WorldSpec } from './fairness.ts';
import { tCritical95 } from './stats.ts';
import { parseMap } from './core/map.ts';
import { RULESETS } from './core/rules.ts';
import type { RulesId } from './core/rules.ts';
import { createSim } from './core/sim.ts';
import type { Program, WorldMap } from './core/types.ts';
import { loadAnyBrain } from './lang/index.ts';

export interface Series {
  every: number;
  rounds: number;
  /** The rounds sampled: 0, every, 2 * every, ... and the last round. */
  at: number[];
  /** `food[k][c]`: nest food of colony c at round `at[k]`; `alive[k][c]`: its ants still alive. */
  food: number[][];
  alive: number[][];
}

export interface SeriesJob {
  rules: RulesId;
  rounds: number;
  every: number;
  /** The world as map text (hills = colonies); without it the contest generator's world of the seed, for two brains. */
  mapText?: string;
  /** Where the worlds come from (the same as a fairness run's): a generator (a new world from every seed) or a given map. Overrides `mapText`. */
  world?: WorldSpec;
}

/** The world of a series: the given map, or the contest generator's world of the seed (the workshop's default world). */
export const seriesWorld = (job: Pick<SeriesJob, 'mapText' | 'world'>, seed: number): WorldMap => (job.world ? worldMaker(job.world)(seed) : job.mapText ? parseMap(job.mapText) : generateWorld(seed));

/** Plays one game of the given programs, one per hill, and samples it. The simulator seed is `seed` (and the world's, when generated). */
export function seriesGame(programs: readonly Program[], job: SeriesJob, seed: number): Series {
  if (!Number.isInteger(job.every) || job.every < 1) throw new RangeError('every must be a whole number of rounds, at least 1');
  if (!Number.isInteger(job.rounds) || job.rounds < 0) throw new RangeError('rounds must be a whole number, at least 0');
  const map = seriesWorld(job, seed), n = programs.length, hills = Math.max(2, 1 + Math.max(...map.hill));
  if (hills !== n) throw new RangeError(`the world has ${hills} colonies but ${n} brains were given`);
  const sim = createSim({ map, programs: [...programs], seed, rules: RULESETS[job.rules] });
  const out: Series = { every: job.every, rounds: job.rounds, at: [], food: [], alive: [] };
  const sample = (r: number): void => { out.at.push(r); out.food.push(Array.from(sim.score())); out.alive.push(Array.from({ length: n }, (_, c) => sim.alive(c))); };
  sample(0);
  for (let r = 0; r < job.rounds;) { const k = Math.min(job.every, job.rounds - r); sim.run(k); r += k; sample(r); }
  return out;
}

/** Compiles the brains (a bad one throws with its message) and plays the game. */
export const playSeries = (texts: readonly string[], job: SeriesJob, seed: number): Series =>
  seriesGame(texts.map((t) => loadAnyBrain(t, RULESETS[job.rules]).program), job, seed);

/** Several games of the same brains, averaged: the mean at each sampled round and the half-width of the 95% interval of the mean (Student's t over the
 * games; 0 for one game). A game is one sample, so the interval says how well the mean is known, not how much games differ. */
export interface AveragedSeries {
  every: number; rounds: number; at: number[]; games: number;
  food: number[][]; alive: number[][]; foodCi: number[][]; aliveCi: number[][];
}

export function averageSeries(list: readonly Series[]): AveragedSeries {
  if (list.length === 0) throw new RangeError('no games to average');
  const first = list[0], n = list.length, same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
  if (!list.every((g) => g.every === first.every && g.rounds === first.rounds && same(g.at, first.at) && g.food[0].length === first.food[0].length)) throw new RangeError('the games were not sampled the same way: the same rounds, every and colonies');
  const t = n > 1 ? tCritical95(n - 1) : 0;
  const stat = (pick: (g: Series) => number[][]): { mean: number[][]; ci: number[][] } => {
    const rows = pick(first), mean = rows.map((r) => r.map(() => 0)), ci = rows.map((r) => r.map(() => 0));
    for (let k = 0; k < rows.length; k++) for (let c = 0; c < rows[k].length; c++) {
      const xs = list.map((g) => pick(g)[k][c]), m = xs.reduce((a, x) => a + x, 0) / n;
      mean[k][c] = m;
      ci[k][c] = n > 1 ? (t * Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1))) / Math.sqrt(n) : 0;
    }
    return { mean, ci };
  };
  const f = stat((g) => g.food), a = stat((g) => g.alive);
  return { every: first.every, rounds: first.rounds, at: [...first.at], games: n, food: f.mean, alive: a.mean, foodCi: f.ci, aliveCi: a.ci };
}

/** The `cli/series.ts` command that gives the same numbers; `files` are the brains, `worldFile` the map file (used when the job has a map). With `games` the
 * seeds are `seed` and the games after it, and the worlds are those of `job.world` (a generator: one world per seed) or the given map. */
export function seriesCommand(o: { files: string[]; seed: number; job: SeriesJob; worldFile: string; games?: number }): string {
  const w = o.job.world, map = w ? (w.kind === 'map' ? w.mapText : undefined) : o.job.mapText;
  const world = map ? `--world ${o.worldFile}` : w?.kind === 'mirror' ? '--symmetric' : w?.kind === 'fair' ? `--fair ${w.colonies ?? 2}` : '';
  return ['node cli/series.ts', ...o.files, world, `--seed ${o.seed}`, o.games && o.games > 1 ? `--games ${o.games}` : '', `--rounds ${o.job.rounds} --every ${o.job.every} --rules ${o.job.rules}`].filter(Boolean).join(' ');
}
