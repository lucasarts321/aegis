# Midway reference art

The local Aegis catalog uses images and English tooltip data supplied with the installed Windows Dota 2 client (Steam app 570, client 7045). Valve owns the Dota 2 artwork and game data. Aegis is independent of Valve. No Midway fan-site files or API responses were used to build it.

## Coverage

- The installed hero pools define 31 heroes and 184 active souvenirs across the main and flex pools. Axe, Legion Commander and Oracle have Carnival-specific versions of their standard portraits. Other heroes use the base portrait.
- There are 137 item references. These include 31 Antiques and their ingredients, hero equipment, limited offers, event items, the practice shop components and a revive. This is a reference set across multiple gameplay contexts. There are separate IDs for regular and Midway Boots of Bearing.
- Eight temporary inventory entries cover the Fragile Egg, Tome and Scroll of Aghanim, a loose augment and four socket tools. Their names, textures and effects come from the installed Dark Carnival `scripts/npc/npc_items_custom.txt` and `resource/addon_english.txt`. The egg uses the game's `precious_egg` texture. These entries have empty hero pools and use the categories Event carry, Event consumable and Augment tool. Finding one in GSI does not establish that a player bought permanent equipment.
- There are 208 icons for ability slots, including innates, secondary actions, hidden passives and spells modified by the mode. Some icons repeat across kinds. For example, the installed data uses spell icons for Dawnbreaker and Bex & Bogg souvenirs.
- Each row stores a stable key, a display name, a category, a descriptive note, an image path and a source identifier. The revive uses the painted shop heart from the installed add-on. Descriptions include local tooltip text, recipes and short summaries. They describe base effects, which can change with augment rolls, ability levels and future patches.
- This catalog does not index individual augment rolls or upgrade-tree nodes.

## Rebuild on Windows

Install project dependencies with npm and download the x64 CLI archive from [Source 2 Viewer 21.2](https://github.com/ValveResourceFormat/ValveResourceFormat/releases/tag/21.2). Extract its contents to a local folder. The tested archive has SHA-256 digest baf2c34a5d6a7b8424a9f67444823871bdf585f3a3be8d1bd1c2e92974da41ba.

From the project folder, run the command below with your paths.

~~~powershell
node scripts/midway.mjs 'C:\Tools\Source2Viewer-CLI.exe' 'C:\Program Files (x86)\Steam\steamapps\common\dota 2 beta\game'
~~~

The script reads the static files in the Dota client and Dark Carnival add-on. It writes the selected images and catalog under reference/midway, verifies that every PNG decodes and cleans up its temporary working folder. It never edits the game directory or communicates with Dota. Aegis uses the generated catalog at runtime and does not require the CLI. The source fields identify paths inside the installed files for auditing. Only the catalog belongs in the repository. The images stay on your PC.
