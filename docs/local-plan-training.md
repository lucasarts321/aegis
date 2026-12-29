# Planning the whole run (since 1.15)

Until 1.14 every shop was scored on its own with hand-made rules. This version plays the coming shops forward on the computer and keeps the plan that ends best. No live AI is involved.

### How it works

- **What a purchase does.** Shops are random, so some players are offered a card and others in the same spot are not. Comparing how both groups finish gives the effect of the card itself, not of the kind of player who buys it. Each card has a value by stage, by hero and by how much of it is already owned.
- **What will be on sale.** The shop's draw was fitted as well. It depends on hero, stage, gold, owned parts and what was shown before.
- **The search.** For every set of cards that can be paid for, and every card worth pinning, `src/run-plan.ts` plays the remaining shops 48 times with the same luck.
- **What stays in charge.** The older rules go first and claim their gold: augments for the first souvenir, lives, Eul's and special tools. Cheap items still need a reason and limited offers are never saved for.

The data is 351,000 results on all six difficulties up to 2026-12-22. The app only carries `src/run-model.json`, 260 KB.

### Third round: augments, first souvenirs and owned items

This round supersedes the results further down where they differ. The goals were written before each step in `docs/run-planner-protocol.md`.

- **Items** now also depend on the first souvenir, on the hero at that stage, and on each item already owned.
- **Augments** have measured values: one for the augment, one for its ability beside the first souvenir, and one for how many the ability has already. The third one on an ability is worth clearly more than the first. An AI read the ability and souvenir texts once, offline, and rated how well they fit. That helped a little on unseen games, so it is part of the table. It cost $2.64.
- **Loose augments** compete with items for the same gold. One that does not feed the build has to be clearly good.

| Check (1 = exactly right)                                        | Items       | Augments    |
| ---------------------------------------------------------------- | ----------- | ----------- |
| Learned on Puppet King, tested on the other five difficulties    | 0.86 ± 0.07 | 0.67 ± 0.11 |
| Learned on the other five, tested on Puppet King                 |             | 1.00 ± 0.20 |
| Newest Puppet King games (used as a test before)                 | 0.88 ± 0.19 | 1.30 ± 0.68 |
| Newest games on the other five, sealed until everything was done | 1.09 ± 0.27 | 0.89 ± 0.72 |

The first cell is for the older item values, before first souvenirs and owned items were added.

Two mistakes were found and fixed on the way:

- 23 augments, such as Hunter's Boomerang, only appear for runs that already have a Shard or something like it. Those runs were ahead before the shop. They get no measured value and keep the 1.14 rule.
- The first version of the augment values mostly told hero augments from souvenir augments, not good hero augments from bad ones. Among hero augments alone it reached 0.36. The current one compares shops that show one augment, for the same hero, first souvenir, shop, rarity and win chance.

1,980 archived runs were replayed with whole cards, loose parts and one loose augment on sale. The values that judge come from games the planner did not learn from.

| How much an average augment is worth | 1.15 before this round, minus 1.14 | 1.15 now, minus 1.14 |
| ------------------------------------ | ---------------------------------- | -------------------- |
| As measured                          | +1.1 ± 0.1                         | +1.9 ± 0.2           |
| Half a point less                    | +1.0 ± 0.1                         | +1.7 ± 0.2           |
| A full point less                    | +1.0 ± 0.1                         | +1.6 ± 0.2           |

These are points of win chance for a whole run. The ranges only cover which runs were drawn, not mistakes in the values that judge, so the real uncertainty is larger. In the first three shops the gain is about +0.4 to +0.5. About 1,000 gold less is left at the end, which is not counted.

What stays unproven:

- What an average augment is worth is only known to about half a point.
- Augments on parts are not recorded. They are valued like the same augment on its own card.
- Item pairs are the thinnest part, so they count for 0.6 of what was measured.
- Lives and rerolls keep the 1.14 rules.

### Is the measurement sound?

| Check                                                                                         | Result                                    |
| --------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Item values against wins, on the half of the games that did not make them (1 = exactly right) | 0.87 ± 0.08                               |
| The same on 8,032 newer games, never used for fitting                                         | 0.77 ± 0.29                               |
| Item values against the win chance before the shop opened (must be 0), newer players          | -0.04 ± 0.12                              |
| Augment values, unseen half                                                                   | 0.95 ± 0.19                               |
| Augment values, newer players                                                                 | 0.22 ± 0.64, not proven                   |
| Cards predicted at 28 to 43% to turn up within three shops, newer players                     | 33 to 48% did, so it is a little cautious |

