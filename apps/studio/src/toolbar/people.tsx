import { Popover } from "@lesomnus/nox";
import { colorOf, useMyself, useOthers, type Other } from "../state/others";

/** More names than this say little, and take the room of the save state. */
const SHOWN = 2;

const doing = (other: Other) =>
  other.holds
    ? "is changing this file"
    : other.place
      ? `is at ${other.place}`
      : "is here";

function Person({ other, full }: { other: Other; full?: boolean }) {
  return (
    <li
      data-holds={other.holds || undefined}
      title={`${other.label} ${doing(other)}`}
      style={{ "--person": colorOf(other) } as React.CSSProperties}
    >
      {other.label}
      {full && ` ${doing(other)}`}
    </li>
  );
}

/** Who works here: this window first, then the others with what they are doing. */
export function People() {
  const me = useMyself();
  const others = useOthers();
  // Alone, a name would only raise questions.
  if (!me || !others.length) return null;
  // The one that changes the file is always in sight.
  const holder = others.find((o, i) => o.holds && i >= SHOWN);
  const shown = holder
    ? [...others.slice(0, SHOWN - 1), holder]
    : others.slice(0, SHOWN);
  const rest = others.filter((o) => !shown.includes(o));
  return (
    <div className="people-here">
      <ul className="people" aria-label="Who is here">
        <li style={{ "--person": colorOf(me) } as React.CSSProperties}>
          {me.label} <span>(you)</span>
        </li>
        {shown.map((other) => (
          <Person key={other.id} other={other} />
        ))}
      </ul>
      {rest.length > 0 && (
        <Popover
          interactive
          placement="top-end"
          label="Others who are here"
          content={
            <ul className="people" data-all="" aria-label="Others who are here">
              {rest.map((other) => (
                <Person key={other.id} other={other} full />
              ))}
            </ul>
          }
        >
          <span
            role="img"
            className="people-more"
            aria-label={`${rest.length} more ${rest.length === 1 ? "person or agent" : "people or agents"}`}
          >
            +{rest.length}
          </span>
        </Popover>
      )}
    </div>
  );
}
