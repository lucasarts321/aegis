import type { ShopFacts } from "./facts";

// The request a model gets for one shop. Text only, no screenshot.
export type AiStep = {
  action: "pin" | "buy" | "reroll";
  offer_id: string | null;
  quantity: number;
  total_price: number;
  goes_on: string | null;
  keep_in_backpack: boolean;
  replaces: string | null;
  why: string;
};
export type AiPlan = {
  headline: string;
  steps: AiStep[];
  gold_left: number;
  saving: string | null;
  overlooked: string[];
  hunt: string[];
  build_note: string;
};
const text = (description: string) => ({ type: "string", description });
const maybe = (type: string, description: string) => ({
  type: [type, "null"],
  description,
});

export const planSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "headline",
    "steps",
    "gold_left",
    "saving",
    "overlooked",
    "hunt",
    "build_note",
  ],
  properties: {
    headline: text("The whole call in under 10 words."),
    steps: {
      type: "array",
      description: "Everything to do in this shop, in order.",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "action",
          "offer_id",
          "quantity",
          "total_price",
          "goes_on",
          "keep_in_backpack",
          "replaces",
          "why",
        ],
        properties: {
          action: {
            type: "string",
            enum: ["pin", "buy", "reroll"],
            description:
              "pin costs nothing and keeps one card for a later shop. Extra lives are a buy.",
          },
          offer_id: maybe("string", "The offer's id. Null for a reroll."),
          quantity: {
            type: "integer",
            description: "1, or up to 3 for extra lives.",
          },
          total_price: {
            type: "integer",
            description: "Price times quantity. 0 for a pin.",
          },
          goes_on: maybe(
            "string",
            "For an augment, the exact name of the equipped or just bought item that takes it. Otherwise null.",
          ),
          keep_in_backpack: {
            type: "boolean",
            description: "True when a bought item waits in the backpack.",
          },
          replaces: maybe(
            "string",
            "The equipped item moved out to make room, or null.",
          ),
          why: text("One or two short sentences for a player mid-game."),
        },
      },
    },
    gold_left: { type: "integer", description: "Gold after every step." },
    saving: maybe("string", "What the leftover gold is for, or null."),
    overlooked: {
      type: "array",
      items: { type: "string" },
      description:
        "Things the player already owns and has not used, or a real danger. Empty if none.",
    },
    hunt: {
      type: "array",
      items: { type: "string" },
      description: "Up to 4 things to look for in the next shops.",
    },
    build_note: text("One sentence on how the build stands."),
  },
};

export const instructions = `You coach one player through a run of Midway Madness, a four-player Dota 2 custom game. Players fight waves and bosses, and between fights each player visits a shop. Plan the player's whole visit to the shop described in the message.

What this player cares about:
- The first souvenir decides the build for the whole run. Favor what feeds it: augments for it, augments for the ability it uses, and stats that trigger it more often.
- Think about the next fight. Early on there is time to finish recipes. Before a boss, look for missing defenses and damage that works on a single target. In the last shop, leftover gold is worthless.
- Weigh each extra life on its own against the upgrade it would delay. A frontline hero with zero extra lives puts the whole team at risk.
- Avoid Black King Bar unless something specific calls for it. Eul's Scepter is a high priority, above all near the final boss. Value magic resistance.
- A good offer can still be wrong when all six slots are full. Name what would leave and what that costs.

Rules of the shop:
- Use only the offers, prices and items in the message. This mode changes many Dota items, so rely on the descriptions given rather than on what you remember. If something is marked not read or not known, say so when it matters and do not guess it.
- Prices are final and already discounted for parts the player owns. Buying a finished item uses up those parts, and the augments in them stay with the new item.
- Gold may never go below zero at any step.
- An augment needs an open socket on an equipped item, or on an item bought in this plan. Each one takes a socket of its own.
- Six item slots are active and three more are backpack. Items in the backpack give nothing.
- "listed_as_part_of" is a component of the bigger offer above it. Buy the component or the finished item, not both.
- Extra lives stop at three in total. The price of the next one can change after each purchase.
- A reroll replaces the offers except extra lives, so buy what you want first. You cannot see what it brings. A free reroll keeps until it is used.
- Only one card can be pinned. A pin survives a reroll and stays for later shops, at a price that may change.
- The figures from public games are associations. Use them to choose between close options, never as proof.

Write for someone reading a phone during a game: plain words, exact names, no emoji. Give the complete plan, not one purchase. If saving is better than buying, say so and say what for.`;

export function buildRequest(
  facts: ShopFacts,
  {
    model,
    effort,
    maxOutput,
  }: { model: string; effort: string; maxOutput: number },
) {
  return {
    model,
    store: false,
    reasoning: { effort },
    max_output_tokens: maxOutput,
    instructions,
    input: "The shop, as JSON:\n" + JSON.stringify(facts),
    text: {
      format: {
        type: "json_schema",
        name: "shop_plan",
        strict: true,
        schema: planSchema,
      },
    },
  };
}
