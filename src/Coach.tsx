import { HudWatch, type HudRead } from "./hud";
import { buildDirection, looseReminders, shopPlan } from "./shop-plan";
import { isTauri } from "@tauri-apps/api/core";
import { Views } from "./Views";
import Ready, { percent, type PhoneStatus } from "./Ready";
import DraftView, { useDraft } from "./DraftView";
import { draftPicks, pickReason } from "./draft";
import type { Row } from "./journal";
import { openers } from "./hero-facts";
import { remember, suggestions, surprise } from "./next-hero";
import {
  plainBank,
  plainNote,
  plainReason,
  planTitle,
  PlanProgress,
} from "./plan-view";
import { useAiPlan } from "./ai/useAiPlan";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Volume2,
  ShieldCheck,
  AudioLines,
  Coins,
  Heart,
  Minus,
  Plus,
  RotateCcw,
  Swords,
  ChevronDown,
  Search,
  X,
  Undo2,
  Store,
  Gem,
  ArrowRight,
  Check,
  Pencil,
  CircleHelp,
  Eye,
  Layers,
  TriangleAlert,
  Sparkles,
  Waves,
  Crosshair,
  SlidersHorizontal,
  Dices,
  Pin as PinIcon,
  Shield,
  Filter,
} from "lucide-react";
import type { Scores } from "./scores";
import { countNames, counts as countKeys } from "./scoreboard";
import {
  Art,
  idOf,
  normalize,
  useLibrary,
  WonContext,
  type Entry,
} from "./reference";
import AugmentIntel from "./AugmentIntel";
import { RewardPanel, RewardComparison, emptySocket } from "./RewardPanel";
import { isSpecialOffer } from "./special-shop";
import {
  SocketWatch,
  socketIdentity,
  socketPlan,
  inspectionFor,
  type SocketItem,
} from "./sockets";
import SocketInventory from "./SocketInventory";
import AugmentTargets from "./AugmentTargets";
import PlacementPlan from "./PlacementPlan";
import type { SocketText } from "./socket-text";
import { targetAction } from "./targets";
import type { Book } from "./intelligence";
import BuildRoute from "./BuildRoute";
import { format, lifeKey, plan } from "./shop";
import { slots, specials, roleFor } from "./context";
import {
  activeSlots,
  badge,
  conciseReason,
  standbyCue,
  rewardIcon,
  canShowHome,
  homeCue,
  draftCue,
  type Cue,
  type Goal,
  type Home,
  type View as CueView,
  type Reminder,
  withoutLoose,
} from "./companion";
import {
  detailsFor,
  noteDetails,
  noteShops,
  savedDetails,
  savedShops,
} from "./run-details";
import { adviceOf, boughtAugments, ShopLog, type Moment } from "./run-review";
import { openingLines } from "./souvenir";
import RunStrategy, {
  ActiveAugments,
  SlotEditor,
  contextLabel,
  roles,
  stages,
} from "./RunStrategy";
import {
  example,
  fresh,
  numberText,
  record,
  restoreDraft,
  type Draft,
} from "./run";
import Picker, { type PickerMode } from "./Picker";
import { LinkBar, type Connection, type Feed, type ScanUpdate } from "./Link";
import { clearPurchaseWatch } from "./purchase-watch";
import { rescueAdvice } from "./rescue-advice";
import { RescuePanel } from "./RescuePanel";
import { clearAutomaticOffers, syncBuild, useOffers } from "./autofill";
import "./coach.css";
import BuildEvidence from "./BuildEvidence";
import type { Update } from "./update";
import type { Build } from "./community";

type Props = {
  book?: Book;
  builds: Build[];
  openCommunity: () => void;
  openRuns: () => void;
  speak: (text: string) => void;
  publish: (cue: Cue) => void;
  connection: Connection;
  update: Update;
  scores: Scores;
  phone: PhoneStatus;
  voice: { on: boolean; toggle: () => void };
  openPhone: () => void;
  goal: { done: number; total: number };
  /** The public results are still loading. */
  bookPending: boolean;
  /** Finished runs, newest first. Missing until they are read. */
  runs?: Row[];
};
type View = "now" | "planner" | "edit";
const views = [
  ["now", "Now"],
  ["planner", "Build planner"],
  ["edit", "Edit run"],
] as const;
const storageKey = "coach.05.";
function saved(key: string) {
  try {
    return localStorage.getItem(storageKey + key);
  } catch {
    return null;
  }
}
function Gold({
  value,
  change,
  label,
}: {
  value: string;
  change: (s: string) => void;
  label: string;
}) {
  return (
    <label className="mc-gold">
      <Coins size={15} />
      <input
        inputMode="numeric"
        aria-label={label}
        placeholder="Gold"
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const v = e.target.value.replaceAll(",", "");
          if (numberText(v)) change(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const inputs = Array.from(
              document.querySelectorAll<HTMLInputElement>(".mc-gold input"),
            );
            const next = inputs[inputs.indexOf(e.currentTarget) + 1];
            if (next) next.focus();
            else e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
function OfferBonus({
  entry,
  value,
  save,
}: {
  entry: Entry;
  value: string;
  save: (value: string) => void;
}) {
  return (
    <details className="mc-offer-bonus">
      <summary
        aria-label={"Edit " + entry.name + " bonus"}
        title={value || "Enter the displayed bonus or penalty"}
      >
        <Sparkles size={12} />
        <span>{value || "Add effect"}</span>
        <ChevronDown size={12} />
      </summary>
      <input
        aria-label={entry.name + " effect"}
        placeholder={
          entry.kind === "item"
            ? "Ability · Bonus damage +90"
            : "Bonus damage +90"
        }
        value={value}
        maxLength={140}
        onChange={(e) => save(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const box = e.currentTarget.closest("details");
            if (box) {
              box.open = false;
              box.querySelector("summary")?.focus();
            }
          }
        }}
      />
    </details>
  );
}
function RoleIcon({ hero }: { hero: string }) {
  const Icon = { tank: Shield, damage: Swords, boss: Crosshair, wave: Waves }[
    roleFor(hero)
  ];
  return <Icon size={13} aria-hidden="true" />;
}
function Roster({
  heroes,
  start,
}: {
  heroes: Entry[];
  start: (hero: string, sample?: boolean) => void;
}) {
  const [q, type] = useState("");
  const [attribute, filter] = useState("All");
  const shown = heroes.filter(
    (e) =>
      (attribute === "All" || e.category === attribute) &&
      normalize(e.name + " " + e.key).includes(normalize(q)),
  );
  return (
    <section className="mc-roster">
      <header>
        <div>
          <div className="eyebrow">
            <Swords size={16} /> Midway of Madness
          </div>
          <h1>Choose your hero</h1>
        </div>
        <div className="mc-quick">
          <label>
            <Search size={17} />
            <input
              aria-label="Search heroes"
              placeholder="Search heroes"
              value={q}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown.length === 1)
                  start(shown[0].name);
              }}
            />
          </label>
          <button onClick={() => start("Dawnbreaker", true)}>
            Try sample shop <ArrowRight size={15} />
          </button>
        </div>
      </header>
      <div className="mc-filters" role="group" aria-label="Filter by attribute">
        <Filter size={15} aria-hidden="true" />
        {["All", "Strength", "Agility", "Intelligence", "Universal"].map(
          (a) => (
            <button
              key={a}
              aria-pressed={attribute === a}
              onClick={() => filter(a)}
            >
              {a}
            </button>
          ),
        )}
        <span role="status">
          {shown.length} {shown.length === 1 ? "hero" : "heroes"}
        </span>
      </div>
      <div className="mc-roster-grid">
        {shown.map((e) => (
          <button key={e.key} onClick={() => start(e.name)} aria-label={e.name}>
            <Art entry={e} lazy tick />
            <span className="roster-label">
              {e.name}
              <small>
                <RoleIcon hero={e.name} />
                {roles[roleFor(e.name)]}
              </small>
            </span>
          </button>
        ))}
      </div>
      {!shown.length && (
        <div className="mc-empty">
          <Search size={26} />
          <h2>No heroes found</h2>
          <button
            onClick={() => {
              type("");
              filter("All");
            }}
          >
            Clear search
          </button>
        </div>
      )}
    </section>
  );
}

