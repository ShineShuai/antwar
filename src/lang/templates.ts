// Level 0 of the reference's Easy authoring: pick a personality. A template plus three sliders and an optional role mix
// generate a rules program (src/lang/parse.ts). Sliders are one-way generators: the text carries a header that lets an editor
// restore the controls, but only while the text is still exactly what the generator wrote (parsePersonality).
export type Template = 'forager' | 'trail' | 'keeper' | 'guard' | 'raider';
/** Percent of newly born ants in each role (any non-negative weights; the compiler reduces them). */
export interface RoleMix { worker: number; scout: number; guard: number }
/** `settling` (keeper only) indexes LEVELS.settling and SETTLE; left out it means SETTLE_DEFAULT, or SETTLE_MANY when `colonies` says the map has
 * three or more. `colonies` (keeper only, 3 to 26, not together with `settling`) is the number of colonies the dose was chosen for. */
export interface Personality { template: Template; curiosity: number; boldness: number; sociability: number; settling?: number; colonies?: number; mix?: RoleMix }

export const TEMPLATES: readonly Template[] = ['forager', 'trail', 'keeper', 'guard', 'raider'];
export const TEMPLATE_NAMES: Record<Template, string> = { forager: 'Forager', trail: 'Trail-layer', keeper: 'Keeper', guard: 'Guard', raider: 'Raider' };
export const TEMPLATE_HELP: Record<Template, string> = {
  forager: 'finds food and carries it home by luck; no trails',
  trail: 'finds food, lays a trail home and a food trail others follow',
  keeper: 'like the trail-layer, but after its first two deliveries a carrier settles on its pile (settling: 1 time in 10 by default, 1 in 40 on a map with three or more colonies), so nobody can take it (docs/STEALING.md)',
  guard: 'sits on the food stash at the nest so nobody can steal it',
  raider: 'like the trail-layer, and when it has no trail of its own to follow, it follows the foe\'s trails to their food and nest',
};
/** Slider labels, lowest first. Curiosity is the share of random wandering (1 step in 16, 8, 4, 2). */
export const LEVELS = {
  curiosity: ['focused', 'steady', 'curious', 'restless', 'wild'],
  boldness: ['timid', 'indifferent', 'bold', 'fierce'],
  sociability: ['loner', 'follower', 'devoted'],
  settling: ['rarely', 'seldom', 'sometimes', 'often'], // keeper only: how readily a carrier settles on its pile, see SETTLE
} as const;
const CHANCE = [0, 16, 8, 4, 2];

export const DEFAULTS: Record<Template, Personality> = {
  forager: { template: 'forager', curiosity: 1, boldness: 1, sociability: 0 },
  trail: { template: 'trail', curiosity: 0, boldness: 1, sociability: 1 }, // = ants/trail.rules; see docs/RULES.md
  keeper: { template: 'keeper', curiosity: 0, boldness: 1, sociability: 1 },
  guard: { template: 'guard', curiosity: 0, boldness: 1, sociability: 0 },
  raider: { template: 'raider', curiosity: 0, boldness: 2, sociability: 1 },
};
export const usesSociability = (t: Template): boolean => t === 'trail' || t === 'raider' || t === 'keeper';
export const usesMix = (t: Template): boolean => t === 'trail' || t === 'raider';
/** The settling slider: a keeper's carrier settles after a delivery with chance 1 in SETTLE[level]. Against the shipped keeper, 1 in 15
 * loses 58-102 and 1 in 20 loses 21-58, and the cliff lies between 1 in 7 and 1 in 5 (docs/STEALING.md). */
export const SETTLE = [20, 15, 10, 7] as const;
export const SETTLE_DEFAULT = 2;
/** The keeper's settling dose, 1 in SETTLE_MANY, when the map has three or more colonies. The two-colony dose (1 in 10) comes last against two trail ants
 * there (1.60 points a game against 2.2), 1 in 40 comes first (3.31, confirmed on fresh worlds), and in two colonies 1 in 40 loses to 1 in 10: the dose
 * has to depend on the number of colonies (docs/STEALING.md, *The Keeper in 3 colonies*). */
export const SETTLE_MANY = 40;
/** The dose of a keeper's text: its settling level when it has one, else the colonies' dose. */
export const keeperDose = (p: Personality): number => (p.settling !== undefined ? SETTLE[p.settling] : p.colonies !== undefined ? SETTLE_MANY : SETTLE[SETTLE_DEFAULT]);
/** A keeper's carrier, after its first KEEP_AFTER deliveries, settles on its pile after each delivery with chance 1 in KEEP and
 * stays there for good (measured: docs/STEALING.md). */
export const KEEP = SETTLE[SETTLE_DEFAULT];
export const KEEP_AFTER = 2;

