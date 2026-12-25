import { useRef, useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  Flag,
  Gem,
  Plus,
  Shield,
  Sparkles,
  Target,
  Users,
  X,
} from "lucide-react";
import { Art, idOf, type Entry } from "./reference";
import { roleFor, teamNeed, type RunContext } from "./context";
import type { Draft } from "./run";

export const roles = {
  tank: "Tank",
  wave: "Wave clear",
  boss: "Boss damage",
  damage: "Damage",
};
export const stages = {
  unknown: "Set encounter",
  wave: "Regular wave",
  boss: "Boss",
  approach: "Final boss soon",
  final: "Final shop",
};
const needs = { ...roles, balanced: "Balanced" };
function options(labels: Record<string, string>) {
  return Object.entries(labels).map(([key, label]) => (
    <option value={key} key={key}>
      {label}
    </option>
  ));
}
export function contextLabel(c: RunContext, hero: string) {
  const next = c.stage && c.stage !== "unknown" && stages[c.stage];
  const role = c.role && c.role !== "auto" && roles[c.role];
  const need =
    c.need &&
    c.need !== "auto" &&
    c.need !== "balanced" &&
    "Need " + needs[c.need].toLowerCase();
  return [hero, next, role, need].filter(Boolean).join(" · ");
}

function Field({
  icon,
  label,
  hint,
  value,
  onSelect,
  children,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  value: string;
  onSelect: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label
      className="mc-field"
      title={hint}
      onClick={(e) => {
        const control = e.currentTarget.control as HTMLSelectElement | null;
        if (
          control &&
          e.target !== control &&
          control.showPicker &&
          e.isTrusted
        ) {
          e.preventDefault();
          control.focus();
          control.showPicker();
        }
      }}
    >
      {icon}
      <span>
        <small>{label}</small>
        <select
          aria-label={label}
          value={value}
          onChange={(e) => onSelect(e.currentTarget.value)}
        >
          {children}
        </select>
      </span>
      <ChevronDown size={14} />
    </label>
  );
}

