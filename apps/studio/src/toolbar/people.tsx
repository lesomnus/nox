import { colorOf, useMyself, useOthers } from "../state/others";

/** Who works here: this window first, then the others with what they are doing. */
export function People() {
  const me = useMyself();
  const others = useOthers();
  // Alone, a name would only raise questions.
  if (!me || !others.length) return null;
  return (
    <ul className="people" aria-label="Who is here">
      <li style={{ "--person": colorOf(me) } as React.CSSProperties}>
        {me.label} <span>(you)</span>
      </li>
      {others.map((other) => {
        const doing = other.holds
          ? "is changing this file"
          : other.place
            ? `is at ${other.place}`
            : "is here";
        return (
          <li
            key={other.id}
            data-holds={other.holds || undefined}
            title={`${other.label} ${doing}`}
            style={{ "--person": colorOf(other) } as React.CSSProperties}
          >
            {other.label}
          </li>
        );
      })}
    </ul>
  );
}