/** Win rate that a finished hero must add before it is worth naming. */
const safer = 0.04;
export default function Coach(props: Props) {
  const { entries, error } = useLibrary();
  const heroes = entries.filter(
    (e) => e.collection === "midway" && e.kind === "hero",
  );
  const { feed, watch, setWatch } = props.connection;
  // The app opens on what's happening in Dota. A plan from last time is one
  // click away instead of hiding the live state.
  const [manual, select] = useState(() =>
    isTauri() ? "" : (saved("active") ?? ""),
  );
  const [view, setView] = useState<View>(manual ? "edit" : "now");
  const session = feed.current?.session;
  const [attached, attach] = useState(session);
  if (attached !== session) {
    attach(session);
    if (session !== undefined || !manual) setView("now");
  }
  const active = feed.current?.hero ?? manual;
  const hero = heroes.find(
    (e) => e.name === active || (active === "demo" && e.name === "Dawnbreaker"),
  );
  const library = useMemo(
    () => new Map([...entries, ...specials(entries)].map((e) => [idOf(e), e])),
    [entries],
  );
  function start(name: string, sample = false) {
    if (feed.auto && (sample || feed.current || feed.signal.active))
      feed.pause();
    select(sample ? "demo" : name);
    setView(sample ? "now" : view === "planner" ? view : "edit");
    window.scrollTo(0, 0);
  }
  function backToLive() {
    if (!feed.auto) feed.resume();
    select("");
    setView("now");
    window.scrollTo(0, 0);
  }
  // Before a match both screens suggest who to play next.
  const isWon = useContext(WonContext);
  const [chosen, setChosen] = useState<string>();
  const choose = useCallback((name?: string) => {
    if (!name) return;
    remember(name);
    setChosen(name);
  }, []);
  const run = props.runs?.[0];
  const drafting = feed.auto ? feed.signal.draft : undefined;
  const { read: seats, locked } = useDraft(feed.signal, watch, heroes);
  useEffect(() => {
    if (drafting) setView("now");
  }, [!!drafting]);
  const next = useMemo(
    () =>
      suggestions(
        props.book,
        entries
          .filter((e) => e.collection === "midway" && e.kind === "hero")
          .map((e) => e.name),
        isWon,
        props.runs,
      )
        .map((row) => ({
          ...row,
          entry: entries.find(
            (e) =>
              e.collection === "midway" &&
              e.kind === "hero" &&
              e.name === row.name,
          )!,
        }))
        // A hero that isn't unlocked can't be the next one to play.
        .sort((a, b) => +locked.includes(a.name) - +locked.includes(b.name)),
    [props.book, entries, isWon, props.runs, locked],
  );
  const ready = useMemo(() => {
    const free = next.filter((n) => !locked.includes(n.name));
    return free.length ? free : next;
  }, [next, locked]);
  // Someone new each time Aegis opens and after each run.
  const shownAfter = useRef<string>(undefined);
  useEffect(() => {
    if (props.bookPending || !next.length) return;
    const after = run?.key ?? "";
    if (shownAfter.current === after && next.some((n) => n.name === chosen))
      return;
    shownAfter.current = after;
    choose(surprise(ready, run?.hero));
  }, [ready, next, chosen, choose, run?.key, run?.hero, props.bookPending]);
  const home = useMemo((): Home | undefined => {
    const row = next.find((n) => n.name === chosen);
    if (!row || props.bookPending) return;
    const { done, total } = props.goal;
    const named = (name: string) =>
      heroes.find((e) => e.name === name) ?? row.entry;
    return {
      hero: { ...badge(row.entry), render: `renders/${row.entry.key}.png` },
      why: row.why,
      souvenirs: openers(props.book, row.name).best.map((o) => ({
        name: o.name,
        path:
          entries.find((e) => e.kind === "souvenir" && e.name === o.name)
            ?.path ?? "",
        rate: o.rate,
      })),
      done,
      total,
      ...(run
        ? {
            last: {
              hero: badge(named(run.hero)),
              outcome: run.outcome,
            },
          }
        : {}),
      note:
        (feed.signal.status === "Waiting for Dota"
          ? "Open Dota and start"
          : "Start") + " Midway. Your plan appears here.",
    };
  }, [
    next,
    chosen,
    props.book,
    props.bookPending,
    props.goal,
    run,
    feed.signal.status,
  ]);
  const picked = drafting?.picked;
  const draft = useMemo((): Home | undefined => {
    if (!drafting) return;
    const { done, total } = props.goal;
    const all = done >= total;
    const picks = draftPicks(
      heroes.map((e) => e.name),
      isWon,
      seats,
      locked,
    );
    const name = picked ?? picks[0]?.name;
    const entry = heroes.find((e) => e.name === name);
    if (!entry) return;
    // Someone who only wants the win should know about a much safer hero.
    const safest = picks
      .filter((p) => !p.needed)
      .find((p) => p.rate >= picks[0].rate + safer);
    const others = picks.slice(1, safest ? 2 : 3);
    if (safest && !others.includes(safest)) others.push(safest);
    const team = seats?.taken ?? [];
    return {
      hero: { ...badge(entry), render: `renders/${entry.key}.png` },
      why: picked
        ? "Locked in. Your first souvenir choice comes right after the start."
        : pickReason(picks[0], team, all),
      souvenirs: picked
        ? openers(props.book, picked).best.map((o) => ({
            name: o.name,
            path:
              entries.find((e) => e.kind === "souvenir" && e.name === o.name)
                ?.path ?? "",
            rate: o.rate,
          }))
        : [],
      done,
      total,
      note: picked
        ? "Your plan starts with the match."
        : !watch
          ? "Shop reading is paused, so check that the hero is free."
          : !seats
            ? "Reading the pick screen. Keep Dota in front."
            : team.length
              ? "Picked by your team: " + team.join(", ") + "."
              : "Nobody on your team has picked yet.",
      draft: {
        label: picked ? "Your hero" : "Pick this hero",
        others: picked
          ? []
          : others.map((p) => ({
              ...badge(heroes.find((e) => e.name === p.name)!),
              note:
                "About " +
                percent(p.rate) +
                (all ? "" : p.needed ? ", still needed" : ", already won"),
            })),
      },
    };
  }, [
    !!drafting,
    picked,
    seats,
    locked,
    watch,
    isWon,
    entries,
    props.book,
    props.goal,
  ]);
  useEffect(() => {
    if (draft) props.publish(draftCue(draft));
  }, [draft, props.publish]);
  useEffect(() => {
    if (draft || hero || !heroes.length) return;
    const status = feed.auto ? feed.signal.status : "",
      problem = feed.auto ? feed.signal.problem : undefined;
    props.publish(
      home && canShowHome(status, problem)
        ? homeCue(home)
        : standbyCue(status, problem),
    );
  }, [
    hero?.name,
    heroes.length,
    props.publish,
    feed.auto,
    feed.signal.status,
    feed.signal.problem,
    home,
    draft,
  ]);
  if (error || !heroes.length)
    return (
      <p role="status">
        {error ||
          (entries.length
            ? "Midway hero data unavailable. Check your reference folder."
            : "Loading heroes…")}
      </p>
    );
  const tabs = (
    <Views
      label="Play views"
      list={views}
      value={view}
      select={(next) => {
        setView(next);
        window.scrollTo(0, 0);
      }}
    />
  );
  const last = hero ? "" : saved("active");
  // Until the match starts, this comes before the last run's board.
  if (draft && view === "now")
    return (
      <>
        <LinkBar feed={feed} watch={watch} setWatch={setWatch}>
          {isTauri() && tabs}
        </LinkBar>
        <DraftView home={draft} entries={entries} />
      </>
    );
  if (!hero)
    return (
      <>
        <LinkBar feed={feed} watch={watch} setWatch={setWatch}>
          {isTauri() && tabs}
        </LinkBar>
        {isTauri() && view === "now" ? (
          <Ready
            {...props}
            pick={() => setView("edit")}
            sample={() => start("Dawnbreaker", true)}
            last={heroes.find((e) => e.name === last)?.name}
            resume={() => start(last!)}
            home={home}
            next={next.map((n) => n.entry)}
            run={run}
            choose={(e) => choose(e.name)}
            another={() => choose(surprise(ready, chosen))}
          />
        ) : (
          <Roster heroes={heroes} start={start} />
        )}
      </>
    );
  return (
    <Board
      key={active + ":" + (feed.current?.session ?? "manual")}
      feed={feed}
      watch={watch}
      setWatch={setWatch}
      {...props}
      hero={hero}
      library={library}
      start={start}
      demo={active === "demo"}
      view={view}
      setView={setView}
      tabs={tabs}
      backToLive={backToLive}
    />
  );
}

