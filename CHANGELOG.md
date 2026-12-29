# Changes

## 1.16

- **Hero suggestions on the pick screen.** AEGIS reads who is free, picked or locked, and suggests a hero you still need that fits the team. Keep Dota in front while you pick.
- **Damage next to winning players.** When a run has its final counts, Review compares your damage and boss damage with public wins on the same hero.

## 1.15.1

- **Pins name the part.** A pin for an augment on a part says which part to pin.
- **One damage item for all-defense builds.** With two finished defensive items and nothing that deals damage, one damage item comes before other gear, after spare lives.
- **Your hero's own souvenir first.** A shared first souvenir is suggested only when its record is clearly better.
- **Discounted parts.** AEGIS recognizes the augment on a part at every discount level, not only at 22% off.
- **Pictures come from your Dota folder.** AEGIS copies them on the first start and after Dota updates. The setup file contains none.
- **AEGIS connects to Dota by itself** and gets its updates from GitHub.

## 1.15

- **Plans the whole run.** Before it suggests an item or a pin, AEGIS plays the remaining shops forward on your PC and keeps the choice that ends best. Item and augment values come from 351,000 public runs. It spends more of your gold before the final fight.
- **No loose parts without a reason.** A part needs a strong augment for your build or, early on, a stat you are low on.
- **Augments are weighed against items.** Each one is valued for your hero, your first souvenir and what the ability already has. One that does not feed your build has to be clearly good.
- **It looks at what you own.** An item is worth more or less beside the items you already have.
- **Lives and Eul's still come first** where the older rules ask for them.

## 1.14

- **Cheap items need a reason.** Early on, AEGIS suggests one only if it has a strong augment for your build, fixes a low stat, or goes into an item you want.
- **Antiques rated per hero.** AEGIS works toward the antiques that win more for your hero at equal wealth, and counts their parts.
- **Spare lives can wait.** Before level 8, gold goes to your build first.
- **First skill.** For 12 heroes, AEGIS says which skill to take first.
- **First souvenir recorded.** Since 1.13.1, AEGIS recognizes a dark souvenir icon such as Old Pebble from the first shop.

## 1.13

- **Stats check for all 31 heroes.** AEGIS compares your health, armor, damage, attack speed and magic resistance with winning public runs. When a number read from the game is low, it says so, for example "Armor is low". If it can't read a number fully, it stays quiet.
- **Resistance items only where they help.** On 15 heroes they now count for less, because public runs didn't win more with them.
- **Your build comes before Eul's.** A pinned item with a strong augment for your build is no longer dropped to save for Eul's Scepter.
- **First souvenir total.** The build panel adds up what your augments give the first souvenir.

## 1.12

- **A new hero each time.** Play suggests a different hero when you open AEGIS and after every run, leaning to the kind you win with. It says why, and the hero moves.
- **Items and augments are judged together.** An item with a strong augment for your build can beat a better plain item, and the plan can pin it and save for it.
- **Item Base Stats early.** Since 1.12.1 it is recommended early in a run, not only once you have five items.
- **Limited Time Offers are never a savings goal**, because they are gone in the next shop.
- **Full augment bonuses.** AEGIS reads small numbers like −8% and bonuses on two or more lines.

## 1.11

- **Open AEGIS and the coach is on.** Shop reading starts by itself every time.
- **Training log.** AEGIS saves a picture of every shop and NPC reward, with its advice and what you chose, in `%LOCALAPPDATA%\local.midway.aegis\readings`. It keeps up to 2 GB and removes the oldest runs first. Nothing is uploaded.
- **One build per run.** AEGIS follows one build and switches when you do. The first souvenir screen ranks every choice with its win rate, the augments to look for and gear.

## 1.10

- **One icon.** Open AEGIS from your desktop or the Start menu. Your runs, marked heroes and settings are the same ones as before.
- **It updates itself.** A new version installs when you open AEGIS, unless Dota is open. If one arrives while AEGIS is open, Play shows **Update now**.
- **Recording** is a switch in **Setup**, so there is no separate review copy. **Record whole matches**, under **More about shop reading**, stays on until you turn it off, and each match gets its own folder in Videos.

## 1.9

- **Home.** Before a match, Play shows the next hero for Baby Roshan with the first souvenirs to look for, your count out of 31 and your last run. One line at the bottom says whether everything is ready. The phone has the same home screen.
- **Shop.** The steps are the plan, in order, and the current one is the biggest. When you buy something the step gets a green check and the next one lights up. You have nothing to press. If AEGIS misses a purchase, correct it in **Edit run**.
- **Don’t miss** lists what needs your eyes. **Check the … card** means AEGIS could only read part of that card.
- Drag the dark bar at the top to move the window. Double-click it to maximize.

## 1.7.8

- AEGIS now knows which finished items go with round 15 wins for your hero, from about 85,000 public games. They join your build goals and give an offer a small nudge.
- One spare life at a time while more shops follow, and usually no more than two. Two at once before a boss if you have none. Frontline heroes can go higher near a boss.
- Parts that lead to none of your goals are skipped, so the gold stays ready for your next real upgrade.
- When nothing else needs the pin, AEGIS keeps a winning upgrade of gear you own, if you are close to affording it.

## 1.7.7

- An almost affordable Eul’s gets the pin. Before a boss, AEGIS holds the gold for it. A second extra life no longer puts it out of reach.
- Augments that do nothing for your first souvenir, and have no winning record, no longer use up much of your gold or your last open socket.
- Every augment to buy names an item with a free socket when AEGIS could read your sockets. With no free socket, it does not suggest one.
- Extra ability levels now count as a real bonus.

Plans are still made on your PC and appear instantly. Nothing is sent to OpenAI while you play.

## 1.7.6

Augment scores now compare round 15 wins with round 15 losses for your hero and first souvenir, instead of counting what is popular in wins. The phone shows **Build around** your first souvenir on every live screen, with the augments to chase. **Hunting next** names the exact roll. This moves an offer by a few points. Your gold, lives, sockets and next fight still come first.
