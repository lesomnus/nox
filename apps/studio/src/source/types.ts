import ts from "typescript";
import type { Range } from "./layout";
import type { Style } from "./style";

// The types that a new component gets for its props, and how Prettier writes them.

/** How much a type holds together: one that is not `tight` needs parentheses in some places. */
type Hold = "tight" | "loose" | "wide";
export type Type =
  /** As the source has it, or a keyword. `parts` are those of an intersection. */
  | { is: "text"; text: string; hold: Hold; from?: Range; parts?: Type[] }
  /** The name of a type and where it is. */
  | { is: "named"; name: string; at: number }
  /** `like` is what is written in place of `[]`, such as `readonly` or `ReadonlyArray`. */
  | { is: "array"; of: Type; like?: string }
  | { is: "object"; members: Member[] }
  | { is: "union"; of: Type[] }
  /** `A & B` */
  | { is: "both"; of: Type[] }
  | { is: "function"; params: Param[]; result: Type }
  /** `Of["key"]` */
  | { is: "index"; of: Type; key: string }
  /** `at` is where the name is, if the source has it. */
  | { is: "generic"; name: string; at?: number; of: Type[] };
export type Member = {
  name?: string;
  /** The name as it is written, with what is in front of it. */
  key: string;
  optional: boolean;
  /** Nothing for a method or a signature, which are in the key as a whole. */
  type?: Type;
  from: Range;
};
/** The name has the question mark of an optional one. */
export type Param = { name: string; type: Type };

export const word = (text: string): Type => ({
  is: "text",
  text,
  hold: "tight",
});
const isNothing = (type: Type) =>
  type.is === "text" && /^(undefined|null)$/.test(type.text);
const isWord = (type: Type, text: string) =>
  type.is === "text" && type.text === text;

/** What a type is in the source. */
export function readType(node: ts.TypeNode, ast: ts.SourceFile): Type {
  const read = (node: ts.TypeNode) => readType(node, ast);
  const from = { start: node.getStart(ast), end: node.end };
  const as = (hold: Hold): Type => ({
    ...{ is: "text", text: node.getText(ast), hold, from },
  });
  if (ts.isParenthesizedTypeNode(node)) return read(node.type);
  if (ts.isArrayTypeNode(node))
    return { is: "array", of: read(node.elementType) };
  if (ts.isTypeOperatorNode(node)) {
    const of = read(node.type);
    return node.operator === ts.SyntaxKind.ReadonlyKeyword && of.is === "array"
      ? { ...of, like: "readonly" }
      : as("loose");
  }
  if (ts.isUnionTypeNode(node)) return union(node.types.map(read));
  if (ts.isTypeLiteralNode(node))
    return { is: "object", members: readMembers(node.members, ast) };
  if (ts.isFunctionTypeNode(node)) {
    const params = node.parameters.map((p): Param | undefined =>
      ts.isIdentifier(p.name) && p.type
        ? {
            name:
              (p.dotDotDotToken ? "..." : "") +
              p.name.text +
              (p.questionToken ? "?" : ""),
            type: read(p.type),
          }
        : undefined,
    );
    const isPlain =
      !node.typeParameters &&
      !ts.isTypePredicateNode(node.type) &&
      params.every((p) => !!p);
    return isPlain
      ? {
          ...{ is: "function", params: params as Param[] },
          result: read(node.type),
        }
      : as("wide");
  }
  if (ts.isTypeReferenceNode(node)) {
    const { typeArguments: args } = node;
    const name = node.typeName.getText(ast);
    if (!args)
      return ts.isIdentifier(node.typeName)
        ? { is: "named", name, at: from.start }
        : as("tight");
    return args.length === 1 && /^(Readonly)?Array$/.test(name)
      ? { is: "array", of: read(args[0]), like: name }
      : { is: "generic", name, at: from.start, of: args.map(read) };
  }
  if (ts.isIntersectionTypeNode(node))
    return { ...as("loose"), parts: node.types.map(read) } as Type;
  if (ts.isConditionalTypeNode(node) || ts.isConstructorTypeNode(node))
    return as("wide");
  if (ts.isInferTypeNode(node) || ts.isTypeQueryNode(node)) return as("loose");
  return as("tight");
}

