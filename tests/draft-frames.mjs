// The bottom of a real pick screen (21 December 2026, 3440 x 1440), without
// the players' names. The rest of the frame is black.
// They show game art, so they are not in the repository.
import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
const words = JSON.parse(readFileSync("tests/draft-words.json", "utf8"));
const canvas = (name) =>
  sharp({
    create: { width: 1400, height: 586, channels: 3, background: "#000" },
  }).composite([{ input: `tests/draft-${name}.png`, left: 0, top: 440 }]);

export const frames = ["picking", "hover", "chosen"];
export const pictures = {
  skip:
    !frames.every((name) => existsSync(`tests/draft-${name}.png`)) &&
    "needs pictures of the pick screen",
};
export async function pixels(name) {
  const { data, info } = await canvas(name)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}
/** What the capture command returns for this frame. */
export async function scan(name) {
  const jpg = await canvas(name).jpeg({ quality: 88 }).toBuffer();
  return {
    width: 3440,
    height: 1440,
    words: words[name],
    preview: "data:image/jpeg;base64," + jpg.toString("base64"),
  };
}
