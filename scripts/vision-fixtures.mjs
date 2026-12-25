// Offline test inputs. These are labeled synthetic diagrams of name/price
// geometry using the existing reference thumbnails, not game screenshots.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const catalog = JSON.parse(
  readFileSync("reference/midway/catalog.json", "utf8"),
);
const browser = await chromium.launch({ channel: "chrome" });
function image(label, size = 58) {
  const row = catalog.find((e) => e.name === label);
  const src = readFileSync("reference/" + row.path, "base64");
  return (
    '<img alt="" src="data:image/png;base64,' + src + '" height="' + size + '">'
  );
}
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  });
  const styles = `<style>
 *{box-sizing:border-box}body{margin:0;background:#131c2b;color:#edf3fe;font:600 22px Arial;text-align:center}
 header{position:absolute;left:0;top:0;padding:30px 44px;color:#b3c8de;font-size:17px;letter-spacing:1px}
 main{margin:108px auto 0;display:flex;gap:12px;width:1196px}article{width:290px;border:1px solid #63718c;background:#253449;padding-top:18px;height:668px}
 h2{margin:0 0 14px;text-transform:uppercase;font-size:22px}img{display:block;margin:0 auto}
 b{display:block;color:#ffde79;font-size:24px;margin-top:14px}section{margin:22px auto;background:#1a283d;padding:25px 0;min-height:100px}
 section:first-child{margin-top:0}footer{padding:44px 0;font-size:23px}h1{padding-top:182px;font-size:36px}
 .relic{width:936px;gap:18px;margin-top:44px}.relic article{width:300px;height:328px;padding-top:49px}.relic h2{margin-top:25px}
 .control{position:absolute;bottom:50px;right:48px;color:#e4e8ee}p{font-size:18px;font-weight:normal;color:#ced6e5;line-height:1.55;margin:14px 21px}
 </style><header>AEGIS / SYNTHETIC TEST INPUT</header>`;
  const card = (name, cost) =>
    "<article><h2>" +
    name +
    "</h2>" +
    image(name) +
    "<b>TOTAL: " +
    cost +
    "</b></article>";
  const relic = (name, description) =>
    "<article>" +
    image(name, 68) +
    "<h2>" +
    name +
    "</h2><p>" +
    description +
    "</p></article>";
  const tests = {
    shop:
      "<main>" +
      card("Pipe of Insight", "3868") +
      card("Force Staff", "1782") +
      card("Moon Shard", "3240") +
      "<article><section>Augments</section><section><h2>Limited Time Offer</h2>" +
      image("Cloak", 54) +
      "<p>Cloak</p><b>927</b></section><section><h2>Lives</h2>" +
      image("Extra life", 40) +
      '<b>680</b></section></article></main><footer>Re-roll Shop &nbsp; 150</footer><div class="control">Gold 2756</div>',
    souvenir:
      '<h1>Choose your free souvenir!</h1><main class="relic">' +
      relic("Warped Saw", "Launch a second Chakram") +
      relic("Fishing Pole", "Gain damage block") +
      relic("Gorgon's Gem", "Create a mana barrier") +
      "</main>",
  };
  for (const [name, body] of Object.entries(tests)) {
    await page.setContent(styles + body);
    await page.evaluate(() =>
      Promise.all([...document.images].map((i) => i.decode())),
    );
    await page.screenshot({ path: "scripts/vision-" + name + ".png" });
  }
} finally {
  await browser.close();
}
