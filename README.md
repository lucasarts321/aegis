# Aegis

A coach for **Midway of Madness**, the Dota 2 mode, on Windows. It reads the shop on your screen and tells you what to buy, pin and reroll, on your PC and on your phone.

- **A plan for every shop.** It looks ahead to the later shops and says what to buy, in which order and what to save for.
- **Help on the pick screen.** It suggests a hero that is still free, that you need and that fits your team.
- **Every reward has a suggestion.** Souvenirs, augments and the characters you meet between fights. When it isn't sure, it says **Likely** and tells you what to check.
- **Based on public matches.** Items, augments and first souvenirs are weighed by how they did for your hero.
- **It plays nothing for you.** Aegis looks at the screen and at the data feed that Dota offers. It sends no clicks or keys to the game and never touches its memory.

Aegis is a fan project. It is not made, approved or supported by Valve.

## Try it

You need Windows 11, Dota 2 in English and Midway of Madness.

1. Download the setup file from the [latest release](https://github.com/lucasarts321/aegis/releases/latest) and run it. It is not signed, so Windows shows a warning the first time.
2. In Steam, open Dota 2 → **Properties** → **Launch options** and add `-gamestateintegration`.
3. Open Aegis, then start a match. On its first start it finds your Dota folder and copies the pictures it needs.

The [guide](docs/quick-start.md) explains every screen. New versions install by themselves when you open Aegis.

**Known limit:** screen reading was only checked at 3440 × 1440. Reports from other screens are the most useful thing you can send.

## Help out

- **Something wrong?** [Open a report](https://github.com/lucasarts321/aegis/issues/new/choose). The form asks for your version, screen size, hero and a screenshot.
- **Want to change something?** [CONTRIBUTING.md](CONTRIBUTING.md) has the setup and what a change to the advice has to show.

## Your data

Everything stays on your PC, in `%LOCALAPPDATA%\local.midway.aegis`. That includes the pictures Aegis saves of each shop, which you can turn off in **Setup**. Aegis has no account and collects nothing. It goes online to get updates from GitHub, public matches from GitHub and OpenDota, and hero pictures from Valve. The phone view works over your own Wi-Fi and only after you turn it on. It is not encrypted, so use a network you trust.

## Credits

The match statistics are calculated from [DC Build Brain](https://github.com/madonchik123/dc-build-brain) by madonchik123, used with their permission. Single matches come from [OpenDota](https://www.opendota.com/). [Everything else Aegis uses](THIRD-PARTY.md) is listed separately.

## License

[MIT](LICENSE) for the code. The game's art and texts belong to Valve.
