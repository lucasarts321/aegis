// Embed the installed Lucide set for offline use in the native phone page.
import { readFileSync, writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import * as icons from "lucide-react";
const filepath = "src-tauri/src/phone.html";
const html = readFileSync(filepath, "utf8");
const list = [
  "Wifi",
  "WifiOff",
  "Volume2",
  "Square",
  "Coins",
  "Heart",
  "ShoppingBag",
  "Gem",
  "Gift",
  "ScanLine",
  "PiggyBank",
  "Layers",
  "Sparkles",
  "Shield",
  "ChevronDown",
  "Pin",
  "Flag",
  "CircleAlert",
  "Smartphone",
  "QrCode",
  "ArrowRight",
  "BadgeCheck",
  "Swords",
  "Plus",
  "Egg",
  "WandSparkles",
  "Hourglass",
  "Dices",
  "ArrowUpFromLine",
  "ArrowDownToLine",
  "LockKeyhole",
  "Pause",
];
const logo = readFileSync("public/aegis.svg", "utf8")
  .trim()
  .replace(/^<svg.*?<rect[^>]*\/>/, '<symbol id="brand" viewBox="0 0 128 128">')
  .replace("</svg>", "</symbol>");
const sprite = list
  .map((name) =>
    renderToStaticMarkup(createElement(icons[name], { strokeWidth: 1.85 }))
      .replace(
        /^<svg [^>]+>/,
        '<symbol id="i-' + name + '" viewBox="0 0 24 24">',
      )
      .replace("</svg>", "</symbol>"),
  )
  .join("\n");
const updated = html.replace(
  /<!-- glyphs -->[\s\S]*?<!-- end glyphs -->/,
  "<!-- glyphs -->\n" + logo + "\n" + sprite + "\n<!-- end glyphs -->",
);
if (!updated.includes('id="i-Volume2"')) throw Error("Missing icon template");
if (updated !== html) writeFileSync(filepath, updated);
