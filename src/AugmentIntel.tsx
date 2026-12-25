import { useMemo, useState } from "react";
import {
  ChevronDown,
  CircleHelp,
  Crown,
  Gem,
  Layers3,
  ShoppingBag,
  Sparkles,
  Swords,
} from "lucide-react";
import type { Book, Cohort, Intel, OfferIntel, RollStat } from "./intelligence";
import { Art, useLibrary } from "./reference";
import "./augment-intel.css";

const number = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, word: string) =>
  number(n) + " " + word + (n === 1 ? "" : "s");
const eligible = (c: Cohort, roll: RollStat) => c.wins >= 10 && roll.wins >= 3;
const kinds = { ability: "Ability", souvenir: "Souvenir", utility: "Utility" };
const order = (a: RollStat, b: RollStat) =>
  b.wins - a.wins || b.stacked - a.stacked || a.label.localeCompare(b.label);

function share(hits: number, total: number) {
  if (!total) return "—";
  const n = (100 * hits) / total;
  if (n > 0 && n < 0.1) return "<0.1%";
  if (n > 99.9 && n < 100) return ">99.9%";
  return Number(n.toFixed(1)) + "%";
}

function Share({
  label,
  hits,
  total,
  shade,
}: {
  label: string;
  hits: number;
  total: number;
  shade: string;
}) {
  return (
    <div
      className="ai-share"
      data-shade={shade}
      aria-label={label + " · " + hits + " of " + total}
    >
      <small className="ai-mobile">{label}</small>
      <span>
        <b>{share(hits, total)}</b>
        <small>
          {total ? number(hits) + " / " + number(total) : "No sample"}
        </small>
      </span>
      <i aria-hidden>
        <i style={{ width: (total ? (100 * hits) / total : 0) + "%" }} />
      </i>
    </div>
  );
}

function RollIcon({ roll }: { roll: RollStat }) {
  const { find } = useLibrary();
  const name = roll.label.split(" · ")[0];
  const icon = roll.kind === "utility" ? undefined : find(roll.kind, name);
  if (icon) return <Art entry={icon} lazy />;
  const Icon =
    roll.kind === "utility" ? Gem : roll.kind === "ability" ? Swords : Sparkles;
  return (
    <span className="ai-icon" aria-hidden>
      <Icon size={17} />
    </span>
  );
}

function Host({ name, count }: { name: string; count: number }) {
  const { find, inspect } = useLibrary();
  const entry = find("item", name);
  const caption = name + " · " + plural(count, "winning build");
  return (
    <button
      type="button"
      className="ai-host"
      aria-label={"Inspect " + caption}
      disabled={!entry}
      title={caption}
      onClick={() => entry && inspect(entry)}
    >
      {entry && <Art entry={entry} lazy />}
      <span>{name}</span>
      <small>{number(count)}</small>
    </button>
  );
}

