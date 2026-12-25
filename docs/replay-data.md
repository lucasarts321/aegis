# Puppet King replay data

This is a separate dataset from the OpenDota equipment library and your local game history. The initial [DC Build Brain replay archive](https://github.com/madonchik123/dc-build-brain/releases/tag/dc-brain-rows) snapshot includes batches published through 2026-12-22 02:57:10 UTC. Its coverage depends on the publisher. OpenDota has not independently verified these results.

## Sample

AEGIS checked all 708 downloaded batch files against their published hashes. One duplicate file left 707 distinct batches. The importer scanned 357,197 source rows across difficulties, with 138,011 valid Puppet King rows before removing 30 repeat match IDs. No conflicting match IDs remained in this release.

| Unit                                 | Release count |
| ------------------------------------ | ------------: |
| Distinct matches                     |       137,981 |
| Wins                                 |        48,729 |
| Losses                               |        89,252 |
| Losses that reached round 15         |        36,207 |
| Final player builds                  |       551,924 |
| Builds with a confirmed opener       |       550,234 |
| Occupied sockets on active equipment |     7,114,762 |
| Hero and opener combinations         |           972 |
| Combinations with at least 10 wins   |           931 |

Difficulty 5 is Puppet King. The importer requires an explicit result, round 15 for wins and four valid player slots with distinct supported heroes. It checks equipment and socket positions. A single round-zero DoorPrize selection still present in the final souvenir list establishes the opener. The 1,690 builds with uncertain openers stay in SQLite and do not contribute to paired comparisons.

## Interpreting an augment

A share uses all builds in that hero, opener and result group, including empty loadouts. A player with three copies counts once for presence and once for stacking. The host table counts each winning build once per item type. The same build can contribute to more than one host. The default comparison uses round 15 losses because early defeats reduce shopping opportunities. These are frequencies among final builds. The archive cannot measure offer availability, order of purchases or the effect of choosing a particular augment.

The coach requires 10 wins in the group and three winning builds with a roll. Exact visible effect matches move an offer by -4 to +8 ranking points, using the learned values below. For additional copies the score uses the value of carrying two or more. A negative value never applies to the opening souvenir or a skill it names, and never drops an offer below the buying line. The planner still applies gold, slot and stage constraints. No game inputs are sent.

## Learning from losses · 1.7.6

`scripts/puppet-learn.mjs` compares round 15 wins with round 15 losses for each hero and first souvenir. It accounts for the number of sockets, augment levels, red penalties, items and souvenirs, because winners often simply had more. Small groups shrink toward the hero, then toward zero. A roll needs 20 round 15 builds in its group to get a value.

The newest fifth of the matches (16,988) was held out. Take a win and a loss with the same hero, first souvenir and similar gear, and ask which build the augment score prefers. A coin flip is 50%.

| Score                        | All augments | Ability and souvenir augments only |
| ---------------------------- | -----------: | ---------------------------------: |
| Popularity in wins (1.7.5)   |        51.4% |                              47.9% |
| Learned from wins and losses |        59.4% |                              53.3% |

The 95% range for the gain is 7.2 to 9.0 points overall and 4.5 to 6.6 for ability and souvenir augments. Most of the result comes from Item Base Stats and Augment Amplifier. Adding souvenir-specific values gave no measurable gain over hero-level values (59.6%). The first souvenir therefore sets the build direction by rule, not because this test proved different augment values.

This measures the augment score on final builds. It is not the accuracy of the whole shop plan, and it does not show that an augment caused a win. The script writes learned values only if both gains are clearly above zero. Otherwise the coach falls back to popularity.

## First souvenir pick · 1.8.2

The opening screen ranks its cards by how often public Puppet King runs with that hero and first souvenir were won, at any round. Small samples are pulled toward the hero's average as if 100 average runs were added. Under 200 runs the coach says the record is less certain. Later rewards keep their own rules.

The archive holds 550,234 real opening screens with three cards and the pick. Win rates came from the older four fifths of the matches. On the newest fifth (110,045 screens), the win-rate pick and the 1.8.1 rules disagreed 63% of the time. On those screens:

| Player took       |   Runs |   Won |
| ----------------- | -----: | ----: |
| The win-rate pick | 15,811 | 43.4% |
| The 1.8.1 pick    | 40,585 | 38.3% |
| The third card    | 12,860 | 37.6% |

Compared within each hero the gap is 5.4 points, with a 95% range of 4.4 to 6.2, and it favors win rates on 29 of 31 heroes. The cards are dealt by the game but players choose, so part of the gap may be stronger players making the stronger pick. It is not a promised gain. This slice of matches was also used to test the 1.7.6 augment scores.

## Local files and updates

- `PuppetKing.sqlite3` holds the normalized archive. Its `final_sockets` view joins the match, hero, opener, host item, effect, level and penalty. For denominators query `players` joined to `matches` with `conflict=0` so builds with empty sockets remain included.
- `public/intelligence.json` is the packaged offline summary. The original summary for the Hoodwink comparison is frozen in `.work/run-174507/v11` relative to the project root.
- The initial summary SHA-256 is `788778bf16d4a7fd993f46accc3b5dc2ff17764826fb6b217a4eca52b6515579`.

From the MidwayCoach project root, use PowerShell 7 with Node 24 and Windows curl. The first command reproduces the local summary from the cached archive, validates the database and compares the result with the packaged file. The second fetches new batches and publishes a validated summary for the next desktop launch. The archive updater is separate from the six-hour OpenDota refresh.

```powershell
./scripts/update-intelligence.ps1 -CachedOnly -VerifyOnly
./scripts/update-intelligence.ps1
```

The updater can resume after interruption. The local database commits one batch at a time. Verification checks SQLite integrity, foreign keys and group totals. It independently reconstructs roll, host, stack and loss counts for the largest winning group of each hero.
