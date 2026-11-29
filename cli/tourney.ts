#!/usr/bin/env node
// Round-robin tournament: every pair plays every world twice, once per colour; a game is 2 / 1 / 0 points (docs/MATCH.md).
//   node cli/tourney.ts A.ant B.rules C.asm ... [--seeds 20] [--from 1] [--rounds 100000] [--rules classic]
//                       [--symmetric] [--jobs N] [--json] [--games]
//   node cli/tourney.ts --merge RUN.json RUN.json ...     the table of several runs of the same brains (their `--json` outputs) on other seeds,
//                       as if it had been one run: a long tournament in shards, one shard a command (docs/LADDER.md)
// Brains: official .ant, flat assembly or .rules (by content). The world and the simulator RNG of a game both come from its
// seed; --symmetric uses point-mirror worlds (ranked). Results do not depend on --jobs.
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { MATCH_ROUNDS, colourSplit, pairwise, schedule, standings } from '../src/core/match.ts';
import type { Game, Outcome, Task } from '../src/core/match.ts';
import { RULESETS } from '../src/core/rules.ts';
import type { RulesId } from '../src/core/rules.ts';
import { headPlayer } from '../src/headtohead.ts';
import { loadAnyBrain } from '../src/lang/index.ts';
import { wilson } from '../src/stats.ts';

interface Setup { texts: string[]; rules: RulesId; rounds: number; symmetric: boolean }

/** Everything needed to play tasks: the brains compiled once, worlds cached by seed (src/headtohead.ts). */
const engine = (s: Setup): ((t: Task) => Outcome) => headPlayer(s.texts.map((t) => loadAnyBrain(t, RULESETS[s.rules]).program), s);

