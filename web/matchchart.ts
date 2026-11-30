// "Chart this match": nest food (or ants alive) of every colony over time for the match the workshop shows (`cli/series.ts` gives the same
// numbers). One game shows how it went, not how a brain does; with Games > 1 the chart is the mean over that many games with the 95% interval of the
// mean as a band (a generated world: a new world from every seed; a map: that map, the simulator seed changes), which shows when a brain pulls ahead.
import { MATCH_ROUNDS } from '../src/core/match.ts';
import type { RulesId } from '../src/core/rules.ts';
import type { WorldSpec } from '../src/fairness.ts';
import { averageSeries, seriesCommand } from '../src/series.ts';
import type { AveragedSeries, Series } from '../src/series.ts';
import { drawChart } from './chart.ts';
import { paletteFor } from './colonies.ts';
import { BatchError, Cancelled, defaultWorkers, runBatch } from './pool.ts';
import type { WorkerLike } from './pool.ts';

export interface MatchChartContext {
  /** The editors in colony order: names (letters) and texts. */
  brains(): { names: string[]; texts: string[] };
  rules(): RulesId;
  /** The map of the workshop: its kind ('' = the contest generator's world of the seed), its text, the seed box. */
  world(): { kind: string; mapText: string; seed: number };
  makeWorker?: () => WorkerLike;
}

/** The most games one chart averages (a 100,000-round game takes about a second). */
export const MAX_CHART_GAMES = 100;
/** The worlds of an averaged chart, from what the workshop shows: a generator gives a new world from every seed, anything else is the one map. */
export function chartWorld(w: { kind: string; mapText: string }): WorldSpec {
  if (w.kind === '') return { kind: 'contest' };
  if (w.kind === 'mirror') return { kind: 'mirror' };
  const fair = /^fair(\d+)$/.exec(w.kind);
  return fair ? { kind: 'fair', colonies: Number(fair[1]) } : { kind: 'map', mapText: w.mapText };
}