const foeRules = (boldness: number, carrier: boolean): string[] => {
  const nc = carrier ? ' and not carrying' : ''; // ants that carry food avoid fights
  if (boldness === 0) return ['when foe ahead -> turn around, step'];
  if (boldness === 1) return [];
  const rules = [`when foe ahead${nc} -> step`];
  if (boldness === 3) rules.push(`when foe left ahead${nc} -> turn left, step`, `when foe right ahead${nc} -> turn right, step`);
  return rules;
};
const wanderRule = (curiosity: number): string[] => (curiosity ? [`when 1 in ${CHANCE[curiosity]} -> wander`] : []);

/** The Raider's skill (docs/STEALING.md, "Following the foe's trails"): an empty ant that has no trail of its own to follow steps onto a cell that
 * carries a foe marker, ahead or one cell to the side. Foe trails lead to the foe's food and nest. It must be `step`, not `move`: `step` writes the
 * breadcrumb code the way home depends on (with `move` the ant loses 0-80 against the trail-layer, with `step` it wins 67-13), and it must come
 * after the ant's own trail (before it: 2-78 against the other order). Heading for foe *nests* instead (`foe home ahead`) loses 2-78. */
const FOE_TRAIL = ['  when foe marker ahead -> step', '  when foe marker left ahead -> turn left, step', '  when foe marker right ahead -> turn right, step'];

interface TrailOpts { curiosity: number; boldness: number; follow: number; lay: boolean; raid: boolean; keep?: number }
/** The search and return moods of the trail-layer. With `keep` the ant counts its deliveries in its state: moods search0/return0,
 * search1/return1, ... one pair per free delivery (KEEP_AFTER), and after the last pair each delivery ends in `settle`, where it
 * stays on its pile for good with chance 1 in `keep` (docs/STEALING.md). Without `keep` there is one pair, as in ants/trail.rules. */
function trailMoods(prefix: string, o: TrailOpts): string[] {
  const phases = o.keep ? KEEP_AFTER + 1 : 1;
  const S = (i: number): string => (phases > 1 ? `${prefix}search${i}` : `${prefix}search`), R = (i: number): string => (phases > 1 ? `${prefix}return${i}` : `${prefix}return`);
  const out = [`mood ${prefix}start`, `  always -> turn random, switch ${S(0)}`];
  for (let i = 0; i < phases; i++) {
    out.push(
      `mood ${S(i)}`,
      ...(o.follow === 2 ? ['  always -> follow trail'] : []),
      ...foeRules(o.boldness, true).map((r) => `  ${r}`),
      `  when food here and not home here -> pickup, ${o.lay ? 'lay trail, ' : ''}turn around, switch ${R(i)}`,
      '  when food ahead and not home ahead -> step',
      '  when food left ahead and not home left ahead -> turn left, step',
      '  when food right ahead and not home right ahead -> turn right, step',
      ...(o.follow === 1 ? ['  always -> follow trail'] : []),
      ...(o.raid ? FOE_TRAIL : []),
      ...wanderRule(o.curiosity).map((r) => `  ${r}`),
      '  otherwise explore',
      `mood ${R(i)}`,
      !o.keep ? `  when home here -> drop, turn random, switch ${S(0)}`
        : i < phases - 1 ? `  when home here -> drop, turn random, switch ${S(i + 1)}` : `  when home here -> drop, switch ${prefix}settle`,
      '  always -> return home',
      '  when home ahead -> move',
      '  when home left ahead -> turn left, move',
      '  when home right ahead -> turn right, move',
      '  otherwise roam',
    );
  }
  if (o.keep) out.push(`mood ${prefix}settle`, `  when 1 in ${o.keep} -> switch ${prefix}sit`, `  always -> turn random, switch ${S(phases - 1)}`, `mood ${prefix}sit`, '  always -> wait');
  return out;
}
/** The guard sits on the stash: food can only be picked up by an ant standing on its cell, so an ant that stays on a nest cell
 * holding food makes that food unstealable. Until it finds one it walks around inside the nest (it only ever moves onto nest
 * cells). Boldness decides whether it leaves its post for foes in view. Curiosity: how often it turns at random. */
const guardMood = (curiosity: number, boldness: number): string[] => [
  'mood guard',
  '  when food here and home here -> wait',
  ...foeRules(boldness, false).map((r) => `  ${r}`),
  '  when food ahead and home ahead -> move',
  '  when food left ahead and home left ahead -> turn left, move',
  '  when food right ahead and home right ahead -> turn right, move',
  ...(curiosity ? [`  when 1 in ${CHANCE[curiosity]} -> turn random`] : []),
  '  when home ahead -> move',
  '  otherwise turn random',
];