if (!isMainThread) {
  const run = engine(workerData as Setup);
  parentPort?.on('message', (m: { i: number; task: Task }) => parentPort?.postMessage({ i: m.i, out: run(m.task) }));
} else {
  const { values: o, positionals: files } = parseArgs({ allowPositionals: true, options: {
    seeds: { type: 'string', default: '20' }, from: { type: 'string', default: '1' }, rounds: { type: 'string', default: String(MATCH_ROUNDS) },
    rules: { type: 'string', default: 'classic' }, symmetric: { type: 'boolean', default: false }, jobs: { type: 'string', default: String(Math.min(4, availableParallelism())) },
    json: { type: 'boolean', default: false }, games: { type: 'boolean', default: false }, merge: { type: 'boolean', default: false },
  } });
  const die = (m: string): never => { console.error(m); process.exit(2); };
  const int = (v: string, lo: number, what: string): number => (/^\d+$/.test(v) && Number(v) >= lo ? Number(v) : die(`${what} must be an integer >= ${lo}`));
  const range = (xs: readonly number[]): string => { // 1,2,3,4,9 -> "1..4, 9..9" (a single run: "1..N", as ever)
    const out: string[] = [];
    for (let i = 0; i < xs.length;) { let j = i; while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++; out.push(`${xs[i]}..${xs[j]}`); i = j + 1; }
    return out.join(', ');
  };
  interface Result { names: string[]; games: Game[]; config: { rules: RulesId; rounds: number; seeds: number[]; symmetric: boolean } }
  /** Plays the tournament of the brain files. */
  const play = async (): Promise<Result> => {
    if (files.length < 2) die('usage: tourney.ts A B [C ...] [--seeds N] [--from SEED] [--rounds N] [--rules R] [--symmetric] [--jobs N] [--json] [--games]');
    if (!Object.hasOwn(RULESETS, o.rules)) die(`unknown ruleset "${o.rules}"; try ${Object.keys(RULESETS).join(', ')}`);
    const nSeeds = int(o.seeds, 1, '--seeds'), from = int(o.from, 0, '--from'), rounds = int(o.rounds, 0, '--rounds'), jobs = int(o.jobs, 1, '--jobs');
    const seeds = Array.from({ length: nSeeds }, (_, k) => from + k);
    const base = files.map((f) => basename(f)), names = base.map((b, i) => (base.indexOf(b) === i && base.lastIndexOf(b) === i ? b : files[i]));
    const setup: Setup = { texts: files.map((f) => readFileSync(f, 'utf8')), rules: o.rules as RulesId, rounds, symmetric: o.symmetric };
    try { engine(setup); } catch (e) { die(`${e instanceof Error ? e.message : String(e)} (in one of the brains)`); }

    const tasks = schedule(files.length, seeds), outs: Outcome[] = new Array<Outcome>(tasks.length);
    if (jobs === 1) {
      const run = engine(setup);
      tasks.forEach((t, i) => { outs[i] = run(t); });
    } else {
      const workers = Array.from({ length: Math.min(jobs, tasks.length) }, () => new Worker(new URL(import.meta.url), { workerData: setup }));
      await new Promise<void>((resolve, reject) => {
        let next = 0, done = 0;
        const feed = (w: Worker): void => { if (next < tasks.length) { const i = next++; w.postMessage({ i, task: tasks[i] }); } };
        for (const w of workers) {
          w.on('message', (m: { i: number; out: Outcome }) => { outs[m.i] = m.out; if (++done === tasks.length) resolve(); else feed(w); });
          w.on('error', reject);
          feed(w);
        }
      }).finally(() => Promise.all(workers.map((w) => w.terminate())));
    }
    const games: Game[] = tasks.map((t, i) => ({ ...t, ...outs[i] }));
    return { names, games, config: { rules: o.rules as RulesId, rounds, seeds, symmetric: o.symmetric } };
  };
  /** The runs saved with --json, as one: the same brains, rules, length and kind of world, other seeds. */
  const merge = (): Result => {
    if (files.length < 2) die('usage: tourney.ts --merge RUN.json RUN.json ... (two or more runs of the same brains, saved with --json)');
    if (o.games) die('--games lists the games of a run: not with --merge');
    const runs = files.map((f) => { try { return JSON.parse(readFileSync(f, 'utf8')) as { config: Result['config']; entries: string[]; games: Game[] }; } catch { return die(`${f}: not a --json output of tourney.ts`); } });
    const first = runs[0];
    runs.forEach((r, k) => {
      if (!r.config || !Array.isArray(r.entries) || !Array.isArray(r.games)) die(`${files[k]}: not a --json output of tourney.ts`);
      if (JSON.stringify(r.entries) !== JSON.stringify(first.entries)) die(`${files[k]}: other brains than ${files[0]} (the same files, in the same order)`);
      if (r.config.rules !== first.config.rules || r.config.rounds !== first.config.rounds || r.config.symmetric !== first.config.symmetric) die(`${files[k]}: another ruleset, length or kind of world than ${files[0]}`);
    });
    const seeds = runs.flatMap((r) => r.config.seeds).sort((x, y) => x - y);
    if (new Set(seeds).size !== seeds.length) die('the runs share a seed: each world must be played once');
    return { names: first.entries, games: runs.flatMap((r) => r.games), config: { ...first.config, seeds } };
  };

  const { names, games, config } = o.merge ? merge() : await play();
  const table = standings(names.length, games), pair = pairwise(names.length, games), split = colourSplit(games);
  if (o.json) {
    console.log(JSON.stringify({ config, entries: names, standings: table, pairwise: pair, colourSplit: split, games }));
  } else {
    console.log(`${names.length} brains, ${config.seeds.length} worlds (seeds ${range(config.seeds)}${config.symmetric ? ', symmetric' : ''}), both colours, ${config.rounds} rounds, rules ${config.rules}; ${games.length} games`);
    const w = Math.max(5, ...names.map((n) => n.length));
    console.log(`${' #'} ${'brain'.padEnd(w)}  points   W   D   L   food +/-  score% [95% interval]`);
    table.forEach((r, k) => {
      const [lo, hi] = wilson(2 * r.wins + r.draws, 2 * r.games), pct = (x: number): string => (100 * x).toFixed(1);
      console.log(`${String(k + 1).padStart(2)} ${names[r.entry].padEnd(w)}  ${String(r.points).padStart(6)} ${String(r.wins).padStart(3)} ${String(r.draws).padStart(3)} ${String(r.losses).padStart(3)}` +
        `  ${(r.margin >= 0 ? '+' : '') + r.margin}`.padEnd(11) + ` ${pct((r.wins + r.draws / 2) / r.games).padStart(5)}  [${pct(lo)}, ${pct(hi)}]`);
    });
    console.log('\npoints taken by the row brain from the column brain (of 2 per game):');
    console.log(`${''.padEnd(w)}  ${names.map((n) => n.slice(0, 8).padStart(8)).join(' ')}`);
    names.forEach((n, i) => console.log(`${n.padEnd(w)}  ${names.map((_, j) => (i === j ? '       -' : `${pair.points[i][j]}/${2 * pair.games[i][j]}`.padStart(8))).join(' ')}`));
    console.log(`\nwins by hill: first ${split.first}, second ${split.second}, draws ${split.draws} (the first hill's ants act first in a round)`);
    if (o.games) {
      for (const g of games) console.log(`${names[g.a]} vs ${names[g.b]}  seed ${g.seed}${g.swap ? ' swapped' : ''}: food ${g.food[0]}-${g.food[1]}  alive ${g.alive[0]}-${g.alive[1]}  hash ${g.hash}`);
    }
  }
}