Augment values were therefore not used at that point.

### Second test, December 22 to 24

6,159 games were downloaded after the model was finished. None had been used before, and nothing was changed after seeing them.

| Check                                                                 | The 6,159 games | With the 8,032 above          |
| --------------------------------------------------------------------- | --------------- | ----------------------------- |
| Item values against wins (1 = exactly right)                          | 0.72 ± 0.33     | 0.77 ± 0.22                   |
| Augment values against wins                                           | 0.46 ± 0.76     | 0.34 ± 0.49, still not proven |
| Item values against the win chance before the shop opened (must be 0) | -0.17 ± 0.13    | -0.11 ± 0.09                  |
| Item values against teammates' account upgrades (must be 0)           | 0.00 ± 0.03     | -0.01 ± 0.02                  |

The third row is slightly off. The cards the model likes went a little more often to runs that were already behind. Fitting the offers again with the new games included left it at -0.15 ± 0.14. The win test already subtracts the chance before the shop, so this does not raise the item result, but the offer model is not perfect.

By stage the item values are clear in the middle (0.63 ± 0.51) and late shops (1.05 ± 0.52). Early shops alone are not proven on these games (0.26 ± 0.79).

### Against 1.14

Archived runs were played again shop by shop with the cards and income those players had. Each planner kept its own gold and gear. The values that judge come from the half of the games the planner did not learn from. Points are points of win chance for a whole run.

| Judge                                  | New minus 1.14, items bought |
| -------------------------------------- | ---------------------------- |
| Same caution as the planner            | +0.9 ± 0.4                   |
| Less caution                           | +1.1 ± 0.8                   |
| Hardly any caution, so nearly unbiased | +1.2 ± 1.0                   |

The new plan also leaves about 900 gold less unspent at the end. Counting that gold at 1 point per 1,000, an assumption, the total is about +1.8, and +1.9 on runs from the newer days.

On 39 recorded shops 22 plans are unchanged and no plan is impossible. The slowest took about 50 ms.

### Correction: parts under the cards

The replay above sold whole cards only. A real shop also sells the parts under each card, and there the first 1.15 build was much worse than it looked. At level 14 with 5,200 gold it bought five loose parts and skipped Crimson Guard. The planner had not chosen them. It only knows whole cards, wanted to keep the gold, and the older rules then spent it on parts.

4,004 runs were replayed with the parts on sale. A finished card gets the full credit for its parts, which is the reading kindest to buying parts.

| Version                                | Minus 1.14, items bought | With unspent gold at 1 point per 1,000 | Mid shops with loose parts |
| -------------------------------------- | ------------------------ | -------------------------------------- | -------------------------- |
| Parts allowed only for the pinned card | +0.5 ± 0.3               | +0.9                                   | 33%                        |
| Parts only with a reason               | +0.8 ± 0.3               | +1.5                                   | 0.2%                       |

The second row is what 1.15 now does. A loose part needs a strong augment for the build or, early on, a stat the hero is low on. In the last shop leftover gold may still go into parts. With less cautious judges the gain is +0.5 ± 0.9 and +0.1 ± 1.5, so its size is uncertain. If parts are worth nothing until the card is finished, the first 1.15 build was only about 0.4 points better than 1.14, unspent gold included.

In recorded games gold put in loose parts did no better than gold kept, at an equal state before the shop: 0.6 against 0.7 points per 1,000 in the middle of a run. Under 0.2% of real shops ended with four or more new loose parts.

A second flaw showed up on the way. With 2,500 gold, three free slots and a card within reach, the planner said to buy nothing in 15% of mid shops. Players who did that ended 3 points below their chance before the shop, against 0.5 above it for a finished item. Part of that is who those players are. Now it buys the best card there unless every one is poor for the hero, which leaves 3% and costs nothing in the replays.

### Early shops

The first three shops were not proven on their own by the second test, so 4,004 archived runs were played with a third version that follows 1.14 there and the planner afterwards.

