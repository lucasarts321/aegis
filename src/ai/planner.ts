import type { ShopFacts } from "./facts";
import type { AiPlan } from "./prompt";
import { buildRequest } from "./prompt.ts";
import { complete, exact, reuse, shopKey, type SavedPlan } from "./key.ts";

// The only way from the coach to an AI model. It decides when to ask. The
// desktop side (ai.rs) holds the key, the switch, the limits and the record.
export const settings = {
  model: "gpt-6.2-sol",
  effort: "medium",
  maxOutput: 8000,
};
/** How long a shop must hold still, and how long to wait for missing details. */
const settle = 1500,
  patience = 4000,
  pause = 60000;

export type Job = {
  run: string;
  core: string;
  shop: string;
  saved: Omit<SavedPlan, "plan">;
  request: ReturnType<typeof buildRequest>;
};
/** Anything but a plan means the local plan stays. */
export type Reply = { plan?: AiPlan; reason?: string };
export type Backend = {
  enabled: () => Promise<boolean>;
  saved: (core: string) => Promise<SavedPlan[]>;
  ask: (job: Job) => Promise<Reply>;
};

/** Text that must never leave this PC. */
export function leaks(text: string) {
  const found: string[] = [];
  if (/\b\d{8,}\b/.test(text))
    found.push("a long number, such as a match or account ID");
  if (/[A-Z]:\\|\/Users\//i.test(text)) found.push("a file path");
  if (/steam|@|https?:/i.test(text)) found.push("an account, address or link");
  return found;
}

export class AiPlanner {
  private rows = new Map<string, SavedPlan[]>();
  private busy = false;
  private on = false;
  private asked = -Infinity;
  private quiet = -Infinity;
  private tried = new Set<string>();
  private current?: {
    facts: ShopFacts;
    run: string;
    sign: string;
    since: number;
  };
  private backend: Backend;
  private changed: () => void;
  constructor(backend: Backend, changed: () => void = () => {}) {
    this.backend = backend;
    this.changed = changed;
  }

  /** The shop on screen, or nothing when there is none or it is half read. */
  look(facts: ShopFacts | undefined, run: string, now: number) {
    if (!facts) {
      this.current = undefined;
      return;
    }
    const sign = exact(shopKey(facts));
    this.current = {
      facts,
      run,
      sign,
      since: this.current?.sign === sign ? this.current.since : now,
    };
  }

  /** A saved plan that still fits. Never waits and never asks. */
  plan(facts: ShopFacts): AiPlan | undefined {
    const key = shopKey(facts);
    for (const row of this.rows.get(key.core) ?? []) {
      const plan = reuse(row, key, facts);
      if (plan) return plan;
    }
  }

  /** Call regularly. Asks once when a new shop has held still. */
  async tick(now: number): Promise<void> {
    const view = this.current;
    if (!view || this.busy || now < this.quiet) return;
    const { facts, run, sign } = view;
    if (this.tried.has(sign)) return;
    const key = shopKey(facts);
    if (now - view.since < (complete(key, facts) ? settle : patience)) return;
    this.busy = true;
    try {
      if (now - this.asked > 5000) {
        this.on = await this.backend.enabled();
        this.asked = now;
      }
      if (!this.on) return;
      if (!this.rows.has(key.core))
        this.rows.set(key.core, await this.backend.saved(key.core));
      if (this.plan(facts)) return;
      // The shop may have moved on while the saved plans were loading.
      if (this.current?.sign !== sign) return;
      if (leaks(JSON.stringify(facts)).length) {
        this.tried.add(sign);
        return;
      }
      const saved = { soft: key.soft, ids: key.ids };
      const reply = await this.backend.ask({
        run,
        core: key.core,
        shop: sign,
        saved,
        request: buildRequest(facts, settings),
      });
      if (reply.plan) {
        // Even a plan that fails the checks settles this exact shop.
        this.tried.add(sign);
        this.rows.get(key.core)!.push({ ...saved, plan: reply.plan });
      } else this.quiet = now + pause;
    } catch {
      this.quiet = now + pause;
    } finally {
      this.busy = false;
      this.changed();
    }
  }
}
