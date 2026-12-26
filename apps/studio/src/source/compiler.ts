import ts from "typescript";

// Only for tests.

/** What the compiler says about files next to this one. */
const known = new Map<string, ts.SourceFile | undefined>();
export function problems(
  files: Record<string, string>,
  index = 0,
  named = false,
) {
  // The layout means nothing to the compiler.
  if (index) return [];
  const folder = `${process.cwd()}/apps/studio/src/source/`;
  const options: ts.CompilerOptions = {
    ...ts.parseJsonConfigFileContent(
      ts.readConfigFile("tsconfig.json", ts.sys.readFile).config,
      ts.sys,
      process.cwd(),
    ).options,
    noEmit: true,
    noUnusedLocals: false,
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists } = host;
  const own = (path: string) =>
    path.startsWith(folder) ? files[path.slice(folder.length)] : undefined;
  host.fileExists = (path) => own(path) !== undefined || fileExists(path);
  host.getSourceFile = (path, target) => {
    const text = own(path);
    if (text !== undefined)
      return ts.createSourceFile(path, text, target, true);
    if (!known.has(path)) known.set(path, getSourceFile(path, target));
    return known.get(path);
  };
  const program = ts.createProgram(
    Object.keys(files).map((name) => folder + name),
    options,
    host,
  );
  return Object.keys(files).flatMap((name) => {
    const file = program.getSourceFile(folder + name)!;
    return [
      ...program.getSyntacticDiagnostics(file),
      ...program.getSemanticDiagnostics(file),
    ].map(
      (d) =>
        (named ? name + "|" : "") +
        ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    );
  });
}
