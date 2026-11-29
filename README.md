# Core of the ant-colony programming game (name open)

Deterministic ant-colony simulator in strict TypeScript. Node 22.18+ runs the `.ts` sources
directly (type stripping); one `tsc` emit writes unbundled ES modules for the browser to `dist/`. MIT licence.
Spec: `reference.html`.

    npm ci                       # typescript, @types/node (package-lock.json is committed)
    npm run trace:fetch          # optional: the official ICFP 2004 trace into traces/official/ (docs/TRACE.md); npm test then checks it
    npm test                     # 4 strict typechecks (core/web/worker/node) + lint-core + node --test (test/ and the jsdom page tests, test-ui/)
    npm run test:ui              # only the page tests: Workshop, Arena, Maps in jsdom (docs/UITEST.md)
    npm run build                # tsc emit (rewriteRelativeImportExtensions) -> dist/ (index.html = workshop, arena.html, reference.html, web/, src/)
    npm run check                # build, then verify every relative URL in dist/ resolves
    npm start                    # build, then serve http://localhost:8080/
    node cli/run.ts --map test/fixtures/tiny.world --ant test/fixtures/starter.ant --rounds 10000

- `src/core/types.ts`  shared types; branded `Cell` / `AntId` stop index mix-ups at compile time
- `src/core/rng.ts`    ICFP 2004 generator (matches the official x0..x99 for s0 = 12345)
- `src/core/asm.ts`    `assemble()` flat `.asm` with labels (`goto` is a zero-cost edge, resolved at load); `parseIcfp()` official `.ant`; `loadBrain()`
- `src/core/map.ts`    `parseMap()` / `formatMap()` official world files
- `src/core/gen.ts`    `generateWorld(seed)`: Classic contest world (spec 3.1); `node cli/gen.ts SEED [--symmetric]`
- `src/core/isa.ts`    the instruction table; `src/core/rules.ts` the rulesets registry: classic, tinyminds and one-flag bundles (carry two, dropfail, scare4, altorder; the number of colonies is the map's, up to 26); see `docs/EXTENDING.md`
- `src/core/seed.ts`   `dailySeed(date)` = hash of the UTC date string (the client supplies the date: `web/clock.ts`)
- `docs/LADDER.md`: a round-robin of every shipped brain, the Keeper and the Raider on point-mirror worlds (the Hall of Fame; how to rerun it is in the file)
- `src/league.ts` and `cli/league.ts`: a league of n brains on n-colony worlds, rotating round the hills, scored by the ranking points (`docs/MATCH.md`)
- `src/fairness.ts` and `cli/fairness.ts`: behavioural fairness, the same brain in every colony and a test of equal win chance (`docs/MATCH.md`)
- `src/core/ranking.ts` `colonyResult(food)`: ranks and pairwise 2/1/0 points for any number of colonies (a proposal for more than two: `docs/MATCH.md`)
- `src/core/match.ts`  `playGame()`, `schedule()`, 2/1/0 `standings()`, `pairwise()`, `colourSplit()`; `src/core/gen.ts` also has the point-mirror `SYMMETRIC_WORLD` and `generateFairWorld(n, seed)` (fair worlds for 3 to 25 colonies, `isShiftSymmetric`, `node cli/gen.ts SEED --colonies N`); `docs/MATCH.md`
- `src/core/trace.ts`  the official dump format: `frameLines()`, `dumpChunks()` exporter, `parseDump()`, `mergeDumps()`, `compareDump()`; `node cli/trace.ts export|compare`; `docs/TRACE.md`
- `src/core/replay.ts` `createReplay()` (hash checkpoints every 1,000 rounds, keyframes every 2,000, `seek`), replay descriptor `record()`/`verify()`; `docs/REPLAY.md`
- `src/core/sim.ts`    `createSim()`, canonical state stream `snapshot()`/`restore()`, `hash()` = FNV-1a of it; rulesets `CLASSIC` (the task, exactly) and `TINYMINDS` (carry two,
  direction/payload). v1: two colonies, no scare rule, no drop on blocked move
- `web/`               the pages: `workshop.html` + `workshop.ts` (canvas viewer, `sim-worker.ts`, `engine.ts`, `colonies.ts`: 2 to 26 colonies) `arena.html` + `arena.ts` (compare brains on many worlds: `evaluate.ts`, `pool.ts` and the batch Worker, `gameview.ts` to watch any game) and `maps.html` + `maps.ts` (the map designer: `mapedit.ts`, `maplib.ts`); shared: `project.ts` (the saved project), `nav.ts`, `replay-controller.ts` (the replay loop of both viewers: one Worker, one request in flight, queued seeks; tested without a DOM)
- `src/`              also the numbers behind the Arena, each with a CLI: `headtohead.ts` (`cli/tourney.ts`), `league.ts`, `sweep.ts`, `fairness.ts`, `series.ts`, and `watch.ts` (a game as the viewer needs it); see `docs/MATCH.md`
- `src/lang/`         rules compiler (levels 1-2, trail kit): `compileRules(text)`; `node cli/rc.ts FILE.rules [--asm | --ant] [--fire-counts]`; see `docs/RULES.md`
- `docs/STEALING.md`  nest stealing, measured twice (against the original and the retuned trail ant); the Keeper template
- `docs/TUNING.md`    the kit's other chances (sidestep kept, dead-end eating now always); the shipped ant beats the original 73-0-7
- `docs/EXPLORE.md`   exploration persistence: `explore N`, the sweep that moved the default from 1-in-5 to 1-in-64
- `src/lang/script.ts` level 3: the structured script (define/macros, then/else, loop, repeat, choose, labels) -> flat assembly: `compileScript(text)`; `node cli/rc.ts FILE.script [--asm | --ant]`; see `docs/SCRIPT.md`
- `src/lang/templates.ts` level 0: templates, sliders, role mix -> rules text; `node cli/personality.ts --template trail --mix 70/20/10`; `web/personality.ts` the controls
- `src/lang/highlight.ts` syntax colours for the brain editors: `tokenize(text)` / `segments(text)` for rules, scripts and assembly (flat .asm and official .ant share one tokenizer); `web/highlight.ts` lays them under the textarea (Chrome tested)
- `web/brain.ts`      what the workshop shows under an editor (size, lint, errors), the explain-why rows, and `whereIs`/`traceRows`: a pc pointed back at a rule or source line (click an ant to follow it)
- `cli/tourney.ts`    `node cli/tourney.ts A B C [--seeds 20] [--symmetric] [--jobs 4]`: round-robin, both colours, 2/1/0, standings with intervals, pairwise matrix; `--json` saves a run, `--merge RUN.json ...` puts runs on other seeds together as one (a long tournament in shards)
- `cli/replay.ts`     `record`, `verify`, `seek` replay descriptors (JSON: inputs + hashes)
- `web/projectfile.ts` the project file (brains, seed, Rules, map, version histories in one JSON file): the workshop's Export/Import project buttons; `docs/PROJECT.md`
- `cli/tune.ts`       `node cli/tune.ts BRAIN --vs REF [--state FILE --budget 240]`: hill climb over a generated brain's sliders against one reference, fresh worlds each step, confirmed on unseen worlds (`docs/TUNING.md`); `src/tune.ts`
- `cli/eval.ts`       `npm run eval -- --ant FILE [--rules R]` (any brain format): food home, time to 25/50/90%, carrier statistics over generated worlds; `--vs` plays two brains and counts the packets each steals from the other's nest (`docs/STEALING.md`)
- `ants/`             hand-designed trail ants (generators + generated `.asm`; results in `docs/TRAILS.md`) and the same ants as `.rules`
- `bench/run.ts`      `npm run bench`: rounds/s and ns per ant-round for four workloads; `--gate 3` compares with `bench/baseline.json` (`--write` refreshes it)
- `scripts/lint-core.ts`  core/ is integer-only: no `/`, Math.random, Date or float literals
- `oracle/ref.py`     second implementation in Python (stdlib only), written from the reference text; `test/crosscheck.test.ts` compares state hashes
- `spec/micro-tests.json`  language-neutral micro-tests (expected values worked out by hand from the reference); `test/micro.test.ts` and `oracle/micro.py` run them
- `test/refdemo.test.ts` runs the demo simulator inside `reference.html` against the core, round by round
- `testlib/ref-sim.ts` literal transliteration of the task pseudo-code: oracle for the fuzz test

Module Workers need http(s): use `npm start`, not file://.

## Play it on GitHub Pages

1. Push to a GitHub repo whose default branch is `main`.
2. Settings -> Pages -> Build and deployment -> Source: **GitHub Actions**.
3. Every push to `main` runs `.github/workflows/ci.yml`: tests, `npm run check`, then deploys `dist/`.
4. Play at `https://<user>.github.io/<repo>/`; the spec is at `.../reference.html`.

All URLs are relative, so a project site works. In the workshop, **Copy link** puts both brains, the seed and the current round's state hash in the
URL fragment (never sent to a server); anyone opening it gets the same match, re-run to that round and checked against the hash. The slider and arrow keys seek. Edits are also kept in the browser's
local storage.
Defaults: Classic rules only in v1, seed 12345 (Randomize button in the workshop).

Official trace: rounds 0-10,000 of tiny.world x sample.ant match the task's own dump line for line (`docs/TRACE.md`). Level 3 (the structured script) is in `docs/SCRIPT.md`. Not yet: skills beyond the trail kit, the Academy UI.