const header = (p: Personality): string =>
  `# personality: template=${p.template} curiosity=${p.curiosity} boldness=${p.boldness} sociability=${p.sociability}` +
  (p.settling !== undefined && p.settling !== SETTLE_DEFAULT ? ` settling=${p.settling}` : '') + // the default is left out: older texts stay valid
  (p.colonies !== undefined ? ` colonies=${p.colonies}` : '') +
  (p.mix ? ` mix=${p.mix.worker}/${p.mix.scout}/${p.mix.guard}` : '');

/** The rules text for a personality. Throws RangeError for values the controls cannot produce. */
export function personality(p: Personality): string {
  if (!TEMPLATES.includes(p.template)) throw new RangeError(`unknown template "${p.template}"`);
  const range = (name: keyof typeof LEVELS, v: number): void => {
    if (!Number.isInteger(v) || v < 0 || v >= LEVELS[name].length) throw new RangeError(`${name} must be 0..${LEVELS[name].length - 1}`);
  };
  range('curiosity', p.curiosity); range('boldness', p.boldness); range('sociability', p.sociability);
  if (p.settling !== undefined) {
    if (p.template !== 'keeper') throw new RangeError(`the ${p.template} template has no settling`);
    range('settling', p.settling);
  }
  if (p.colonies !== undefined) {
    if (p.template !== 'keeper') throw new RangeError(`the ${p.template} template has no colonies dose`);
    if (p.settling !== undefined) throw new RangeError('a settling level and a colonies dose do not go together: the level decides');
    if (!Number.isInteger(p.colonies) || p.colonies < 3 || p.colonies > 26) throw new RangeError('colonies is 3 to 26 (for two colonies leave it out)');
  }
  const out = [header(p), '# Generated: edit it freely, the sliders then grey out until you reset to the template.'];
  const social = usesSociability(p.template) ? p.sociability : 0;
  if (p.mix) {
    if (!usesMix(p.template)) throw new RangeError(`the ${p.template} template has no role mix`);
    const m = p.mix, ws = [m.worker, m.scout, m.guard];
    if (ws.some((w) => !Number.isInteger(w) || w < 0 || w > 100) || ws.reduce((a, b) => a + b, 0) === 0) throw new RangeError('role weights are whole percentages and must not all be 0');
    const food = social >= 1 || m.scout > 0;
    out.push('kit trail', ...(food ? ['kit foodtrail'] : []));
    out.push(`mix ${[m.worker ? `worker_start ${m.worker}` : '', m.scout ? `scout_start ${m.scout}` : '', m.guard ? `guard ${m.guard}` : ''].filter(Boolean).join(', ')}`);
    if (m.worker) out.push(...trailMoods('worker_', { curiosity: p.curiosity, boldness: p.boldness, follow: social, lay: food, raid: p.template === 'raider' }));
    if (m.scout) out.push(...trailMoods('scout_', { curiosity: 3, boldness: 1, follow: 0, lay: true, raid: false }));
    if (m.guard) out.push(...guardMood(0, 1));
  } else if (p.template === 'forager') {
    out.push(
      'mood search', ...foeRules(p.boldness, false).map((r) => `  ${r}`),
      '  when food ahead and not home ahead -> move', '  when food here and not home here -> pickup, switch home',
      ...wanderRule(p.curiosity).map((r) => `  ${r}`), '  otherwise explore',
      'mood home', '  when home here -> drop, switch search', '  when home ahead -> move', '  otherwise wander',
    );
  } else if (p.template === 'guard') {
    out.push(...guardMood(p.curiosity, p.boldness));
  } else {
    out.push('kit trail', ...(social ? ['kit foodtrail'] : []));
    out.push(...trailMoods('', { curiosity: p.curiosity, boldness: p.boldness, follow: social, lay: social >= 1, raid: p.template === 'raider', keep: p.template === 'keeper' ? keeperDose(p) : 0 }));
  }
  return `${out.join('\n')}\n`;
}

/** The controls behind a text, or null once the text is not exactly what the generator writes (hand edited). */
export function parsePersonality(text: string): Personality | null {
  const m = /^# personality: template=(\w+) curiosity=(\d+) boldness=(\d+) sociability=(\d+)(?: settling=(\d+))?(?: colonies=(\d+))?(?: mix=(\d+)\/(\d+)\/(\d+))?\n/.exec(text);
  if (!m) return null;
  const p: Personality = { template: m[1] as Template, curiosity: Number(m[2]), boldness: Number(m[3]), sociability: Number(m[4]) };
  if (m[5] !== undefined) p.settling = Number(m[5]);
  if (m[6] !== undefined) p.colonies = Number(m[6]);
  if (m[7] !== undefined) p.mix = { worker: Number(m[7]), scout: Number(m[8]), guard: Number(m[9]) };
  try { return personality(p) === text ? p : null; } catch { return null; }
}
