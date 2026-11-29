// The Raider template: it follows the foe's trails (docs/STEALING.md, "Following the foe's trails"). The rules' text and, at the length it is played, the games.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Game } from '../src/core/match.ts';
import { headPlayer, headToHead } from '../src/headtohead.ts';
import { loadAnyBrain } from '../src/lang/index.ts';
import { DEFAULTS, TEMPLATE_HELP, personality } from '../src/lang/templates.ts';
import type { Personality } from '../src/lang/templates.ts';

const FOE_TRAIL = ['  when foe marker ahead -> step', '  when foe marker left ahead -> turn left, step', '  when foe marker right ahead -> turn right, step'];
const text = (o: Partial<Personality> = {}): string => personality({ ...DEFAULTS.raider, ...o });
/** The rules of the mood `name`, in order, up to the next mood. */
const mood = (t: string, name: string): string[] => {
  const lines = t.split('\n'), i = lines.indexOf(`mood ${name}`);
  assert.ok(i >= 0, `mood ${name}`);
  const j = lines.findIndex((l, k) => k > i && l.startsWith('mood '));
  return lines.slice(i + 1, j < 0 ? undefined : j).filter(Boolean);
};

test('the foe-trail rules come after the ant\'s own trail and the food checks, before it wanders or explores', () => {
  const search = mood(text(), 'search'), at = search.indexOf(FOE_TRAIL[0]);
  assert.deepEqual(search.slice(at, at + 3), FOE_TRAIL);
  assert.equal(search[at - 1], '  always -> follow trail', 'own trail first: before it, the order loses 2-78');
  assert.ok(search.indexOf('  when food ahead and not home ahead -> step') < at, 'food first');
  assert.equal(search[at + 3], '  otherwise explore');
  // with curiosity the ant wanders only when there is no foe trail either
  const curious = mood(text({ curiosity: 2 }), 'search'), c = curious.indexOf(FOE_TRAIL[0]);
  assert.match(curious[c + 3], /^ {2}when 1 in \d+ -> wander$/);
  // a loner has no trail of its own to follow; a devoted ant follows it before the food checks, and the foe's trail still comes after them
  const loner = mood(text({ sociability: 0 }), 'search'); assert.ok(!loner.includes('  always -> follow trail')); assert.equal(loner.indexOf(FOE_TRAIL[0]), loner.indexOf('  when food right ahead and not home right ahead -> turn right, step') + 1);
  const devoted = mood(text({ sociability: 2 }), 'search'); assert.ok(devoted.indexOf('  always -> follow trail') < devoted.indexOf('  when food here and not home here -> pickup, lay trail, turn around, switch return')); assert.ok(devoted.indexOf(FOE_TRAIL[0]) > devoted.indexOf('  when food right ahead and not home right ahead -> turn right, step'));
});

test('it uses step, never move, and does not head for foe nests', () => {
  const t = text();
  assert.ok(FOE_TRAIL.every((r) => t.includes(r)), 'step writes the breadcrumb code the way home depends on');
  assert.ok(!/foe marker[^\n]*-> (turn (left|right), )?move/.test(t), 'move: 0-80 against the trail-layer');
  assert.ok(!t.includes('foe home'), 'heading for foe nests: 2-78 against the raider that does not');
});

test('the role mix: workers raid, scouts do not; the other templates have no foe-trail rules', () => {
  const mixed = text({ mix: { worker: 70, scout: 20, guard: 10 } });
  assert.deepEqual(mood(mixed, 'worker_search').filter((l) => l.includes('foe marker')), FOE_TRAIL);
  assert.equal(mood(mixed, 'scout_search').filter((l) => l.includes('foe marker')).length, 0);
  assert.equal(mood(mixed, 'guard').filter((l) => l.includes('foe marker')).length, 0);
  for (const t of ['forager', 'trail', 'keeper', 'guard'] as const) assert.ok(!personality(DEFAULTS[t]).includes('foe marker'), t);
  assert.match(TEMPLATE_HELP.raider, /follows the foe's trails/);
});

test('the compiler accepts it, with the foe-trail rules in the program', () => {
  const raider = loadAnyBrain(text()).program, trail = loadAnyBrain(personality(DEFAULTS.trail)).program;
  assert.ok(raider.n > trail.n, `${raider.n} instructions against the trail-layer's ${trail.n}: the three rules and the boldness rule are in`);
  assert.ok(raider.n <= 2000, 'within the 2,000 instruction limit');
});

test('at the length it is played, the raider beats the trail-layer (4 mirrored worlds, both colours, 100,000 rounds)', () => {
  const programs = [text(), personality(DEFAULTS.trail)].map((t) => loadAnyBrain(t).program), play = headPlayer(programs, { rules: 'classic', rounds: 100000, symmetric: true });
  const games: Game[] = [1, 2, 3, 4].flatMap((seed) => [false, true].map((swap) => ({ a: 0, b: 1, seed, swap, ...play({ a: 0, b: 1, seed, swap }) })));
  const h = headToHead(games);
  assert.ok(h.a.wins >= 6 && h.a.wins > h.a.losses, `the raider won ${h.a.wins}, drew ${h.a.draws}, lost ${h.a.losses} (a gain of 67-13 and 69-11 in 80 games was measured)`);
});
