import { format } from "prettier";
import ts from "typescript";
import { expect, test } from "vitest";
import { editConfig, linesFor, newConfig, variablesFor } from "./network-edit";

const listed = (...hosts: string[]) => ({ mode: "listed" as const, hosts });
const edit = (
  source: string,
  to: Parameters<typeof editConfig>[3] = listed("a.dev"),
  style?: Parameters<typeof editConfig>[4],
) => editConfig(ts, source, "nox-studio.config.ts", to, style);
/** The text after an edit, which Prettier would leave as it is. */
async function clean(...given: Parameters<typeof edit>) {
  const [source, , style = {}] = given;
  const result = edit(...given);
  if (!("text" in result)) throw new Error(result.why);
  const options = { ...style, parser: "typescript" };
  expect(await format(source, options)).toBe(source);
  expect(await format(result.text, options)).toBe(result.text);
  return result.text;
}

test("adds the options to a plain object", async () => {
  expect(await clean(`export default {\n  port: 6020,\n};\n`)).toBe(
    `export default {\n  port: 6020,\n  frameNetwork: "listed",\n  frameHosts: ["a.dev"],\n};\n`,
  );
  expect(await clean(`export default {};\n`)).toContain(
    `{\n  frameNetwork: "listed",\n`,
  );
  expect(
    await clean(`export default { port: 1 };\n`, { mode: "same-origin" }),
  ).toBe(`export default { port: 1, frameNetwork: "same-origin" };\n`);
  expect(
    await clean(
      `export default { port: 6020, screens: "src/screens/*.tsx" };\n`,
      listed("api.example.com"),
    ),
  ).toContain(`\n  frameHosts: ["api.example.com"],\n};\n`);
});

test("adds them to defineConfig, in the style of the file", async () => {
  const source = `import { defineConfig } from '@lesomnus/nox-studio'

export default defineConfig({
	screens: 'src/*.tsx',
	// An experiment.
	tailwind: true, // for now
	// port: 1
})
`;
  const style = { useTabs: true, semi: false, singleQuote: true };
  expect(await clean(source, listed("a.dev", "b.dev:81"), style)).toBe(
    source.replace(
      "\t// port: 1\n",
      "\t// port: 1\n\tframeNetwork: 'listed',\n\tframeHosts: ['a.dev', 'b.dev:81'],\n",
    ),
  );
  expect(
    await clean(
      `import { defineConfig as d } from "@lesomnus/nox-studio";\n\nexport default d({\n  port: 1\n});\n`,
      listed("a.dev"),
      { trailingComma: "none" },
    ),
  ).toContain(
    `  port: 1,\n  frameNetwork: "listed",\n  frameHosts: ["a.dev"]\n});`,
  );
  expect(
    "text" in
      edit(
        `import type { StudioConfig } from "@lesomnus/nox-studio";\nexport default { port: 1 } satisfies StudioConfig;\n`,
      ),
  ).toBe(true);
});

test("changes only the values that are there", async () => {
  const source = `export default {
  frameNetwork: "same-origin", // strict
  frameHosts: ["a.dev"],
  port: 1,
};
`;
  expect(await clean(source, listed("a.dev", "b.dev"))).toBe(
    source
      .replace("same-origin", "listed")
      .replace(`["a.dev"]`, `["a.dev", "b.dev"]`),
  );
  expect(await clean(source, { mode: "open" })).toBe(
    source.replace("same-origin", "open"),
  );
  expect(await clean(source, { mode: "same-origin" })).toBe(source);
  const long = Array.from({ length: 5 }, (_, i) => `service-${i}.example.com`);
  const broken = await clean(source, listed("a.dev", ...long));
  expect(broken).toContain(`  frameHosts: [\n    "a.dev",\n    "service-0`);
  // Once more, now that it has a line for each.
  expect(await clean(broken, listed("z.dev"))).toContain(
    `    "service-4.example.com",\n    "z.dev",\n  ],`,
  );
  expect(await clean(`export default {\n  frameHosts: [],\n};\n`)).toContain(
    `  frameHosts: ["a.dev"],\n  frameNetwork: "listed",\n`,
  );
});

test("keeps the ends of lines", () => {
  const result = edit("export default {\r\n  port: 1,\r\n};\r\n");
  expect("text" in result && result.text.replaceAll("\r\n", "")).not.toMatch(
    /\n/,
  );
});

test("leaves a configuration alone that computes something", () => {
  const why = (source: string) => {
    const result = edit(source);
    return "why" in result ? result.why : result.text;
  };
  for (const source of [
    `const config = { port: 1 };\nexport default config;`,
    `export default process.env.CI ? {} : { port: 1 };`,
    `import { defineConfig } from "./own";\nexport default defineConfig({});`,
    `import { merge } from "./own";\nexport default merge({}, {});`,
    `export default () => ({});`,
  ])
    expect(why(source), source).toBe("it computes what it exports");
  expect(why(`export default { ...base, port: 1 };`)).toMatch(/another object/);
  expect(why(`export default { [name]: 1 };`)).toMatch(/name of an option/);
  expect(why(`export default { frameNetwork: mode };`)).toMatch(
    /computes frameNetwork/,
  );
  expect(why(`export default { frameNetwork };`)).toMatch(/computes frame/);
  expect(why(`export default { frameHosts: [...hosts] };`)).toMatch(
    /computes frameHosts/,
  );
  expect(why(`export default { frameHosts: ["a.dev", own] };`)).toMatch(
    /computes frameHosts/,
  );
  expect(
    why(`export default { frameNetwork: "open", frameNetwork: "listed" };`),
  ).toMatch(/computes frameNetwork/);
  expect(why(`export const port = 1;`)).toBe("it has no default export");
  expect(why(`export default { port: };`)).toBe("it has a syntax error");
});

test("says what to write by hand", async () => {
  expect(linesFor(listed("a.dev", "b.dev"))).toBe(
    `frameNetwork: "listed",\nframeHosts: ["a.dev", "b.dev"],`,
  );
  expect(linesFor({ mode: "open" })).toBe(`frameNetwork: "open",`);
  expect(variablesFor({ mode: "listed", hosts: ["a.dev", "b.dev"] })).toBe(
    "NOX_STUDIO_FRAME_NETWORK=listed NOX_STUDIO_FRAME_HOSTS=a.dev,b.dev",
  );
  for (const typed of [true, false]) {
    const text = newConfig(listed("a.dev"), typed);
    expect(await format(text, { parser: "typescript" })).toBe(text);
    // It can be edited like any other.
    expect("text" in edit(text, listed("a.dev", "b.dev"))).toBe(true);
  }
});

test("names a setup, in a file that has one and in a new one", async () => {
  const setup = { setup: "studio/setup.tsx" };
  expect(await clean(`export default {\n  port: 1,\n};\n`, setup)).toBe(
    `export default {\n  port: 1,\n  setup: "studio/setup.tsx",\n};\n`,
  );
  expect(newConfig(setup, true)).toContain('setup: "studio/setup.tsx"');
});
