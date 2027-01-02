import {
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AppSetup } from "./app-setup";
import { findConfig, readConfig, ScreenNetwork } from "./screen-network";

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "nox-network-"));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const path = () => join(directory, "nox-studio.config.ts");
const text = () => readFileSync(path(), "utf8");
async function of(source?: string, variables = {}) {
  if (source !== undefined) writeFileSync(path(), source);
  const file = findConfig(directory);
  return new ScreenNetwork(
    directory,
    file,
    file ? await readConfig(file) : {},
    variables,
  );
}

test("keeps the screens at home until somebody says otherwise", async () => {
  const network = await of();
  expect(network.now).toEqual({ mode: "same-origin", hosts: [] });
  expect(network.about().usualNetwork).toBe(true);
  for (const source of [
    `export default { frameNetwork: "same-origin" };`,
    `export default { frameNetwork: "open" };`,
    `export default { frameHosts: ["a.dev"] };`,
  ])
    expect((await of(source)).about().usualNetwork, source).toBe(false);
  const variables = { NOX_STUDIO_FRAME_NETWORK: "same-origin" };
  expect((await of("", variables)).about().usualNetwork).toBe(false);
});

test("writes a host for everybody and holds to it at once", async () => {
  const network = await of(
    `export default {\n  frameNetwork: "same-origin",\n  frameHosts: ["a.dev"],\n};\n`,
  );
  expect(network.now.hosts).toEqual([]);
  // The page has to say that this one opens as well.
  expect(network.about().listedHosts).toEqual(["a.dev"]);
  const answers = await Promise.all([
    network.change({ allow: ["b.dev"] }),
    network.change({ allow: ["c.dev:81"] }),
  ]);
  for (const answer of answers)
    expect(answer).toEqual({ state: "changed", file: "nox-studio.config.ts" });
  expect(text()).toBe(
    `export default {\n  frameNetwork: "listed",\n  frameHosts: ["a.dev", "b.dev", "c.dev:81"],\n};\n`,
  );
  expect(network.now).toEqual({
    mode: "listed",
    hosts: ["a.dev", "b.dev", "c.dev:81"],
  });
  // Another mode keeps the list for later.
  await network.change({ mode: "same-origin" });
  expect(network.now).toEqual({ mode: "same-origin", hosts: [] });
  expect(network.about().listedHosts).toHaveLength(3);
});

test("takes what the file says now, not what it said at the start", async () => {
  const network = await of(`export default {};\n`);
  writeFileSync(path(), `export default {\n  frameHosts: ["a.dev"],\n};\n`);
  await network.change({ allow: ["b.dev"] });
  expect(network.now.hosts).toEqual(["a.dev", "b.dev"]);
});

test("gives the lines for a configuration that computes something", async () => {
  const source = `const hosts = ["a.dev"];\nexport default { frameHosts: [...hosts] };\n`;
  const network = await of(source);
  expect(await network.change({ allow: ["b.dev"] })).toEqual({
    state: "paste",
    file: "nox-studio.config.ts",
    why: "it computes frameHosts",
    code: `frameNetwork: "listed",\nframeHosts: ["a.dev", "b.dev"],`,
  });
  expect(text()).toBe(source);
  expect(network.now.hosts).toEqual(["a.dev"]);
});

test("puts the file back if the change did not work", async () => {
  // Looks written out, and is changed afterwards.
  const source = `const config = { frameNetwork: "open" };\nexport default {\n  port: 1,\n};\nthrow new Error("broken");\n`;
  writeFileSync(path(), source);
  const network = new ScreenNetwork(directory, path(), {}, {});
  expect(await network.change({ mode: "same-origin" })).toMatchObject({
    state: "paste",
    code: `frameNetwork: "same-origin",`,
  });
  expect(text()).toBe(source);
  expect(network.now.mode).toBe("same-origin");
});

test("tells where the mistake is, and goes on with what worked", async () => {
  const good = `export default {\n  frameNetwork: "listed",\n  frameHosts: ["a.dev"],\n};\n`;
  const network = await of(good);
  const tell = vi.fn();
  const error = vi.fn();
  network.follow({ info: () => {}, error }, tell);
  const saved = async (source: string, times: number) => {
    writeFileSync(path(), source);
    // Whatever is saved before the file is watched changes nothing, so it is saved again.
    await vi.waitFor(
      () => {
        utimesSync(path(), new Date(), new Date());
        expect(tell).toHaveBeenCalledTimes(times);
      },
      { timeout: 8000, interval: 300 },
    );
    return network.about().configProblem;
  };
  try {
    expect(await saved(good.replace(`"listed",`, `"listed"`), 1)).toEqual({
      file: "nox-studio.config.ts",
      line: 3,
      message: "',' expected.",
    });
    expect(error.mock.lastCall![0]).toContain("last settings that worked");
    expect(network.now).toEqual({ mode: "listed", hosts: ["a.dev"] });
    const wrong = await saved(good.replace("listed", "all"), 2);
    expect(wrong).not.toHaveProperty("line");
    expect(wrong!.message).toContain("all");
    expect(await saved(good + "\n", 3)).toBeUndefined();
  } finally {
    await network.close();
  }
}, 20_000);