const defaultWorker = (): WorkerLike => new Worker(new URL('./batch-worker.js', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

export function mountMatchChart(host: HTMLElement, ctx: MatchChartContext): void {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e;
  };
  const labelled = (text: string, control: HTMLElement): HTMLLabelElement => { const l = el('label', text); l.append(control); return l; };
  const select = (opts: [string, string][]): HTMLSelectElement => { const s = el('select'); for (const [v, t] of opts) s.add(new Option(t, v)); return s; };
  const games = el('input'); games.type = 'number'; games.min = '1'; games.max = String(MAX_CHART_GAMES); games.value = '1';
  const len = select([['10000', '10,000 rounds (quick)'], ['30000', '30,000 rounds'], [String(MATCH_ROUNDS), '100,000 rounds (a match)']]), show = select([['food', 'nest food'], ['alive', 'ants alive']]);
  len.value = String(MATCH_ROUNDS);
  const run = el('button', 'Chart'), cancel = el('button', 'Cancel'), copy = el('button', 'Copy map text');
  const progress = el('span', '', 'note'), chart = el('div'), legend = el('div', '', 'note'), command = el('pre', '', 'evalout');
  cancel.hidden = copy.hidden = true;
  const row = (...c: HTMLElement[]): HTMLDivElement => { const r = el('div', '', 'row'); r.append(...c); return r; };
  host.append(row(labelled('Length ', len), labelled('Show ', show), labelled('Games ', games)),
    el('div', '1 charts the match shown. More: the mean over that many games, seeds from the seed box on, with the 95% interval of the mean as a band (a generated world is new every game; a map is the same, only the simulator seed changes).', 'note'),
    row(run, cancel, progress), chart, legend, command, row(copy));

  let shown: { series: Series | AveragedSeries; names: string[] } | undefined, mapText = '', batch: { cancel(): void } | undefined;
  const draw = (): void => {
    chart.replaceChildren(); legend.textContent = '';
    if (!shown) return;
    const { series, names } = shown, rows = show.value === 'food' ? series.food : series.alive, avg = 'games' in series ? series : undefined;
    const ci = avg ? (show.value === 'food' ? avg.foodCi : avg.aliveCi) : undefined;
    const dark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches, colors = paletteFor(names.length, dark).ant;
    const lines = names.map((label, c) => ({ label, color: colors[c], y: rows.map((r) => r[c]),
      ...(ci ? { band: { lo: rows.map((r, k) => Math.max(0, r[c] - ci[k][c])), hi: rows.map((r, k) => r[c] + ci[k][c]) } } : {}) }));
    chart.append(drawChart({ x: series.at, lines }));
    lines.forEach((l, c) => {
      const last = l.y.length - 1, text = ci ? `${Math.round(l.y[last])} \u00b1${Math.round(ci[last][c])}` : String(l.y[last]);
      const chip = el('span', `\u25a0 ${l.label} ${text}${c < lines.length - 1 ? '   ' : ''}`); chip.style.color = l.color; legend.append(chip);
    });
    legend.append(el('span', avg ? `   (round ${series.rounds}; mean of ${avg.games} games, band: 95% interval of the mean)` : `   (round ${series.rounds})`));
  };
  show.onchange = draw;
  copy.onclick = async () => { try { await navigator.clipboard.writeText(mapText); progress.textContent = 'Map text copied.'; } catch { progress.textContent = 'Could not copy the map text.'; } };
  run.onclick = async () => {
    const w = ctx.world(), { names, texts } = ctx.brains(), rounds = Number(len.value), rules = ctx.rules(), n = Number(games.value);
    if (!Number.isInteger(n) || n < 1 || n > MAX_CHART_GAMES) { progress.textContent = `Games: a whole number from 1 to ${MAX_CHART_GAMES}.`; return; }
    const every = Math.max(1, Math.floor(rounds / 200)), t0 = performance.now(), spec = n > 1 ? chartWorld(w) : undefined;
    const text = spec ? (spec.kind === 'map' ? spec.mapText : undefined) : w.kind === '' ? undefined : w.mapText;
    command.textContent = ''; shown = undefined; draw(); copy.hidden = true; mapText = text ?? '';
    progress.textContent = 'playing…'; run.disabled = true; cancel.hidden = false;
    const setup = { kind: 'series' as const, texts, rules, rounds, every, ...(spec ? { world: spec } : { mapText: text }) };
    const b = runBatch(ctx.makeWorker ?? defaultWorker, Math.min(n, defaultWorkers()), setup, Array.from({ length: n }, (_, k) => ({ seed: w.seed + k })), (d) => { if (n > 1) progress.textContent = `${d} / ${n} games`; });
    batch = b;
    try {
      const outs = await b.done;
      shown = { series: n > 1 ? averageSeries(outs.map((o) => o.series)) : outs[0].series, names }; draw();
      const files = names.map((x) => `${x}.brain`);
      command.textContent = `Reproduce (save the editors as ${files.join(', ')}${text ? ' and the map as W.world' : ''}):\n` +
        seriesCommand({ files, seed: w.seed, job: { rules, rounds, every, ...(spec ? { world: spec } : { mapText: text }) }, worldFile: 'W.world', games: n });
      copy.hidden = !text;
      progress.textContent = `${n > 1 ? `${n} games` : `${rounds} rounds`} in ${((performance.now() - t0) / 1000).toFixed(1)} s, seed${n > 1 ? `s ${w.seed} to ${w.seed + n - 1}` : ` ${w.seed}`}`;
    } catch (e) {
      progress.textContent = '';
      chart.textContent = e instanceof Cancelled ? 'Cancelled.' : e instanceof BatchError && e.brain !== undefined ? `Brain ${names[e.brain]}: ${e.message}` : e instanceof Error ? e.message : String(e);
    } finally { batch = undefined; run.disabled = false; cancel.hidden = true; }
  };
  cancel.onclick = () => batch?.cancel();
}
