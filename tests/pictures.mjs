// Tests that read Valve's pictures run only where `npm run art` copied them.
import { existsSync, readFileSync } from "node:fs";
import { placeholder } from "../scripts/placeholders.mjs";

const one = "reference/midway/baby-roshan.png";
export const pictures = {
  skip:
    existsSync(one) && !readFileSync(one).equals(placeholder)
      ? false
      : "needs npm run art",
};
