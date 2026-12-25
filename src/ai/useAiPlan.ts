import { useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Entry } from "../reference";
import type { HudRead } from "../hud";
import type { ShopPlan } from "../shop-plan";
import type { plan } from "../shop";
import { shopFacts } from "./facts";
import { AiPlanner, type Backend } from "./planner";
import { present } from "./present";
import { Visits } from "./visits";

const lifeKey = "dark_carnival_life_pickup";
const backend: Backend = {
  enabled: () => invoke("ai_enabled"),
  saved: (core) => invoke("ai_saved", { core }),
  ask: (job) => invoke("ai_ask", { job }),
};
type View = {
  local: ShopPlan;
  input: Parameters<typeof plan>[0];
  result: ReturnType<typeof plan>;
  hud?: HudRead;
  opener?: Entry;
  stage?: string;
  /** This PC's own number for the run. It only counts towards the limit. */
  run: string;
};

/** The AI plan for a fully read live shop when there is one, else the local. */
export function useAiPlan(view: View | undefined, local: ShopPlan | undefined) {
  const [, refresh] = useState(0);
  const [on, allow] = useState(false);
  const planner = useRef<AiPlanner>(undefined);
  planner.current ??= new AiPlanner(backend, () => refresh((n) => n + 1));
  const visits = useRef(new Visits());
  const facts = useMemo(() => {
    if (!view || !on) return;
    const { input, result, hud, opener, stage, run } = view;
    const history = visits.current.step(run, performance.now(), {
      board: input.offers
        .filter((o) => o.entry.key !== lifeKey)
        .map((o) => [o.entry.collection, o.entry.kind, o.entry.key].join("/")),
      owned: input.owned.map((e) => e.name),
      gold: input.gold,
      lives: input.livesKnown ? input.lives : undefined,
      stage,
    });
    return shopFacts({ input, result, hud, opener, stage, history });
  }, [view?.input, view?.result, view?.hud, view?.stage, view?.run, on]);
  const run = view?.run ?? "";
  useEffect(() => {
    planner.current!.look(facts, run, performance.now());
  }, [facts, run]);
  useEffect(() => {
    if (!isTauri()) return;
    backend.enabled().then(allow, () => {});
  }, []);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(
      () => void planner.current!.tick(performance.now()),
      500,
    );
    return () => clearInterval(timer);
  }, [on]);
  const plan = facts && planner.current.plan(facts);
  return (
    (view &&
      plan &&
      present(
        plan,
        facts,
        view.local,
        view.input.offers.map((o) => o.entry),
      )) ||
    local
  );
}