const modes = {
  all: "All rolls",
  ability: "Abilities",
  souvenir: "Souvenirs",
  utility: "Utility",
};
type Mode = keyof typeof modes;
function RollList({
  group,
  offers = [],
  compact = false,
}: {
  group: Cohort;
  offers?: OfferIntel[];
  compact?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("all");
  const [late, setLate] = useState(true);
  const [expanded, expand] = useState(false);
  const lossLabel = late ? "Round 15 losses" : "All losses";
  const ranked = useMemo(() => [...group.rolls].sort(order), [group]);
  const visible = ranked.filter((r) => mode === "all" || r.kind === mode);
  const limit = compact ? 4 : 8;
  // The public archive reports counts per player, not item occurrences.
  // Keep unranked examples visible and never treat missing losses as 0%.
  const shown = expanded
    ? visible
    : visible.filter(
        (r, index) => index < limit || offers.some((o) => o.key === r.key),
      );
  const choices = (Object.keys(modes) as Mode[]).filter(
    (m) => m === "all" || ranked.some((r) => r.kind === m),
  );
  return (
    <>
      <div className="ai-controls">
        <div className="ai-modes" role="group" aria-label="Augment category">
          {choices.map((m) => (
            <button
              type="button"
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                expand(false);
              }}
            >
              {modes[m]}
            </button>
          ))}
        </div>
        <label>
          Compare with
          <select
            aria-label="Loss sample"
            value={late ? "late" : "all"}
            onChange={(e) => setLate(e.target.value === "late")}
          >
            <option value="late">Round 15 losses ({number(group.late)})</option>
            <option value="all">All losses ({number(group.losses)})</option>
          </select>
        </label>
      </div>
      {offers.length > 0 && (
        <div className="ai-offers">
          {offers.map((o, i) => (
            <div key={o.key + i}>
              <ShoppingBag size={15} aria-hidden />
              <b>{o.name}</b>
              <span>{o.reason}</span>
            </div>
          ))}
        </div>
      )}
      {group.wins < 10 && (
        <p className="ai-low">
          Small sample ·{" "}
          {group.wins === 0
            ? "No winning builds for this opening pick."
            : "Fewer than 10 winning builds. Treat these rolls as examples."}
        </p>
      )}
      <div className="ai-list">
        <div className="ai-grid ai-labels" aria-hidden>
          <span>Final augment</span>
          <span>Wins</span>
          <span>{lossLabel}</span>
          <span>2+ copies in wins</span>
          <span>Top hosts in wins</span>
        </div>
        {shown.map((r) => {
          const match = offers.some((o) => o.key === r.key);
          return (
            <div
              className="ai-grid ai-row"
              key={r.key}
              data-offered={match}
              data-kind={r.kind}
            >
              <div className="ai-roll">
                <span className="ai-index">
                  {eligible(group, r)
                    ? String(visible.indexOf(r) + 1).padStart(2, "0")
                    : "·"}
                </span>
                <RollIcon roll={r} />
                <div>
                  <b>{r.label}</b>
                  <small>
                    <span>{kinds[r.kind]}</span>
                    {match && <em>Offered</em>}
                    {!eligible(group, r) && <span>Low evidence</span>}
                  </small>
                </div>
              </div>
              <Share
                label="Wins"
                shade="win"
                hits={r.wins}
                total={group.wins}
              />
              <Share
                label={lossLabel}
                shade="loss"
                hits={late ? r.late : r.losses}
                total={late ? group.late : group.losses}
              />
              <Share
                label="2+ copies in wins"
                shade="repeat"
                hits={r.stacked}
                total={group.wins}
              />
              <div className="ai-hosts">
                <small className="ai-mobile">Top hosts in wins</small>
                {r.hosts.slice(0, 2).map(([name, count]) => (
                  <Host key={name} name={name} count={count} />
                ))}
                {!r.hosts.length && <small>No recorded host</small>}
              </div>
            </div>
          );
        })}
        {!shown.length && (
          <p className="ai-low">No recorded rolls for this selection.</p>
        )}
      </div>
      <div className="ai-bottom">
        {(visible.length > shown.length || expanded) && (
          <button
            className="ai-more"
            type="button"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded
              ? "Show fewer"
              : "Show all " + number(visible.length) + " rolls"}
            <ChevronDown size={14} />
          </button>
        )}
        <p>
          Each share counts builds carrying the roll at the end. Two or more
          copies count as stacked.{" "}
          {late
            ? "Round 15 losses reached the last round."
            : "Earlier defeats may have had fewer shops."}
        </p>
      </div>
      <details className="ai-method">
        <summary>
          <CircleHelp size={14} /> How to read the sample
        </summary>
        <p>
          These Puppet King builds share a hero and a confirmed opening
          souvenir. Each build counts once per roll. The host counts show where
          the roll finished in winning builds. A rank requires 10 wins for the
          hero and opener and at least three winning builds carrying the roll.
        </p>
        <p>
          Scoring compares round 15 wins with round 15 losses among builds with
          similar gear, and raises or lowers an offer by a few points. Common
          rolls may be offered more often. The percentages describe final
          loadouts and cannot prove that an augment won the game.
        </p>
      </details>
    </>
  );
}

function PairSample({ group }: { group: Cohort }) {
  return (
    <span className="ai-sample">
      <b>{plural(group.wins, "win")}</b>
      <span>
        {number(group.late)} {group.late === 1 ? "loss" : "losses"} in round 15
      </span>
    </span>
  );
}

