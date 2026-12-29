import { damageCheck } from "./damage-check";
import type { JournalRun } from "./run-journal";
import { countNames } from "./scoreboard";

const round = (n: number) =>
  (Math.round(n / 1000) * 1000).toLocaleString("en-US");

/** Your final damage next to winning players of the same hero. */
export default function RunDamage({ run }: { run: JournalRun }) {
  const rows = damageCheck(run);
  if (!rows.length) return null;
  return (
    <section className="run-damage">
      <h3>Damage next to winning {run.hero} players</h3>
      <dl>
        {rows.map((r) => (
          <div key={r.key}>
            <dt>{countNames[r.key]}</dt>
            <dd>
              <b>{r.verdict}</b>
              <small>
                You dealt {r.yours.toLocaleString("en-US")}. The middle winner
                dealt about {round(r.middle)}
                {r.lost
                  ? `, and the middle player who lost at the last boss about ${round(r.lost)}`
                  : ""}
                .
                {r.key === "boss" && run.outcome === "Loss"
                  ? " Your team didn’t finish the last boss, which lowers this number."
                  : ""}
              </small>
            </dd>
          </div>
        ))}
      </dl>
      <small>
        From public Puppet King runs. Lower damage can be fine if you tanked or
        supported.
      </small>
    </section>
  );
}