type BoardProps = Props & {
  feed: Connection["feed"];
  view: View;
  setView: (view: View) => void;
  tabs: ReactNode;
  backToLive: () => void;
  watch: boolean;
  setWatch: (value: boolean) => void;
  hero: Entry;
  library: Map<string, Entry>;
  start: (name: string) => void;
  demo: boolean;
};
function Board({
  hero,
  library,
  start,
  demo,
  feed,
  watch,
  setWatch,
  publish,
  view,
  setView,
  tabs,
  backToLive,
  speak,
  builds,
  book,
  openCommunity,
  openRuns,
  scores,
  connection,
}: BoardProps) {
  const { inspect } = useLibrary();
  const storageSlot = feed.current ? "lastLive" : hero.name;
  const [draft, set] = useState(() => {
    if (demo) return example();
    if (feed.current) {
      const restored =
        saved("liveSession") === String(feed.current.session)
          ? restoreDraft(saved(storageSlot), hero.name, library)
          : fresh(hero.name);
      // A reconnect starts a new session of the same match.
      const seen =
        !restored.souvenirs.length && feed.current.match
          ? detailsFor(savedDetails(), feed.current.match)
          : undefined;
      if (seen?.hero === hero.name && seen.souvenirs.length) {
        restored.souvenirs = seen.souvenirs.filter((id) => library.has(id));
        if (seen.opener && library.has(seen.opener))
          restored.context = { ...restored.context, opener: seen.opener };
      }
      // Never reopen a stale screen from a previous run of Aegis.
      if (feed.live?.gold === undefined) restored.gold = "";
      restored.items = [];
      restored.choices = [];
      delete restored.choiceEffects;
      restored.round = "shop";
      restored.prices = {};
      restored.effects = {};
      restored.cards = {};
      return feed.live ? syncBuild(restored, feed.live) : restored;
    }
    return restoreDraft(saved(hero.name), hero.name, library);
  });
  // Keep the run's details from the start, so they survive a sudden end.
  useEffect(() => {
    const run = feed.current;
    if (demo || !run || !feed.live) return;
    noteDetails({
      session: run.session,
      match: run.match,
      hero: hero.name,
      souvenirs: draft.souvenirs,
      opener: draft.context?.opener,
      gear: draft.gear,
    });
  }, [draft, feed.current, !!feed.live]);
  const [undo, remember] = useState<Draft>();
  const [picker, open] = useState<PickerMode>();
  const [storageFailed, warn] = useState(false);
  const [message, notify] = useState("");
  const call = useRef<HTMLElement>(null);
  const firstBlank = useRef(false);
  const prior = useRef<Feed | undefined>(undefined);
  const rev = useRef(feed.revision);
  const autoOffers = useRef(new Set<Draft["round"]>());
  const [reviewRound, setReviewRound] = useState<ScanUpdate["reviewRound"]>();
  const [unknownExit, setUnknownExit] = useState<string>();
  const [unsure, setUnsure] = useState<string>();
  const [unreadCards, setUnreadCards] = useState<string[]>();
  const [rescueBoard, setRescueBoard] = useState<ScanUpdate["rescue"]>();
  useEffect(() => {
    if (!watch) setReviewRound(undefined);
  }, [watch]);
  const [other, setOther] = useState<string[]>([]);
  useEffect(() => {
    const now = feed.live;
    if (!now || picker || demo) return;
    const before = rev.current === feed.revision ? prior.current : undefined;
    rev.current = feed.revision;
    prior.current = now;
    set((d) => syncBuild(d, now, before));
    if (
      before &&
      (now.gold !== before.gold ||
        JSON.stringify(now.gear ?? now.partialGear) !==
          JSON.stringify(before.gear ?? before.partialGear) ||
        now.lives !== before.lives ||
        JSON.stringify(now.souvenirs) !== JSON.stringify(before.souvenirs))
    ) {
      // Never roll back live gold/inventory with an undo of an earlier turn.
      remember(undefined);
      notify("");
    }
  }, [feed.live, feed.revision, picker, demo]);
  const free = draft.round === "souvenir";
  const mode = free ? "choices" : "items";
  const list = (ids: string[]) =>
    ids.map((id) => library.get(id)).filter((e): e is Entry => !!e);
  const gear = list(draft.gear),
    souvenirs = list(draft.souvenirs);
  const equipment = slots(gear, draft.positions);
  const abilities = gear.filter((e) => e.kind === "ability");
  const stage = draft.context?.stage;
  const context = {
    ...draft.context,
    stage: stage && stage !== "unknown" ? stage : draft.stageHint?.stage,
  };
  const gold = Number(draft.gold),
    offers = list(draft[mode]);
  const [inspection, checkItem] = useState(() => emptySocket());
  const [inspectionId, resetInspection] = useState(0);
  const observer = useRef(new SocketWatch());
  const [observations, displaySockets] = useState<SocketItem[]>([]);
  const [incoming, setIncoming] = useState<SocketText>();
  const hudWatch = useRef(new HudWatch());
  const [hud, setHud] = useState<HudRead>();
  useEffect(() => {
    if (watch && feed.live) return;
    hudWatch.current.reset();
    setHud(undefined);
  }, [watch, !!feed.live]);
  const [tool, setTool] = useState<ScanUpdate["tool"]>();
  const [automaticSockets, enableSockets] = useState(true);
  const activeIds = equipment.active.map(idOf);
  const visible = useMemo(
    () =>
      watch && feed.live
        ? observations.filter(
            (r) =>
              feed.live?.positions?.[r.slot] === r.host &&
              draft.gear.includes(r.host),
          )
        : [],
    [observations, watch, feed.live, draft.gear],
  );
  // Which effects sit on which item, for the finished run.
  useEffect(() => {
    const run = feed.current;
    const augments = Object.fromEntries(
      visible
        .filter((r) => r.effects.length)
        .map((r) => [r.host, r.effects] as const),
    );
    if (!demo && run && feed.live && Object.keys(augments).length)
      noteDetails({
        session: run.session,
        match: run.match,
        hero: hero.name,
        augments,
      });
  }, [visible]);
  const present = activeIds.includes(inspection.host);
  const markedFull = context.fullSockets?.includes(inspection.host);
  const scanned = useMemo(
    () =>
      socketPlan(
        automaticSockets ? visible : [],
        library,
        context,
        context.opener ??
          (draft.souvenirs.length === 1 ? draft.souvenirs[0] : undefined),
        draft.augments,
        present
          ? markedFull
            ? { ...inspection, open: false }
            : inspection
          : undefined,
      ),
    [
      automaticSockets,
      visible,
      library,
      draft,
      present,
      markedFull,
      inspection,
    ],
  );
  const socket = scanned.socket;
  useEffect(() => {
    if (!present && inspection.host) checkItem(emptySocket());
    else if (markedFull && inspection.open)
      checkItem({ ...inspection, open: false });
  }, [present, markedFull, inspection]);
  const livesKnown = demo || draft.livesKnown === true;
  const checkLives = !livesKnown && offers.some((e) => e.key === lifeKey);
  // Augments bought this run. They tell which build the player follows.
  const [taken, setTaken] = useState<string[]>([]);
  // Cards that were pinned in the shop before.
  const [kept, setKept] = useState<string[]>([]);
  const planInput = useMemo(
    () => ({
      builds,
      book,
      // A list, because the AI facts read it a second time.
      catalog: [...library.values()],
      hero: hero.name,
      pin: draft.pin,
      socket,
      inventory: automaticSockets && !present ? visible : undefined,
      incoming:
        automaticSockets && !present && visible.length ? incoming : undefined,
      loose: hud?.loose?.filter((k) => k === "augment").length,
      goldKnown: !!draft.gold,
      gold,
      lives: draft.lives,
      livesKnown,
      context: scanned.context,
      positions: draft.positions,
      augments: scanned.augments,
      bought: taken,
      kept,
      ...(feed.live?.level
        ? {
            stats: {
              level: feed.live.level,
              health: feed.live.health,
              armor: hud?.armor,
              damage: hud?.damage,
              speed: hud?.attackSpeed,
              magic: hud?.magicResistance,
            },
          }
        : {}),
      owned: [...gear, ...souvenirs],
      round: draft.round,
      offers: offers.map((entry) => ({
        entry,
        ...(!free ? draft.cards?.[idOf(entry)] : {}),
        effect: (free ? draft.choiceEffects : draft.effects)?.[idOf(entry)],
        cost: free
          ? 0
          : draft.prices[idOf(entry)]
            ? Number(draft.prices[idOf(entry)])
            : null,
      })),
    }),
    [
      draft,
      library,
      livesKnown,
      builds,
      book,
      scanned,
      taken,
      kept,
      visible,
      present,
      automaticSockets,
      incoming,
      hud?.loose,
      hud?.armor,
      hud?.damage,
      hud?.attackSpeed,
      hud?.magicResistance,
      feed.live?.level,
      feed.live?.health,
    ],
  );
  const result = useMemo(() => plan(planInput), [planInput]);
  const missingGold = !free && !draft.gold;
  const suspended = !!feed.current && !feed.live;
  const [finishedMatch, finish] = useState<string>();
  const reported =
    feed.signal.midway &&
    // The match ID is enough. A reconnect gives the same match a new session.
    feed.current?.match === feed.signal.postGame
      ? feed.signal.postGame
      : undefined;
  useEffect(() => {
    if (reported) finish(reported);
    else if (feed.live) finish(undefined);
  }, [reported, !!feed.live]);
  const ended =
    suspended &&
    !!feed.current?.match &&
    (reported ?? finishedMatch) === feed.current.match;
  const pause = standbyCue(feed.signal.status, feed.signal.problem);
  const pausedTitle = ended
    ? "Run complete"
    : feed.signal.problem ||
        ["Game paused", "Recording paused", "Outside Midway"].includes(
          feed.signal.status,
        )
      ? pause.title
      : "Waiting for live data";
  const rescue =
    watch && !suspended && !picker && !demo ? rescueBoard : undefined;
  const eventCall = rescue
    ? rescueAdvice(rescue, {
        hero: hero.name,
        context: scanned.context,
        lives: livesKnown ? draft.lives : undefined,
        gold: draft.gold ? gold : undefined,
        gear: equipment.active,
        carried: draft.gear,
        backpack: equipment.backpack,
        attribute: hero.category,
        targets: result.targets,
        opener: library.get(context.opener ?? draft.souvenirs[0]),
        socket,
        inventory: automaticSockets ? visible : [],
      })
    : undefined;
  const ready =
    !rescue &&
    offers.length > 0 &&
    !missingGold &&
    !result.missing &&
    !suspended;
  const picks = ready ? result.picks : [];
  const target = ready ? result.target : undefined;
  const top = picks[0]?.entry;
  const label = (pick: (typeof picks)[number]) =>
    (pick.quantity ?? 1) > 1 ? pick.quantity + " extra lives" : pick.entry.name;
  // The first souvenir shows every choice side by side, best first.
  const opening = free && result.ranked.some((r) => r.opening);
  const others = result.ranked.filter((r) => !picks.includes(r));
  const placement =
    !rescue && !suspended && !tool ? result.placement : undefined;
  const reserve = placement?.reserve;
  const reserveHint = reserve
    ? "Save " +
      reserve.name +
      " socket " +
      (reserve.index + 1) +
      " for " +
      (reserve.tool === "Amplifier" ? "an " : "a ") +
      reserve.tool +
      "."
    : "";
  const livePlacement =
    placement?.source === "revealed"
      ? {
          action: "place",
          call: placement.call,
          effect: placement.effect,
          reason: [placement.warning, placement.reason]
            .filter(Boolean)
            .join(" "),
          detail: reserveHint,
          state: placement.state,
        }
      : undefined;
  const screenTarget = eventCall
    ? {
        action: "rescue",
        call: eventCall.title,
        reason: eventCall.detail,
        effect: undefined,
        detail: undefined,
        state: eventCall.pick ? "ready" : "check",
      }
    : (livePlacement ??
      result.targets.find((t) => t.pending) ??
      result.targets.find((t) => t.action === tool));
  const watching = watch && !!feed.live && !offers.length;
  const carryingEgg = gear.some((e) => e.key === "dark_carnival_fragile_egg");
  // Between shops the last plan's target is still the thing to save for.
  const wanted = ready && !free ? (result.route?.pin ?? undefined) : undefined;
  const planned: Goal | undefined =
    !ready || free
      ? undefined
      : wanted
        ? {
            id: wanted.id,
            name: wanted.name,
            path: library.get(wanted.id)?.path ?? "",
            cost: wanted.cost,
          }
        : target && target.cost && target.entry.key !== lifeKey
          ? {
              id: idOf(target.entry),
              name: target.entry.name,
              path: target.entry.path,
              cost: target.cost,
            }
          : undefined;
  const [lastGoal, keepGoal] = useState<Goal>();
  const plannedKey = JSON.stringify(planned);
  useEffect(() => {
    if (ready && !free)
      keepGoal(plannedKey ? JSON.parse(plannedKey) : undefined);
  }, [ready, free, plannedKey]);
  const goal =
    lastGoal &&
    !offers.length &&
    !suspended &&
    !free &&
    !!draft.gold &&
    context.stage !== "final" &&
    !draft.gear.includes(lastGoal.id)
      ? lastGoal
      : undefined;
  const waitingCall = watching
    ? reviewRound === "unknown"
      ? {
          title: unknownExit
            ? "Likely: " + unknownExit
            : "Check unfamiliar reward",
          reason: unknownExit
            ? "AEGIS doesn’t know this encounter. This option costs you nothing. Read the other cards before you pass."
            : "Move the cursor off the cards. If the panel stays unreadable, choose the encounter in Build planner, under Special offers & sockets.",
        }
      : reviewRound
        ? {
            title: "Review offers in AEGIS",
            reason:
              reviewRound === "souvenir"
                ? "Check the detected souvenirs in AEGIS before choosing. Select Use offers if they match."
                : "Check the detected cards and prices in AEGIS. Select Use offers if they match.",
          }
        : carryingEgg
          ? {
              title: "Protect the Fragile Egg",
              reason:
                "Healing received is reduced by 25%. Avoid death, even with spare lives. Return to Eggmund after the boss.",
            }
          : goal
            ? {
                title:
                  (gold < goal.cost ? "Save for " : "Look for ") + goal.name,
                reason:
                  gold < goal.cost
                    ? "Keep Dota in front. The new plan appears when the shop opens."
                    : "You have enough gold at the last price shown. The new plan appears when the shop opens.",
              }
            : {
                title: "Watching for offers",
                reason:
                  "Keep Dota in front. The plan appears when the next shop or souvenir screen opens.",
              }
    : feed.live && !watch && !offers.length
      ? {
          title: "Shop reading is paused",
          reason:
            "Turn it on and I’ll plan the next shop, or enter the offers yourself in Edit run.",
        }
      : undefined;
  // Only a comparison of the legible cards. Say so in the call itself.
  const doubtful = unsure && watch && ready && !screenTarget;
  const baseTitle =
    screenTarget?.call ??
    waitingCall?.title ??
    (!offers.length
      ? free
        ? "Choose the souvenirs on screen"
        : "Add your shop offers"
      : missingGold
        ? "Enter your gold"
        : result.missing
          ? `Enter ${result.missing} more ${result.missing === 1 ? "price" : "prices"}`
          : top
            ? (free ? "Take " : "Buy ") + label(picks[0])
            : free
              ? "Check your choices"
              : target
                ? "Save for " + target.entry.name
                : "Save your gold");
  const title = doubtful ? "Likely: " + baseTitle : baseTitle;
  const baseReason = screenTarget
    ? [screenTarget.reason, screenTarget.effect, screenTarget.detail]
        .filter(Boolean)
        .join(" ")
    : (waitingCall?.reason ??
      (!offers.length
        ? free
          ? "Select the free choices you see. I’ll rank them against your current build."
          : "Select what’s on sale, then enter the displayed prices. Include discounts and upgrade costs."
        : missingGold
          ? "Use your current balance to compare purchases. Enter 0 if you have no gold."
          : result.missing
            ? "Use the final cost shown in the shop. Press Enter to move to the next price."
            : top
              ? picks[0].reasons.slice(0, 2).join(" ") || result.focus
              : free
                ? "These choices are already owned or incompatible with this hero."
                : target
                  ? `You need ${format(target.cost! - gold)} more gold at the current price. ${target.reasons[0] ?? ""}`
                  : (result.holdReason ??
                    (result.ranked.every((r) => r.cost! > gold)
                      ? "None of these offers fits your current balance."
                      : "The available upgrades are already covered or a weak fit at these prices."))));
  const reason = doubtful
    ? "Not every card was readable. " + unsure + " " + baseReason
    : baseReason;
  const extra = free
    ? ""
    : picks.length
      ? (picks.length > 1
          ? "Then buy " + picks.slice(1).map(label).join(", ") + ". "
          : "") +
        format(result.remaining) +
        " gold left. "
      : "";
  const alerts = !suspended ? result.alerts : [];
  const patternNote = picks
    .map((p) => p.pattern)
    .find((t) => t && !reason.includes(t));
  const socketNote =
    picks.some((p) => p.entry.key === "item_stats") && top?.key !== "item_stats"
      ? result.evidence?.notes.find((n) => n.startsWith("Check "))
      : undefined;
  const communityCue = [patternNote, socketNote].filter(Boolean).join(" ");
  const buyTarget = result.targets.find(
    (t) =>
      t.available &&
      t.state === "ready" &&
      picks.some(
        (p) =>
          targetAction(p.entry.key) === t.action || t.offerId === idOf(p.entry),
      ),
  );
  const targetCue = screenTarget ?? buyTarget;
  const targetText =
    !screenTarget && placement?.source === "shop"
      ? [
          placement.call,
          placement.effect,
          placement.warning,
          placement.reason,
          reserveHint,
        ]
          .filter(Boolean)
          .join(" · ")
      : !screenTarget && targetCue && !reason.includes(targetCue.call)
        ? [targetCue.call, targetCue.effect, targetCue.reason]
            .filter(Boolean)
            .join(" · ")
        : "";
  const pin = ready ? result.route?.pin : undefined;
  const pinCue = pin
    ? "Pin " +
      (pin.parent ? "the " + pin.parent + " card for " + pin.name : pin.name) +
      " in Dota. " +
      pin.effect +
      ". " +
      format(pin.shortfall || pin.afterBuys) +
      " gold short" +
      (pin.shortfall ? " now. " : " after purchases. ")
    : "";
  const detail = screenTarget
    ? reason
    : (demo ? "Sample · " : "") +
      (targetText ? targetText + " " : "") +
      contextLabel(context, hero.name) +
      " · " +
      (carryingEgg && ready ? "Protect the Fragile Egg. " : "") +
      (checkLives ? "Check extra lives before buying. " : "") +
      pinCue +
      (alerts.length ? alerts.join(" ") + " " : "") +
      extra +
      reason +
      (communityCue ? " " + communityCue : "");
  const idlePlan =
    placement?.source === "plan" &&
    !offers.length &&
    !free &&
    !reviewRound &&
    !screenTarget
      ? placement
      : undefined;
  const speechKey = screenTarget
    ? [
        hero.name,
        screenTarget.action,
        screenTarget.call,
        screenTarget.effect,
        screenTarget.state,
      ].join("|")
    : ready
      ? [
          hero.name,
          title,
          context.stage,
          pin?.id,
          pin?.parent,
          pin?.effect,
          context.need,
          context.role,
          targetCue?.call,
          targetCue?.effect,
          ...picks.map((p) => idOf(p.entry) + ":" + (p.quantity ?? 1)),
        ].join("|")
      : undefined;
  // Keep speech, replay and the phone on the same decision. Comparing the small
  // serialized snapshot prevents re-publishing on identical GSI heartbeats.
  const encounterPick = rescue?.choices.find(
    (entry) => entry.name === (eventCall?.pick ?? eventCall?.lean),
  );
  const kind = suspended
    ? "paused"
    : eventCall
      ? "event"
      : screenTarget || idlePlan
        ? "socket"
        : !ready
          ? "wait"
          : free
            ? "souvenir"
            : top
              ? "shop"
              : "save";
  const score = ended ? scores.scores[feed.current!.match!] : undefined;
  const counts = countKeys.flatMap((key) =>
    score?.[key]
      ? [{ label: countNames[key], value: format(Number(score[key])) }]
      : [],
  );
  const pausedReason = ended
    ? score
      ? "Here are your final counts. They’re saved in Review too."
      : scores.looking === feed.current?.match
        ? "Press Continue in Dota and leave the scoreboard open for a few seconds. I’ll add your final counts."
        : "The result is in Review. You can read the final counts from there."
    : pausedTitle === "Waiting for live data"
      ? "This is your last known build. Check the shop yourself before buying."
      : pause.detail;
  const phonePicks =
    kind === "event" && encounterPick
      ? [rewardIcon(encounterPick, library)]
      : kind === "save" && target
        ? [
            {
              ...badge(target.entry),
              cost: target.cost ?? undefined,
              effect: target.effect,
            },
          ]
        : kind === "shop" || kind === "souvenir"
          ? picks.map((p) => ({
              ...badge(p.entry),
              name: label(p),
              effect: p.effect,
              ...(p.opening
                ? { rank: p.opening.rank, facts: openingLines(p.opening) }
                : {}),
              cost:
                !free && p.cost != null
                  ? p.cost * (p.quantity ?? 1)
                  : undefined,
            }))
          : [];
  // The PC keeps one call on screen. The phone has room for the whole plan.
  const wholeShop =
    ready && !free && (kind === "shop" || kind === "save")
      ? shopPlan({
          result,
          gold,
          lives: livesKnown ? draft.lives : undefined,
          context: scanned.context,
          owned: [...gear, ...souvenirs],
          positions: draft.positions,
          inventory: automaticSockets ? visible : [],
          hud,
          opener: library.get(context.opener ?? draft.souvenirs[0])?.name,
          unsure: doubtful ? unsure : undefined,
          unread: unreadCards,
        })
      : undefined;
  // Off by default. Without a saved or new AI plan the local one stays.
  const phonePlan = useAiPlan(
    wholeShop && watch && feed.live && !doubtful && !demo
      ? {
          local: wholeShop,
          result,
          hud,
          run: String(feed.live.session),
          stage: draft.stageHint?.label,
          opener: library.get(context.opener ?? draft.souvenirs[0]),
          input: planInput,
        }
      : undefined,
    wholeShop,
  );
  const whole = phonePlan;
  // Steps tick themselves off when Dota reports the purchase.
  const progress = useRef(new PlanProgress());
  const progressKey = JSON.stringify({
    board: free
      ? undefined
      : (draft.purchase?.board.map((o) => o.id) ??
        (draft.items.length ? draft.items : undefined)),
    plan: whole?.steps
      .filter((s) => s.entry)
      .map((s) => ({
        id: idOf(s.entry!),
        name: s.name,
        cost: s.cost,
        life:
          s.kind === "life"
            ? (picks.find((p) => p.entry === s.entry)?.quantity ?? 1)
            : undefined,
      })),
    gone: [
      ...(draft.purchase?.hidden ?? []),
      ...draft.gear,
      ...draft.souvenirs,
    ],
    lives: livesKnown ? draft.lives : undefined,
    gold,
  });
  const { bought, visit } = useMemo(
    () => ({
      bought: [...progress.current.step(JSON.parse(progressKey))],
      visit: progress.current.visit,
    }),
    [progressKey],
  );
  const planLeft = !whole
    ? ""
    : whole.steps.some((s) => s.kind === "reroll")
      ? "Left to spend after the reroll"
      : whole.steps.filter((s) => s.cost).length > 1
        ? "Left after these buys"
        : whole.steps.some((s) => s.cost)
          ? "Left after this buy"
          : "Gold available";
  // What the plan said next to what was bought, for the review after the run.
  const shopLog = useRef<ShopLog | undefined>(undefined);
  const logged = useRef<number | undefined>(undefined);
  const moment: Omit<Moment, "at"> | undefined =
    !demo && feed.current && feed.live && draft.gold && !free
      ? {
          gold,
          gear: draft.gear,
          souvenirs: draft.souvenirs,
          ...(draft.stageHint?.label ? { stage: draft.stageHint.label } : {}),
          ...(livesKnown ? { lives: draft.lives } : {}),
          ...(hud?.reroll ? { reroll: hud.reroll.cost } : {}),
          ...(wholeShop && watch
            ? {
                shop: {
                  unsure: !!doubtful,
                  cards: (
                    draft.purchase?.board ??
                    offers.map((e) => ({
                      id: idOf(e),
                      name: e.name,
                      price: Number(draft.prices[idOf(e)]) || undefined,
                      parent: draft.cards?.[idOf(e)]?.parent,
                    }))
                  ).map(({ id, name, price, parent }) => ({
                    id,
                    name,
                    price,
                    parent,
                  })),
                  ...adviceOf(result, wholeShop),
                },
              }
            : {}),
        }
      : undefined;
  const momentKey = JSON.stringify(moment);
  useEffect(() => {
    const run = feed.current;
    if (!momentKey || !run) return;
    // Aegis can stay open for several runs. Each one starts a log of its own.
    if (logged.current !== run.session) shopLog.current = undefined;
    logged.current = run.session;
    shopLog.current ??= new ShopLog(
      savedShops().find(
        (r) => r.session === run.session && r.hero === hero.name,
      )?.boards,
    );
    const at = Date.now();
    const changed = shopLog.current.step({ ...JSON.parse(momentKey), at });
    const rolls = boughtAugments(shopLog.current.boards);
    if (rolls.join() !== taken.join()) setTaken(rolls);
    const pins = shopLog.current.kept;
    if (pins.join() !== kept.join()) setKept(pins);
    if (changed)
      noteShops({
        session: run.session,
        match: run.match,
        hero: hero.name,
        at,
        boards: shopLog.current.boards,
      });
  }, [momentKey]);
  // Stays up in every fight and shop until the augment is placed.
  const reminders: Reminder[] =
    suspended || demo || !feed.live
      ? []
      : looseReminders({
          hud,
          inventory: automaticSockets ? visible : [],
          result,
          opener: library.get(context.opener ?? draft.souvenirs[0])?.name,
        });
  const toolNote =
    buyTarget && placement?.source !== "shop"
      ? [buyTarget.call, buyTarget.effect].filter(Boolean).join(" · ")
      : "";
  const inventory = activeSlots(equipment.active, draft.positions);
  const pinNote =
    kind === "save" && target && pin && pin.id === idOf(target.entry)
      ? "Pin " +
        (pin.parent
          ? "the " + pin.parent + " card for " + pin.name
          : pin.name) +
        " in Dota."
      : pinCue.trim();
  const feature = phonePicks[0]?.effect;
  const explanation = suspended ? pausedReason : (idlePlan?.reason ?? reason);
  const shortReason = conciseReason(explanation, feature);
  const phoneNotes: string[] =
    suspended || screenTarget || !ready
      ? []
      : [
          ...(wholeShop
            ? [
                toolNote,
                placement?.source === "shop" ? placement.warning : "",
                placement?.source === "shop" ? reserveHint : "",
              ]
            : [pinNote, targetText]),
          carryingEgg ? "Protect the Fragile Egg." : "",
          checkLives ? "Check extra lives before buying." : "",
          // The plan repeats the alerts that still apply after its buys.
          ...(wholeShop ? [] : alerts),
        ].filter((note): note is string => !!note);
  const phoneView: CueView = {
    hero: badge(hero),
    mode: demo
      ? "Sample"
      : ended
        ? "Finished"
        : suspended
          ? "Paused"
          : feed.current
            ? "Live"
            : "Manual",
    warning:
      !demo && !feed.current && feed.auto ? feed.signal.problem : undefined,
    stage: !suspended && context.stage ? stages[context.stage] : "",
    role:
      context.role && context.role !== "auto"
        ? roles[context.role]
        : "Est. " + roles[roleFor(hero.name)],
    lives: livesKnown && !suspended ? draft.lives : undefined,
    hasGold: !!draft.gold && !suspended,
    kind,
    source: {
      shop: "Shop plan",
      souvenir: "Souvenir pick",
      event: rescue?.npc || "Encounter",
      socket: "Augment plan",
      wait: watching ? "Until the next shop" : "Coach’s call",
      save: "Shop plan",
      paused: ended ? "Run journal" : "Sync paused",
    }[kind],
    reason: shortReason,
    options:
      kind === "event" && rescue && (rescue.reliable || eventCall?.lean)
        ? rescue.choices
            .filter((c) => c !== encounterPick)
            .map((c) => rewardIcon(c, library))
        : kind === "souvenir"
          ? others.map((p) => ({
              ...badge(p.entry),
              ...(p.opening
                ? { rank: p.opening.rank, facts: openingLines(p.opening) }
                : { effect: p.effect || p.reasons[0] }),
            }))
          : undefined,
    picks: phonePicks,
    remaining: kind === "shop" ? result.remaining : undefined,
    plan: phonePlan && {
      ...phonePlan,
      steps: phonePlan.steps.map(({ entry, ...step }) => ({
        ...step,
        path: entry && badge(entry).path,
      })),
    },
    notes: phoneNotes,
    dontMiss:
      whole &&
      [...withoutLoose(whole.missed, reminders), ...phoneNotes].map(plainNote),
    summary: whole && {
      title: planTitle(whole, bought.length),
      left: planLeft,
      bank: whole.bank && plainBank(whole.bank),
    },
    bought: whole
      ? bought.map((b) => ({
          name: b.name,
          path: library.get(b.id)?.path,
          cost: b.cost,
        }))
      : undefined,
    direction: suspended
      ? undefined
      : buildDirection(
          result,
          library.get(context.opener ?? draft.souvenirs[0])?.name,
        ),
    goal:
      goal && kind === "wait"
        ? { name: goal.name, path: goal.path, cost: goal.cost }
        : undefined,
    counts: counts.length ? counts : undefined,
    reminders,
    gear: suspended ? [] : inventory.map((e) => (e ? badge(e) : null)),
    souvenirs: suspended ? [] : souvenirs.map(badge),
  };
  const snapshot = JSON.stringify({
    title: suspended ? pausedTitle : (idlePlan?.call ?? title),
    detail: suspended ? pausedReason : (idlePlan?.reason ?? detail),
    gold: suspended ? 0 : gold,
    speechKey: suspended ? undefined : speechKey,
    prompt: !suspended && (!!livePlacement || !!eventCall),
    view: phoneView,
  } satisfies Cue);
  useEffect(() => {
    publish(JSON.parse(snapshot));
  }, [publish, snapshot]);
  useEffect(() => {
    try {
      if (!demo) {
        localStorage.setItem(storageKey + storageSlot, JSON.stringify(draft));
        if (feed.current)
          localStorage.setItem(
            storageKey + "liveSession",
            String(feed.current.session),
          );
        else localStorage.setItem(storageKey + "active", hero.name);
      }
    } catch {
      warn(true);
    }
  }, [draft, demo, hero.name, storageSlot, feed.current]);
  useEffect(() => {
    if (!picker && firstBlank.current) {
      firstBlank.current = false;
      document
        .querySelector<HTMLInputElement>(
          draft.gold ? ".mc-offer input:placeholder-shown" : ".mc-gold input",
        )
        ?.focus();
    }
  }, [picker]);
  function receive(update: ScanUpdate) {
    if (update.left) set(clearPurchaseWatch);
    if ("rescue" in update) setRescueBoard(update.rescue);
    if (update.hud) {
      // A stable read keeps its identity, so this only renders on a change.
      if (feed.live) setHud(hudWatch.current.step(update.hud));
      return;
    }
    if ("inventory" in update) {
      const next =
        update.inventory && feed.live
          ? observer.current.step(
              update.inventory,
              feed.live.positions,
              library,
              performance.now() / 1000,
            )
          : [];
      if (!update.inventory || !feed.live) observer.current.reset();
      setTool(next.length ? update.tool : undefined);
      const pending = observer.current.incoming;
      setIncoming((old) =>
        JSON.stringify(old) === JSON.stringify(pending) ? old : pending,
      );
      displaySockets((old) =>
        socketIdentity(old) === socketIdentity(next) ? old : next,
      );
      return;
    }
    if ("hint" in update) {
      set((d) =>
        d.stageHint === undefined && !update.hint
          ? d
          : { ...d, stageHint: update.hint ?? undefined },
      );
      return;
    }
    if (update.clear) {
      setReviewRound(update.reviewRound);
      setUnknownExit(update.exit);
      setUnsure(undefined);
      setUnreadCards(undefined);
      const shop = autoOffers.current.has("shop"),
        choice = autoOffers.current.has("souvenir");
      if (shop || choice) {
        set((d) => clearAutomaticOffers(d, shop, choice));
        autoOffers.current.clear();
        setOther([]);
        notify("");
        remember(undefined);
      }
      return;
    }
    if (!update.reading) return;
    setReviewRound(undefined);
    setUnsure(update.unsure);
    setUnreadCards(update.reading.unread);
    const next = useOffers(
      draft,
      update.reading,
      watch && !!feed.live && !update.unsure,
    );
    if (next === draft) return;
    setOther(update.reading.other ?? []);
    if (update.automatic) {
      if (feed.live?.lives == null && update.reading.lives != null) {
        next.lives = update.reading.lives;
        next.livesKnown = true;
      }
      if (update.reading.owned?.length)
        next.souvenirs = [
          ...new Set([...draft.souvenirs, ...update.reading.owned]),
        ];
      const { first, owned } = update.reading;
      if (
        first &&
        !next.context?.opener &&
        draft.souvenirs.every((id) => owned?.includes(id))
      )
        next.context = { ...next.context, opener: first };
    }
    if (update.automatic) autoOffers.current.add(next.round);
    else autoOffers.current.delete(next.round);
    remember(update.automatic && feed.live ? undefined : draft);
    notify(
      update.automatic ? "Offers read from Dota" : "Screen offers imported",
    );
    // The stage can arrive with the same frame, after this draft was rendered.
    set((d) => ({ ...next, stageHint: d.stageHint }));
  }
  function change(patch: Partial<Draft>, note?: string) {
    if (note === "Run reset") {
      setRescueBoard(null);
      hudWatch.current.reset();
      setHud(undefined);
      observer.current.reset();
      setTool(undefined);
      setIncoming(undefined);
      displaySockets([]);
      enableSockets(true);
      checkItem(emptySocket());
      resetInspection((n) => n + 1);
    }
    if (patch.augments && patch.augments !== draft.augments)
      checkItem(emptySocket());
    if (patch.items && patch.items !== draft.items) setOther([]);
    if (
      ("items" in patch && patch.items !== draft.items) ||
      ("prices" in patch && patch.prices !== draft.prices)
    )
      autoOffers.current.delete("shop");
    if ("choices" in patch && patch.choices !== draft.choices)
      autoOffers.current.delete("souvenir");
    if (note) {
      remember(draft);
      notify(note);
    } else {
      remember(undefined);
      notify("");
    }
    const next = { ...draft, ...patch };
    if (patch.items !== undefined || patch.prices !== undefined)
      delete next.purchase;
    if (patch.choices && next.choiceEffects)
      next.choiceEffects = Object.fromEntries(
        Object.entries(next.choiceEffects).filter(([id]) =>
          next.choices.includes(id),
        ),
      );
    if (patch.gear && next.context?.fullSockets)
      next.context = {
        ...next.context,
        fullSockets: next.context.fullSockets.filter((id) =>
          next.gear.includes(id),
        ),
      };
    if (
      patch.gear &&
      next.pin &&
      next.pin.id.includes("/item/") &&
      (patch.gear.includes(next.pin.id) ||
        (!!next.pin.parentId && patch.gear.includes(next.pin.parentId)))
    )
      next.pin = undefined;
    if (patch.items && next.cards)
      next.cards = Object.fromEntries(
        Object.entries(next.cards).filter(([id]) => next.items.includes(id)),
      );
    if (patch.items && next.effects)
      next.effects = Object.fromEntries(
        Object.entries(next.effects).filter(([id]) => next.items.includes(id)),
      );
    if (patch.souvenirs) {
      const current =
        next.context?.opener ??
        (draft.souvenirs.length === 1 ? draft.souvenirs[0] : undefined);
      next.context = {
        ...next.context,
        opener:
          current && next.souvenirs.includes(current)
            ? current
            : next.souvenirs.length === 1
              ? next.souvenirs[0]
              : undefined,
      };
    }
    if (
      (patch.souvenirs || patch.context) &&
      (next.context?.opener ?? next.souvenirs[0]) !==
        (draft.context?.opener ?? draft.souvenirs[0])
    )
      next.pin = undefined;
    set(next);
  }
  function choose(entries: Entry[]) {
    if (picker === "hero") {
      start(entries[0].name);
      return;
    }
    if (!picker) return;
    const ids = entries.map(idOf);
    const patch: Partial<Draft> = { [picker]: ids };
    if (picker === "gear" && draft.positions)
      patch.positions = Object.fromEntries(
        Object.entries(draft.positions).filter(([, id]) => ids.includes(id)),
      );
    if (picker === "items") {
      patch.prices = Object.fromEntries(
        ids.map((id) => [id, draft.prices[id] ?? ""]),
      );
      firstBlank.current = true;
    }
    change(
      patch,
      picker === "gear" || picker === "souvenirs"
        ? "Build updated"
        : "Offers updated",
    );
  }
  // Dota reports what you buy. Only a plan without it, or a correction in Edit
  // run, is ticked off by hand.
  const byHand = !feed.current || view === "edit";
  function log(e: Entry) {
    const next = record(draft, idOf(e), library);
    if (next === draft) return;
    if (e.key === lifeKey) next.livesKnown = true;
    if (feed.live?.gold != null) next.gold = String(feed.live.gold);
    const consumed = gear.filter((g) => !next.gear.includes(idOf(g)));
    const pricing = next.items.some(
      (id) => draft.prices[id] && !next.prices[id],
    );
    change(
      { ...next, pin: next.pin },
      "Logged " +
        e.name +
        (consumed.length
          ? " · Used " + consumed.map((g) => g.name).join(", ")
          : "") +
        (pricing ? " · Recheck upgrade prices" : ""),
    );
  }
  function clear() {
    change(
      free ? { choices: [] } : { items: [], prices: {} },
      "Offers cleared",
    );
  }
  function remove(id: string) {
    const prices = { ...draft.prices };
    if (!free) delete prices[id];
    change(
      { [mode]: draft[mode].filter((k) => k !== id), prices },
      "Offer removed",
    );
  }
  const owned = (
    label: string,
    slot: "gear" | "souvenirs",
    rows: Entry[],
    view = label,
  ) => (
    <div className="mc-owned">
      <button onClick={() => open(slot)} aria-label={"Edit " + label}>
        <span>{view}</span>
        <Pencil size={13} />
      </button>
      <div className={rows === equipment.active ? "mc-slots" : undefined}>
        {(rows === equipment.active ? inventory : rows).map((e, i) =>
          e ? (
            <button
              key={idOf(e) + ":" + i}
              title={e.name}
              aria-label={"Inspect " + e.name}
              onClick={() => inspect(e)}
            >
              <Art entry={e} className={e.kind} />
            </button>
          ) : (
            <span key={"slot-" + i} className="mc-vacant" aria-hidden="true" />
          ),
        )}
        {rows !== equipment.active && (
          <button
            className="mc-add"
            aria-label={"Add " + label}
            onClick={() => open(slot)}
          >
            <Plus size={16} />
            {!rows.length && "Add"}
          </button>
        )}
      </div>
    </div>
  );
  function row(
    o: (typeof result.ranked)[number],
    i: number,
    recommended: boolean,
  ) {
    const e = o.entry;
    const owned =
      e.kind !== "ability" &&
      [...gear, ...souvenirs].some((a) => a.key === e.key && a.kind === e.kind);
    const quantity = o.quantity ?? 1;
    const short = o.cost! * quantity - gold;
    const conflict =
      owned ||
      (!o.score && o.entry.kind === "souvenir") ||
      (e.key === lifeKey && (draft.lives >= 3 || !livesKnown));
    return (
      <div key={idOf(e)} className="mc-row">
        <button
          className="mc-buy"
          onClick={() => inspect(e)}
          title={"Inspect " + e.name}
        >
          {recommended && <span className="mc-index">{i + 1}</span>}
          <Art entry={e} className={e.key === lifeKey ? "life" : e.kind} />
          <span>
            <b>{label(o)}</b>
            {!free && (
              <strong>
                <Coins size={13} />
                {quantity > 1 && (
                  <small>
                    {quantity} × {format(o.cost!)} =
                  </small>
                )}
                {format(o.cost! * quantity)}
              </strong>
            )}
            {o.opening
              ? openingLines(o.opening).map((line, n) => (
                  <small key={line} className={n ? undefined : "won"}>
                    {line}
                  </small>
                ))
              : (!recommended || i > 0) && (
                  <small>
                    {plainReason(o.reasons[0] ?? e.description ?? "")}
                  </small>
                )}
          </span>
        </button>
        {short > 0 ? (
          <small>{format(short)} short</small>
        ) : conflict ? (
          <small>
            {owned
              ? "Owned"
              : e.key === lifeKey
                ? livesKnown
                  ? "Full"
                  : "Check lives"
                : "Skip"}
          </small>
        ) : (
          byHand && (
            <button
              className="mc-log"
              aria-label={"Mark " + e.name + (free ? " picked" : " bought")}
              onClick={() => log(e)}
            >
              <Check size={14} />
              {free
                ? "Mark picked"
                : quantity > 1
                  ? "Mark one bought"
                  : "Mark bought"}
            </button>
          )
        )}
      </div>
    );
  }
  const attention = whole
    ? [
        ...withoutLoose(whole.missed, reminders),
        // The lives card beside the plan already asks.
        ...(phoneView.notes ?? []).filter(
          (note) =>
            view === "edit" || note !== "Check extra lives before buying.",
        ),
        communityCue,
      ].filter(Boolean)
    : [];
  // Worth its own callout only while a free one is being held back.
  const reroll =
    whole?.reroll?.free && !whole.reroll.use ? whole.reroll : undefined;
  const bank =
    reroll && whole?.bank
      ? whole.bank.replace(reroll.text, "").trim()
      : whole?.bank;
  function step(s: NonNullable<typeof whole>["steps"][number], i: number) {
    const pinned = s.kind === "pin" ? result.route?.pin : undefined;
    const art =
      s.entry ?? (pinned && library.get(pinned.parentId ?? pinned.id));
    const pick = picks.find((p) => p.entry === s.entry);
    const lifeStep = s.kind === "life";
    const cost = s.cost ?? pinned?.cost;
    return (
      <li
        key={s.kind + ":" + s.name}
        className="mc-row plan-step"
        data-kind={s.kind}
        data-state={i ? "next" : "now"}
        aria-current={i ? undefined : "step"}
        data-free={s.kind === "reroll" && !s.cost ? "" : undefined}
      >
        <span className="mc-index">{bought.length + i + 1}</span>
        {art ? (
          <button
            className="plan-art"
            aria-label={"Inspect " + art.name}
            onClick={() => inspect(art)}
          >
            <Art entry={art} className={lifeStep ? "life" : art.kind} />
          </button>
        ) : (
          <span className="plan-art plan-icon" aria-hidden="true">
            {s.kind === "reroll" ? <Dices size={26} /> : <PinIcon size={22} />}
          </span>
        )}
        <div className="plan-text">
          <b>{s.name}</b>
          {s.effect && <span className="plan-effect">{s.effect}</span>}
          {s.socket && (
            <span className="plan-socket">Put it in {s.socket}</span>
          )}
          {s.note && <small>{plainReason(s.note)}</small>}
        </div>
        <strong className="plan-cost">
          {cost !== undefined ? (
            <>
              <Coins size={16} aria-hidden="true" />
              {format(cost)}
            </>
          ) : s.kind === "reroll" ? (
            "Free"
          ) : (
            ""
          )}
        </strong>
        {byHand && pick && !(lifeStep && (draft.lives >= 3 || !livesKnown)) && (
          <button
            className={"act mc-log" + (i ? "" : " main")}
            aria-label={"Mark " + pick.entry.name + " bought"}
            onClick={() => log(pick.entry)}
          >
            {(pick.quantity ?? 1) > 1 ? "Mark one bought" : "Mark bought"}
          </button>
        )}
      </li>
    );
  }
  const boughtStep = (b: (typeof bought)[number]) => (
    <li
      key={(b.life ? "life:" : "buy:") + b.name}
      className="mc-row plan-step"
      data-state="done"
    >
      <span className="mc-index">
        <Check size={19} strokeWidth={3} aria-hidden="true" />
      </span>
      <span className="plan-art">
        <Art
          entry={library.get(b.id)}
          className={b.life ? "life" : undefined}
        />
      </span>
      <div className="plan-text">
        <b>{b.name}</b>
        <small>Bought</small>
      </div>
      <strong className="plan-cost">
        {b.cost !== undefined && (
          <>
            <Coins size={16} aria-hidden="true" />
            {format(b.cost)}
          </>
        )}
      </strong>
    </li>
  );
  const heading = suspended
    ? pausedTitle
    : whole
      ? planTitle(whole, bought.length)
      : (idlePlan?.call ?? title);
  const eyebrow = suspended
    ? ended
      ? "Match over"
      : "Paused"
    : kind === "wait" && watching
      ? "Until the next shop"
      : phoneView.source;
  const planCard = (
    <article
      ref={call}
      className="mc-plan"
      data-state={kind}
      data-plan={whole ? "" : undefined}
      tabIndex={-1}
      aria-label="Coach’s call"
    >
      <div className="mc-top">
        {whole ? (
          <h2 aria-live="polite">{heading}</h2>
        ) : (
          <div className="eyebrow">{eyebrow}</div>
        )}
        {!suspended && (
          <button
            className="mc-listen"
            onClick={() =>
              speak(
                (idlePlan?.call ?? title) + ". " + (idlePlan?.reason ?? detail),
              )
            }
          >
            <Volume2 size={16} /> Listen
          </button>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true" hidden={!!whole}>
        <div className="mc-mainpick">
          {!whole && !screenTarget && !suspended && (top || target) && (
            <Art entry={top ?? target?.entry} className="lead-art" />
          )}
          {!whole && <h2>{heading}</h2>}
        </div>
        {!whole && feature && (
          <div className="mc-feature">
            <Sparkles size={15} />
            <span>{feature}</span>
          </div>
        )}
        {!whole && (
          <p>
            {ended
              ? pausedReason
              : suspended
                ? pause.title === pausedTitle
                  ? pause.detail
                  : "This is your last known build. The plan returns when Dota sends data again."
                : shortReason}
            {!screenTarget && targetText && (
              <span className="me-call">{targetText}</span>
            )}
            {!screenTarget && communityCue && (
              <span className="me-call">{communityCue}</span>
            )}
          </p>
        )}
      </div>
      {!!whole?.unread?.length ? (
        <div className="callout warn" role="status">
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            <b>
              {whole.unread.length === 1
                ? "I couldn’t read one card"
                : "I couldn’t read " + whole.unread.length + " cards"}
            </b>
            {whole.unread.map((text) => (
              <span key={text}>{text}</span>
            ))}
          </div>
        </div>
      ) : (
        whole?.doubt && (
          <div className="callout warn" role="status">
            <TriangleAlert size={18} aria-hidden="true" />
            <div>
              <b>Not every card was readable</b>
              <span>{whole.doubt}</span>
            </div>
          </div>
        )
      )}
      {goal && kind === "wait" && watching && !carryingEgg && !reviewRound && (
        <div className="goal">
          <Art entry={library.get(goal.id)} />
          <div>
            <p>
              <b>{format(gold)} saved</b>
              <strong>{format(goal.cost)}</strong>
            </p>
            <progress
              max={goal.cost}
              value={Math.min(gold, goal.cost)}
              aria-label={"Gold saved for " + goal.name}
            />
            <small>
              {gold < goal.cost
                ? format(goal.cost - gold) + " to go at the last price shown"
                : "Enough at the last price shown"}
            </small>
          </div>
        </div>
      )}
      {!!counts.length && (
        <dl className="final-counts" aria-label="Final counts">
          {counts.map((c) => (
            <div key={c.label}>
              <dt>{c.label}</dt>
              <dd>{c.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {ended && (
        <button className="mc-run-result" onClick={openRuns}>
          Open this run in Review <ArrowRight size={15} />
        </button>
      )}
      {view === "now" &&
        !suspended &&
        !offers.length &&
        !watching &&
        !screenTarget && (
          <div className="acts">
            <button
              className={"act" + (feed.live ? "" : " main")}
              onClick={() => setView("edit")}
            >
              Enter offers
            </button>
          </div>
        )}
      {free &&
        ready &&
        book &&
        souvenirs.length === 1 &&
        context.community !== false &&
        (context.difficulty ?? 5) === 5 && (
          <RewardComparison
            hero={hero.name}
            opener={souvenirs[0].name}
            choices={offers}
          />
        )}
      {whole ? (
        <>
          {!!(whole.steps.length || bought.length) && (
            <ol
              key={visit}
              className="mc-sequence"
              aria-label="Shop plan in order"
            >
              {bought.map(boughtStep)}
              {whole.steps.map(step)}
            </ol>
          )}
          {reroll && (
            <div className="callout free">
              <Dices size={18} aria-hidden="true" />
              <div>
                <b>Don’t reroll yet</b>
                <span>{reroll.text}</span>
              </div>
            </div>
          )}
          <div className="mc-sum">
            <span>
              {planLeft}
              {bank && <small>{plainBank(bank)}</small>}
            </span>
            <strong aria-label={"Gold left " + format(whole.remaining)}>
              <Coins size={17} />
              {format(whole.remaining)}
            </strong>
          </div>
          {view === "edit" && !!attention.length && (
            <div className="mc-warnings" role="status">
              {attention.map((note, i) => (
                <p key={i}>
                  <TriangleAlert size={16} />
                  {note}
                </p>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {pinCue && !screenTarget && (
            <div className="mc-pin">
              <PinIcon size={16} />
              <span>{pinNote}</span>
            </div>
          )}
          {!!alerts.length && !watching && (
            <div className="mc-warnings" role="status">
              {alerts.map((alert, i) => (
                <p key={i}>
                  <TriangleAlert size={16} />
                  {alert}
                </p>
              ))}
            </div>
          )}
          {opening && ready ? (
            <div className="mc-sequence" aria-label="Souvenirs ranked">
              {[...picks, ...others].map((o, i) => row(o, i, true))}
            </div>
          ) : top && free && picks.length === 1 ? (
            byHand && (
              <div className="acts">
                <button
                  className="act main"
                  aria-label={"Mark " + top.name + " picked"}
                  onClick={() => log(top)}
                >
                  <Check size={16} />
                  Mark picked
                </button>
              </div>
            )
          ) : (
            top && (
              <div className="mc-sequence">
                {picks.map((o, i) => row(o, i, true))}
              </div>
            )
          )}
        </>
      )}
      {ready &&
        !!others.length &&
        !opening &&
        (free ? (
          <div className="mc-rest">
            <h3>Other choices</h3>
            {others.map((o, i) => row(o, i, false))}
          </div>
        ) : (
          <details className="mc-rest">
            <summary>
              <ChevronDown size={18} aria-hidden="true" />
              {others.length === 1
                ? "See the other offer"
                : "See the other " + others.length + " offers"}
            </summary>
            {others.map((o, i) => row(o, i, false))}
          </details>
        ))}
      {undo && (
        <div className="mc-notice">
          <span role="status">{message}</span>
          <button
            onClick={() => {
              autoOffers.current.clear();
              setOther([]);
              set(undo);
              remember(undefined);
              notify("");
            }}
          >
            <Undo2 size={14} />
            Undo
          </button>
        </div>
      )}
      {view === "edit" && !ended && (
        <div className="mc-foot">
          <CircleHelp size={15} />
          {feed.current
            ? "Dota reports your items and gold. Add missing souvenirs and augments here."
            : ready
              ? "Mark what you actually " +
                (free ? "picked" : "bought") +
                " and the build updates."
              : "Set the next fight and team needs above. Add confirmed upgrades under Active bonuses."}
        </div>
      )}
    </article>
  );
  const buildRow = (rows: (Entry | null)[], label: string, slots = false) => (
    <div
      className={slots ? "mc-slots" : "build-row"}
      aria-label={label}
      role="group"
    >
      {rows.map((e, i) =>
        e ? (
          <button
            key={idOf(e) + ":" + i}
            title={e.name}
            aria-label={"Inspect " + e.name}
            onClick={() => inspect(e)}
          >
            <Art entry={e} className={e.kind} />
          </button>
        ) : (
          <span key={"slot-" + i} className="mc-vacant" aria-hidden="true" />
        ),
      )}
    </div>
  );
  const askLives = !livesKnown && !demo && !suspended;
  const role = context.role && context.role !== "auto" ? context.role : "";
  const playing = {
    tank: "Playing as a tank",
    wave: "Playing for wave clear",
    boss: "Playing for boss damage",
    damage: "Playing for damage",
  }[role || roleFor(hero.name)];
  const misses = view === "now" && whole ? attention.map(plainNote) : [];
  const side = (
    <aside className="side" aria-label="Your run">
      {!!(reminders.length || misses.length) && (
        <section className="panel remind">
          <h2>Don’t miss</h2>
          {reminders.map((r) => (
            <div key={r.name + r.text} className="reminder">
              <Gem size={20} aria-hidden="true" />
              <p>
                <b>{r.name}</b>
                {r.text}
              </p>
            </div>
          ))}
          {misses.map((m) => (
            <div key={m.title + m.text} className="reminder">
              <Eye size={20} aria-hidden="true" />
              <p>
                <b>{m.title}</b>
                {m.text}
              </p>
            </div>
          ))}
        </section>
      )}
      {(phoneView.direction || !!whole?.hunt.length) && (
        <section className="panel">
          <h2>
            {phoneView.direction
              ? "Build around " + phoneView.direction.name
              : "Look for next"}
          </h2>
          {phoneView.direction && <p>{phoneView.direction.text}</p>}
          {!!whole?.hunt.length && (
            <>
              {phoneView.direction && <h3>Look for next</h3>}
              <ul>
                {whole.hunt.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <section className="panel">
        <h2>Your build</h2>
        {buildRow(inventory, "Active items", true)}
        {!!equipment.backpack.length && (
          <>
            <h3>Backpack</h3>
            {buildRow(equipment.backpack, "Backpack")}
          </>
        )}
        {!!abilities.length && (
          <>
            <h3>Ability augments</h3>
            {buildRow(abilities, "Ability augments")}
          </>
        )}
        <h3>Souvenirs</h3>
        {souvenirs.length ? (
          buildRow(souvenirs, "Souvenirs")
        ) : (
          <p>None recorded yet.</p>
        )}
        {!!whole?.build.length && (
          <dl className="build-stats">
            {whole.build.map((text) => {
              const [value, ...name] = text.split(" ");
              return (
                <div key={text}>
                  <dt>{name.join(" ")}</dt>
                  <dd>{value}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
      <section className="panel role">
        <div>
          <h2>{playing}</h2>
          <p>{role ? "You set this." : "My guess. Change it if it’s wrong."}</p>
        </div>
        <button className="act" onClick={() => setView("edit")}>
          Change
        </button>
      </section>
    </aside>
  );
  return (
    <section className="mc-coach" data-view={view}>
      <div className="mc-sky" aria-hidden="true">
        <Art entry={hero} />
      </div>
      <LinkBar
        feed={feed}
        watch={watch}
        setWatch={setWatch}
        hero={hero.name}
        onScan={receive}
        blocked={!!picker}
        demo={demo}
        editing={view === "edit"}
        extra={
          <>
            {demo && (
              <button className="act" onClick={() => start(hero.name)}>
                Use my own build
              </button>
            )}
            {isTauri() && !feed.current && (
              <button className="act" onClick={backToLive}>
                Back to live
              </button>
            )}
          </>
        }
      >
        {tabs}
      </LinkBar>
      <header className="mc-head">
        <button
          className="mc-hero"
          onClick={() => open("hero")}
          aria-label={hero.name + " · Choose a hero"}
        >
          <Art entry={hero} />
          <span>
            {(demo || !feed.current || suspended) && (
              <span className="eyebrow">
                {demo
                  ? "Sample shop"
                  : feed.current
                    ? "Last known build"
                    : "Manual coach"}
              </span>
            )}
            <b>
              {hero.name} <ChevronDown size={18} />
            </b>
            <small>
              {view !== "now"
                ? result.focus
                : phoneView.stage && "Next fight: " + phoneView.stage}
            </small>
          </span>
        </button>
        <div className="mc-resources">
          <div>
            <span className="mc-label">Gold</span>
            <Gold
              value={draft.gold}
              label="Gold available"
              change={(gold) => change({ gold })}
            />
          </div>
          {livesKnown || suspended ? (
            <div>
              <span className="mc-label">Extra lives</span>
              <div className="mc-lives">
                <button
                  aria-label="Remove life"
                  onClick={() => change({ lives: draft.lives - 1 })}
                  disabled={!livesKnown || !draft.lives}
                >
                  <Minus size={16} />
                </button>
                <span>
                  <Heart size={15} fill="currentColor" />
                  {livesKnown ? draft.lives : "?"}
                </span>
                <button
                  aria-label="Add life"
                  onClick={() => change({ lives: draft.lives + 1 })}
                  disabled={!livesKnown || draft.lives >= 3}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          ) : (
            askLives && (
              <fieldset
                className="ask-lives"
                title="I can’t see your lives, so they aren’t in the plan yet."
              >
                <legend>
                  <Heart size={17} aria-hidden="true" />
                  Extra lives?
                </legend>
                {[0, 1, 2, 3].map((n) => (
                  <button
                    key={n}
                    aria-label={
                      "Set " + n + (n === 1 ? " extra life" : " extra lives")
                    }
                    onClick={() => change({ lives: n, livesKnown: true })}
                  >
                    {n}
                  </button>
                ))}
              </fieldset>
            )
          )}
        </div>
      </header>
      {storageFailed && (
        <p role="alert">
          Local storage unavailable. Keep Aegis open to retain this draft.
        </p>
      )}
      {carryingEgg && watch && feed.live && !rescue && (
        <div className="mc-egg" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> Fragile Egg · −25%
          healing received · Breaks on death
        </div>
      )}
      {view === "now" && (
        <div className="now">
          <div className="now-main">
            {rescue && eventCall ? (
              <RescuePanel
                board={rescue}
                advice={eventCall}
                listen={() => speak(title + ". " + detail)}
              />
            ) : (
              planCard
            )}
          </div>
          {side}
        </div>
      )}
      {view === "edit" && (
        <>
          {rescue && eventCall && (
            <RescuePanel
              board={rescue}
              advice={eventCall}
              listen={() => speak(title + ". " + detail)}
            />
          )}
          <div className="mc-toolbar">
            <button onClick={() => open("hero")}>
              <Swords size={15} />
              Change hero
            </button>
            {!demo && (
              <button
                onClick={() =>
                  change(
                    {
                      context: {},
                      stageHint: undefined,
                      effects: {},
                      pin: undefined,
                      cards: {},
                      augments: [],
                      tools: [],
                      positions: undefined,
                      livesKnown: false,
                      ...(feed.live
                        ? syncBuild(fresh(hero.name), feed.live)
                        : fresh(hero.name)),
                    },
                    "Run reset",
                  )
                }
              >
                <RotateCcw size={14} />
                Reset run
              </button>
            )}
          </div>
          <RunStrategy
            context={draft.context ?? {}}
            stageHint={draft.stageHint}
            hero={hero.name}
            library={library}
            souvenirs={souvenirs}
            addSouvenir={() => open("souvenirs")}
            onChange={(next) => change({ context: next })}
          />
          <div className="mc-columns">
            <div className="mc-left">
              <article className="mc-kit">
                <div className="mc-build-title">
                  <h2>
                    <Layers size={17} />
                    Current build
                  </h2>
                  <button
                    aria-label="Add Items & augments"
                    onClick={() => open("gear")}
                  >
                    <Plus size={15} />
                    Add item
                  </button>
                </div>
                {owned(
                  "Items & augments",
                  "gear",
                  equipment.active,
                  "Active · " + equipment.active.length + "/6",
                )}
                {!!equipment.backpack.length &&
                  owned("Backpack", "gear", equipment.backpack)}
                {!!abilities.length &&
                  owned("Ability augments", "gear", abilities)}
                {owned("Souvenirs", "souvenirs", souvenirs)}
                {!feed.current && !!equipment.backpack.length && (
                  <SlotEditor
                    {...equipment}
                    move={(active, backpack) =>
                      change(
                        {
                          gear: [...active, ...backpack, ...abilities].map(
                            idOf,
                          ),
                          positions: undefined,
                        },
                        "Slots updated",
                      )
                    }
                  />
                )}
                <ActiveAugments
                  draft={draft}
                  onChange={(augments) =>
                    change({ augments }, "Bonuses updated")
                  }
                />
              </article>
              <article className="mc-shop">
                <div className="mc-top">
                  <div className="mc-tabs">
                    {(["shop", "souvenir"] as const).map((t) => (
                      <button
                        key={t}
                        aria-pressed={draft.round === t}
                        onClick={() => change({ round: t })}
                      >
                        {t === "shop" ? (
                          <>
                            <Store size={16} />
                            Shop
                          </>
                        ) : (
                          <>
                            <Gem size={16} />
                            Souvenirs
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                  {!!offers.length && (
                    <button className="mc-clear" onClick={clear}>
                      Clear offers
                    </button>
                  )}
                </div>
                <div className="mc-caption">
                  {free
                    ? "Choose one · Free pick"
                    : autoOffers.current.has("shop")
                      ? "Screen prices · Check missing or obscured offers"
                      : "Shop offers · Enter final prices"}
                </div>
                {!free && !!other.length && (
                  <p className="mc-optional">
                    Outside the ranking · {other.join(" / ")}
                  </p>
                )}
                <div className="mc-grid">
                  {offers.map((e) => {
                    const id = idOf(e);
                    return (
                      <div
                        key={id}
                        className={
                          "mc-offer" +
                          (picks.some((p) => p.entry === e)
                            ? " mc-suggest"
                            : "")
                        }
                      >
                        <button
                          title={e.name}
                          aria-label={"Inspect offered " + e.name}
                          onClick={() => inspect(e)}
                        >
                          <Art
                            entry={e}
                            className={e.key === lifeKey ? "life" : e.kind}
                          />
                        </button>
                        <div>
                          <b>{e.name}</b>
                          {free && draft.choiceEffects?.[id] && (
                            <span className="mc-reward-loss">
                              {draft.choiceEffects[id]}
                            </span>
                          )}
                          {e.kind === "upgrade" && (
                            <span className="mc-badge">
                              {free ? "Random roll" : "Augment"}
                            </span>
                          )}
                          {!free && (
                            <Gold
                              value={draft.prices[id] ?? ""}
                              label={e.name + " price"}
                              change={(v) =>
                                change({ prices: { ...draft.prices, [id]: v } })
                              }
                            />
                          )}
                        </div>
                        <button
                          className="mc-remove"
                          aria-label={"Remove " + e.name}
                          onClick={() => remove(id)}
                        >
                          <X size={14} />
                        </button>
                        {!free && e.key !== lifeKey && (
                          <OfferBonus
                            entry={e}
                            value={draft.effects?.[id] ?? ""}
                            save={(v) =>
                              change({ effects: { ...draft.effects, [id]: v } })
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                  <button className="mc-edit" onClick={() => open(mode)}>
                    <Plus size={17} />
                    {free ? "Select souvenirs" : "Select offers"}
                  </button>
                </div>
              </article>
            </div>
            {planCard}
          </div>
        </>
      )}
      <section
        id="coach-planning"
        aria-labelledby="planner-title"
        hidden={view !== "planner"}
      >
        <div className="mc-plannerhead">
          <h2 id="planner-title">
            <SlidersHorizontal size={18} />
            Build planner
          </h2>
          <p>
            What this build is aiming for, and what to do with each augment.
          </p>
        </div>
        <BuildEvidence
          context={draft.context ?? {}}
          builds={builds}
          hero={hero.name}
          active={equipment.active}
          souvenirs={souvenirs}
          evidence={result.evidence}
          update={(context) => change({ context })}
          openCommunity={openCommunity}
        />
        <BuildRoute
          route={suspended ? undefined : result.route}
          track={(pin) =>
            change(
              { pin },
              pin
                ? "Tracking " + pin.name + " · Confirm the pin in Dota"
                : "Pin cleared in AEGIS",
            )
          }
        />
        <AugmentIntel intel={suspended ? undefined : result.intel} />
        {placement && <PlacementPlan plan={placement} library={library} />}
        {watch && !!feed.live && !suspended && (
          <SocketInventory
            rows={visible}
            library={library}
            enabled={automaticSockets}
            onToggle={enableSockets}
            manual={present}
            target={socket?.host}
            clear={() => checkItem(emptySocket())}
            inspect={(row) => {
              checkItem(inspectionFor(row));
              const details =
                document.querySelector<HTMLDetailsElement>(".re-tools");
              if (details) {
                details.open = true;
                details.scrollIntoView({ block: "nearest" });
              }
            }}
          />
        )}
        {!suspended && (
          <AugmentTargets
            targets={result.targets}
            library={library}
            tool={tool}
          />
        )}
        {!suspended && (
          <RewardPanel
            targets={result.targets}
            key={inspectionId}
            active={equipment.active}
            full={scanned.context.fullSockets ?? []}
            tools={list(draft.tools ?? [])}
            offers={free ? [] : offers.filter(isSpecialOffer)}
            gold={draft.gold ? gold : undefined}
            danger={livesKnown && draft.lives === 0}
            checked={socket}
            update={(s) => {
              const match =
                automaticSockets && s.host && s.host !== socket?.host
                  ? visible.find((r) => r.host === s.host)
                  : undefined;
              checkItem(match ? inspectionFor(match) : s);
            }}
            remove={(i) => {
              checkItem(emptySocket());
              change(
                { tools: draft.tools?.filter((_, j) => i !== j) },
                "Removed from reserve",
              );
            }}
          />
        )}
      </section>
      {picker && (
        <Picker
          mode={picker}
          hero={hero.name}
          selected={picker === "hero" ? [hero] : list(draft[picker])}
          extra={[...library.values()].filter(
            (e) =>
              e.kind === "upgrade" &&
              (picker === "choices"
                ? e.key.startsWith("random_")
                : picker === "items" &&
                  (isSpecialOffer(e) ||
                    e.key === "item_stats" ||
                    souvenirs.some((s) => e.key === "relic_" + s.key))),
          )}
          onChange={choose}
          onClose={() => open(undefined)}
        />
      )}
    </section>
  );
}
