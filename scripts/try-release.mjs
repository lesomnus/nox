// Installs the archives of `pack-release.mjs` in a new app and starts Studio there, without Rust.
//
//   node scripts/try-release.mjs <directory with the archives>
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

const from = resolve(process.argv[2] ?? "release");
const app = await mkdtemp(join(tmpdir(), "nox-try-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const LIMIT_MS = 120_000;

/** Starts Studio and returns the address that it prints, with a way to end it. */
async function start() {
  const child = spawn(
    process.execPath,
    ["node_modules/@lesomnus/nox-studio/apps/studio/package/cli.mjs"],
    {
      cwd: app,
      // No cargo anywhere, so nothing can hide that a program is missing.
      env: {
        ...process.env,
        PATH: "",
        CARGO_HOME: app,
        NOX_STUDIO_SERVER: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const ended = new Promise((done) => child.once("exit", done));
  const url = await new Promise((found, failed) => {
    const limit = setTimeout(failed, LIMIT_MS, new Error("It never started."));
    child.stdout.on("data", (text) => {
      process.stdout.write(text);
      const [address] =
        /http:\/\/127\.0\.0\.1:\d+\//.exec(
          stripVTControlCharacters(String(text)),
        ) ?? [];
      if (!address) return;
      clearTimeout(limit);
      found(address);
    });
    void ended.then((code) => failed(new Error(`Studio ended with ${code}.`)));
  });
  return {
    url,
    stop: async () => {
      child.kill("SIGTERM");
      await ended;
    },
  };
}

try {
  await mkdir(join(app, "src"));
  await writeFile(
    join(app, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  await writeFile(
    join(app, "src/hello.tsx"),
    `import { Stack } from "@lesomnus/nox";\nexport default function Hello() {\n  return <Stack>Hello</Stack>;\n}\n`,
  );
  const packages = ["nox.tgz", "nox-studio.tgz"].map((name) =>
    join(from, name),
  );
  execFileSync(
    npm,
    [
      ...["install", "--no-audit", "--no-fund", ...packages],
      ...["vite", "react", "react-dom", "@vitejs/plugin-react"],
    ],
    { cwd: app, stdio: "inherit" },
  );
  const { url, stop } = await start();
  try {
    const answer = async (path) => (await fetch(new URL(path, url))).json();
    const { status } = await answer("__nox/edit-server");
    const { current } = await answer("__nox/screens");
    if (status !== "running" || current !== "src/hello.tsx")
      throw new Error(`The edit server is ${status}, with ${current} open.`);
    console.log("Studio runs, and has the screen of the app open.");
  } finally {
    await stop();
  }
} finally {
  await rm(app, { recursive: true, force: true });
}
