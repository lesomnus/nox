import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

/** What an app can import from one checkout, as text that is easy to compare. */
export type Surface = {
  text: string;
  /** The names per entry, with the source file that declares each. */
  entries: Map<string, Map<string, string>>;
};

const printer = ts.createPrinter({ removeComments: true });
const { SymbolFlags } = ts;

/**
 * Lists every export of the package with its props and their types, as the source writes them.
 * Attributes from React are summed up by interface, so an update of @types/react changes nothing.
 */
export function describeSurface(root: string): Surface {
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const sources = new Map<string, string>();
  const files: string[] = [];
  for (const [name, target] of Object.entries<
    string | { "nox-source"?: string | { types: string } }
  >(pkg.exports)) {
    const source = typeof target === "string" ? target : target["nox-source"];
    if (typeof source === "object")
      sources.set(name, resolve(root, source.types));
    else files.push(name);
  }

  const { config } = ts.readConfigFile(
    resolve(root, "tsconfig.json"),
    ts.sys.readFile,
  );
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const program = ts.createProgram(
    [...sources.values(), resolve(root, "src/env.d.ts")],
    options,
  );
  const checker = program.getTypeChecker();

  const ours = (node: ts.Node) =>
    !program.isSourceFileFromExternalLibrary(node.getSourceFile()) &&
    !node.getSourceFile().isDeclarationFile;
  const target = (symbol: ts.Symbol) =>
    symbol.flags & SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;

  const entries = new Map<string, Map<string, string>>();
  const exported = new Map<string, ts.Symbol[]>();
  const known = new Set<ts.Symbol>();
  for (const [entry, file] of sources) {
    const module = checker.getSymbolAtLocation(program.getSourceFile(file)!)!;
    const symbols = checker
      .getExportsOfModule(module)
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    exported.set(entry, symbols);
    for (const symbol of symbols) known.add(target(symbol));
    entries.set(
      entry,
      new Map(
        symbols.map((symbol) => [
          symbol.name,
          relative(
            root,
            target(symbol).declarations![0].getSourceFile().fileName,
          ),
        ]),
      ),
    );
  }

  /** Types of the repository that a public one mentions, but that no entry exports. */
  const hidden = new Map<string, ts.Symbol>();
  const mention = (node: ts.Node): void => {
    if (ts.isTypeReferenceNode(node)) {
      const symbol = checker.getSymbolAtLocation(node.typeName);
      const found = symbol && target(symbol);
      if (
        found?.declarations?.some(ours) &&
        !(found.flags & SymbolFlags.TypeParameter) &&
        !known.has(found)
      )
        hidden.set(found.name, found);
    }
    ts.forEachChild(node, mention);
  };
  const source = (node: ts.Node) => {
    mention(node);
    return printer
      .printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
      .replace(/import\("[^"]*"\)\./g, "")
      .replace(/\s+/g, " ");
  };
  const typeText = (type: ts.Type) =>
    checker
      .typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation)
      // A type of another module is named with its path, which differs per machine.
      .replace(/import\("[^"]*"\)\./g, "")
      .replace(/\s+/g, " ");

  function propLine(prop: ts.Symbol, declarations: readonly ts.Declaration[]) {
    const types = declarations.map((node) =>
      ts.isPropertySignature(node) && node.type
        ? source(node.type)
        : ts.isMethodSignature(node)
          ? source(node)
          : typeText(checker.getTypeOfSymbol(prop)),
    );
    const optional = prop.flags & SymbolFlags.Optional ? "?" : "";
    return `${prop.name}${optional}: ${[...new Set(types)].join(" & ")}`;
  }

  /** The lines for one object type: its own properties, then what it takes from React. */
  function objectLines(type: ts.Type): string[] {
    const own: string[] = [];
    const present = new Set<string>();
    const inherited = new Map<string, ts.Symbol>();
    for (const prop of checker.getPropertiesOfType(type)) {
      present.add(prop.name);
      const declarations = prop.declarations ?? [];
      const local = declarations.filter(ours);
      if (local.length || !declarations.length) {
        own.push(propLine(prop, local));
        continue;
      }
      for (const { parent } of declarations)
        if (ts.isInterfaceDeclaration(parent))
          inherited.set(
            parent.name.text,
            checker.getSymbolAtLocation(parent.name)!,
          );
    }
    const native = [...inherited].map(([name, symbol]) => {
      const without = [...(symbol.members?.values() ?? [])]
        .filter((member) => member.flags & SymbolFlags.Property)
        .map((member) => member.name)
        .filter((member) => !present.has(member))
        .sort();
      return `...${name}${without.length ? ` without ${without.join(", ")}` : ""}`;
    });
    return [...own.sort(), ...native.sort()];
  }

  /** What all variants of a union share comes first, then what is special to each. */
  function typeLines(type: ts.Type): string[] {
    if (!type.isUnion()) return objectLines(type);
    const variants = type.types.map(objectLines);
    const shared = variants[0].filter((line) =>
      variants.every((lines) => lines.includes(line)),
    );
    const special = variants
      .map((lines) => lines.filter((line) => !shared.includes(line)))
      .map((lines) => `| { ${lines.join("; ")} }`);
    return [...shared, ...special.sort()];
  }

  const isText = (type: ts.Type) =>
    (type as ts.IntersectionType).types.some(
      (part) => part.flags & ts.TypeFlags.StringLike,
    );
  const isRecord = (type: ts.Type): boolean =>
    type.isUnion()
      ? type.types.every(isRecord)
      : !!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) &&
        // Not `string & {}`, which keeps names in completions.
        !(type.flags & ts.TypeFlags.Intersection && isText(type)) &&
        !checker.isArrayLikeType(type) &&
        !type.getCallSignatures().length &&
        checker.getPropertiesOfType(type).length > 0;

  const indent = (lines: string[]) => lines.map((line) => `  ${line}`);
  const generics = (node: {
    typeParameters?: ts.NodeArray<ts.TypeParameterDeclaration>;
  }) =>
    node.typeParameters
      ? `<${node.typeParameters.map(source).join(", ")}>`
      : "";

  const names = (type: ts.Type) =>
    (type.isUnion() ? type.types : [type]).map(typeText).sort().join(" | ");

  function describeType(name: string, symbol: ts.Symbol): string[] {
    const node = symbol.declarations!.find(
      (d) => ts.isTypeAliasDeclaration(d) || ts.isInterfaceDeclaration(d),
    ) as ts.TypeAliasDeclaration | ts.InterfaceDeclaration;
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const head = `type ${name}${generics(node)}`;
    // Follow what the declaration is made of, such as a shared type that it extends.
    mention(node);
    return isRecord(type)
      ? [head, ...indent(typeLines(type))]
      : ts.isTypeAliasDeclaration(node)
        ? [
            `${head} = ${
              // The names are what matters, not the constant that they come from.
              /^keyof typeof/.test(node.type.getText())
                ? names(type)
                : source(node.type)
            }`,
          ]
        : [head];
  }

  /** Values that a component or a function uses when a parameter is left out. */
  function defaults(parameter: ts.ParameterDeclaration | undefined) {
    if (!parameter || !ts.isObjectBindingPattern(parameter.name)) return [];
    return parameter.name.elements
      .filter((element) => element.initializer)
      .map(
        (element) =>
          `${(element.propertyName ?? element.name).getText()} = ${source(element.initializer!)}`,
      )
      .filter((line) => line !== 'className = ""')
      .sort()
      .map((line) => `default ${line}`);
  }

  function describeValue(name: string, symbol: ts.Symbol): string[] {
    const type = checker.getTypeOfSymbolAtLocation(
      symbol,
      symbol.valueDeclaration!,
    );
    const [signature] = type.getCallSignatures();
    if (!signature) return flatten(`const ${name}`, type);
    const node = signature.declaration as
      | ts.FunctionDeclaration
      | ts.ArrowFunction
      | undefined;
    const [props] = signature.parameters;
    const result = typeText(signature.getReturnType());
    const component =
      /^[A-Z]/.test(name) && /^(JSX\.|React)|Element|ReactNode/.test(result);
    if (!component) {
      if (!node) return [`function ${name}: ${typeText(type)}`];
      const text = node.parameters.map(source).join(", ");
      return [
        `function ${name}${generics(node)}(${text}): ${node.type ? source(node.type) : result}`,
      ];
    }
    const lines = defaults(node?.parameters[0]);
    if (!props) return [`component ${name}`, ...indent(lines)];
    const declared = node?.parameters[0]?.type;
    const propsType = checker.getTypeOfSymbolAtLocation(
      props,
      symbol.valueDeclaration!,
    );
    const alias = propsType.aliasSymbol;
    if (alias && known.has(alias) && declared)
      return [`component ${name}(${source(declared)})`, ...indent(lines)];
    if (declared) mention(declared);
    return [
      `component ${name}${node ? generics(node) : ""}`,
      ...indent([...typeLines(propsType), ...lines]),
    ];
  }

  /** Constants with one line per value, however deep it is. */
  function flatten(path: string, type: ts.Type): string[] {
    const props = checker.getPropertiesOfType(type);
    const plain =
      type.flags & ts.TypeFlags.Object &&
      props.length &&
      props.every((p) => p.declarations?.every(ts.isPropertyAssignment));
    if (!plain) return [`${path}: ${typeText(type)}`];
    return props.flatMap((prop) =>
      flatten(`${path}.${prop.name}`, checker.getTypeOfSymbol(prop)),
    );
  }

  function describe(name: string, symbol: ts.Symbol) {
    const lines: string[] = [];
    if (symbol.flags & SymbolFlags.Value)
      lines.push(...describeValue(name, symbol));
    if (symbol.flags & (SymbolFlags.TypeAlias | SymbolFlags.Interface))
      lines.push(...describeType(name, symbol));
    return lines;
  }

  const out = [
    `# The public API of ${pkg.name}, written by \`npm run api:update\``,
    "",
    `files: ${files.join(" ")}`,
  ];
  for (const [entry, symbols] of exported) {
    out.push("", `## ${entry}`, "");
    for (const symbol of symbols)
      out.push(...describe(symbol.name, target(symbol)));
  }
  const internal: string[] = [];
  const done = new Set<string>();
  for (;;) {
    const next = [...hidden].filter(([name]) => !done.has(name)).sort();
    if (!next.length) break;
    for (const [name, symbol] of next) {
      done.add(name);
      internal.push(describe(name, symbol).join("\n"));
    }
  }
  if (internal.length)
    out.push("", "## Types that are used but not exported", "");
  out.push(...internal.sort());

  const css = readFileSync(resolve(root, "src/theme/tokens.css"), "utf8");
  const tokens = new Set(
    [...css.matchAll(/^\s*(--[\w-]+):/gm)].map(([, name]) => name),
  );
  out.push("", "## Custom properties of ./styles.css", "");
  out.push(...[...tokens].sort());
  return { text: `${out.join("\n")}\n`, entries };
}
