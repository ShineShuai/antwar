// cli/tourney.ts --merge: the runs of a long tournament in shards give the table of one run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname, BRAINS = ['ants/forager.rules', 'ants/trail.rules', 'ants/crumb.asm'];
const tourney = (...a: string[]) => spawnSync(process.execPath, ['cli/tourney.ts', ...a], { cwd: root, encoding: 'utf8' });
const shard = (from: number, n: number, ...extra: string[]) => tourney(...BRAINS, '--symmetric', '--rounds', '400', '--seeds', String(n), '--from', String(from), '--jobs', '1', ...extra);

test('--merge: shards of seeds give the table of one run, byte for byte', () => {
  const dir = mkdtempSync(join(tmpdir(), 'merge-'));
  try {
    const whole = shard(1, 5), a = shard(1, 2, '--json'), b = shard(3, 1, '--json'), c = shard(4, 2, '--json');
    for (const r of [whole, a, b, c]) assert.equal(r.status, 0, r.stderr);
    const files = [a, b, c].map((r, k) => { const f = join(dir, `${k}.json`); writeFileSync(f, r.stdout); return f; });
    const merged = tourney('--merge', ...files);
    assert.equal(merged.status, 0, merged.stderr); assert.equal(merged.stdout, whole.stdout);
    assert.match(merged.stdout, /^3 brains, 5 worlds \(seeds 1\.\.5, symmetric\)/);
    // the order of the files does not matter; the JSON of the merge has the same totals as the one run
    assert.equal(tourney('--merge', files[2], files[0], files[1]).stdout, whole.stdout);
    const j = JSON.parse(tourney('--merge', ...files, '--json').stdout) as { standings: unknown; pairwise: unknown; colourSplit: unknown; config: { seeds: number[] }; games: unknown[] }, w = JSON.parse(shard(1, 5, '--json').stdout) as typeof j;
    assert.deepEqual([j.standings, j.pairwise, j.colourSplit, j.config], [w.standings, w.pairwise, w.colourSplit, w.config]); assert.equal(j.games.length, w.games.length);
    // seeds that are not next to each other are listed as ranges
    const gap = join(dir, 'gap.json'); writeFileSync(gap, shard(8, 1, '--json').stdout);
    assert.match(tourney('--merge', files[0], gap).stdout, /^3 brains, 3 worlds \(seeds 1\.\.2, 8\.\.8, symmetric\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--merge: refuses runs that do not belong together, and says why (exit 2)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'merge-'));
  try {
    const save = (name: string, r: ReturnType<typeof tourney>): string => { assert.equal(r.status, 0, r.stderr); const f = join(dir, name); writeFileSync(f, r.stdout); return f; };
    const one = save('one.json', shard(1, 1, '--json')), overlap = save('overlap.json', shard(1, 2, '--json')), other = save('other.json', shard(3, 1, '--json', '--rounds', '500'));
    const swapped = save('swapped.json', tourney(BRAINS[1], BRAINS[0], BRAINS[2], '--symmetric', '--rounds', '400', '--seeds', '1', '--from', '3', '--jobs', '1', '--json')), junk = join(dir, 'junk.json'); writeFileSync(junk, 'not json');
    for (const [args, re] of [
      [[one, overlap], /share a seed/], [[one, other], /another ruleset, length or kind of world/], [[one, swapped], /other brains than/], [[one, junk], /not a --json output of tourney\.ts/],
      [[one], /usage: tourney\.ts --merge/], [[one, overlap, '--games'], /--games lists the games of a run: not with --merge/],
    ] as [string[], RegExp][]) { const r = tourney('--merge', ...args); assert.equal(r.status, 2, args.join(' ')); assert.match(r.stderr, re, args.join(' ')); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
