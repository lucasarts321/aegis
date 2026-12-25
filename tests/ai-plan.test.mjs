import test from "node:test";
import assert from "node:assert/strict";
import { checkPlan, fromAegis } from "../src/ai/check.ts";
import { ask, costOf } from "../scripts/plans/openai.mjs";
import { buildRequest, planSchema } from "../src/ai/prompt.ts";

const facts = {
  gold: 3000,
  extra_lives: 1,
  extra_lives_maximum: 3,
  equipped: [
    { name: "Shawl", sockets: 1, open_sockets: 0 },
    { name: "Boots of Speed", sockets: 1, open_sockets: 1 },
    { name: "Bracer", sockets: "not read" },
  ],
  backpack: [],
  reroll: { price: 209 },
  offers: [
    {
      id: "o1",
      name: "Pipe of Insight",
      type: "item",
      price: 2000,
      uses_up_your: ["Shawl"],
      can_pin: true,
    },
    {
      id: "o2",
      name: "Cloak",
      type: "item",
      price: 900,
      listed_as_part_of: "Pipe of Insight",
      can_pin: true,
    },
    {
      id: "o3",
      name: "Extra life",
      type: "extra life",
      price: 680,
      can_pin: false,
    },
    {
      id: "o4",
      name: "Acorn Shot",
      type: "augment for a hero ability",
      price: 495,
      rolled_effect: "Bonus damage +90",
      can_pin: true,
    },
    {
      id: "o5",
      name: "Item Base Stats",
      type: "augment",
      price: 400,
      can_pin: true,
    },
  ],
};
const step = (action, offer_id, total_price, more = {}) => ({
  action,
  offer_id,
  total_price,
  quantity: 1,
  goes_on: null,
  keep_in_backpack: false,
  replaces: null,
  why: "",
  ...more,
});
const plan = (steps, gold_left) => ({
  headline: "",
  steps,
  gold_left,
  saving: null,
  overlooked: [],
  hunt: [],
  build_note: "",
});
const check = (steps, left) => checkPlan(plan(steps, left), facts);

