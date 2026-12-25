import type { ReactNode } from "react";
import { Courier } from "./reference";
import "./courier.css";

/** A win with every hero earns the Baby Roshan courier. */
export default function CourierGoal({
  done,
  total,
  children,
}: {
  done: number;
  total: number;
  children?: ReactNode;
}) {
  const left = total - done;
  return (
    <section
      className="courier"
      data-done={left <= 0}
      aria-label="Baby Roshan courier"
    >
      <div className="courier-text">
        <p className="courier-count">
          <strong>
            {done}/{total}
          </strong>{" "}
          completed
        </p>
        <p>
          {left <= 0
            ? "You’ve won with every hero. Baby Roshan is yours!"
            : left === 1
              ? "One more hero to earn Baby Roshan"
              : left + " heroes to go to earn Baby Roshan"}
        </p>
      </div>
      <progress max={total} value={done} aria-label="Heroes completed" />
      <Courier alt="Baby Roshan courier" />
      {children && <div className="courier-act">{children}</div>}
    </section>
  );
}
