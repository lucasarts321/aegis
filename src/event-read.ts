import type { Choice, Npc, RescueBoard } from "./rescue-read";
import type { Scan, Word } from "./vision";

// Dimensions are relative to the middle of the 1440-high reference HUD.
// The NPC and the cards shift by half a column for every added choice.
// Each card owns its own title, body and quote. Nothing on a neighboring
// card, objective list or inventory bar may supply a missing amount.
type Box = { text: string; x: number; y: number; h: number };
type Card = {
  title: string;
  body: string;
  zoom: string;
  footer: string;
  selecting: boolean;
};
type Panel = { head: string; intro: string; cards: Card[] };
type Vendor = Exclude<Npc, "Pogo" | "Tubby" | "Crumpy">;

const vendors: Vendor[] = [
  "Eggmund",
  "Asmodeal",
  "Shifty",
  "Smitty",
  "Ditto",
  "Recycleseus",
  "Doozy",
  "Rubick",
  "Splashy",
  "Zappy",
  "Bashy",
  "Keeno",
  "Fortuna",
];
const headerNames: Map<string, Vendor> = new Map(
  vendors.map((n) => [n.toLowerCase(), n]),
);
const quoteText = (n: number) => n.toLocaleString("en-US") + " gold";
function amount(raw: string) {
  if (!/^(?:[1-9]\d{0,4}|[1-9]\d?,\d{3})$/.test(raw)) return;
  return Number(raw.replace(",", ""));
}
function boxes(scan: Scan, list: Word[]) {
  const s = 1440 / scan.height;
  return list.flatMap((w) => {
    const x = (w.x + w.w / 2 - scan.width / 2) * s,
      y = (w.y + w.h / 2) * s,
      h = w.h * s;
    return w.w > 0 &&
      Math.abs(x) < 925 &&
      y > 441 &&
      y < 1090 &&
      h >= 8 &&
      h <= 60
      ? [{ x, y, h, text: w.text.trim() }]
      : [];
  });
}
function rows(list: Box[]) {
  const lines: Box[][] = [];
  for (const box of [...list].sort((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (!line || box.y - line[0].y > 10) lines.push([box]);
    else line.push(box);
  }
  return lines.map((row) =>
    row
      .sort((a, b) => a.x - b.x)
      .map((b) => b.text)
      .join(" "),
  );
}
function compact(raw: string) {
  // Never concatenate neighboring numeric tokens into a larger price.
  return raw
    .toLowerCase()
    .replace(/(\d)\s+(?=\d)/g, "$1|")
    .replace(/[\s!?':’]/g, "")
    .replace(/[−–]/g, "-")
    .replace(/\.$/, "");
}
const read = (
  list: Box[],
  x: number,
  width: number,
  from: number,
  to: number,
) =>
  compact(
    rows(
      list.filter((b) => Math.abs(x - b.x) < width && b.y >= from && b.y <= to),
    ).join(" "),
  );
function layout(words: Box[], zoom: Box[], count: number): Panel {
  const h = -170.5 * count;
  const cards = Array.from({ length: count }, (_, i) => {
    const x = 215 + (i - (count - 1) / 2) * 341;
    const field = words.filter((w) => Math.abs(w.x - x) < 159 && w.y > 540);
    // OCR can join two words with a dash that is not on the card.
    let title = read(field, x, 159, 580, 626).replace(
        /([a-z])[-–—]([a-z])/g,
        "$1$2",
      ),
      body = read(field, x, 159, 627, 868);
    // A long name can wrap. Move only an exact title suffix.
    if (
      body.startsWith("augment") &&
      /^(?:cooldownreduction|areaofeffect|spellamplification|magicresistance|glasscannon|hexedbargain)$/.test(
        title,
      )
    ) {
      title += "augment";
      body = body.slice("augment".length);
    }
    // While hovering, the cursor may cover the end of a name. Only repair
    // the title from a second, independent label on the same offer.
    if (
      /^fillaugmentslo[a-z]{1,2}$/.test(title) &&
      body.includes("returnin2stages") &&
      body.endsWith("emptyaugmentslotfilled")
    )
      title = "fillaugmentslots";
    if (
      /^augmentamp[^0-9]{1,3}ier$/.test(title) &&
      read(words, x + 185, 130, 461, 497) === "augmentamplifier" &&
      /^augmentpower\+(15|25|35)%$/.test(read(words, x + 215, 130, 503, 533))
    )
      title = "augmentamplifier";
    return {
      title,
      body,
      footer: read(field, x, 115, 869, 927),
      zoom: read(zoom, x, 159, 627, 868),
      selecting: read(field, x, 155, 545, 573) === "chooseanitem",
    };
  });
  return {
    head: read(words, h, 134, 455, 494),
    intro: read(words, h, 187, 499, 535),
    cards,
  };
}

// In the actual recording the character model obscures parts of several
// NPC names. Use independent, spatially matched evidence only in that case.
// A bare name, price, shop title or chat string cannot trigger this reader.
function identify({ head, intro, cards }: Panel): Vendor | undefined {
  const names = cards.map((c) => c.title);
  const direct = headerNames.get(head);
  if (
    direct &&
    (cards.some((c) => c.selecting) ||
      names.some((t) =>
        /^(?:leave|.*augment|takethegold|safeoption|reachforthechest|taketheegg|turnintheegg|doubleornothing|youhavenoegg|fillaugmentslots|collectyour|youleftnothing|tuneaugments|scrapitem|gold|unwaveringcondition|purchasethe|rather|giveitem|offeranitem)/.test(
          t,
        ),
      ))
  )
    return direct;
  if (/^(?:crumpy|tubby|pogo)$/.test(head)) return;
  // Keeno's own model covers part of the name and the greeting. All of the
  // card names, in place, plus a piece of the greeting identify the panel.
  if (/savingme/.test(intro)) {
    const all = (...needed: string[]) =>
      names.length === needed.length && needed.every((n) => names.includes(n));
    if (all("cooldownreductionaugment", "areaofeffectaugment", "takethegold"))
      return "Keeno";
    if (
      all("spellamplificationaugment", "magicresistanceaugment", "takethegold")
    )
      return "Zappy";
    if (all("glasscannonaugment", "takethegold")) return "Bashy";
    if (all("reachforthechest", "safeoption")) return "Fortuna";
  }
  const first = cards[0],
    exit = names.at(-1) === "leave";
  if (cards.length === 3) {
    if (
      /savingme$/.test(intro) &&
      names.includes("plungeaugment") &&
      names.includes("splashaugment") &&
      names.includes("takethegold")
    )
      return "Splashy";
    if (
      exit &&
      names.includes("+1itemchargeaugment") &&
      names.includes("augmentamplifier") &&
      /^take.*ick$/.test(intro)
    )
      return "Doozy";
  }
  if (cards.length === 2 && exit) {
    if (
      first.title === "fillaugmentslots" &&
      first.body.includes("returnin2stages") &&
      first.body.includes("emptyaugmentslotfilled")
    )
      return "Shifty";
    if (
      /fleamarket$/.test(intro) &&
      ["gold", "hexedbargainaugment", "unwaveringcondition"].includes(
        first.title,
      )
    )
      return "Asmodeal";
    if (first.title === "taketheegg" && intro === "ihaveaquestforyou")
      return "Eggmund";
    if (first.title === "scrapitem" && intro.includes("scrapheap"))
      return "Recycleseus";
    if (first.title === "duplicateaugment" && intro === "augmentduplicator")
      return "Ditto";
    if (first.title === "tuneaugments" && intro === "augmentarchitect")
      return "Smitty";
  }
}

const make = (key: string, name: string, effect: string): Choice => ({
  key,
  name,
  effect,
});
const leave = () => make("leave", "Leave", "Keep current build");
function goldCard({ title, body, footer }: Card): Choice | undefined {
  if (title !== "takethegold" || footer) return;
  const m = /^receive([\d,]+)gold$/.exec(body);
  const gold = m && amount(m[1]);
  if (gold)
    return { ...make("gold", "Take the Gold", "+" + quoteText(gold)), gold };
}

// WinRT can drop a tiny percentage altogether. If a second crop is present,
// it must agree with every visible sign and amount on the first pass.
function matches(card: Card, expected: string) {
  const passes = [card.body, card.zoom].filter(Boolean);
  return (
    passes.includes(expected) &&
    passes.every((value) => {
      if (value === expected) return true;
      // A long wrapped card can put the last word outside the enlarged
      // crop. Permit this only when the full primary read agrees with
      // every number and sign and only trailing letters are absent.
      if (
        card.body === expected &&
        expected.startsWith(value) &&
        /^[a-z]+$/.test(expected.slice(value.length))
      )
        return true;
      return [...expected.matchAll(/\d+%/g)].some(
        (m) => value === expected.replace(m[0], ""),
      );
    })
  );
}
function vip(npc: Vendor, c: Card): Choice | undefined {
  if (c.footer) return;
  if (c.title === "takethegold") return goldCard(c);
  switch (npc) {
    case "Zappy":
      if (
        c.title === "spellamplificationaugment" &&
        matches(c, "gain8%spellamplification")
      )
        return make(
          "spell_amp",
          "Spell Amplification",
          "+8% spell amplification",
        );
      if (
        c.title === "magicresistanceaugment" &&
        matches(c, "gain15%magicresistance")
      )
        return make(
          "magic_resistance",
          "Magic Resistance",
          "+15% magic resistance",
        );
      return;
    case "Keeno":
      if (
        c.title === "cooldownreductionaugment" &&
        matches(c, "gain9%cooldownreductionbutlose30areaofeffect")
      )
        return make(
          "cooldown_reduction",
          "Cooldown Reduction",
          "+9% cooldown reduction / -30 area of effect",
        );
      if (
        c.title === "areaofeffectaugment" &&
        matches(c, "gain65areaofeffectbutlose8%cooldownreduction")
      )
        return make(
          "aoe_bonus",
          "Area of Effect",
          "+65 area of effect / -8% cooldown reduction",
        );
      return;
    case "Bashy":
      if (
        c.title === "glasscannonaugment" &&
        matches(c, "deal10%moredamagebuttake10%moredamage")
      )
        return make(
          "glass_cannon",
          "Glass Cannon",
          "+10% damage dealt / +10% damage taken",
        );
      return;
    case "Fortuna":
      if (
        c.title === "reachforthechest" &&
        /^receivearandomamountofgoldbetween100and1,?000$/.test(c.body)
      )
        return make("random_gold", "Reach for the Chest", "100–1,000 gold");
      if (c.title === "safeoption" && c.body === "receive300gold")
        return { ...make("safe", "Safe Option", "+300 gold"), gold: 300 };
      return;
    case "Splashy": {
      const plunge = c.title === "plungeaugment";
      if (!plunge && c.title !== "splashaugment") return;
      // In the sampled cards WinRT consistently reads the literal "10" as
      // "IO". Accept only this exact token in Splash's fixed +10 / -5 pair.
      const m =
        /^gain(30|10|io)(strength|intelligence|agility)andlose(20|5)(strength|intelligence|agility)$/.exec(
          c.body,
        );
      if (
        !m ||
        m[2] === m[4] ||
        (plunge
          ? m[1] !== "30" || m[3] !== "20"
          : m[1] === "30" || m[3] !== "5")
      )
        return;
      const cap = (v: string) => v[0].toUpperCase() + v.slice(1);
      const gain = cap(m[2]),
        loss = cap(m[4]);
      const effect =
        "+" + (plunge ? 30 : 10) + " " + gain + " / -" + m[3] + " " + loss;
      return {
        ...make(
          plunge ? "plunge" : "splash",
          plunge ? "Plunge Augment" : "Splash Augment",
          effect,
        ),
        gain,
        loss,
      };
    }
  }
}

function quest(c: Card): Choice | undefined {
  if (c.footer) return;
  if (c.title === "youhavenoegg.leave" || c.body === "youhavenoegg.leave")
    return make("no_egg", "No Egg", "Leave");
  const reward =
    /partyreceives([\d,]+)gold(?:instead\.ifitbreaks,?yougetnothing)?$/.exec(
      c.body,
    );
  const gold = reward && amount(reward[1]);
  if (!gold) return;
  const payment = quoteText(gold) + " each";
  if (
    c.title === "taketheegg" &&
    c.body.includes("reduces") &&
    c.body.includes("healing") &&
    c.body.includes("breaksifyoudie") &&
    c.body.includes("nextboss")
  )
    return {
      ...make(
        "take_egg",
        "Take the Egg",
        payment + " after boss / Less healing, breaks on death",
      ),
      gold,
    };
  if (c.title === "turnintheegg" && c.body.includes("everyoneinyourparty"))
    return {
      ...make("turn_in_egg", "Turn in the Egg", payment + " now"),
      gold,
    };
  if (
    c.title === "doubleornothing" &&
    c.body.includes("nextboss") &&
    /ifitbreaks,?yougetnothing$/.test(c.body)
  )
    return {
      ...make(
        "double_or_nothing",
        "Double or Nothing",
        payment + " after boss / Lose payout if broken",
      ),
      gold,
    };
}
function asmodeal(c: Card): Choice | undefined {
  if (c.footer) return;
  if (c.title === "gold") {
    const m = /^trade[1il]maxlifeslotfor([\d,]+)gold$/.exec(c.body);
    const gold = m && amount(m[1]);
    if (gold)
      return {
        ...make(
          "trade_gold",
          "Gold",
          "+" + quoteText(gold) + " / -1 max life slot",
        ),
        gold,
      };
  }
  if (
    c.title === "hexedbargainaugment" &&
    /^trade[1il]maxlifeslotforahexedbargainaugment-10%shopcost,?-15%maxmana$/.test(
      c.body,
    )
  )
    return make(
      "trade_shop_discount",
      "Hexed Bargain",
      "-10% shop cost / -1 max life slot, -15% max mana",
    );
  if (
    c.title === "unwaveringcondition" &&
    /^lose[1il]maxlife,?receiveunwaveringcondition$/.test(c.body)
  )
    return make(
      "trade_unwavering_condition",
      "Unwavering Condition",
      "Unwavering Condition / -1 max life slot",
    );
}

// Item menus cover the offer title, description and price. Never treat the
// hovered item's sell value as the service cost or a scrap payout.
function service(npc: Vendor): Choice | undefined {
  switch (npc) {
    case "Recycleseus":
      return make(
        "scrap",
        "Scrap Item",
        "Recover all augments / Destroys item",
      );
    case "Shifty":
      return make(
        "fill",
        "Fill Augment Slots",
        "Fill empty sockets / Item gone for 2 stages",
      );
    case "Smitty":
      return make(
        "reroll",
        "Tune Augments",
        "One random target, same rarities",
      );
    case "Ditto":
      return make("duplicate", "Duplicate Augment", "Copy a random augment");
    case "Rubick":
      return make("give_item", "Offer an Item", "Verify the item and payout");
  }
}
function paid(offer: Choice, raw: string): Choice | undefined {
  const price = amount(raw);
  if (!price) return;
  const [gain, loss] = offer.effect.split(" / ");
  return {
    ...offer,
    price,
    effect: gain + " / " + quoteText(price) + (loss ? " · " + loss : ""),
  };
}

function utility(npc: Vendor, c: Card): Choice | undefined {
  const { title, body, footer } = c;
  if (title === "leave" && !footer) {
    if (npc === "Eggmund" && body === "youhavenoegg.leave")
      return make("no_egg", "No Egg", "Leave");
    if (
      !body ||
      (npc === "Eggmund" && body === "ihavenointerestinyouoryouregg") ||
      (npc === "Shifty" && body === "youleftnothingwithme.leave")
    )
      return leave();
    return;
  }
  if (npc === "Eggmund") return quest(c);
  if (npc === "Asmodeal") return asmodeal(c);
  if (npc === "Doozy") {
    if (body && footer) return;
    if (title === "+1itemchargeaugment")
      return paid(
        make("item_extra_charge", "+1 Item Charge", "One extra use"),
        body || footer,
      );
    if (title === "augmentamplifier")
      return paid(
        make(
          "universal_amplifier",
          "Augment Amplifier",
          "Boost other augments",
        ),
        body || footer,
      );
    return;
  }
  if (npc === "Rubick") {
    if (title === "purchasethetome" && !(body && footer))
      return paid(
        make("tome", "Purchase the Tome", "Tome of Aghanim"),
        body || footer,
      );
    if (title === "purchasethescroll" && !(body && footer))
      return paid(
        make("scroll", "Purchase the Scroll", "Scroll of Aghanim"),
        body || footer,
      );
    if (
      /^(?:rather\.*curiouswhatdoyouofferme|offeranitem|giveitem)$/.test(
        title + body,
      ) &&
      !footer
    )
      return service(npc);
    return;
  }
  if (
    npc === "Shifty" &&
    title.startsWith("collectyour") &&
    body === "allemptysocketsnowhaveaugments" &&
    !footer
  )
    return make(
      "collect",
      "Collect Item",
      "Retrieve your item with filled sockets",
    );
  if (
    npc === "Shifty" &&
    title + body === "youleftnothingwithme.leave" &&
    !footer
  )
    return leave();
  const offer = service(npc);
  if (!offer) return;
  if (
    npc === "Recycleseus" &&
    title === "scrapitem" &&
    /^extractallaugmentso[nr][yv]ouritembutitisdestroyedintheprocess$/.test(
      body,
    ) &&
    !footer
  )
    return offer;
  if (
    npc === "Shifty" &&
    title === "fillaugmentslots" &&
    body.startsWith("leaveyouritem") &&
    body.includes("returnin2stages") &&
    body.endsWith("emptyaugmentslotfilled")
  )
    return paid(offer, footer);
  if (
    npc === "Smitty" &&
    title === "tuneaugments" &&
    body.includes("randomabilityorsouvenir") &&
    body.endsWith("raritiesstaythesame")
  )
    return paid(offer, footer);
  if (
    npc === "Ditto" &&
    title === "duplicateaugment" &&
    body === "duplicatearandomaugmentonanitem"
  )
    return paid(offer, footer);
}

const required: Partial<Record<Vendor, string[]>> = {
  Bashy: ["glass_cannon", "gold"],
  Fortuna: ["random_gold", "safe"],
  Keeno: ["cooldown_reduction", "aoe_bonus", "gold"],
  Zappy: ["spell_amp", "magic_resistance", "gold"],
  Splashy: ["plunge", "splash", "gold"],
  Doozy: ["item_extra_charge", "universal_amplifier", "leave"],
  Recycleseus: ["scrap", "leave"],
  Ditto: ["duplicate", "leave"],
  Smitty: ["reroll", "leave"],
};
function complete(npc: Vendor, choices: Choice[]) {
  const keys = new Set(choices.map((c) => c.key));
  if (keys.size !== choices.length || !keys.size) return false;
  const exact = (...needed: string[]) =>
    needed.length === keys.size && needed.every((k) => keys.has(k));
  const expected = required[npc];
  if (expected) return exact(...expected);
  if (npc === "Shifty")
    return (
      exact("fill", "leave") ||
      exact("collect") ||
      exact("collect", "leave") ||
      exact("leave")
    );
  if (npc === "Asmodeal") return keys.has("leave") && keys.size === 2;
  if (npc === "Eggmund")
    return (
      exact("take_egg", "leave") ||
      exact("turn_in_egg", "double_or_nothing") ||
      exact("turn_in_egg", "double_or_nothing", "leave") ||
      exact("turn_in_egg", "leave") ||
      exact("turn_in_egg") ||
      exact("no_egg")
    );
  if (npc === "Rubick")
    return (keys.size > 1 && keys.has("leave")) || exact("give_item");
  return false;
}

function hoveredItem(
  words: Box[],
): Pick<RescueBoard, "hovered" | "hoveredEffect"> {
  const labels = words.filter(
    (w) => w.y > 620 && w.y < 913 && w.text.toUpperCase() === "AUGMENTS",
  );
  if (labels.length !== 1) return {};
  const { x, y } = labels[0];
  if (!read(words, x - 448, 115, y - 8, y + 8).includes("ability")) return {};
  const name = rows(
    words.filter(
      (w) =>
        w.x > x - 490 &&
        w.x < x - 140 &&
        Math.abs(w.y - y + 66) < 12 &&
        w.h >= 17,
    ),
  );
  if (name.length !== 1 || !/^[A-Z][A-Z0-9' -]{2,39}$/.test(name[0])) return {};
  const effects = rows(
    words.filter(
      (w) => w.x > x - 65 && w.x < x + 245 && w.y > y + 20 && w.y < y + 157,
    ),
  );
  if (!effects.length || !/^[A-Z][A-Z0-9' -]+$/.test(effects[0])) return {};
  const end = effects.findIndex((e) =>
    /^(?:COMMON|UNCOMMON|RARE|LEGENDARY|ELDRITCH|ANCIENT)$/.test(e),
  );
  if (end < 2) return {};
  const titleCase = (value: string) =>
    value.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const rolls: string[] = [];
  for (const row of effects.slice(1, end)) {
    const m = /^([A-Z][A-Z ]+): *([+\-−] *\d+(?:\.\d+)?%?)$/.exec(row);
    if (!m) return {};
    rolls.push(titleCase(m[1]) + " " + m[2].replace(/\s/g, ""));
  }
  return {
    hovered: name[0],
    hoveredEffect: titleCase(effects[0]) + " · " + rolls.join(" / "),
  };
}
const rescues = new Set<Vendor>([
  "Bashy",
  "Fortuna",
  "Splashy",
  "Keeno",
  "Zappy",
]);

export function readEncounter(scan: Scan): RescueBoard | undefined {
  // Avoid a second layout pass in combat or the shop. Require some text
  // in the NPC block as well as an action card (or its item selector).
  const words = boxes(scan, scan.words);
  if (
    !words.some((w) => w.x < 0 && w.y >= 455 && w.y < 535) ||
    !words.some((w) => w.x > -430 && w.y >= 545 && w.y <= 626)
  )
    return;
  // A placement prompt can appear one frame before Doozy's board fades.
  // Hand control back to the socket reader as soon as that happens.
  if (
    read(words, 565, 250, 914, 956).includes(
      "chooseasockettoapplythisaugmentto",
    )
  )
    return;
  const zoom = boxes(scan, scan.componentWords ?? []);
  let partial: RescueBoard | undefined;
  for (const count of [2, 3, 1, 4]) {
    const panel = layout(words, zoom, count);
    const npc = identify(panel);
    if (!npc) continue;
    const { cards } = panel;
    if (cards.some((c) => c.selecting)) {
      const active = service(npc);
      if (
        active &&
        headerNames.get(panel.head) === npc &&
        panel.intro &&
        cards.filter((c) => c.selecting).length === 1
      )
        return {
          npc,
          choices: [active],
          reliable: true,
          selecting: true,
          ...hoveredItem(words),
        };
      continue;
    }
    const choices = cards
      .map((c) => (rescues.has(npc) ? vip(npc, c) : utility(npc, c)))
      .filter((c): c is Choice => !!c);
    const reliable = choices.length === count && complete(npc, choices);
    if (reliable) return { npc, choices, reliable };
    if (!partial || partial.choices.length < choices.length)
      partial = { npc, choices, reliable: false };
  }
  return partial;
}
