# Page tests (`test-ui/`)

The three pages (Workshop, Arena, Maps) are tested in jsdom, with `node:test`, as part of `npm test` (`npm run test:ui` runs only these;
about 25 s). Two dev dependencies, `esbuild` and `jsdom`, are why: nothing else needs them, and `npm ci` installs them from the lock file.

## How
`test-ui/host.mjs` bundles `web/PAGE.ts` with esbuild (`import.meta.url` defined), runs it in a jsdom window made from `web/PAGE.html`, and gives
the page a `Worker` fake whose replies come from the **real engines** (`web/engine.ts` for replay, `web/batch-engine.ts` for games): a fake
that only records messages hides replay bugs. Canvases are stubs that count calls; `matchMedia`, the clipboard and the compression streams are
filled in. A test opens a page with `openPage('workshop' | 'arena' | 'maps', { storage, hash })`: `storage` fills localStorage first (the
saved project is how the Arena and Maps get their input), `hash` is a share link. Helpers: `$` (by id), `set`/`pick` (set a value and fire
`change`), `wait`, `key`, `sent(type)` (every message sent to a Worker, in order), `stored(key)`.

**Waiting.** No page test waits a fixed time. A fixed wait passes or fails with the speed of the machine: the project patch's tests passed on the machine that
built it and failed in CI, because a notice written to the status line survived the wait there and was overwritten by the next replay frame here. Instead:
`await p.idle()` returns when nothing is in flight (no Worker message, no page timer shorter than a second, no animation frame; three timer ticks in a row), so
the state it then sees is the state after every consequence of the action, on any machine; `await p.wait(condition)` waits for a condition; `p.pick(select, value)`
sets and settles. A replay that is playing never settles: pause it first (`idle()` then fails, naming what is in flight). Set `ANTWAR_UI_JITTER=25` (or run
`npm run test:ui:jitter`, which CI does too) and every Worker message is delayed 0 to 25 ms at random (`ANTWAR_UI_SEED` picks the sequence), in the order of one
Worker, as a real Worker keeps it: a test that depends on timing fails. `host.test.mjs` tests this waiting itself. Checked: the original, unfixed notice code fails
the same two tests on every run with `idle()`, with or without jitter.

| file | covers |
|---|---|
| `maps.test.mjs` | strokes with the point mirror and tiles, the live checks, undo/redo, generators and their errors, library, import, hand-off to the workshop, resize, library thumbnails, the mirror tools and the fairness test |
| `workshop-world.test.mjs` | the example-world picker follows the map, brains kept across colony counts, the Rules choice, the saved project, "Chart this match" (one game and the mean of several with a band) |
| `workshop-replay.test.mjs` | play, pause, step, seek, keys, following an ant, the share link (loaded verified in a fresh page), heat map, debugger |
| `host.test.mjs` | the waiting itself: `idle()` waits for late messages and short timers, refuses a page that never settles, jitter keeps a Worker's message order |
| `workshop-project.test.mjs` | Export project (the Blob is caught: jsdom makes no download), Import project: the editors, seed, Rules, map, versions merged, the brains replaced kept, bad files refused, the round trip |
| `workshop-brains.test.mjs` | versions and diff, the personality panel (the Keeper's dose follows the colonies) |
| `arena.test.mjs` | tabs, head to head with the docked viewer, league, sweep (reference and league) |

Each test was checked by breaking the page code it covers (the test then fails).

## What jsdom cannot see (a look in a real browser, about 10 minutes)
`getBoundingClientRect` and `clientWidth` are zero, nothing is painted, there is no layout, and no real Worker. So check by eye, in Chrome
(then Firefox and Safari):

- Workshop: the highlight overlay while typing and scrolling; every entry of each example picker; play, pause, seek and the keys; follow an
  ant, the heat map, a break on a rule; versions (save, diff, restore).
- Arena: run each tab with small numbers; Watch a game; the Workers box.
- Maps: draw with the mirror and with tiles; read the checks; Play in the workshop; the fairness test.
- Export project downloads a file (the name, the save dialog) and Import project… opens it (the file picker); jsdom only catches the Blob.
- Dark mode, a narrow window, and that the pointer lands on the cell it is over.
