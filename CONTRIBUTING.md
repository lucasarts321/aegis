# Contributing to Aegis

Reports, ideas and pull requests are welcome. For something large, open an issue first so nobody does the work twice.

## Set up

You need Windows 11, [Node 24](https://nodejs.org), [Rust](https://rustup.rs), Google Chrome for the browser tests, and the C++ build tools that Rust asks for (the MinGW toolchain works too).

```powershell
npm ci
npm run art
npm run build
npm run tauri dev
```

`npm run art` copies the game's pictures from your Dota folder into `reference`. They belong to Valve, so git ignores them. **Never add them to a pull request.** If Dota isn't found, pass its folder: `npm run art -- "D:\SteamLibrary"`. Add `--no-renders` to skip the 150 MB of hero pictures. Without Dota, `node scripts/placeholders.mjs` adds grey squares that are enough for the tests.

Close an installed Aegis before you start your own. Only one can listen to Dota.

## Test

| Command                                           | What it checks                             |
| ------------------------------------------------- | ------------------------------------------ |
| `npm test`                                        | The advice and the reading of the screen   |
| `npm run build` then `npm run test:ui`            | The screens, in Chrome                     |
| `cargo test --manifest-path src-tauri/Cargo.toml` | The Windows app. Run `npm run build` first |
| `./build.ps1`                                     | All of it, and builds the setup file       |

GitHub runs these on every pull request.

## Changes to the advice

A change to what Aegis suggests has to show its effect against the current version. Keep a copy of the current version beside yours and compare:

```powershell
git worktree add ../aegis-main main
node scripts/plans/generated.mjs ../aegis-main/src src
```

This deals 3,000 made-up shops to both versions and counts how many plans changed, gold overspent, weak augments bought and more. Put both columns in the pull request, with one or two changed shops in words. It finds broken plans. It does not prove that a plan wins more games, so please don't claim that.

If you have the public match archive, also run the longer replays in `scripts/run-plan`. [replay-data.md](docs/replay-data.md) explains the archive and [coaching-principles.md](docs/coaching-principles.md) the rules the coach follows. Two of them matter most:

- Every shop and reward gets a suggestion, labelled when it is uncertain.
- Aegis never sends input to Dota and never reads its memory.

## Where things are

| Folder                                               | Contents                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------- |
| `src`                                                | The screens and all of the advice, in TypeScript                       |
| `src/shop.ts`, `src/shop-plan.ts`, `src/run-plan.ts` | What to buy, and in which order                                        |
| `src/vision.ts` and beside it                        | Turning the text on the screen into cards and prices                   |
| `src-tauri`                                          | The Windows app: Dota's data feed, screen capture, phone page, updates |
| `src-tauri/art`                                      | Copying pictures from the Dota folder                                  |
| `reference`                                          | The list of heroes, items, abilities and souvenirs                     |
| `scripts`                                            | Building the data files and comparing versions                         |

## Pull requests

- Keep one change per pull request, and add a test for a fixed bug.
- Leave out screenshots with player names, chat or account IDs.
- Your code is published under the [MIT license](LICENSE).

## For maintainers

A release is a tag: set the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, add it to `CHANGELOG.md`, merge, then push a tag such as `v1.15.2`. GitHub builds the setup file and drafts a release. Try the file, then publish the draft. Every installed Aegis updates to it, so publish only what you tried.