| Judge                       | Planner minus 1.14, first three shops only | Planner everywhere minus the mixed version, whole run |
| --------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| Same caution as the planner | +0.07 ± 0.15                               | +0.17 ± 0.14                                          |
| Less caution                | +0.19 ± 0.27                               | +0.30 ± 0.29                                          |
| Hardly any caution          | +0.37 ± 0.45                               | +0.46 ± 0.48                                          |

There is no sign that 1.14 is safer early, so the planner is used in every shop.

### Tried and dropped

- Nudging the 1.14 scores instead of following the plan. It kept about a quarter of the gain.
- Values for item with first souvenir, and for hero by stage. No better on unseen games.
- Leaving close calls to the old rules everywhere. It cost about 0.3 points, so this only applies to finishing something already started.
- Paid rerolls. The simulation puts one at roughly 0.2 to 0.5 points before the fee. That is a simulation only, because nobody rerolls at random, so the 1.14 rule stayed.

### Limits

- A gain of one or two points can't be seen in a handful of runs.
- The replay offers whole cards without augments, because the archive does not say which augment a part carried. It assumes other cards would have been offered no matter what was bought.
- Lives are not random either. Their rules are unchanged.
- The way the plan spends was tuned on the same archive the replays use. The newer days were not used for tuning.

### Running it

The scripts in `scripts/run-plan` expect a working folder with the archive beside it: `extract`, `prep`, `abil`, then `build.sh` and the programs `value pre`, `offers` (also with `LITE=1`), `cause` and `aug`, then `export`. `simcheck` tests the draw, `runs` plays whole runs, and `cause runs` and `cause final` judge them. Everything fits in a few minutes.

# One build per run: 1.11

A lost Gyrocopter run asked for something else in almost every shop, starting with a 5,250 gold Monkey King Bar at 264 gold. Every shop was scored from scratch, the goal was the best card out of reach, and only final gear had been learned.

### What changed

- `scripts/puppet-path.mjs` learns from 48,729 won Puppet King games, for all 31 heroes: the ability winners build with each first souvenir, the augments they take on that build, the cards they invest in early, midway and late, and what they finish with. The totals are in `src/build-path.json`.
- The first souvenir sets the build. Two augments for another ability switch it.
- Goals are what winners of that build finish with, so they stay put between shops. Anything to save for must be within about one shop's income.
- Augments outside the build stay below the buying line, apart from those the first souvenir names.
- On the first souvenir screen a hero's own souvenir wins a close call. A shared one needs to do about 3 points better, unless the hero's own ones are weak.

### Results

Tables learned from games up to 2026-12-18, tested on winners' shops from later games.

| Test                                               | Old   | New   | Chance |
| -------------------------------------------------- | ----- | ----- | ------ |
| Top ranked card is one the winner put gold in      | 34.6% | 55.6% | 25%    |
| Card the winner chose ranks above one they skipped | 61.6% | 76.4% | 50%    |
| Top ranked augment is one the winner took          |       | 77.8% | 44.5%  |

The first two rows cover 2,955 shops, the last one 23,121. The augment row tests the learned table alone; without following the run it scores 68.2%. The shipped table then uses all games.

On 39 recorded shops 18 plans are unchanged and no plan is impossible.

### After the first live run

A Spirit Breaker run with Old Pebble showed that items were still ranked without their augments. Glimmer Cape won twice because it finished a Shawl and gave magic resistance, while Old Pebble's own augments on Vanguard and Armlet parts were not recognized as the souvenir's.

- A part is worth more with an augment for the first souvenir or the build, by rarity. A finished item counts the augments on its missing parts. The rarity follows from the price: 250, 500, 800 or 1,200 gold above the part's own price in `src/part-costs.json`.
- That sum also exposes an augment that was not read, and the plan names the card.
- Limited Time Offers are never a goal. Any other goal is pinned, because the next shop replaces the rest.

Public games do not record the augments on parts, so their worth follows from how readily winners take the same augment as a card of its own. The unseen shops test covers items only. It now gives 54.7% and 76.2%. The saved shops of that run are in `tests/combo.test.mjs`.

### Hero and item stats

Aegis adds up what the hero, its level and its items give, and compares it with public runs. All 31 heroes have targets.