export default function AugmentIntel({ intel }: { intel?: Intel }) {
  const [open, setOpen] = useState(false);
  if (!intel) return null;
  const offered = intel.offers[0];
  const best = intel.chase.slice(0, 2);
  return (
    <details
      className="ai ai-coach"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="ai-title">
        <span className="ai-lead">
          <Sparkles size={16} />
          {best.length ? "Augments to chase" : "Augment evidence"}
        </span>
        <span className="ai-hint">
          {offered ? (
            <span className="ai-now">
              <ShoppingBag size={14} /> {offered.name} · {offered.label}
              {intel.offers.length > 1 && " +" + (intel.offers.length - 1)}
            </span>
          ) : best.length ? (
            best.map((r) => (
              <span key={r.key}>
                {r.label} <b>{share(r.wins, intel.wins)}</b>
              </span>
            ))
          ) : (
            <span>Limited data for {intel.opener}</span>
          )}
        </span>
        <PairSample group={intel} />
        <ChevronDown size={16} />
      </summary>
      {open && (
        <div className="ai-body">
          <div className="ai-caption">
            Puppet King · {intel.hero} · {intel.opener} · {number(intel.losses)}{" "}
            total losses
          </div>
          <RollList
            key={intel.hero + "/" + intel.opener}
            group={intel}
            offers={intel.offers}
            compact
          />
        </div>
      )}
    </details>
  );
}

function BrowserBody({ book }: { book: Book }) {
  const { find } = useLibrary();
  const byHero = useMemo(() => {
    const map = new Map<string, Cohort[]>();
    for (const c of book.cohorts) {
      if (!map.has(c.hero)) map.set(c.hero, []);
      map.get(c.hero)!.push(c);
    }
    for (const rows of map.values())
      rows.sort((a, b) => b.wins - a.wins || a.opener.localeCompare(b.opener));
    return map;
  }, [book]);
  const [hero, pick] = useState("Hoodwink");
  const [opener, change] = useState("Seed Repeater");
  const rows = byHero.get(hero) ?? byHero.get(book.cohorts[0]?.hero) ?? [];
  const group = rows.find((c) => c.opener === opener) ?? rows[0];
  if (!group) return <p className="ai-low">No replay samples available.</p>;
  return (
    <div className="ai-body">
      <p className="ai-caption">
        This local replay snapshot is separate from the OpenDota equipment
        library.
        <b> Use in Coach</b> above controls both sources.
      </p>
      <div className="ai-pair">
        <div className="ai-portraits" aria-hidden>
          <Art entry={find("hero", group.hero)} />
          <Art entry={find("souvenir", group.opener)} />
        </div>
        <label>
          Hero
          <select
            aria-label="Augment hero"
            value={group.hero}
            onChange={(e) => {
              pick(e.target.value);
              change("");
            }}
          >
            {[...byHero.keys()].sort().map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </label>
        <label>
          Opening souvenir
          <select
            aria-label="Augment opener"
            value={group.opener}
            onChange={(e) => change(e.target.value)}
          >
            {rows.map((c) => (
              <option key={c.opener} value={c.opener}>
                {c.opener} · {plural(c.wins, "win")}
              </option>
            ))}
          </select>
        </label>
        <div className="ai-metrics" aria-live="polite">
          <span>
            <b>{number(group.wins)}</b>Wins
          </span>
          <span>
            <b>{number(group.losses)}</b>Losses
          </span>
          <span>
            <b>{number(group.late)}</b>Lost in round 15
          </span>
        </div>
      </div>
      <RollList key={group.hero + "/" + group.opener} group={group} />
      <div className="ai-foot">
        <Layers3 size={15} />
        <span>
          DC Build Brain · {book.meta.date.slice(0, 10)} ·{" "}
          {number(book.meta.matches)} matches · {number(book.meta.builds)}{" "}
          player builds · {number(book.meta.sockets)} sockets
        </span>
      </div>
    </div>
  );
}

export function AugmentBrowser({ book }: { book: Book }) {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const { meta } = book;
  return (
    <details
      className="ai ai-browser"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) setVisited(true);
      }}
    >
      <summary className="ai-title">
        <span className="ai-heading">
          <Gem size={23} />
          <span>
            <b>Augment explorer</b>
            <small>
              Puppet King · {number(meta.heroes)} heroes · {number(meta.pairs)}{" "}
              opening combinations
            </small>
          </span>
        </span>
        <span className="ai-sample">
          <b>
            <Crown size={14} />
            {plural(meta.wins, "win")}
          </b>
          <span>{number(meta.losses)} losses</span>
        </span>
        <span className="ai-open">
          {open ? "Close" : "Browse augments"} <ChevronDown size={16} />
        </span>
      </summary>
      {visited && <BrowserBody book={book} />}
    </details>
  );
}