export default function RunStrategy({
  context: c,
  stageHint,
  hero,
  library,
  souvenirs,
  onChange,
  addSouvenir,
}: {
  context: RunContext;
  stageHint?: Draft["stageHint"];
  hero: string;
  library: Map<string, Entry>;
  souvenirs: Entry[];
  onChange: (c: RunContext) => void;
  addSouvenir: () => void;
}) {
  const [expanded, expand] = useState(false);
  const team = c.team ?? [];
  const heroes = [...library.values()].filter(
    (e) => e.kind === "hero" && e.collection === "midway" && e.name !== hero,
  );
  const members = team.map((name) => heroes.find((e) => e.name === name));
  const projected = teamNeed({ ...c, need: "auto" });
  const opener =
    souvenirs.find((e) => idOf(e) === c.opener) ??
    (souvenirs.length === 1 ? souvenirs[0] : undefined);
  function setMember(index: number, value: string) {
    const next = [...team];
    next[index] = value;
    onChange({ ...c, team: next.filter(Boolean) });
  }
  return (
    <section className="mc-strategy" aria-label="Run strategy">
      <div className="mc-strategy-bar">
        <Field
          icon={<Flag size={18} />}
          label="Next fight"
          hint={stageHint?.label}
          value={c.stage ?? "unknown"}
          onSelect={(v) => onChange({ ...c, stage: v as RunContext["stage"] })}
        >
          {options(
            stageHint
              ? { ...stages, unknown: "Screen · " + stages[stageHint.stage] }
              : stages,
          )}
        </Field>
        <Field
          icon={<Shield size={18} />}
          label="My role"
          value={c.role ?? "auto"}
          onSelect={(v) => onChange({ ...c, role: v as RunContext["role"] })}
        >
          <option value="auto">Est. {roles[roleFor(hero)]}</option>
          {options(roles)}
        </Field>
        <Field
          icon={<Target size={18} />}
          label="Team needs"
          value={c.need ?? "auto"}
          onSelect={(v) => onChange({ ...c, need: v as RunContext["need"] })}
        >
          <option value="auto">
            {projected === "unknown"
              ? "Use lineup"
              : "Est. " + needs[projected]}
          </option>
          {options(needs)}
        </Field>
        {souvenirs.length ? (
          <Field
            icon={opener ? <Art entry={opener} /> : <Gem size={18} />}
            label="First souvenir"
            value={opener ? idOf(opener) : ""}
            onSelect={(v) => onChange({ ...c, opener: v || undefined })}
          >
            {souvenirs.length > 1 && <option value="">Choose first</option>}
            {souvenirs.map((e) => (
              <option value={idOf(e)} key={idOf(e)}>
                {e.name}
              </option>
            ))}
          </Field>
        ) : (
          <button className="mc-field" onClick={addSouvenir}>
            <Gem size={18} />
            <span>
              <small>First souvenir</small>Add souvenir
            </span>
            <Plus size={14} />
          </button>
        )}
        <button
          aria-label="Edit lineup"
          aria-controls="mc-lineup"
          aria-expanded={expanded}
          className="mc-field mc-team-toggle"
          onClick={() => expand(!expanded)}
        >
          {team.length ? (
            <span className="mc-portraits">
              {members.map((e) => e && <Art key={e.key} entry={e} />)}
            </span>
          ) : (
            <Users size={18} />
          )}
          <span>
            <small>Lineup</small>
            {team.length ? team.length + " / 3" : "Add teammates"}
          </span>
          <ChevronDown size={14} />
        </button>
      </div>
      {expanded && (
        <div id="mc-lineup" className="mc-lineup">
          <div className="mc-lineup-grid">
            {[0, 1, 2].map((i) => {
              const member = members[i];
              return (
                <div key={i}>
                  <Field
                    icon={member ? <Art entry={member} /> : <Users size={18} />}
                    label={"Teammate " + (i + 1)}
                    value={member?.name ?? ""}
                    onSelect={(v) => setMember(i, v)}
                  >
                    <option value="">
                      {member ? "Remove" : "Select hero"}
                    </option>
                    {heroes
                      .filter(
                        (e) =>
                          e.name === member?.name || !team.includes(e.name),
                      )
                      .map((e) => (
                        <option value={e.name} key={e.key}>
                          {e.name}
                        </option>
                      ))}
                  </Field>
                  {member && <span>{roles[roleFor(member.name)]}</span>}
                </div>
              );
            })}
          </div>
          <div className="mc-lineup-help">
            <p>
              Roles are estimates. Set <b>Team needs</b> above to reflect how
              your team is playing.
            </p>
            <button onClick={() => expand(false)}>Done</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function SlotEditor({
  active,
  backpack,
  move,
}: {
  active: Entry[];
  backpack: Entry[];
  move: (active: Entry[], backpack: Entry[]) => void;
}) {
  return (
    <details className="mc-swaps">
      <summary>
        <ArrowLeftRight size={15} />
        Swap equipment
        <ChevronDown size={14} />
      </summary>
      <p>
        The first six items selected are active. Choose an active item to
        replace.
      </p>
      {backpack.map((item, index) => (
        <label key={idOf(item)}>
          <span>{item.name}</span>
          <select
            aria-label={"Swap in " + item.name}
            value=""
            onChange={(e) => {
              if (!e.currentTarget.value) return;
              const slot = Number(e.currentTarget.value);
              move(
                active.map((x, i) => (i === slot ? item : x)),
                backpack.map((x, i) => (i === index ? active[slot] : x)),
              );
            }}
          >
            <option value="">In backpack</option>
            {active.map((entry, i) => (
              <option key={idOf(entry)} value={i}>
                Replace {entry.name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </details>
  );
}

export function ActiveAugments({
  draft,
  onChange,
}: {
  draft: Draft;
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const active = draft.augments ?? [];
  const [editing, setEditing] = useState<number>();
  const edit = editing !== undefined && editing < active.length;
  function done() {
    setEditing(undefined);
    setText("");
  }
  function save() {
    const value = text.trim();
    if (!value) return;
    if (edit) onChange(active.map((s, i) => (i === editing ? value : s)));
    else if (active.length < 24) onChange([...active, value]);
    done();
  }
  return (
    <details
      className="mc-active-bonuses"
      onToggle={(e) => {
        if (!e.currentTarget.open) done();
      }}
    >
      <summary>
        <Sparkles size={15} />
        Active bonuses {active.length > 0 && <b>{active.length}</b>}
        <ChevronDown size={14} />
      </summary>
      <p>
        Enter confirmed rolls and penalties. Remove a bonus when it stops
        applying.
      </p>
      {active.map((value, i) => (
        <div key={i}>
          <button
            onClick={() => {
              setEditing(i);
              setText(value);
              field.current?.focus();
            }}
            title="Edit bonus"
          >
            {value}
          </button>
          <button
            aria-label={"Remove bonus " + (i + 1)}
            onClick={() => {
              onChange(active.filter((_, j) => i !== j));
              done();
            }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {edit || active.length < 24 ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            ref={field}
            aria-label="Active bonus"
            placeholder="Bonus and value"
            value={text}
            maxLength={140}
            onChange={(e) => setText(e.currentTarget.value)}
          />
          <button type="submit" disabled={!text.trim()}>
            {edit ? "Save" : "Add bonus"}
          </button>
          {edit && (
            <button type="button" onClick={done}>
              Cancel
            </button>
          )}
        </form>
      ) : (
        <p>24 active bonuses tracked.</p>
      )}
    </details>
  );
}