- `src/hero-stats.json` holds the base stats of all 31 heroes and what 222 items add. `scripts/stats/game.mjs` reads them from the local Dota files. The event's own item values win over the normal ones.
- `src/stat-targets.json` holds the targets. `scripts/stats/targets.mjs` learns them from public Puppet King runs, 5,833 for Oracle up to 36,672 for Sniper, comparing runs with the same level and gold. A stat counts only if being low in it goes with losing in both halves of the runs.
- Spirit Breaker: only armor counts all run long, health up to level 8. More health or damage later did not go with winning.
- Hoodwink: health and damage count all run long, armor and attack speed up to level 16.
- Magic resistance items went with winning, at some levels at least, for nine heroes: Bex & Bogg, Crystal Maiden, Dark Seer, Keeper of the Light, Largo, Mars, Techies, Timbersaw and Venomancer. For fifteen they made no real difference at any level, so there they earn no protection points. For the rest, or at levels where the runs can't tell, nothing changed.
- Runs with an item that hits whole waves (Maelstrom, Mjollnir, Gleipnir, Radiance, Battle Fury, Shiva's Guard, Dagon) won 2 to 5 points less often at the same level and gold, also when no teammate had one. So there is no wave rule.
- Axe has no stat that counts, so Aegis never calls one low for it.
- The sum leaves out augments, souvenirs and account upgrades. So a gap is only claimed from a number the game shows: health from the live feed, the rest from the screen. A green bonus of one digit can't be read, and then that stat stays quiet.
- A gap adds at most 12 points to an item that closes it. In 44 replayed shops it changed some scores but no plan.
- The first souvenir's total, such as the Seed Repeater chance, assumes the game adds the augments up. That is not confirmed.

## First live run on 1.15

A lost Dawnbreaker run that reached the last boss on Puppet King, compared with 9,379 public Dawnbreaker runs that got as far.

- Gear after the last shop was worth 11,840 gold. Winners had 20,180, runs that lost at the last boss 18,796.
- There were 16 deaths before the last boss. Winners had 5. Runs with 12 to 15 won 26%.
- The final gear had no damage item. At similar gold and lives, Dawnbreaker runs with three defence items and no damage item won 8.9 ± 6.3 points less than expected.
- That pattern does not show damage items cause wins. Being shown one more damage card, which is luck, moved wins by -0.70 ± 1.09 for Dawnbreaker runs without one. Over all heroes with two defence items and no damage item, a damage buy did as well as another defence buy (2.1 ± 1.0 against 2.2 ± 0.8 over the chance before the shop). The data gave no reason for a rule about damage items.
- Early spending on separate augments showed no clear effect over all heroes. For Dawnbreaker, more than 990 gold in the first three shops went with worse results (-5.9 ± 3.8 against -1.7 ± 0.4), from 536 shops only.

What changed: a pin for an augment on a part names the part. In the first three shops the look ahead no longer holds a card far out of reach unless a part of it is owned. Over 6,000 replayed runs this costs 0.04 ± 0.02 points. A shared first souvenir only beats the hero's own when its record is at least average, 3 points better and beyond its own noise. This follows the maintainer's rule. On newer games it changes 14% of screens, and there players who took the old pick won more (2.5 ± 1.2 against -0.5 ± 0.7), which may be the pick or who picks it.

The maintainer then chose a rule (`src/balance.ts`): with two finished defensive items and nothing that deals damage, one damage item comes before other gear, after spare lives. Heroes get attack or spell items by what their players own at the last boss. It is a judgement, because public games record no damage. Over 5,000 replayed runs it changed 243, and those came out 0.49 ± 0.21 points lower by the public record. It would not have fired in the lost run, where no affordable damage card appeared with a free slot after the second defensive item.

## Team roles

Should teammates' roles change the build? Checked on 137,981 public Puppet King games, allowing for how often each hero wins and for account upgrades. The roles are Aegis's own estimates.

| Team                     | Win rate against what its heroes suggest                        |
| ------------------------ | --------------------------------------------------------------- |
| One tank                 | 0.3 points higher, ±0.4                                         |
| Two tanks                | 0.0, ±0.5                                                       |
| Three tanks              | 2.7 points lower, ±2.2, and only clear in one half of the games |
| No tank                  | 0.9 points lower, ±0.8                                          |
| No boss-damage hero      | 1.1 points lower, ±0.7                                          |
| Three boss-damage heroes | 2.4 points lower, ±1.4                                          |
| One of each role         | 1.1 points higher, ±0.8                                         |

- At the same hero, level and gold, tankier builds won 2 to 4 points more often than damage builds. That held whether none, one or two teammates were built tanky. With three it is too close to call.
- Choosing the first souvenir by the teammates' roles did no better than choosing it by hero alone, on games it had not seen.
- So the shop has no new team rule. A role gap matters a little when picking heroes, not when buying items.

## Hero picking

What to suggest on the pick screen, from the same 137,981 games. `scripts/draft-book.mjs` fits one number per hero, one per pair of heroes, and the team's account upgrades, into `src/draft-book.json`.

- The hero matters most: about 50% for Legion Commander down to 24% for Spirit Breaker, at equal upgrades. Plain win rates hide part of this, because some heroes are mostly played on upgraded accounts. Legion Commander is 43% in the plain numbers.
- The order holds over time: the older and newer half of the games agree (r 0.93).
- Teammates matter a little. In games the model had not seen, the worst fifth of teams by pairs won 2.6 points less than their heroes suggest, and the best fifth 1.1 points more (±1).
- Aegis's four roles added almost nothing on unseen games, so the suggestion uses pairs instead of roles.

The game feed announces the pick screen but not the teammates, so `src/draft.ts` reads the row of portraits: free, picked by a teammate (gray) or not unlocked (padlock). It was checked on five frames of one real draft, 21 December 2026 at 3440 x 1440, with nothing misread. Portraits covered by a larger one are skipped until they show again. A hero that a teammate picked and this account has not unlocked may count only as locked. No example of that yet.

Heroes without a win come first, because only those count for Baby Roshan. A finished hero is named when it wins at least 4 points more often. These numbers show what goes together with winning, not what causes it.

## Pattern search

An open search on 137,981 public Puppet King games for what separates wins from losses. 1,645 patterns were tested on 60% of the games: 393 stood out, and 324 of those also held on the other 40%. Players were compared at the same hero, round, gold and account upgrades, and the strongest patterns again at the same level and deaths.

- **Fill the slots early.** At the same total gold after shop 3, players with five or six items won 2 to 5 points more than usual, and those with one or two 1 to 2 points less. They also died less in the next two rounds. It holds after every shop from 2 to 9, fading with time, and for 30 of 31 heroes after shop 3 (Invoker is the exception). What hurts is the empty slots, not the kept gold: with the same number of items, players who also kept gold did as well or slightly better.
- **Lives can wait until shop 5.** Counting a life as spent gold, players with no spare life after shops 2 to 4 did as well as the rest. From shop 6 on, having none cost about 2 points, 7 after shop 10 and 14 after shop 13.
- **One team item, not four.** One Vladmir's Offering, Ristul's Devotion or Pipe of Insight in the team went with 3 to 4 points more after shop 5. A Butterfly that early went with 8 points less. Allows for the team's heroes.
- **First skill.** Clear for some heroes only. Hoodwink: Acorn Shot 2 points up, Sharpshooter 12 down, Bushwhack 4 down. Sniper: Assassinate 9 up. Gyrocopter: maxing Rocket Barrage first 3 up, Homing Missile 9 down. Nothing clear for Spirit Breaker.
- **Characters.** Bashy's Glass Cannon beat the gold by about 3 points, the Life Broker's discount beat the gold by about 5, and buying at the Scroll Dealer beat the random augment by about 10. Skipping an offer isn't recorded, so these don't say when to walk away.
- **Account upgrades** say about as much about winning as the hero pick does. The files name them only by number.

### What the planner does with it

The rules are in `src/early.ts` and need the hero level, so a shop without one gets the old advice.

- The maintainer's rule: no random cheap items. Up to level 12, an item of at most 1,000 gold needs a reason: a strong augment for the build, a stat the game shows is low that it closes at least a quarter of, or a wanted item it goes into. A pinned item counts as wanted. Finishing something already owned, a first pair of boots and a finished item that wins for the hero are fine too.
- Spare gold fills up to five slots, but only with items backed by an augment or a low stat. Not for Invoker, and not near the final boss.
- These fillers never push a pinned or saved-for item to a later shop, counting on 700 gold between shops. Items the planner buys for their own worth can still do that, as before.
- Below level 8 it buys no paid spare lives, except one before a boss.
- Up to level 12, Vladmir's Offering, Ristul's Devotion and Pipe of Insight get 6 points, unless a roll for the first souvenir is on offer.
- Twelve heroes get one line on the first skill, up to level 6.

Of the 44 saved shops, 3 plans changed, all at level 6 or lower. In 12,000 made-up shops about 9% changed. Nothing was overspent, and first-souvenir augments taken went from 2,477 to 2,482.

### Antiques

The planner already knew all 31 antiques, and their recipes match the installed game files. `scripts/antiques.mjs` measures what each is worth to each hero at equal net worth, upgrades and deaths after shop 12, into `src/antique-lift.json`. A hero's own number, pulled toward the overall one, predicted 40% of the games best from the other 60%.

- Best overall, in points: Timeless Relic +5, Ballista +5, Spell Prism +4, Arcanist's Armor +4.
- Worst: Devil's Will -8, Giant's Ring -4, Vermillion Robe -4, Prince's Knife -3. The older plain win rates liked some of these, because rich runs buy them.
- Having no antique by then went with 3 points less, one or two with 1 more.
- Up to three antiques worth 2 points or more join a hero's goals, and their parts count two recipes deep. Trickster Cloak never does, because it needs Glimmer Cape.

Better players may do these things and win for other reasons. The scripts are not in this repository.

## Item Base Stats and Eul's

These are win rates of public Puppet King runs. They show what goes together with winning, not what causes it, because richer runs can buy more.

- Item Base Stats: when a shop in rounds 1 to 4 offered it, runs that bought only it won 44.5%. Runs that bought only another augment won 32.4%. It is ahead for all 31 heroes and also against finishing a good item, so its score no longer waits for five equipped items.
- Eul's: runs that reached the last round with it won 55.5%, against 56.3% without it or Wind Waker. Wind Waker holders won 62.8%, but it is expensive. Its priority before a boss is the maintainer's rule. Since then it gives way to one thing he agreed to: an augment for the build that is already pinned.

### Limits

- This measures agreement with players who won. It does not prove a higher win rate.
- Public games hold no damage numbers, so the souvenir screen shows none.
- The win rates include the games the 3 point rule was read from, so that rule is somewhat optimistic.

# Spare lives in the last shop

The referee sometimes wanted more spare lives near the final boss, so its opinion was checked against real games: every Puppet King game in the public archive that reached round 15, 84,936 of them, 57.4% won. The raw rows hold each player's lives, deaths, gold and net worth every round. The figures compare players with equal wealth, and allow for hero, deaths so far, lives already held, team-mates' lives and wealth, and date.

| Lives after the last shop | Win rate against two lives |
| ------------------------- | -------------------------- |
| 0                         | 6.5 points lower, ±1.2     |
| 1                         | 4.9 points lower, ±0.7     |
| 3 or more                 | 1.6 points higher, ±0.4    |

- After each of the three shops before the last one, one life did as well as two, and a third gave no steady gain. Even none was at most 1.5 points behind. So the referee's wish for more lives there is not backed by the games, and nothing changed.
- Aegis already filled up to three in most last shops. In 16 of 575 made-up last shops it stopped at one with enough gold for two. Now that only happens when Eul's is affordable, 7 of 575.
- A second life instead of a new Eul's came out 2.6 points ahead, ±2.7. That is too close to call, so the Eul's rule stays.
- The newest 38% of the players, from December 15 on, gave the same picture: 4.6 points lower with one life, 2.0 higher with three.

These are past games, not a trial. Careful players may both keep lives and win for other reasons. The missing effect in earlier shops makes that less likely, but does not rule it out.

# Local shop plans in 1.7.8

A stronger OpenAI model wrote its own plans for 44 practice shops, offline, and then refereed the changes. Live AI stays off.

## What changed

- `src/item-lift.json` holds how each finished item leans in round 15 wins and losses, by hero. `scripts/puppet-items.mjs` makes it. Winning items join the build goals and can move an offer by -6 to 8 points. Steps towards an upgrade that does fine are not marked down, and Eul's keeps its own rule.
- Spare lives are bought one at a time while more shops follow, up to two. From none it is two before a boss, or near the final boss for frontline heroes. Frontline heroes may go higher at a boss, or near the final one with plenty of gold.
- A part that serves none of the hero's goals is skipped, except a first pair of boots.
- A free pin keeps a winning upgrade of gear you own, if its price is within one and a half times your gold.

## Item values against real matches

Learned from 67,948 round 15 matches and checked on the newest 16,988. Given a win and a loss with the same hero, first souvenir and similar gear, how often is the winner picked?

| Score          | Correct |
| -------------- | ------- |
| Augments       | 59.8%   |
| Finished items | 62.4%   |
| Both           | 65.3%   |

The items add 4.8 to 7.0 points. The newest matches were also used to check 1.7.6, and the parts list was corrected after a first run, so they are not fully untouched. The shipped values use all the matches.

## Referee results

Old is 1.7.7. Only shops where the plans differ are asked, twice, with the order swapped.

| Test                                        | New better | Old better | Unsure |
| ------------------------------------------- | ---------- | ---------- | ------ |
| Practice, first version                     | 24         | 10         | 2      |
| Practice, after limiting the pin            | 22         | 7          | 1      |
| Final, hero and souvenir pairs not used yet | 40         | 15         | 5      |

The plans differ in about one shop in five, 66 of 294 in the final test. It preferred the real plan to a poor one in 5 of 6 final controls. Nothing was changed after the final test. Some of its heroes also appear in practice with other first souvenirs.

In 7 of the 15 losses the final boss was close and the referee wanted more spare lives. On the 39 recorded shops, 33 plans are unchanged and none is impossible.

This round cost $12.98, and all training so far $16.54 of the $50 cap. `teach.mjs` asks for plans, `agree.mjs` compares a version with them for free, and `judge.mjs --skip=` leaves out pairs an earlier run used.

# Earlier round: 1.7.7

Live AI plans took 8 to 18 seconds, too slow for a shop, so they stay off. The 34 plans already paid for were used to find gaps in the planner. OpenAI was then used offline as a referee.

### What changed

- Eul's can be pinned. Before a boss, gold is held when at least three quarters of its price is saved. A second life waits if it would put Eul's out of reach.
- An ability augment needs a winning record or a tie to the first souvenir before it takes over a fifth of the gold or the last open socket.
- Rolls for the opener's ability count for frontline heroes too, and extra levels count as a bonus. Extra bounces are not favored against a lone boss.
- An augment names a host with a free socket, and is not bought without one.

### Results

Old is 1.7.6. The referee saw both plans without names, twice, with the order swapped. A win needs both answers to agree.

| Test                                       | New better | Old better | Unsure |
| ------------------------------------------ | ---------- | ---------- | ------ |
| 40 made-up shops, heroes used for tuning   | 36         | 1          | 3      |
| 70 made-up shops, 9 heroes kept out        | 49         | 15         | 6      |
| Of those 70, the 52 where purchases differ | 32         | 15         | 5      |

It preferred the real plan to a deliberately poor one in all 14 controls of these two runs.

On 39 recorded shops 25 plans are unchanged. Plans that do not say where an augment goes fell from 9 to 0. No plan is impossible. The slowest plan took under 20 ms.

### Tried and dropped

- A second life with spare gold in regular waves. It broke a coaching rule in `tests/principles.test.mjs`.
- Paying for a reroll while a pin is out of reach. The referee preferred no reroll, 22 to 1.
- Plain damage augments with an even record. Worse on the same shops, 15 to 4. A later 70-shop run on other souvenirs used this version and is not evidence for the release.

### Limits

- The referee is an AI that was given the same coaching rules. It favors a pinned Eul's by design, which is why shops where only the pin differs are counted separately. Its view is not a win rate.
- Made-up shops use recorded prices and random gear, so some builds are unlikely.
- On the kept-out heroes most losses were steady-damage augments the new plan skipped, such as Troll Warlord's Fervor. Match records lean against that one, so the rule stayed.

### Running it

`generated.mjs` in `scripts/plans` is free to run. The paid trials cost $3.56, and their scripts are not in this repository.
