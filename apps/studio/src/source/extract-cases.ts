// Only for tests.

/** A screen to take an element with the ID `part` out of, up to the one with the ID `end`. */
export type Screen = {
  params?: string;
  body?: string;
  jsx: string;
  top?: string;
  /** Why it stays, or nothing if it becomes a component. */
  refused?: RegExp;
  /** The same for a file of its own, if that is another reason. */
  alone?: RegExp;
};
const people = `type User = { name: string; email?: string; age: number };
interface Props {
  people: User[];
  size?: number;
  tone?: "info" | "danger";
  maybe?: User | null;
  owner: User;
  title: string;
  ok: boolean;
  onDone?: () => void;
  onPick: (user: User, index: number) => void;
}
`;
const all =
  "{ people, size, tone, maybe, owner, title, ok, onDone, onPick }: Props";
const text = (inside: string) => `<Text id="part">${inside}</Text>`;
const screen = (jsx: string, more: Partial<Screen> = {}): Screen => ({
  ...{ params: all, top: people, jsx },
  ...more,
});
const local = (body: string, jsx = text("{it}"), more: Partial<Screen> = {}) =>
  screen(jsx, { body, ...more });

export const screens: Record<string, Screen> = {
  "an optional number": screen(text(`Size {size ?? "none"}`)),
  "an optional choice": screen(text("{tone}")),
  "an optional handler": screen(
    `<Button id="part" onClick={onDone}>Done</Button>`,
  ),
  "a handler with parameters": screen(
    `<Button id="part" onClick={() => onPick(owner, 1)}>{title}</Button>`,
  ),
  "a type of the file": screen(text("{owner.name}")),
  "a list of a type of the file": screen(
    `<ul id="part">{people.map((p, i) => <li key={p.name}>{i}{p.name}</li>)}</ul>`,
  ),
  "a person of a list": screen(
    `{people.map((p) => <Text key={p.name} id="part">{p.name}</Text>)}`,
  ),
  "types in their place": screen(
    `<Text id="part" onClick={() => go?.("a", 1)}>{user.name}{list[0].a}{mode}{size}</Text>`,
    {
      params:
        '{ user, list, mode, go, size }: { user: { name: string; more: { a: number } }; list: { a: number }[]; mode: "a" | "b" | undefined; go?: (a: string, b?: number) => void; size?: string | number }',
      top: "",
    },
  ),
  "a type with lines of its own": screen(text("{user.firstName}{more?.a}"), {
    params: "{ user, more }: Own",
    top: `type Own = {
  user: {
    // The one in front.
    firstName: string;
    lastName: string;
    description?: string;
    isAvailable: boolean;
  };
  more?: {
    a: number;
  };
};
`,
  }),
  "a long union": screen(text("{tone}"), {
    params: "{ tone }: Own",
    top: `type Own = {
  tone:
    | "informational"
    | "successful"
    | "warning-with-text"
    | "dangerous-with-text"
    | "neutral";
};
`,
  }),
  "an imported type": screen(text("{user.name}{size}"), {
    params: "{ user, size = 1 }: { user: Imported; size?: Sizes }",
    top: `import type { Imported, Sizes } from "./far-types";\n`,
  }),
  "imported props": screen(text("{user.name}{size}{title}"), {
    params: `{ user, size, title = "a" }: ImportedProps`,
    top: `import { type ImportedProps } from "./far-types";\n`,
  }),
  "props made of others": screen(text("{a}{user.name}"), {
    params: "{ a, user }: ImportedProps & Own",
    top: `import { type ImportedProps } from "./far-types";\ntype Own = { a: number };\n`,
  }),
  "props made of others with a name": screen(text("{a}{user.name}"), {
    params: "{ a, user }: Own",
    top: `import { type ImportedProps } from "./far-types";\ntype Own = ImportedProps & { a: number };\n`,
  }),
  "an interface that extends": screen(text("{a}{title}"), {
    params: "{ a, title }: Own",
    top: `import type { ImportedProps } from "./far-types";\ninterface Own extends ImportedProps { a?: number }\n`,
  }),
  "props of HTML": screen(
    `<Text id="part" className={className} {...rest}>x</Text>`,
    {
      params: `{ className, ...rest }: React.ComponentProps<"span">`,
      top: "",
      refused: /type of rest/,
    },
  ),
  "a class of HTML": screen(`<Text id="part" className={className}>x</Text>`, {
    params: `{ className }: React.ComponentProps<"span">`,
    top: "",
  }),
  "the rest": screen(text("{rest.title}{rest.size}"), {
    params: "{ people, ...rest }: Props",
  }),
  "all props": screen(text("{props.title}"), { params: "props: Props" }),
  "a function type with lines": screen(
    `<Button id="part" onClick={() => go("a", 1, true)}>x</Button>`,
    {
      params: "{ go }: Own",
      top: `type Own = {
  go: (
    firstArgument: string,
    secondArgument: number,
    thirdArgument: boolean,
  ) => void;
};
`,
    },
  ),
  "a type that is generic": screen(text("{a}{b.b}"), {
    params: "{ a, b }: Own<string>",
    top: "type Own<T> = { a: T; b: Record<string, T> };\n",
  }),
  "a type parameter": {
    params: "",
    body: '  const run = <T,>(it: T) => <b id="part">{String(it)}</b>;\n',
    jsx: "{run(1)}",
    refused: /^T is a type/,
  },
  "a type inside": local(
    "  type In = { a: 1 };\n  const it: In = { a: 1 };\n",
    text("{it.a}"),
    {
      refused: /^In is a type/,
    },
  ),

  "a length": local("  const it = people.length;\n"),
  "a text": local('  const it = "x";\n', text(`{it + "!"}`)),
  "a text for a choice": local(
    '  const it = "bold";\n',
    `<Text id="part" weight={it}>x</Text>`,
  ),
  "a template": local("  const it = `${title}: ${people.length}`;\n"),
  arithmetic: local("  const it = (people.length + 1) * 2 - owner.age;\n"),
  "a sum of texts": local('  const it = title + " " + size;\n'),
  "a comparison": local(
    "  const it = people.length > 3;\n",
    text("{it ? 1 : 2}"),
  ),
  "a negation": local("  const it = !title;\n", text("{it ? 1 : 2}")),
  "names of a list": local(
    "  const it = people.map((p) => p.name);\n",
    text(`{it.join(", ")}`),
  ),
  "objects of a list": local(
    "  const it = people.map((p) => ({ label: p.name, old: p.age > 60 }));\n",
    `<ul id="part">{it.map((i) => <li key={i.label}>{i.old ? i.label : ""}</li>)}</ul>`,
  ),
  "elements of a list": local(
    "  const it = people.map((p) => <li key={p.name}>{p.name}</li>);\n",
    `<ul id="part">{it}</ul>`,
  ),
  elements: local("  const it = ok ? <b>x</b> : null;\n"),
  "a filter": local(
    "  const it = people.filter((p) => p.name === title);\n",
    text("{it.length}{it[0].name}"),
  ),
  "one that is found": local(
    "  const it = people.find((p) => p.name === title);\n",
    text("{it?.name}"),
  ),
  "a filter of texts": local(
    '  const it = ["a", "b"].filter((p) => p === title);\n',
    text("{it.length}"),
    { refused: /type of it\. .* const it: number/ },
  ),
  "a sorted list": local(
    "  const it = [...people].sort();\n",
    text("{it.length}"),
    { refused: /type of it/ },
  ),
  methods: local(
    "  const it = title.trim().toUpperCase() + owner.age.toFixed(2);\n",
  ),
  "a member": local("  const it = owner.email;\n"),
  "a member with a default": local('  const it = owner.email ?? "none";\n'),
  "a member that may be": local("  const it = maybe?.name;\n"),
  "a member that may be with a default": local(
    '  const it = maybe?.name ?? "Nobody";\n',
  ),
  "one of two": local(
    '  const it = ok ? "bold" : "medium";\n',
    `<Text id="part" weight={it}>x</Text>`,
  ),
  "one of two kinds": local('  const it = ok ? owner.age : "none";\n'),
  "an or": local('  const it = title || "Untitled";\n'),
  "a date": local("  const it = new Date();\n", text("{it.getFullYear()}")),
  "a call of the language": local(
    "  const it = Number(title) + Math.round(owner.age);\n",
  ),
  "a call of the file": local("  const it = price(owner.age);\n", undefined, {
    top: people + "const price = (it: number) => `${it} EUR`;\n",
  }),
  "a call of a function with a type": local(
    "  const it = price(owner.age);\n",
    undefined,
    {
      top:
        people +
        "function price(it: number): string {\n  return it.toFixed();\n}\n",
    },
  ),
  "a call of something else": local(
    "  const it = price(owner.age);\n",
    undefined,
    {
      top: people + 'import { price } from "./far-types";\n',
      refused:
        /Studio cannot work out the type of it\. Give it one in the source, e\.g\. const it: number = …/,
    },
  ),
  "an object": local(
    "  const it = { a: 1, b: title, c: { d: ok } };\n",
    text("{it.a}{it.b}{it.c.d ? 1 : 2}"),
  ),
  "a list of objects": local(
    '  const it = [{ a: 1, b: title }, { a: 2, b: "x" }];\n',
    text("{it[0].a}"),
  ),
  "a list of numbers": local("  const it = [1, 2];\n", text("{it[0]}")),
  "an assertion": local(
    '  const it = "bold" as const;\n',
    `<Text id="part" weight={it}>x</Text>`,
  ),
  "a type that is given": local(
    '  const it = title as "bold";\n',
    `<Text id="part" weight={it}>x</Text>`,
  ),
  "a variable that stays": local("  let it = 1;\n"),
  "a variable that changes": local(
    "  let it = 1;\n  if (ok) it = 2;\n",
    undefined,
    { refused: /changes it/ },
  ),
  "a memo": local("  const it = useMemo(() => people.length, [people]);\n"),
  "an ID": local(
    "  const it = useId();\n",
    `<Text id="part" title={it}>x</Text>`,
  ),
  "a part of an object": local(
    "  const { name: it, age = 1 } = owner;\n",
    text("{it}{age}"),
  ),
  "the first of a list": local("  const [it] = people;\n", text("{it.name}"), {
    refused: /type of it\. Write/,
  }),

  "a state": local("  const [it] = useState(0);\n"),
  "a state with a type": local(
    "  const [it] = useState<User | null>(null);\n",
    text("{it?.name}"),
  ),
  "a state without a start": local("  const [it] = useState<string>();\n"),
  "a state of a prop": local("  const [it] = useState(title);\n"),
  "a state that a function starts": local(
    "  const [it] = useState(() => people.length);\n",
  ),
  "a state without a type": local(
    "  const [it] = useState([]);\n",
    text("{it.length}"),
    { refused: /Give its state one/ },
  ),

  "a setter in a handler": local(
    "  const [count, setCount] = useState<number>(0);\n",
    `<Button id="part" onClick={() => setCount((c) => c + 1)}>Add to {count}</Button>`,
  ),
  "a handler with lines": local(
    "  const [count, setCount] = useState<number>(0);\n",
    `<Box id="part"><Button onClick={() => {
        setCount(0);
        onDone?.();
      }}>Add to {count}</Button></Box>`,
  ),
  "two handlers": local(
    "  const [count, setCount] = useState<number>(0);\n",
    `<Box id="part"><Button onClick={() => setCount(count + 1)}>More</Button><Button onClick={() => setCount(count - 1)}>Less</Button></Box>`,
  ),
  "an event": local(
    '  const [it, setIt] = useState("");\n',
    `<input id="part" value={it} onChange={(e) => setIt(e.target.value)} />`,
  ),
  "an event of Nox": local(
    '  const [it, setIt] = useState("");\n',
    `<Button id="part" onClick={(e) => setIt(e.currentTarget.value)}>{it}</Button>`,
  ),
  "a handler in a check that goes along": local(
    "  const [it, setIt] = useState<string>();\n",
    `<Box id="part">{maybe && <Button onClick={() => setIt(maybe.email)}>{it}</Button>}</Box>`,
  ),
  "a handler in a check that cannot": local(
    "  const [it, setIt] = useState([]);\n",
    `<Box id="part">{maybe && <Button onClick={() => setIt([maybe.name] as never)}>{it.length}</Button>}</Box>`,
    { refused: /type of setIt/ },
  ),
  "a setter as a handler": local(
    "  const [it, setIt] = useState(false);\n",
    `<Switch id="part" label="x" checked={it} onChange={setIt} />`,
  ),
  "a setter in a list": local(
    "  const [it, setIt] = useState<string | null>(null);\n",
    `<ul id="part">{people.map((p) => <li key={p.name} onClick={() => setIt(p.name)}>{it}</li>)}</ul>`,
  ),
  "a setter with a function in a list": local(
    "  const [it, setIt] = useState(0);\n",
    `<ul id="part">{people.map((p) => <li key={p.name} onClick={() => setIt((n) => n + 1)}>{it}</li>)}</ul>`,
  ),
  "a setter of a state without a type in a list": local(
    "  const [it, setIt] = useState([]);\n",
    `<ul id="part">{people.map((p) => <li key={p.name} onClick={() => setIt([p] as never)}>{p.name}</li>)}</ul>`,
    { refused: /type of setIt\. Give its state/ },
  ),
  "a function that is a handler": local(
    "  const [, setIt] = useState(0);\n  const go = () => setIt(1);\n",
    `<Button id="part" onClick={go}>Go</Button>`,
  ),
  "a function that a handler calls": local(
    "  const go = (it: number) => {\n    console.log(it);\n  };\n",
    `<Button id="part" onClick={() => go(owner.age)}>Go</Button>`,
  ),
  "a function of an event": local(
    "  function go(e: React.MouseEvent) {\n    e.preventDefault();\n  }\n",
    `<Button id="part" onClick={go}>Go</Button>`,
  ),
  "a function that waits": local(
    "  const go = async () => {\n    await Promise.resolve();\n  };\n",
    `<Button id="part" onClick={go}>Go</Button>`,
  ),
  "a function that gives something back": local(
    "  const go = (it: number) => it.toFixed(2);\n",
    text("{go(owner.age)}"),
  ),
  "a function without types": local(
    "  const go = useCallback((e: any) => console.log(e), []);\n",
    `<Button id="part" onClick={go}>Go</Button>`,
  ),
  "a function without types in a text": local(
    "  const go = (...all: any) => all[0];\n",
    text("{go(1)}"),
    { refused: /type of go\./ },
  ),
  "this in a handler": local(
    "",
    `<Button id="part" onClick={() => console.log(new.target)}>x</Button>`,
  ),
  "a handler of a component of the app": local(
    '  const [it, setIt] = useState("");\n',
    `<Field id="part" value={it} onChange={(v) => setIt(v)} />`,
    {
      top:
        people +
        "function Field(p: { id: string; value: string; onChange: (value: string) => void }) {\n  return <i>{p.value}</i>;\n}\n",
      alone: /^Field is declared/,
    },
  ),
  "a function that calls itself": local(
    "  // @ts-expect-error It calls itself.\n  const go = (it: number) => (it < 2 ? it : go(it - 1) + go(it - 2));\n",
    text("{go(3)}"),
    { refused: /type of go/ },
  ),
  "a component inside": local(
    "  const It = () => <b />;\n",
    `<Box id="part"><It /></Box>`,
    { refused: /^It is a component/ },
  ),

  "a comment between": screen(`<Text id="part">{title}</Text>
      {/* The size */}
      <Text id="end">{size}</Text>`),
  "a condition between": screen(`<Text id="part">{title}</Text>
      {ok && <Text>OK</Text>}
      <Text id="end">{size}</Text>`),
  "a condition at the end": screen(`<Text id="part">{title}</Text>
      {ok && <Text id="end">{size}</Text>}`),
  "conditions at both ends":
    screen(`{maybe && <Text id="part">{maybe.name}</Text>}
      {/* Next */}
      {size !== undefined ? <Text id="end">{size.toFixed()}</Text> : null}`),
  "a list between": screen(`<Text id="part">{title}</Text>
      {people.map((p) => <Text key={p.name}>{p.name}</Text>)}
      <Text id="end">{size}</Text>`),
  "a list at the end": screen(
    `<Text id="part">{title}</Text>
      {people.map((p) => <Text id="end" key={p.name}>{p.name}</Text>)}`,
    { refused: /for every item of a list/ },
  ),
  "text between": screen(`<Text id="part">{title}</Text> and <b>more</b> of
      <Text id="end">{size}</Text>`),
  "a condition that needs what cannot leave": screen(
    `<Text id="part">{title}</Text>
      {it && <Text>OK</Text>}
      <Text id="end">{size}</Text>`,
    {
      body: "  const it = price(1);\n",
      top: people + 'import { price } from "./far-types";\n',
      refused: /type of it/,
    },
  ),

  "what a condition found": screen(
    `{maybe && <Text id="part">{maybe.name}</Text>}`,
  ),
  "what a condition found about more": screen(
    `{ok && maybe && size ? <Text id="part">{maybe.name}{size.toFixed()}</Text> : null}`,
  ),
  "what a condition found not": screen(
    `{!maybe ? null : <Text id="part">{maybe.name}</Text>}`,
  ),
  "what is left after leaving": screen(text("{maybe.name}"), {
    body: "  if (!maybe) return null;\n",
  }),
  "a handler that is there": screen(
    `{onDone && <Button id="part" onClick={onDone}>x</Button>}`,
  ),
  "what a comparison found": screen(
    `{tone === "info" ? <Text id="part" title={tone}>x</Text> : null}`,
    { refused: /checks what tone is/ },
  ),
  "what another element looks at": screen(
    `{tone === "info" && <b />}{maybe && <b />}<Text id="part">{tone}{maybe?.name}</Text>`,
  ),
  "a check at the top": screen(text("{owner.name}"), {
    body: "  check(owner);\n",
    top:
      people +
      "declare function check(it: User): asserts it is User & { a: 1 };\n",
    refused: /checks what owner is/,
  }),
  "what a comparison found of what is only shown": screen(
    `{tone === "info" && <Text id="part">{tone}</Text>}`,
  ),
  "a comparison for something else": screen(
    `<Text id="part" color={isInfo ? "red" : undefined} title={tone}>x</Text>`,
    {
      body: '  const isInfo = tone === "info";\n  if (title === "a") console.log(1);\n',
    },
  ),
  "a condition with a name": screen(
    `{isThere && <Text id="part">{maybe.name}</Text>}`,
    {
      body: "  const isThere = maybe !== null && maybe !== undefined;\n",
    },
  ),
  "a condition with a name that goes along": local(
    "  const has = !!maybe;\n",
    `<Box id="part">{has && <Text>{maybe.name}</Text>}</Box>`,
    { refused: /checks what maybe is/ },
  ),
  "a condition with a name about what is there": screen(
    `{isThere ? <Text id="part">{size.toFixed()}</Text> : null}`,
    { body: "  const isThere = size !== undefined;\n" },
  ),
  "what is not undefined": screen(
    `{size !== undefined && <Text id="part">{size.toFixed()}</Text>}`,
  ),
  "what is nothing": screen(
    `{maybe == null ? null : <Text id="part">{maybe.name}</Text>}`,
  ),
  "what is not null": screen(
    `{maybe !== null && <Text id="part">{maybe?.name}</Text>}`,
  ),
  "a member that is shown": screen(
    `{owner.email && <Text id="part">{owner.email}</Text>}`,
  ),
  "a member that is used": screen(
    `{owner.email && <Text id="part">{owner.email.length}</Text>}`,
    { refused: /checks what owner\.email is/ },
  ),
  "a member that is something else": screen(
    `{owner.email && <Text id="part">{owner.name.length}</Text>}`,
  ),
  "a member that says that there is one": screen(
    `{maybe?.email && <Text id="part">{maybe.name}</Text>}`,
  ),
  "a check that goes along": screen(
    `<Box id="part">{owner.email && <b>{owner.email.length}</b>}{tone === "info" && size && <b>{size.toFixed()}</b>}</Box>`,
  ),
  "a kind of an object": screen(
    `{it.kind === "a" ? <Text id="part">{it.a}</Text> : null}`,
    {
      params: '{ it }: { it: { kind: "a"; a: 1 } | { kind: "b" } }',
      top: "",
      refused: /checks what it is/,
    },
  ),
  "a value from a check": local(
    '  const it = owner.email ? owner.email : "none";\n',
    text("{it.length}"),
  ),
  "a value from a check of a name": local(
    "  const it = maybe ? maybe.name : title;\n",
    text("{it.length}"),
  ),
  "a choice that is compared": local(
    '  const it = ok ? "a" : "b";\n',
    `{it === "a" ? <Text id="part">{it.length}</Text> : null}`,
    { refused: /checks what it is/ },
  ),
  "a name that React has": screen(text("{key}"), {
    params: "{ key }: { key: string }",
    top: "",
    refused: /React keeps the name key/,
  }),
  "a constant of the file": screen(text("{limit}"), {
    top: people + "const limit = 3;\n",
    alone: /^limit is declared/,
  }),
  "a function of the file in a handler": screen(
    `<Button id="part" onClick={() => save(owner)}>x</Button>`,
    { top: people + "const save = (it: User) => console.log(it);\n" },
  ),
  "a type that is exported below": screen(text("{owner.name}"), {
    params: "{ owner }: { owner: Own }",
    top: "type Own = { name: string };\nexport type { Own };\n",
  }),
  "a type without room for more": screen(text("{owner.name}"), {
    params: "{ owner }: { owner: Own }",
    top: "type Own = { name: string; description: string; isAvailable: boolean; a: 1 };\n",
  }),
  "names with quotes": screen(text(`{own["a-b"]}`), {
    params: "{ own }: Own",
    top: `type Own = { own: { "a-b": string; readonly c?: number } };\n`,
  }),
};
export const types = `export type Imported = { name: string };
export type Sizes = 1 | 2;
export interface ImportedProps {
  user: Imported;
  size?: Sizes;
  title?: string;
}
export const price = (it: number) => it as unknown as string | number;
`;
/** A whole file. */
export const sourceOf = ({ params = "", body = "", jsx, top = "" }: Screen) =>
  `import { useCallback, useId, useMemo, useState } from "react";
import { Box, Button, Stack, Switch, Text, Checkbox } from "@lesomnus/nox";
${top}
export default function Screen(${params}) {
${body}  return (
    <Stack gap={8}>
      ${jsx}
      <hr />
    </Stack>
  );
}
`;
