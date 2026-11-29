# The ladder: every shipped brain against every other

A static Hall of Fame: a round-robin of the brains in `ants/`, the Keeper and the Raider, so that a new brain can be put next to them. It is a
measurement, not a rule, and it is not kept up to date by itself: rerun it when a brain or the simulator changes (`docs/MATCH.md` has the
tournament rules, `docs/TRAILS.md`, `docs/RULES.md` and `docs/STEALING.md` the brains).

```
node cli/personality.ts --template keeper > keeper.rules
node cli/personality.ts --template raider > raider.rules
node cli/rc.ts ants/starter.script --ant > starter.ant
for from in 1 3 5 7; do   # a shard of two worlds is about 2.5 minutes on one core
  node cli/tourney.ts keeper.rules ants/trail.rules ants/crumb.asm ants/crumb-scout.asm ants/trail.asm ants/scout.asm \
    ants/forager.rules starter.ant raider.rules --symmetric --seeds 2 --from $from --jobs 4 --json > shard-$from.json
done
node cli/tourney.ts --merge shard-1.json shard-3.json shard-5.json shard-7.json
```

Nine brains, every pair on 8 point-mirror worlds (seeds 1 to 8), once from each hill, 100,000 rounds: 16 games a pair, 576 games, a game
2 points for more nest food, 1 for a tie, 0 for less. The same results come out of any `--jobs` and of any split into runs of fewer seeds
(this table was made in four runs of 2 seeds and put together with `--merge`; the four `--json` runs are in `docs/data/ladder/`). A pair's games do not depend on who else plays: the 28 pairs of
the eight brains of the first version of this ladder (before the Raider) came out the same, cell for cell.

```
 # brain            points   W   D   L   food +/-  score% [95% interval]
 1 raider.rules        238 119   0   9  +37195     93.0  [89.2, 95.5]
 2 keeper.rules        226 113   0  15  +29632     88.3  [83.8, 91.7]
 3 trail.rules         186  93   0  35  +26908     72.7  [66.9, 77.8]
 4 crumb.asm           164  82   0  46  +14934     64.1  [58.0, 69.7]
 5 trail.asm           138  69   0  59  +9093      53.9  [47.8, 59.9]
 6 crumb-scout.asm     100  50   0  78  -9083      39.1  [33.3, 45.2]
 7 scout.asm            68  34   0  94  -14044     26.6  [21.5, 32.3]
 8 forager.rules        32  16   0 112  -46970     12.5  [9.0, 17.1]
 9 starter.ant           0   0   0 128  -47665      0.0  [0.0, 1.5]
```

Points the row brain took from the column brain, of 32 (16 games of 2 points), in the order of the table above:

| | raider | keeper | trail.rules | crumb | trail.asm | crumb-scout | scout | forager | starter |
|---|---|---|---|---|---|---|---|---|---|
| raider.rules | - | 22 | 32 | 24 | 32 | 32 | 32 | 32 | 32 |
| keeper.rules | 10 | - | 28 | 32 | 28 | 32 | 32 | 32 | 32 |
| trail.rules | 0 | 4 | - | 26 | 30 | 30 | 32 | 32 | 32 |
| crumb.asm | 8 | 0 | 6 | - | 24 | 30 | 32 | 32 | 32 |
| trail.asm | 0 | 4 | 2 | 8 | - | 28 | 32 | 32 | 32 |
| crumb-scout.asm | 0 | 0 | 2 | 2 | 4 | - | 28 | 32 | 32 |
| scout.asm | 0 | 0 | 0 | 0 | 0 | 4 | - | 32 | 32 |
| forager.rules | 0 | 0 | 0 | 0 | 0 | 0 | 0 | - | 32 |
| starter.ant | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | - |

Wins by hill: first 289, second 287 (an even split, as it should be on point-mirror worlds).

**The brains**

* `raider.rules`: the Level 0 Raider (trail-layer whose empty ants, with no trail of their own to follow, follow the foe's trails; `docs/STEALING.md`,
  "Following the foe's trails").
* `keeper.rules`: the Level 0 Keeper (trail-layer that settles on its pile after two free deliveries, 1 time in 10; `docs/STEALING.md`).
* `trail.rules`: the compiled trail-layer, the default of Level 0 (`docs/RULES.md`, `docs/TUNING.md`).
* `crumb.asm`: the hand-made breadcrumb ant (parent pointers) with a food trail; `trail.asm`: the mod-3 gradient ant with a food trail
  (`docs/TRAILS.md`).
* `crumb-scout.asm` and `scout.asm`: the same two without the food trail, "scouts" (`gen-crumb.ts` and `gen-trail.ts --no-food-trail`).
* `forager.rules`: the level-1 forager, six rules and no kit; `starter.ant`: the 16-state example ant of the task text
  (`ants/starter.script`, compiled with `rc.ts --ant`).

**What it shows**

* The order agrees with the other documents: the Raider and the Keeper are above the plain trail-layer (the Keeper 14 wins and 2 losses of 16, 28 points of 32
  here; 118-0-42 over 160 games on contest worlds in `docs/STEALING.md`; the Raider 16 wins of 16 against it, 69-11 over 80 games in `docs/STEALING.md`), the
  compiled trail-layer above the hand-written ants (`docs/RULES.md`), the breadcrumb ant above the mod-3 ant (24 against 8 points, as in `docs/TRAILS.md`), and
  every food-trail ant above its scout.
* **The Raider is first, and lost 6-74 against the trail-layer before** (when it headed for foe nests). Against the Keeper it took 22
  of 32 points (11 wins of 16) here, and 146-2-92 over 240 games on 120 mirrored worlds in `docs/STEALING.md` (61.3%; per world 0.613, 95% interval 0.546 to
  0.679): the Raider is ahead of the Keeper. The order is not a straight line: the hand-made breadcrumb ant `crumb.asm` took 8 points from the Raider and none from
  the Keeper, and the compiled trail-layer took none from the Raider and 4 from the Keeper.
* Neighbours in the table are 12 to 40 points apart (of 256 possible). The closest are the Raider and the Keeper (12) and the compiled trail-layer and `crumb.asm`
  (22); `crumb.asm` and `trail.asm` are 26 apart, 24 against 8 points head to head; the last three brains lose almost every game against everyone above them.
* Not shown: games of more than two colonies (`docs/MATCH.md`, the league), other worlds than the point-mirror ones, other rulesets than Classic, and any brain
  that is not in `ants/` or a template (the Keeper's other settings, the squads of `docs/STEALING.md`).

Limits: 8 worlds (the Raider against the Keeper rests on 120 worlds in `docs/STEALING.md`: 8 worlds alone would not order two brains 12 points apart). The 95% intervals treat games as independent, and the two games on a world (one from each hill) are not, so they are a
little too narrow; the Keeper's lead over the compiled trail-layer is 14 games to 2 head to head, and the order of the middle brains rests on margins of
a few games.
