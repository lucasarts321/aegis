# Souvenir decisions and special offers

## What other Hoodwink players chose with Seed Repeater

Each line compares players offered the named souvenir and the random augment in the indicated round. The numbers are wins and round 15 losses only. The third choice, other gear, teammates and player experience can differ. Counts from different lines overlap, especially when players take the random roll. Do not add the rows or use these shares to estimate a causal advantage.

| Offer          | Round | Took souvenir, W / L | Took roll, W / L |
| -------------- | ----: | -------------------: | ---------------: |
| Side Gunner    |     4 |              53 / 38 |          93 / 59 |
| Slyrak’s Heart |     4 |              50 / 36 |          90 / 56 |
| Bandit’s Net   |     9 |               15 / 4 |         145 / 67 |
| Unicycle       |     9 |                1 / 0 |         105 / 71 |

Only 19 comparable players selected Bandit’s Net and one selected Unicycle. The coach uses direct game interactions and logged investment for the ranking. For example, with Bandit’s Net already owned, Scurry trees from Conifer Caltrops become Bushwhack mines. That combination beats the Legendary roll in a separate test. With Seed Repeater already owned, a confirmed positive Acorn Shot upgrade changes the Conifer comparison.

## Source and verification

The [DC Build Brain replay archive](https://github.com/madonchik123/dc-build-brain/releases/tag/dc-brain-rows) supplied the underlying dialogs. The release covers 707 unique verified batches, 137,981 matches and 551,924 player builds. See [the import rules](replay-data.md). From the project folder run `node scripts/reward-book.mjs` to rebuild `public/rewards.json` from the database and checked batches. Run `node --test tests/reward-book.test.mjs` to verify it.

The paired sample uses known opening souvenirs and a single explicit three-card reward dialog with a matching observed choice. It requires recorded shop rounds through that decision, excludes known extra souvenir acquisitions and requires an explicit round 4 roll for round 9 comparisons. The source names the option as a souvenir augment. The app compares the Rare card to round 4 and the Legendary card to round 9. Recorded visits include 336,819 at round 4 and 150,326 at round 9. Of 28,761 comparisons with an observed choice on each side, 4,009 have at least ten on both sides. All 31 heroes have some coverage.

The NPC summaries count recorded dialogs. A single-option dialog may only be present after a player accepts it. These records cannot establish the chance of an encounter. Round ranges and tool effects were cross-checked against the installed Valve localization and game data, the [NPC guide](https://midwaymadness.org/npcs) and the [augment reference](https://midwaymadness.org/augments). The player selects the NPC and confirms the host item, prices and socket details. The adviser never sends commands to Dota.
