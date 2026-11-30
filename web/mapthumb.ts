// A map as a few pixels: the Maps page's library shows one beside each name, so a map can be told from its look. Pure (the pixels are plain arithmetic and
// tested in Node); `drawThumb` only paints them.
import type { WorldMap } from '../src/core/types.ts';
import type { Palette } from './viewer.ts';

/** Pixel codes: 0 empty, 1 rock, 2 food, and 3 + the label for a hill (A is 3). */
export const EMPTY = 0, ROCK = 1, FOOD = 2, HILL = 3;
export interface Thumb { w: number; h: number; px: Uint8Array }
type MapLike = Pick<WorldMap, 'W' | 'H' | 'rock' | 'food' | 'hill'>;

/** The map at most `side` pixels on its longer side (never enlarged), every pixel standing for a block of cells. What matters most shows: a block with a hill cell
 * is that hill (the label most often in it, the lower on a tie), else a block with food is food, else rock, else empty. A food cell is one cell in a hundred;
 * averaging would lose it, and the hills and the food are what a player looks for. */
export function thumbnail(m: MapLike, side = 48): Thumb {
  const s = Math.min(1, side / Math.max(m.W, m.H)), w = Math.max(1, Math.round(m.W * s)), h = Math.max(1, Math.round(m.H * s)), px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor((x * m.W) / w), x1 = Math.floor(((x + 1) * m.W) / w), y0 = Math.floor((y * m.H) / h), y1 = Math.floor(((y + 1) * m.H) / h); // (w <= W and h <= H: every block has a cell)
    let code = EMPTY; const hills = new Map<number, number>();
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const p = yy * m.W + xx;
      if (m.hill[p] >= 0) hills.set(m.hill[p], (hills.get(m.hill[p]) ?? 0) + 1);
      else if (m.food[p] > 0) code = FOOD;
      else if (m.rock[p] && code === EMPTY) code = ROCK;
    }
    if (hills.size > 0) code = HILL + [...hills.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    px[y * w + x] = code;
  }
  return { w, h, px };
}

/** What a map has, in a line: its size, colonies (one per hill label), and food. */
export function describeMap(m: MapLike): string {
  const labels = new Set<number>(); let food = 0;
  for (let p = 0; p < m.W * m.H; p++) { if (m.hill[p] >= 0) labels.add(m.hill[p]); food += m.food[p]; }
  return `${m.W} x ${m.H}, ${labels.size} ${labels.size === 1 ? 'hill' : 'hills'}, food ${food}`;
}

/** The size on the page: whole pixels per thumbnail pixel (small maps are enlarged, sharp, up to `side`), so the picture is not blurred. */
export const displaySize = (t: Thumb, side = 48): { width: number; height: number } => { const k = Math.max(1, Math.floor(side / Math.max(t.w, t.h))); return { width: t.w * k, height: t.h * k }; };

/** Paints the thumbnail on a canvas, one fill per run of one colour in a row. */
export function drawThumb(canvas: HTMLCanvasElement, t: Thumb, pal: Palette): void {
  canvas.width = t.w; canvas.height = t.h;
  const { width, height } = displaySize(t); canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const color = (code: number): string => (code === ROCK ? pal.rock : code === FOOD ? pal.food : code >= HILL ? pal.ant[code - HILL] ?? pal.ant[0] : pal.bg);
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w;) {
    let x1 = x + 1; const code = t.px[y * t.w + x];
    while (x1 < t.w && t.px[y * t.w + x1] === code) x1++;
    ctx.fillStyle = color(code); ctx.fillRect(x, y, x1 - x, 1); x = x1;
  }
}
