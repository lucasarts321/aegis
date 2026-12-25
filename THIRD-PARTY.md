# What Aegis uses

The [MIT license](LICENSE) covers the code of Aegis. It does not cover the things below, which belong to others.

## Valve

Dota 2, its pictures, names and texts belong to Valve. Aegis is a fan project. It is not made, approved or supported by Valve.

- No Dota picture is in this repository or in the setup file. Aegis copies them from the Dota folder on your PC. Pictures that are not there come from Valve's own servers, and so do the moving heroes.
- `reference/*/catalog.json` has names, costs and short descriptions from the game. `src/icons.json` and `src/souvenir-icons.json` have small lists of average colors, which Aegis uses to recognize icons on the screen.

## Match statistics

- [DC Build Brain](https://github.com/madonchik123/dc-build-brain) collects the public Midway matches behind most of the numbers. `public/intelligence.json`, `public/rewards.json` and several files in `src` are totals calculated from its archive, with [the author's permission](https://github.com/madonchik123/dc-build-brain/issues/3). They contain no player names or account IDs.
- [OpenDota](https://www.opendota.com/) is asked for single matches while Aegis runs.

## Code and fonts

- The Dota feed reader adapts parts of [Midway Oracle](https://github.com/ImBIOS/midway-of-madness), © 2026 ImBIOS, under the MIT license in [third-party](third-party/Midway-Oracle-LICENSE.txt).
- [Manrope](https://github.com/sharanda/manrope) and [Cinzel](https://github.com/NDISCOVER/Cinzel) are used under the SIL Open Font License 1.1 ([Manrope](third-party/Manrope-OFL.txt), [Cinzel](third-party/Cinzel-OFL.txt)).
- [Lucide](https://lucide.dev) symbols are used under the [ISC license](third-party/Lucide-LICENSE.txt).
- The packages in `package.json` and `src-tauri/Cargo.toml` keep their own licenses.
