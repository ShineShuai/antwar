// The test host itself (test-ui/host.mjs): the waiting every page test relies on. A test that waits a fixed time passes or fails with the speed of the
// machine; these check that `idle()` waits for what is in flight, refuses a page that never settles, and that the jitter does not reorder a Worker's messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPage } from './host.mjs';

const withJitter = async (ms, seed, f) => {
  const was = [process.env.ANTWAR_UI_JITTER, process.env.ANTWAR_UI_SEED]; process.env.ANTWAR_UI_JITTER = String(ms); process.env.ANTWAR_UI_SEED = String(seed);
  try { await f(); } finally { for (const [k, v] of [['ANTWAR_UI_JITTER', was[0]], ['ANTWAR_UI_SEED', was[1]]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};
const round = (p) => Number((p.$('status').textContent.match(/Round (\d+)/) ?? [])[1]);

test('idle() waits for the Worker messages in flight, however late they come', () => withJitter(40, 7, async () => {
  const p = await openPage('workshop');
  try {
    assert.equal(round(p), 0, 'the page is idle after opening: its first frame has arrived');
    for (let k = 1; k <= 3; k++) { p.$('step').click(); await p.idle(); assert.equal(round(p), k, `step ${k} is shown as soon as idle() returns`); }
  } finally { p.close(); }
}));

test('idle() waits for the page\'s own short timers (the colony note is written 250 ms after a change)', async () => {
  const p = await openPage('workshop');
  try {
    await p.pick(p.$('exworld'), 'fair3');
    assert.match(p.$('colnote').textContent, /^3 colonies, one brain each/, 'idle() returned after the debounce, not before');
  } finally { p.close(); }
});

test('idle() says so when the page never settles (a replay that is playing)', async () => {
  const p = await openPage('workshop');
  try {
    p.$('speed').value = '100'; p.$('go').click();
    await assert.rejects(p.idle(400), /did not settle: .*is the replay playing\?/);
    p.$('go').click(); await p.idle(); const r = round(p);
    await p.idle(); assert.equal(round(p), r, 'paused: it settles, and the round stays');
  } finally { p.close(); }
});

test('jitter delays messages but keeps the order of one Worker\'s own, as a real Worker does', async () => {
  // (the page has one request in flight per Worker, so this drives a Worker directly: an init, then seeks to 10, 20 ... 80 at once)
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    await withJitter(30, seed, async () => {
      const p = await openPage('workshop');
      try {
        const wk = new p.w.Worker('file:///app/web/sim-worker.js'), got = [];
        wk.onmessage = (e) => got.push(e.data);
        wk.postMessage(p.sent('init').at(-1));
        for (let k = 1; k <= 8; k++) wk.postMessage({ type: 'seek', round: k * 10 });
        await p.wait(() => got.length >= 9);
        assert.deepEqual(got.map((m) => m.type), ['ready', ...Array(8).fill('frame')], `seed ${seed}: the answers come in the order of the requests`);
        assert.deepEqual(got.slice(1).map((m) => m.cycle), [10, 20, 30, 40, 50, 60, 70, 80], `seed ${seed}`);
      } finally { p.close(); }
    });
  }
});

test('no page test waits a fixed time: only idle() and wait(condition)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('.', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.test.mjs'))) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!/\bsleep\s*\(|setTimeout\s*\(/.test(text.replace(/^\s*\/\/.*$/gm, '')), `${f} waits a fixed time: use await p.idle() or await p.wait(condition) (docs/UITEST.md, "Waiting")`);
  }
});