export const readMembers = (
  members: readonly ts.TypeElement[],
  ast: ts.SourceFile,
): Member[] =>
  members.map((m) => {
    const from = { start: m.getStart(ast), end: m.end };
    const { name } = m;
    const key =
      name && (ts.isIdentifier(name) || ts.isStringLiteral(name))
        ? name.text
        : undefined;
    const optional = !!m.questionToken;
    if (!ts.isPropertySignature(m) || !m.type || !name)
      return {
        ...{ name: key, key: m.getText(ast).replace(/[,;]$/, "") },
        ...{ optional, from },
      };
    return {
      name: key,
      key: ast.text.slice(from.start, name.end),
      ...{ optional, type: readType(m.type, ast), from },
    };
  });

/** A type that has room for all of these, without saying anything twice. */
export function union(all: readonly Type[]): Type {
  const flat = all.flatMap((t) => (t.is === "union" ? t.of : [t]));
  const seen = new Set<string>();
  const of = flat.filter((type) => {
    const text = flatType(type);
    return !seen.has(text) && !!seen.add(text);
  });
  const wide = ["string", "number", "boolean"].filter((w) => seen.has(w));
  const rest = of.filter((t) => {
    const own = t.is === "text" && !t.from ? wideOf(t.text) : undefined;
    return own === undefined || isWord(t, own) || !wide.includes(own);
  });
  return rest.length === 1 ? rest[0] : { is: "union", of: rest };
}
/** What a literal is one of. */
export const wideOf = (text: string) =>
  /^["'`]/.test(text)
    ? "string"
    : /^-?[\d.]/.test(text)
      ? "number"
      : /^(true|false)$/.test(text)
        ? "boolean"
        : undefined;

export const isNullable = (type: Type) =>
  type.is === "union" ? type.of.some(isNothing) : isNothing(type);
/** The type without `null` and `undefined`, or only without the latter. */
export function sure(type: Type, keepsNull = false): Type | undefined {
  const goes = (t: Type) => (keepsNull ? isWord(t, "undefined") : isNothing(t));
  if (type.is !== "union") return goes(type) ? undefined : type;
  const rest = type.of.filter((t) => !goes(t));
  return !rest.length
    ? undefined
    : rest.length === 1
      ? rest[0]
      : { is: "union", of: rest };
}

/** Where a type has code of the source, which can have names in it. */
export function sourcesOf(type: Type): Range[] {
  switch (type.is) {
    case "text":
      return type.from ? [type.from] : [];
    case "named":
      return [{ start: type.at, end: type.at + type.name.length }];
    case "array":
      return sourcesOf(type.of);
    case "index":
      return sourcesOf(type.of);
    case "union":
    case "both":
      return type.of.flatMap(sourcesOf);
    case "generic": {
      const { at, name, of } = type;
      const own =
        at === undefined ? [] : [{ start: at, end: at + name.length }];
      return [...own, ...of.flatMap(sourcesOf)];
    }
    case "object":
      return type.members.flatMap((m) =>
        m.type ? sourcesOf(m.type) : m.from.end ? [m.from] : [],
      );
    case "function":
      return [...type.params.map((p) => p.type), type.result].flatMap(
        sourcesOf,
      );
  }
}
/** Whether the type is code that only its own lines could show. */
export function isTall(type: Type): boolean {
  switch (type.is) {
    case "text":
      return /[\r\n]/.test(type.text);
    case "named":
      return false;
    case "array":
    case "index":
      return isTall(type.of);
    case "union":
    case "both":
      return type.of.some(isTall);
    case "generic":
      return /[\r\n]/.test(type.name) || type.of.some(isTall);
    case "object":
      return type.members.some(
        (m) => /[\r\n]/.test(m.key) || (!!m.type && isTall(m.type)),
      );
    case "function":
      return type.params.some((p) => isTall(p.type)) || isTall(type.result);
  }
}

/** The part of the printer of Prettier that types need. */
type Doc =
  | string
  | Doc[]
  | { is: "line"; flat: string }
  | { is: "indent"; of: Doc }
  /** Two columns more, whatever a level is. */
  | { is: "align"; of: Doc }
  | { is: "group"; of: Doc; broken?: boolean }
  | { is: "either"; broken: Doc; flat: Doc };
const line: Doc = { is: "line", flat: " " };
const soft: Doc = { is: "line", flat: "" };
const indent = (...of: Doc[]): Doc => ({ is: "indent", of });
const group = (...of: Doc[]): Doc => ({ is: "group", of });
const either = (broken: Doc, flat: Doc): Doc => ({
  ...{ is: "either", broken, flat },
});
const join = (sign: Doc, all: readonly Doc[]) =>
  all.flatMap((doc, i) => (i ? [sign, doc] : [doc]));

/** One line of the file, and the ones after it. */
type Step = { levels: string; flat: boolean; doc: Doc };
function render(
  doc: Doc,
  style: Style,
  unit: string,
  newline: string,
  depth = 0,
) {
  const isTab = unit === "\t";
  const spaces = (levels: string) =>
    levels
      .replace(/a+$/, (last) => (isTab ? "  ".repeat(last.length) : last))
      .replace(/i/g, unit)
      .replace(/a/g, isTab ? "\t" : "  ");
  const steps: Step[] = [{ levels: "i".repeat(depth), flat: false, doc }];
  const fits = (first: Step, room: number) => {
    const todo = [first];
    let rest = steps.length;
    while (room >= 0) {
      const step = todo.pop() ?? steps[--rest];
      if (!step) return true;
      const { doc, flat, levels } = step;
      if (typeof doc === "string") room -= style.columns(doc);
      else if (Array.isArray(doc))
        for (let i = doc.length - 1; i >= 0; i--)
          todo.push({ levels, flat, doc: doc[i] });
      else if (doc.is === "line") {
        if (!flat) return true;
        room -= doc.flat.length;
      } else if (doc.is === "either")
        todo.push({ levels, flat, doc: flat ? doc.flat : doc.broken });
      else todo.push({ levels, flat, doc: doc.of });
    }
    return false;
  };
  let text = "";
  let used = 0;
  for (let step = steps.pop(); step; step = steps.pop()) {
    const { doc, flat, levels } = step;
    if (typeof doc === "string") {
      text += doc;
      used += style.columns(doc);
    } else if (Array.isArray(doc))
      for (let i = doc.length - 1; i >= 0; i--)
        steps.push({ levels, flat, doc: doc[i] });
    else if (doc.is === "indent" || doc.is === "align")
      steps.push({
        levels: levels + (doc.is === "indent" ? "i" : "a"),
        ...{ flat, doc: doc.of },
      });
    else if (doc.is === "either")
      steps.push({ levels, flat, doc: flat ? doc.flat : doc.broken });
    else if (doc.is === "group") {
      const next = { levels, flat: true, doc: doc.of };
      steps.push(
        flat || (!doc.broken && fits(next, style.width - used))
          ? next
          : { ...next, flat },
      );
    } else if (flat) {
      text += doc.flat;
      used += doc.flat.length;
    } else {
      const start = spaces(levels);
      text = text.replace(/[ \t]+$/, "") + newline + start;
      used = style.columns(start);
    }
  }
  return text;
}

const isObject = (type: Type) => type.is === "object";
/** The braces and what is in them, without a group of their own. */
function objectDoc(
  members: readonly Member[],
  end: string,
  pad: Doc,
  style: Style,
): Doc {
  if (!members.length) return "{}";
  const all = members.map(
    (m): Doc =>
      m.type
        ? [`${m.key}${m.optional ? "?" : ""}: `, typeDoc(m.type, end, style)]
        : m.key,
  );
  return [
    ...["{", indent(pad, ...join([either(end, ";"), line], all))],
    ...[either(end, ""), pad, "}"],
  ];
}
function typeDoc(
  type: Type,
  end: string,
  style: Style,
  isArgument = false,
): Doc {
  const print = (type: Type) => typeDoc(type, end, style);
  const pad = style.pad ? line : soft;
  switch (type.is) {
    case "text":
      return type.text;
    case "named":
      return type.name;
    case "generic":
      return [type.name, argumentsDoc(type.of, end, style)];
    case "index":
      return [held(type.of, print), "[", type.key, "]"];
    case "array":
      return type.like && type.like !== "readonly"
        ? [type.like, argumentsDoc([type.of], end, style)]
        : [type.like ? "readonly " : "", held(type.of, print), "[]"];
    case "object":
      return group(objectDoc(type.members, end, pad, style));
    case "function": {
      const { params, result } = type;
      const all = params.map((p): Doc => [`${p.name}: `, print(p.type)]);
      const [only] = params;
      const list =
        params.length === 1 && only.type.is === "object"
          ? [
              `(${only.name}: `,
              objectDoc(only.type.members, end, pad, style),
              ")",
            ]
          : params.length
            ? [
                ...["(", indent(soft, ...join([",", line], all))],
                either(
                  params.at(-1)!.name.startsWith("...") ? "" : style.last,
                  "",
                ),
                ...[soft, ")"],
              ]
            : ["()"];
      return group(...list, " => ", print(result));
    }
    case "both": {
      const all = type.of.map((t) => held(t, print));
      let isDeep = false;
      return group(
        ...all.map((doc, i): Doc => {
          if (!i) return doc;
          const [one, two] = [type.of[i - 1], type.of[i]].map(isObject);
          if (!one && !two) return indent(" &", line, doc);
          if (one !== two && i > 1) isDeep = true;
          return [" & ", isDeep ? indent(doc) : doc];
        }),
      );
    }
    case "union": {
      const code = unionDoc(type.of, print);
      if (hugs(type)) return code;
      return isArgument ? group(code) : group(indent(either(line, ""), code));
    }
  }
}
/** What is between `<` and `>`. */
function argumentsDoc(all: readonly Type[], end: string, style: Style): Doc {
  const docs = all.map((type) => typeDoc(type, end, style, true));
  const [only] = all;
  const isSimple =
    all.length === 1 &&
    (only.is === "named" ||
      only.is === "object" ||
      hugs(only) ||
      (only.is === "text" &&
        (/^[\w$.]+$/.test(only.text) || !!wideOf(only.text))));
  return isSimple
    ? ["<", ...docs, ">"]
    : group("<", indent(soft, ...join([",", line], docs)), soft, ">");
}
/** An object next to `null` stays where it is. */
const hugs = (type: Type) =>
  type.is === "union" &&
  type.of.some(isObject) &&
  type.of.filter((t) => isWord(t, "null") || isWord(t, "void")).length ===
    type.of.length - 1;
function unionDoc(all: readonly Type[], print: (type: Type) => Doc): Doc {
  const isWide = (t: Type) =>
    t.is === "function" || (t.is === "text" && t.hold === "wide");
  const docs = all.map(
    (t): Doc => (isWide(t) ? ["(", print(t), ")"] : print(t)),
  );
  if (hugs({ is: "union", of: [...all] })) return join(" | ", docs);
  return [
    either("| ", ""),
    ...join(
      [line, "| "],
      docs.map((of): Doc => ({ is: "align", of })),
    ),
  ];
}
/** A type with something behind it that could belong to a part of it only. */
function held(type: Type, print: (type: Type) => Doc): Doc {
  if (type.is === "union")
    return hugs(type)
      ? ["(", unionDoc(type.of, print), ")"]
      : ["(", group(indent(soft, unionDoc(type.of, print)), soft), ")"];
  const isLoose =
    type.is === "function" ||
    type.is === "both" ||
    (type.is === "array" && type.like === "readonly") ||
    (type.is === "text" && type.hold !== "tight");
  return isLoose ? ["(", print(type), ")"] : print(type);
}
/** The type on one line. */
export function flatType(type: Type): string {
  const flat = (doc: Doc): string =>
    typeof doc === "string"
      ? doc
      : Array.isArray(doc)
        ? doc.map(flat).join("")
        : doc.is === "line" || doc.is === "either"
          ? typeof doc.flat === "string"
            ? doc.flat
            : flat(doc.flat)
          : flat(doc.of);
  return flat(typeDoc(type, ";", { pad: " ", last: "" } as Style));
}

/** The indentation of a line, one more level, and what ends a line or a member. */
type Layout = { base: string; unit: string; newline: string; end: string };

export type Prop = {
  name: string;
  type: Type;
  optional: boolean;
};
/** The code of a function up to its body, the way Prettier writes it. */
export function signature(
  head: string,
  props: readonly Prop[],
  { end, unit, newline }: { end: string; unit: string; newline: string },
  style: Style,
) {
  if (!props.length) return `${head}()`;
  const pad = style.pad ? line : soft;
  const names = props.map((p) => p.name);
  const members = props.map(
    ({ name, type, optional }): Member => ({
      ...{ key: name, optional, type, from: { start: 0, end: 0 } },
    }),
  );
  const doc = [
    `${head}(`,
    group(
      ...["{", indent(pad, ...join([",", line], names))],
      ...[either(style.comma, ""), pad, "}: "],
      objectDoc(members, end, pad, style),
    ),
    ") {",
  ];
  return render(doc, style, unit, newline).slice(0, -2);
}

/** A type behind `head`, which starts at the indentation `base`. */
export function typeBehind(
  head: string,
  type: Type,
  { base, end, unit, newline }: Layout,
  style: Style,
) {
  const doc = [base + head, typeDoc(type, end, style), end];
  const text = render(doc, style, unit, newline, base.length / unit.length);
  return text.slice(base.length, text.length - end.length);
}
/** A parameter: a pattern with the code of what is in it, or a name. */
export type Taken = { pattern: string[] | string; type?: Type };
/**
 * The parameters of a function between `head`, which starts at the indentation `base`, and `tail`,
 * which goes up to the first place that can break.
 */
export function parametersOf(
  head: string,
  params: readonly Taken[],
  tail: string,
  {
    base,
    end,
    unit,
    newline,
    broken,
    /** Whether something in them has several lines. */
  }: Layout & { broken: boolean },
  style: Style,
) {
  const pad = style.pad ? line : soft;
  const docs = params.map(({ pattern, type }): Doc => {
    const taken: Doc =
      typeof pattern === "string"
        ? pattern
        : [
            ...["{", indent(pad, ...join([",", line], pattern))],
            // Nothing can follow the rest.
            pattern.at(-1)?.startsWith("...") ? "" : either(style.comma, ""),
            ...[pad, "}"],
          ];
    const isAlone = params.length === 1;
    // A pattern that is alone breaks together with the parentheses.
    const own = typeof pattern === "string" || isAlone ? taken : group(taken);
    if (!type) return own;
    return isAlone && type.is === "object"
      ? [own, ": ", objectDoc(type.members, end, pad, style)]
      : [own, ": ", typeDoc(type, end, style)];
  });
  const [only] = params;
  const isHugged =
    params.length === 1 &&
    (typeof only.pattern !== "string" || only.type?.is === "object");
  const list = isHugged
    ? ["(", ...docs, ")"]
    : [
        ...["(", indent(soft, ...join([",", line], docs))],
        ...[either(style.last, ""), soft, ")"],
      ];
  const doc: Doc = [head, { is: "group", of: list, broken }, tail];
  const text = render(doc, style, unit, newline, base.length / unit.length);
  return text.slice(head.length, text.length - tail.length);
}