test("tells of a setting that it does not know, and uses the others", async () => {
  const network = await of(
    `export default {\n  frameHosts: ["a.dev"],\n  frameNetwrok: "open",\n  colour: 1,\n};\n`,
  );
  const error = vi.fn();
  network.follow({ info: () => {}, error }, () => {});
  try {
    expect(network.about().configProblem).toEqual({
      file: "nox-studio.config.ts",
      line: 3,
      message:
        "Unknown setting frameNetwrok — did you mean frameNetwork? Unknown setting colour.",
      partly: true,
    });
    expect(network.now.hosts).toEqual(["a.dev"]);
    expect(error).toHaveBeenCalledTimes(1);
  } finally {
    await network.close();
  }
});

test("tells what a setting takes, and goes on with the others", async () => {
  const network = await of(
    `export default {\n  frameHosts: ["a.dev"],\n  screens: 5,\n  port: "6010",\n  tailwind: true,\n};\n`,
  );
  network.follow({ info: vi.fn(), error: vi.fn() }, () => {});
  const about = network.about();
  await network.close();
  expect(about.listedHosts).toEqual(["a.dev"]);
  expect(about.configProblem).toEqual({
    file: "nox-studio.config.ts",
    line: 3,
    message:
      'screens takes a path in quotes or a list of them, and not 5. port takes a whole number from 0 to 65535, and not "6010".',
    partly: true,
  });
  expect(await readConfig(path())).toEqual({
    frameHosts: ["a.dev"],
    tailwind: true,
  });
});

test("takes the ports that the command line takes", async () => {
  for (const [port, config] of [
    [0, { port: 0 }],
    [65_535, { port: 65_535 }],
    [65_536, {}],
    [-1, {}],
  ] as const) {
    const network = await of(`export default { port: ${port} };\n`);
    await network.close();
    expect(await readConfig(path())).toEqual(config);
  }
});

test("tells of a setup file that is missing, until it is there", async () => {
  const network = await of(`export default {\n  setup: "setup.tsx",\n};\n`);
  const setup = new AppSetup(
    { root: directory, directory, app: directory },
    network,
    undefined,
  );
  const tell = vi.fn();
  setup.follow(tell);
  network.follow({ info: () => {}, error: () => {} }, () => {});
  try {
    expect(network.about().configProblem).toEqual({
      file: "nox-studio.config.ts",
      line: 2,
      message:
        "The setup file setup.tsx does not exist. The screens have nothing around them.",
      partly: true,
    });
    writeFileSync(join(directory, "setup.tsx"), "export default {};");
    await vi.waitFor(() => expect(tell).toHaveBeenCalledTimes(1), 10_000);
    await vi.waitFor(() =>
      expect(network.about().configProblem).toBeUndefined(),
    );
    expect(setup.now).toBe(join(directory, "setup.tsx"));
  } finally {
    setup.close();
    await network.close();
  }
}, 20_000);

test("creates a missing file only when the person agrees", async () => {
  const network = await of();
  const answer = await network.change({ allow: ["a.dev"] });
  expect(answer).toMatchObject({
    state: "missing",
    file: "nox-studio.config.ts",
  });
  expect(findConfig(directory)).toBeUndefined();
  expect(network.now.mode).toBe("same-origin");
  await network.change({ allow: ["a.dev"], create: true });
  expect(text()).toBe((answer as { code: string }).code);
  expect(network.now).toEqual({ mode: "listed", hosts: ["a.dev"] });
});

test("variables of the terminal win, so the file is left alone", async () => {
  const source = `export default {};\n`;
  const network = await of(source, { NOX_STUDIO_FRAME_NETWORK: "same-origin" });
  expect(await network.change({ allow: ["a.dev"] })).toEqual({
    state: "environment",
    code: "NOX_STUDIO_FRAME_NETWORK=listed NOX_STUDIO_FRAME_HOSTS=a.dev",
  });
  expect(text()).toBe(source);
});

test("follows a file that a person writes, and a broken one opens nothing", async () => {
  const network = await of();
  const tell = vi.fn();
  const log = { info: vi.fn(), error: vi.fn() };
  network.follow(log, tell);
  try {
    writeFileSync(path(), `export default { frameNetwork: "same-origin" };`);
    await vi.waitFor(() => expect(tell).toHaveBeenCalledTimes(1), 10_000);
    expect(network.now.mode).toBe("same-origin");
    writeFileSync(path(), `export default { frameNetwork: "everything" };`);
    await vi.waitFor(() => expect(log.error).toHaveBeenCalled(), 10_000);
    expect(network.now.mode).toBe("same-origin");
    // The pages say what is wrong.
    await vi.waitFor(() => expect(tell).toHaveBeenCalledTimes(2), 10_000);
    expect(network.about().configProblem).toBeDefined();
  } finally {
    await network.close();
  }
}, 30_000);
