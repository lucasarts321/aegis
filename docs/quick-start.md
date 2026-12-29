# Using AEGIS

## Install and first start

1. Download the setup file from the [latest release](https://github.com/lucasarts321/aegis/releases/latest) and run it. The file is not signed, so Windows may show a blue warning. Choose **More info**, then **Run anyway**, only if you got the file from that page.
2. In Steam, open Dota 2 → **Properties** → **Launch options** and add `-gamestateintegration`. Set the game language to English.
3. Open AEGIS. It finds your Dota folder, connects to the game and copies the pictures it needs. If it can't find the folder, Play asks you for it.
4. Restart Dota if it was open. The button at the top right of AEGIS says **Live** once a match sends data.

Screen reading was checked at 3440 × 1440 only. On other screens, compare what AEGIS read with the game and [report what is wrong](https://github.com/lucasarts321/aegis/issues/new/choose).

## Finding your way around

There are three places and one button.

- **Play** is the one to keep open. **Now** shows what to do next. **Build planner** holds the build path, socket tools and community comparison. **Edit run** is where you correct anything AEGIS got wrong. Before a match, Play shows whether everything is ready.
- **Library** has items, heroes, augments and **Community builds**.
- **Review** has your finished **Runs** and **Recordings**.
- The button at the top right always says how things stand, such as **Live** or **Live, shop reading off**. Select it to open **Setup** for shop reading, the phone, voice, the Dota feed and recording.

New on Now and on the phone:

- **Place your augment** stays up in shops and fights until the augment is placed.
- **Reroll for free** is a step in the plan when it is worth doing. **Don’t reroll yet** says why to hold it.
- **Save for** keeps your next big item and how close you are on screen between shops.

## First souvenir

On the opening screen, AEGIS ranks the cards by how often public Puppet King runs with your hero and that first souvenir were won. The reason shows the win rate, the number of games and your hero’s average. **Close call** means the top two are within three points, so take the one you play better. **Few games** means the record is less certain. This needs Puppet King difficulty and community guidance turned on. Later souvenir rewards still follow your build.

## Coach and iPhone

Use **Play** to follow a live run or filter the 31 heroes by attribute and choose one manually. The role under each portrait is an estimate. Use **My role** to override it. **Build planner** has the community comparison, item route, socket tools and augment details. **Now** returns to the active decision.

1. Open **Setup** from the button at the top right, then **Pair phone**, and select **Start sharing** on a trusted private network.
2. Scan the QR code with the iPhone camera. Open the page in Safari and allow local network access if prompted. Keep the page in the foreground. Turn the phone sideways for a split view.
3. The speaker reads the current call. Tap **Your build** to see item names. On a save call, **price** is the full cost and **gold short** is the amount still missing.
4. Closing the QR dialog leaves sharing on. Use **Setup → Pair phone → Stop sharing** to revoke the link. Start a new session and scan its code after a restart.

On the desktop, **Live, phone synced** means a paired page has acknowledged the latest coach update. **Live, phone offline** appears after eight seconds without a request from a previously connected page. Bring Safari back to the foreground to reconnect. The phone clears advice when the connection fails.

On your phone, **PC connected** refers to the local link. Check the hero line for **Live**, **Manual**, **Sample** or a paused session. A missing lives count is shown as unknown. If you see **Game feed unavailable**, check **Dota feed** in Setup. AEGIS retries startup every two seconds. If another copy is using the receiver, close the extra copy. The open phone page can resume without scanning another code as long as you keep its AEGIS window and sharing session open. Updates missed while the receiver was down cannot be replayed from GSI.

The phone uses unencrypted HTTP. Anyone with the link on the network can read the advice, current hero, equipment, souvenirs, gold, lives and fight context. The phone can request the hero and item pictures. It cannot post decisions, access your recording files or control Dota.

## Run journal

The bar at the top of **Review → Runs**, also on **Play** between matches, counts the heroes you have won with on the way to the Baby Roshan courier. Below your runs is every hero, with a green check on the ones you have won with. For wins from before AEGIS logged your runs, press **Mark heroes**, click each hero, then **Done**. Click a marked hero again to undo it. Marks only add the check. They never count as logged runs or change the advice.

AEGIS saves a compact result in local SQLite when GSI sends a post-game packet with a valid match ID. **Review → Runs** shows completed Midway games for recognized heroes. Closing and reopening AEGIS reloads eligible results, including older matches that still have their post-game data. A menu, a disconnect or a dead hero alone cannot finish a run. If a result is missing, check **Dota feed** in Setup for a post-game event and a match ID.

After the match, press **Continue** in Dota and leave the scoreboard open for a few seconds with **shop reading** on. AEGIS reads your damage, boss damage, kills and damage taken, and shows them on Play, the phone and **Review**. It checks the match ID and needs two scans that agree. It looks for up to five minutes and never replaces a number you typed. If a run is missing its counts, press **Read scoreboard** on it in **Review**, then open that match in Dota.

**View run journal** opens Runs from the completed match. AEGIS uses the Midway party’s Radiant side for the result. Missing or contradictory winner reports show **Result unknown**. AEGIS uses the game clock and confirmed death count when available. The regular Dota kills, last hits and damage fields do not represent Midway scoreboard totals. Use **Edit run** to fill missing numbers from a scoreboard. Reviewed scorecards take precedence over GSI entries for the same match.

Each run is one line with its result, souvenirs, final items and counts. Click it for the details. Your first souvenir has a gold ring. AEGIS notes your souvenirs, items and the augment effects it reads while you play, so a disconnect, a restart or a quick **Continue** does not lose them. If something is still missing, the run says what it is and how to add it.

**Shop review** appears when you open a run played with **shop reading** on. It shows up to three shop calls that mattered most: what AEGIS said, what you did and what to try next time. It compares your buys with the plan that was on screen, never with the result, so a lost run doesn't make a buy wrong. The plan can be wrong too. Buys made before a plan was up, and cards AEGIS couldn't read, are counted but not judged. Runs from before this version have no shop review.

**Damage next to winning players** appears when a run has its final counts. It compares your damage and boss damage with public Puppet King wins on the same hero. A lost run is compared only if you ended at level 25 or higher, which almost everyone who reaches the last boss does, because a shorter run leaves less time to deal damage. It is a yardstick, not a verdict: tanks and supports deal less, and AEGIS doesn't use it for shop advice.

To delete runs, press the trash icon, click the runs, then **Delete**. AEGIS asks once and offers **Undo**. Deleting takes runs out of the journal only. Recordings and the saved match data stay. If the only win with a hero goes, so does its green check, unless you marked the hero by hand. Automatic entries follow GSI retention. Edited and reviewed copies stay in the local journal.

With **Record whole matches** on, keep the result screen visible while **Saving results** appears. Only an already watched and recorded match can continue saving foreground Dota frames for up to 12 seconds after the game. Capture ends sooner if the session changes, the signal ends or you stop watching. It also keeps the frame of the scoreboard it read, and no other menu screen. With recording off, AEGIS saves only the shop and NPC reward pictures described above.

## Live recognition

Turn on **shop reading** and keep the English reward panel visible for two matching scans. Move the cursor off a covered price. The desktop shows the choices and the paired phone shows the proposed action. For **Check** or **Inspect**, verify the item and the quoted cost before paying or scrapping it. Hover an item long enough to read its sockets.

**Special offers & sockets → Encounter or tool** provides a manual fallback. The shop, Crumpy’s starting and boss rewards, Pogo, Tubby, Eggmund, Splashy, Shifty, Asmodeal, Recycleseus and Doozy appeared in two recorded runs. Bashy, Ditto, Fortuna, Rubick, Zappy and alternate Crumpy trades and random choices passed synthetic checks only. Keeno and Smitty have since been checked on a third recorded run. A call that starts with **Likely** means part of the screen was unreadable. AEGIS compares what it could read, names what to check and never fills in a price, a gold payout or a rolled attribute. Fixed amounts that were not read come from the game text and are listed as ones to check. On an unknown reward panel, AEGIS points to **Leave** or **Take the Gold** if the panel offers it. When whole matches are recorded, its timestamp links to the frame.

After a purchase, watch for the new balance, next item, or socket prompt. AEGIS removes completed purchases using inventory changes, dimmed offers and unambiguous price matches. A gold change alone never assigns a new roll. A new revive count or reroll can bring back a valid option. Confirm manually when several cards share a price or a tooltip obscures the offer.

Crumpy can offer two souvenirs and a random augment together. AEGIS checks the signed cost under each card twice. The phone shows the recommended reward and its downside. The augment's bonus stays unknown until revealed. If a cost is missing or conflicting, the call starts with **Likely** and names the card to check.

For local match review turn on **Setup → More about shop reading → Record whole matches**. AEGIS then saves game frames and coaching calls during live gameplay. Each match creates a new folder in **Aegis Recordings** inside your Windows Videos folder. If that location is unavailable, AEGIS uses `%LOCALAPPDATA%\local.midway.aegis\recordings`. Keep Dota in front and check the frame counter. There is no audio. A recording stops after three hours or 12 GiB of snapshots.

During combat, **Watching for offers** means the coach is waiting for a shop or reward screen. If your phone says **Likely**, some cards were covered. Move the cursor off them or check the named cards before you buy. **Review offers in AEGIS** now appears only when no card could be read. Compare the cards and prices on the PC, then select **Use offers** if they match. The shop now supports 16 regular entries plus three tools.

In a shop, the phone lists the full plan in order. Follow the steps from the top and buy before you reroll. **Don’t forget** points out an unused augment, a missing life or missing boss protection. **Hunting next** names the items and augments to look for. For an unused augment, hover it first. AEGIS sees that it is there but not what it does. Attack speed and magic resistance appear while your own hero is selected.

1. Keep only one AEGIS window open. Only one copy can listen to Dota.
2. In Play, turn on **shop reading**. Keep Dota in front during combat so AEGIS can read the stage title. **Setup → Pair phone** shows the current call on your phone over trusted Wi-Fi.
3. Go to **Edit run**, open **Lineup** and choose your teammates. Check **My role** and **Team needs**. If the team is struggling to kill enemies, set **Team needs** to **Damage**. Use **Boss damage** for a single-target shortfall.
4. After the first reward, check **First souvenir**. For a random roll, confirm the choice and record the revealed bonus under **Active bonuses**. Verify any socket and penalty. Blank prices and uncertain reads need review.
5. Check **Next fight** and your hearts. **?** means the count is unknown. Automatic stage hints need two matching labels. A manual stage stays selected until you set it back to screen detection or reset the run.
6. An Eul’s warning can appear alongside advice to keep your current items. Review the six active slots, the backpack and the team’s damage needs. For multiple revives, check the price after each one and use **Log one** if the screen has not updated.

The planner follows your real build and never buys or sells in Dota. Treat the recommendations as estimates. The English HUD reader was calibrated on one 3440 × 1440 recording. You can edit the inputs when the screen or GSI leaves something out.

## Augment memory

With **shop reading** on and GSI connected, open **Socket inventory**, select an item and expand **Item history**. AEGIS follows the components you buy, moves between gear slots, upgrades and confirmed placements. Hover over the equipped item in Dota for a second, then move the mouse away so AEGIS can verify the socket grid again.

Two rolls with the same color can be known on the item while their order is uncertain. **To locate** means AEGIS still needs a tooltip to tell them apart. The pair can inform an Amplifier because it affects the other rolls on that item. A targeted copy, cleanse or replacement requires a specific socket. An Eldritch penalty keeps the Amplifier call conditional. Check the displayed downside and decide whether the benefits justify using the tool.

Memory lasts for the current session. A sale, a duplicate that makes the item ambiguous, a run reset, stopping shop reading or losing the feed can clear it. If you restart AEGIS, hover over your gear again. The history contains effect labels and observations. AEGIS keeps no screenshots in this history.

## Augment placement

Turn on **shop reading** with GSI connected. Keep your hero selected. AEGIS shows **Augment placement** when it can verify the loose card and current gear, preview the destination of a recommended loose purchase, or save a socket for a useful future tool. The panel gives the item name, numbered socket, alternative items and any penalty to check. For very fast picks, pause on the card until the call appears. AEGIS needs two matching reads.

**Revealed roll** uses the card on screen. **If purchased** is conditional on the shop transaction. A roll printed on an equipment purchase stays with that purchase. A saved socket is advice you can change at any time. AEGIS does not lock it in Dota.

- For a clean roll, prioritize a compatible open socket on an item you expect to keep. AEGIS considers your opening souvenir, the next fight, the team’s needs, the other identified rolls, any existing Amplifier and matching community builds.
- **Planning ahead** can save room for an Amplifier on an item with multiple useful effects, or for another copy of a key roll. The plan updates when the inventory changes and stops holding room for a hypothetical future tool at the final shop.
- When AEGIS asks you to **check**, read the penalty or hover the item before committing. If there is no verified open slot, the separate **Replace** action may suggest an upgrade with a warning that overwriting destroys the previous augment. Confirm the item after any swap.
- The paired phone uses the same live destination. Reconnect from **Setup → Pair phone** after restarting AEGIS. Manual inspection and display-only socket mode suspend automatic placement planning.

## Augment targets

With **shop reading** and automatic socket advice enabled, expand **Augment targets**. Each tab explains a tool or upgrade separately. **Best fit** identifies a preferred target among verified rolls. **Check first** needs more evidence. **Hold** means keep the tool or the existing rolls. A Shop offer only confirms the card is shown. Follow the purchase call for affordability. **If available** is a plan for a future tool. Equipment slots and socket numbers in the panel start at 1.

- **Amplify** looks for an open socket and several useful effects on the same item. Hover the item if any rolls are unread, cursed or already amplified. AEGIS checks the signed bonus and avoids assuming that Amplifiers stack.
- **Duplicate** ranks specific clean effects by the current build, first souvenir, fight, team job, rarity and matching Puppet King builds. The Duplicator selects a roll. Ditto copies a random roll from the item you choose. Confirm the destination if the source item is full.
- **Cleanse** compares verified attached penalties. A red border alone needs review. A fully Eldritch roll would be destroyed by a Cleanser.
- **Replace** checks the new loose roll or standalone offer against the weakest eligible known roll. It prefers open sockets. Overwriting destroys the old augment. Use an Extractor first to preserve it. Hover the item again after the swap, especially when both rolls have the same color and border.

A repeated English tool prompt for a Cleanser or Duplicator, or a verified loose roll, can bring the relevant plan to the paired phone and voice call. When the prompt clears the regular shop call resumes. Selecting **Check manually** suspends automatic target comparisons until you clear the manual check. AEGIS never clicks, buys or uses tools for you.

[Augment and tool reference](https://midwaymadness.org/augments) · [NPC reference](https://midwaymadness.org/npcs) · [Replacement confirmation in the game text](https://github.com/SteamDatabase/GameTracking-Dota2/blob/master/game/dota/pak01_dir/resource/localization/dark_carnival_game_mode_english.txt#L109-L116)

## Automatic socket inventory

In **Play**, turn on **shop reading** with live GSI connected. Keep your own hero selected and the six equipment slots visible. **Socket inventory** updates after two matching reads of the item icon and GSI slot. Hover an equipped item for a second or two to reveal its effects. AEGIS counts filled and open sockets separately from confirmed effects. A red rim can signal a curse even when its penalty is unreadable.

A visible reward can also be linked to an item when a single matching socket fills and the rest of the equipment stays unchanged. The coach uses verified effects and socket counts to evaluate purchases and special tools. Check the item and target before acting, especially for duplication, upgrades and consumable charges. Use **Check manually** to correct a read or enter missing details. Manual inspection takes priority. Turn off **Use socket reads in Coach** to see the readings without using them in advice.

Hidden or conflicting slots are withheld. Stopping shop reading clears its socket readings. Recognition was checked on an English 3440 × 1440 recording. Custom HUDs and other resolutions may need manual inspection. AEGIS reads visible pixels and GSI and sends no game inputs.

## Souvenirs and special offers

After a boss, add both named souvenirs and the visible Rare or Legendary souvenir augment. Compare the coach’s call with the other choices. A direct interaction such as Conifer Caltrops planting trees for Bandit’s Net can beat a Legendary. Seed Repeater and Conifer Caltrops share Acorn Shot, so confirming your Acorn Shot upgrades in **Active bonuses** matters. A second souvenir adds a possible target to future random rolls. Confirm the actual options and any trade before choosing. Trading away an existing souvenir is outside this comparison.

With one recorded opener, **Similar offers** shows counts for players offered that souvenir and a random roll in the same reward round. The third offer, team and gear can differ. Wins and round 15 losses are shown separately and small groups can be misleading. These counts provide context. The ranking uses game mechanics and your build.

Open **Special offers & sockets** and select an encounter or a tool. The round ranges are reminders. Select the NPC yourself and enter its displayed prices. The shop reader can recognize priced socket tools and Amplifiers. If typing an Amplifier effect, use the format `Affix bonus +25%` and include any penalty. When inspecting manually, check occupied sockets, rolls worth keeping, open sockets and the Eldritch state on the selected item. Verify manual details after each socket change.

- Ditto chooses a random augment on an item. The Duplicator tool lets you target an augment. Confirm that a copy is useful and has somewhere to go.
- Amplifier helps the other rolls on that item. Compare it with an extra charge at Doozy. The Upgrader raises a selected eligible roll by one rarity.
- Cleanser removes a curse attached to a normal augment. **It destroys a fully Eldritch augment.** The Extractor saves one roll. Recycleseus destroys the item to recover its rolls.
- Log tool purchases to keep them in reserve. After using one in Dota, remove it from the reserve and update **Active bonuses**. AEGIS never activates items or makes your choices.

## Augment Intelligence

Open **Library → Community builds → Augment explorer** to explore Puppet King wins and losses by hero and confirmed opening souvenir. Under **Coach**, choose **First souvenir** and expand **Augments to chase**. Use the controls to compare winners with round 15 losses or with all losses. You can see the most common rolls, how often players kept two or more copies and which items held them. The coach shows suggestions for actual shop rolls that it can read. Manual entries use the same signed values as the screen reader.

Each share counts distinct player builds with that augment in their six active items at the end. The stacking column uses all winning builds in that hero and opener group as its denominator. Players can put the same effect on several items. Early defeats often mean fewer shops, so the comparison defaults to round 15 losses. Frequencies describe what players finished with. They cannot tell you whether an augment caused the win or how often it was available.

The packaged replay sample and the OpenDota equipment library are separate. The initial archive covers 48,729 Puppet King wins and 89,252 losses. AEGIS can use the sample offline. **Use in Coach** in the OpenDota section controls both sources. The per-run community setting and difficulty selection still apply. The six-hour refresh covers the smaller verified equipment library. The archive is a dated snapshot with a separate incremental updater.

A roll requires at least 10 wins for that hero and opener and three winning builds with the effect to influence the score. A complete signed match can add up to eight points. AEGIS checks penalties, previous copies and potential hosts. When you confirm a pin the coach can favor the same offer if it returns with the same price and effect. It never presses keys, pins cards or purchases items in Dota.

## Build path and pins

After the first reward, confirm **First souvenir**. Expand **Build path** to see the spells to improve, target items, matching builds, owned parts, missing components and socket reminders. The route updates from the real inventory. An alternative finish may use the same component, so choose one branch per copy. An item in the backpack is shown separately.

Each community target requires at least two distinct matches and support from at least half of the matching sample. AEGIS filters by hero, difficulty and souvenir. It accepts a final loadout containing your opener when the original order is unknown. A known different opener disqualifies the build. If nothing repeats, AEGIS uses the hero’s equipment priorities and the souvenir. Purchase order is an estimate. AEGIS uses current quotes and does not forecast future gold.

**Pin in Dota** points to one useful visible roll that is short on gold now or after higher-priority purchases. Pin the indicated card yourself, then click **Mark as pinned** in AEGIS to keep a reminder. When a component carries the bonus, use the pin on the main item card. The cost shown is for the component. Check the effect, penalties, price and socket again before buying. For manual offers, enter the ability and signed values, for example `Acorn Shot · Bonus damage +90 / Base damage +10%`.

**Clear pin** removes the local reminder only. AEGIS cannot see your actual pin state. A tracked quote cannot be bought unless the offer is present again. AEGIS suppresses new pin suggestions for incomplete prices, unknown gold, limited offers and the final shop. Check **Next fight** when you reach the last boss.

## Automatic Puppet King wins

Open **Library → Community builds → OpenDota wins → Browse wins**. Choose any of the 31 heroes and leave the difficulty filter on **Puppet King** to see the latest imported wins, equipment, initial souvenir when confirmed, other souvenirs and Item Base Stats hosts. Damage is shown only when the event results support it.

**Auto-refresh** and **Use in Coach** begin enabled. The Windows app checks for new matches when due at startup and approximately every six hours while open. **Refresh wins** runs a manual check. **Stop refresh** preserves completed imports. The two switches are independent. Disable automatic checks for offline play. The app keeps these public results in `%LOCALAPPDATA%\local.midway.aegis\wins.sqlite3` separately from your own builds and GSI history.

The importer looks for Puppet King players in the public [DC Build Brain replay index](https://github.com/madonchik123/dc-build-brain) and verifies the match, outcome, event, heroes and gear through [OpenDota](https://www.opendota.com/). It also checks Valve event metadata when available. If the replay index has no candidates, OpenDota's public match list can supply wins. Unknown difficulties remain reference only. No API key, Steam login or link pasting is needed. Public requests go to GitHub, its release CDN and OpenDota. AEGIS sends no gameplay, screenshots, Steam ID or private library data to them.

For coaching, check **Difficulty** and **First souvenir** in Coach. A known opener has to match yours. Repeated finishes can guide purchase and component choices. Team needs, available gold, lives and slot checks still apply. Equipment frequency describes the imported sample of winners. It cannot establish an item's effect on win rate.

## Manual community builds

Go to **Library → Community builds**, paste a public HTTPS link, then select **Add build**. You can save the link for later or complete a build now.

- For an [OpenDota match](https://www.opendota.com/matches/9153891159) or a Dotabuff match, click **Load match** and choose a player. This sends the numeric match ID to OpenDota. Check the equipment and time. Add the difficulty and souvenirs from the source. Event damage and socket bonuses need separate confirmation.
- For a [Midway Madness publication](https://midwaymadness.org/builds) or a [dota.sh run](https://dota.sh/midway), open **Paste report text**, paste the player’s report, choose **Read report** and check the result. You can also select equipment and souvenirs manually. Links to aggregate hero guides on Midway Stats and StatsDota stay out of coaching.
- **Use in coach** requires a hero, difficulty, equipment and a souvenir. Two manually reviewed Hoodwink examples are enabled on first use. Edit or disable either one. The desktop app saves your library to `%LOCALAPPDATA%\local.midway.aegis\community.sqlite3`.

In **Play → Build planner**, expand **Community** below the lineup. Check **Difficulty** before each run. It starts at 5 for Puppet King. Matches require the same hero and difficulty, with your first souvenir present in the reported loadout. The panel shows total damage, boss damage and final boss damage separately. Mark any full sockets to skip those items when placing Item Base Stats. Clear the mark if a socket opens.

Two matching reports that show the same item can tip a close choice. A final build alone cannot tell you the purchase order or predict your damage. The planner still checks team needs, available gold, active slots, lives and the next fight.