test("a plan that adds up passes", () => {
  const r = check(
    [
      step("pin", "o4", 0),
      step("buy", "o1", 2000),
      step("buy", "o3", 680),
      step("reroll", null, 209),
    ],
    111,
  );
  assert.deepEqual([r.breaks, r.slips, r.gold], [[], [], 111]);
});
test("overspending, wrong prices and invented offers are caught", () => {
  assert.match(
    check(
      [step("buy", "o1", 2000), step("buy", "o3", 1360, { quantity: 2 })],
      -360,
    ).breaks[0],
    /short by 360/,
  );
  assert.match(
    check(
      [step("buy", "o4", 450, { goes_on: "Boots of Speed" })],
      2550,
    ).slips.join(" "),
    /costs 495, not 450.*Gold left is 2505/,
  );
  assert.match(
    check([step("buy", "o9", 100)], 2900).breaks[0],
    /not in the shop/,
  );
});
test("lives, pins, rerolls and parts follow the shop's rules", () => {
  assert.match(
    check([step("buy", "o3", 2040, { quantity: 3 })], 960).breaks[0],
    /three extra lives/,
  );
  assert.match(
    check([step("pin", "o1", 0), step("pin", "o4", 0)], 3000).breaks[0],
    /second card/,
  );
  assert.match(
    check([step("pin", "o3", 0)], 3000).breaks[0],
    /cannot be pinned/,
  );
  assert.match(
    check([step("reroll", null, 209), step("buy", "o2", 900)], 1891).breaks[0],
    /gone after the reroll/,
  );
  assert.equal(
    check([step("reroll", null, 209), step("buy", "o3", 680)], 2111).ok,
    true,
  );
  assert.match(
    check([step("buy", "o1", 2000), step("buy", "o2", 900)], 100).breaks[0],
    /part of an item already bought/,
  );
});
test("sockets are counted, and used up parts cannot host an augment", () => {
  const a = step("buy", "o4", 495, { goes_on: "Boots of Speed" }),
    b = step("buy", "o5", 400, { goes_on: "Boots of Speed" });
  assert.equal(check([a], 2505).ok, true);
  assert.match(check([a, b], 2105).breaks[0], /no open socket/);
  assert.match(
    check([step("buy", "o4", 495, { goes_on: "Shawl" })], 2505).breaks[0],
    /no open socket/,
  );
  assert.match(
    check([step("buy", "o1", 2000), { ...b, goes_on: "Shawl" }], 600).breaks[0],
    /not an equipped item/,
  );
  // Unread sockets are unknown, not full.
  assert.equal(check([{ ...a, goes_on: "Bracer" }], 2505).ok, true);
});
test("full slots need an upgrade, a swap or the backpack", () => {
  const full = {
    ...facts,
    equipped: ["A", "B", "C", "D", "E", "F"].map((name) => ({
      name,
      open_sockets: 0,
    })),
  };
  const one = (more) =>
    checkPlan(plan([step("buy", "o2", 900, more)], 2100), full);
  assert.match(one({}).breaks[0], /no free item slot/);
  assert.equal(one({ replaces: "C" }).ok, true);
  assert.equal(one({ keep_in_backpack: true }).ok, true);
  assert.match(one({ replaces: "Z" }).breaks[0], /not equipped/);
});
test("an upgrade may name the part it uses up as the item it replaces", () => {
  assert.deepEqual(
    check([step("buy", "o1", 2000, { replaces: "Shawl" })], 1000).breaks,
    [],
  );
});
test("the app's plan is read into the same shape", () => {
  const p = fromAegis(
    {
      headline: "Buy Acorn Shot + 1 more",
      steps: [
        {
          kind: "pin",
          name: "Pin Pipe of Insight",
          effect: "Cloak · Agility -3",
        },
        {
          kind: "buy",
          name: "Acorn Shot",
          cost: 495,
          effect: "Bonus damage +90",
          socket: "Boots of Speed, socket 1 (check it first)",
        },
        { kind: "life", name: "2 extra lives", cost: 1360 },
        { kind: "reroll", name: "Reroll the shop", cost: 209 },
      ],
      remaining: 936,
      missed: [],
      hunt: [],
      build: [],
    },
    facts,
  );
  assert.deepEqual(
    p.steps.map((s) => [s.action, s.offer_id, s.quantity, s.goes_on]),
    [
      ["pin", "o2", 1, null],
      ["buy", "o4", 1, "Boots of Speed"],
      ["buy", "o3", 2, null],
      ["reroll", null, 1, null],
    ],
  );
  assert.equal(checkPlan(p, facts).ok, true);
});
test("the request is text only, not stored, and strict", () => {
  const r = buildRequest(facts, {
    model: "gpt-6.2-sol",
    effort: "medium",
    maxOutput: 8000,
  });
  assert.equal(r.store, false);
  assert.equal(typeof r.input, "string");
  // Strict mode needs every property listed as required.
  (function walk(s) {
    if (s.type === "object") {
      assert.deepEqual(
        [...s.required].sort(),
        Object.keys(s.properties).sort(),
      );
      assert.equal(s.additionalProperties, false);
      Object.values(s.properties).forEach(walk);
    } else if (s.type === "array") walk(s.items);
  })(planSchema);
});
test("cost counts cached input and output separately", () => {
  const usage = {
    input_tokens: 3000,
    input_tokens_details: { cached_tokens: 1000, cache_write_tokens: 0 },
    output_tokens: 1000,
  };
  assert.equal(costOf("gpt-6.2-sol", usage).toFixed(6), "0.014100");
});
test("failed, refused and cut off replies never become a plan or show the key", async () => {
  const reply = (status, body) => async () => ({
    ok: status < 400,
    status,
    json: async () => body,
  });
  const go = (f) =>
    ask({ model: "gpt-6.2-sol" }, { key: "sk-secret", fetcher: f });
  await assert.rejects(
    go(
      reply(401, {
        error: { code: "invalid_api_key", message: "bad sk-secret" },
      }),
    ),
    (e) => /401/.test(e.message) && !/secret/.test(e.message),
  );
  const message = (part) => [
    { type: "reasoning" },
    { type: "message", content: [part] },
  ];
  assert.equal(
    (
      await go(
        reply(200, {
          status: "completed",
          output: message({ type: "refusal", refusal: "no" }),
        }),
      )
    ).problem,
    "refused",
  );
  assert.equal(
    (
      await go(
        reply(200, {
          status: "incomplete",
          incomplete_details: { reason: "max_output_tokens" },
          output: message({ type: "output_text", text: '{"a"' }),
        }),
      )
    ).problem,
    "max_output_tokens",
  );
  assert.deepEqual(
    (
      await go(
        reply(200, {
          status: "completed",
          output: message({ type: "output_text", text: '{"a":1}' }),
        }),
      )
    ).plan,
    { a: 1 },
  );
});
