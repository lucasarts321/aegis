# Written before any result of this round (2026-12-24)

Data roles

- A: difficulty 5, days <=1217. All earlier values were fitted here.
- B: difficulties 1-4 and 6, days <=1217 (about 213,000 games). Never used by the item or augment values.
- C: difficulty 5, days >1217. Already used as a test twice. No longer counts as unseen.
- S: difficulties 1-4 and 6, days >1217 (about 9,700 games). Sealed. Opened once, at the very end, with everything frozen.

Round 1: do the augment and item values fitted on A hold on B?

- Better means: slope against real wins significantly above 0 (z > 3), with both placebos (win chance before, team-mates' accounts) small: slope under a quarter of the win slope.
- Usable means: slope at least 0.5. Under that the values are shrunk by the slope or dropped.
  Round 2: refit on A+B, augment x first souvenir and augment x hero pooled.
- Judge: gain on the other half of the games (cross fit). A new term stays only if it raises the gain in both A and B.
  Round 3: planner changes (augments, lives, rerolls, early shops).
- Judge: replay valued by the half that did not decide, with parts on sale. A change stays only if it is better at priors x1 and x3 and does not add plans that break the maintainer's rules on the 39 saved shops.
  Final: open S once. Report whatever it says.

## Round 1 result

B, never used before: items slope 0.86 +-0.07, augments 0.83 +-0.12 (z 13.5). Placebo on win chance before: -0.11 and -0.14. Passed.

## Round 2 so far

Augments: ability x first souvenir helps in A and B. Augment x owned item, x stage, x effect type do not: left out.
Items: first souvenir, hero x stage and owned item pairs each help in A and B: kept.
AI opinion (outcome blind, from texts): gains A 43.1 -> 45.2, B 52.7 -> 56.3 with fit and augment score of the larger model. Kept under the rule above.
Item values cleaned of anything predictable: slope 0.73 +-0.07 (A), 0.76 +-0.05 (B), placebos 0.
Correction: 23 augments (shard and scepter abilities, and similar) are only offered to runs that already have something, and those runs were already ahead. The lottery treated them as open to all. Found with the placebo per augment (mean z^2 6.9 -> 1.7 once they are taken out). They get no measured value. Everything about augments is re-run without them.
Round 2 augments, final (gated ones out, misspelled ability names such as bushwack now joined to their ability, AI fit and score kept):

- Cross fit: A 1.05 +-0.16 (placebo +0.45), B 0.96 +-0.15 (placebo +0.15). With the predictable part of the luck removed: A 1.01 +-0.16, B 0.92 +-0.15, placebos 0.00 and 0.03, team-mates 0.
- Fitted on A only, tested on B: 0.89 +-0.14, placebo 0.15. Fitted on B, tested on A: 1.03 +-0.16, placebo 0.25. This replaces the 0.83 of round 1, which still had the gated augments in it.
- Level check: a roll that shows one more ability augment does not change wins (-0.25 +-0.51 per bought augment), so an average augment is worth about what its gold is worth elsewhere.
  Second correction: the slopes near 1 came mostly from one contrast, hero augments against relic augments, not from telling hero augments apart. Compared only among hero augments of the same rarity in the same shop, hero and first souvenir, the exported values reach a slope of 0.36 +-0.09 on the other half, and their average level (-2.9 net) is wrong: measured directly it is about 0 to 1. So the augment values are refitted in that cleaner design (rolls with one scroll, which one it is being luck).
  Written before the refit: tune prior sizes on fit half -> other half in A and B; a term stays only if the gain rises in both. Usable: slope at least 0.5 in both A and B with placebo under a quarter of it. Otherwise augments keep the 1.14 rule.
  Refit result (augfit.mjs, prior sizes 2,1.5,1.5,2,0,2; AI score dropped, AI fit kept): cross fit gain A 110 / B 146 (before about 32 / 33 in the same unit), slopes 1.07 +-0.19 and 0.94 +-0.14, placebo 0.00. Fitted on A tested on B 0.68 +-0.11, B on A 0.99 +-0.20, days after 1217 on difficulty 5 1.35 +-0.70. Passed. Augment x stage, x rarity and level x round do not help in both: left out.
  Round 3, replays with loose parts and one loose augment on sale (runs-all.mjs, 1,540 runs, difficulty 5): the level of an average augment is uncertain by about 0.5 points, so the judge was run at 0, -0.5 and -1. Margin tried in the planner: 0, 0.5, 1. New minus 1.14: margin 0 gives 2.42/1.69/0.96, 0.5 gives 2.15/1.75/1.36, 1 gives 1.69/1.65/1.62. Taken: 0.5, which does not lose on augments at any level. Current 1.15 is at 1.08/1.04/1.01.
  Round 3 final: item pairs count for 0.6 (same replay score, calmer plans); an augment that does not feed the build needs 0.5 more. Fresh seed, 1,980 runs: new minus 1.14 = 1.87 / 1.72 / 1.56 (+-0.2, luck of the runs only) at judge level 0 / -0.5 / -1. Early 0.4-0.5, mid 0.5, late 0.7-0.9. Lives and rerolls keep the 1.14 rule: nothing in the records measures them without bias.
  Frozen here. Next: S, once. Expected if all is well: items slope 0.5-1.1, augments slope 0.4-1.1 with wide intervals (9,700 games).

## Sealed set S, opened once at commit 19084d9

Items as shipped: slope 1.09 +-0.27 (z 7.8), placebo +0.10. Augments: slope 0.89 +-0.72, placebo +0.03. Both agree with the earlier sets. On its own the augment result is weak: the set is small.
