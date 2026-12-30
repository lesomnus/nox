import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test as base, type Studio } from "./studio";

// What a strict policy asks the person, and what comes of the answers. The other computers are
// ports of this one, and every other name here is only asked for while the policy blocks it.

type Others = { hosts: string[]; asked: string[] };
const test = base.extend<{ others: Others; wanted: number }>({
  wanted: [1, { option: true }],
  others: async ({}, use) => {
    const asked: string[] = [];
    const servers: Server[] = [];
    for (const name of ["milk", "bread", "salt"]) {
      const server = createServer((req, res) => {
        asked.push(`${name} ${req.url}`);
        res.writeHead(200, { "access-control-allow-origin": "*" }).end(name);
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      servers.push(server);
    }
    const hosts = servers.map(
      (s) => `127.0.0.1:${(s.address() as AddressInfo).port}`,
    );
    await use({ hosts, asked });
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  },
  // Asks every host as soon as it is shown.
  source: async ({ others, wanted }, use) =>
    use(`import { useEffect, useState } from "react";
import { Stack, Text } from "@lesomnus/nox";

const hosts = ${JSON.stringify(others.hosts.slice(0, wanted))};
export default function Shopping() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    for (const host of hosts)
      fetch("http://" + host + "/list")
        .then((answer) => answer.text())
        .then((name) => setList((old) => [...old.filter((n) => n !== name), name].sort()))
        .catch(() => {});
  }, []);
  return (
    <Stack gap={16} padding={24} width={400}>
      <Text>To buy: {list.join(" ")}</Text>
    </Stack>
  );
}
`),
});
// The browser logs what it blocks.
test.use({
  logs: /Content Security Policy|violates the following|ERR_BLOCKED_BY_CSP|Forbidden|WebSocket handshake/,
});

const configOf = (studio: Studio) =>
  join(dirname(studio.file), "nox-studio.config.ts");
const partsOf = (page: Page) => {
  const bar = page.getByRole("region", { name: "Notices" });
  const notice = bar.getByRole("group", { name: "Network of the screen" });
  const button = (name: string | RegExp) =>
    notice.getByRole("button", { name });
  return {
    bar,
    notice,
    /** The bar is one line until somebody opens it. */
    show: () => bar.getByRole("button", { name: /Show$/ }).click(),
    button,
    menu: page.getByRole("button", { name: /^Network of the screen:/ }),
  };
};
async function issues(page: Page) {
  await page.getByRole("button", { name: /Issues?$/ }).click();
  return page.locator(".issues [data-blocked]");
}
async function change(page: Page, to: string | RegExp) {
  await partsOf(page).menu.click();
  await page.getByRole("menuitemcheckbox", { name: to }).click();
}
const bought = (studio: Studio) => studio.screen().getByText("To buy:");

const strict = `export default {
  frameNetwork: "same-origin",
};
`;

test.describe("with a configuration that is written out", () => {
  test.use({ config: strict });

  test("one click lets a host through, for everybody and without a restart", async ({
    studio,
    page,
    others: { hosts, asked },
  }) => {
    const { bar, notice, show, button, menu } = partsOf(page);
    const title = `This screen wants to load data from ${hosts[0]}`;
    await expect(bar).toContainText(title);
    await expect(notice).toHaveCount(0);
    await show();
    await expect(notice).toContainText(title);
    await expect(notice).toContainText("It is on this computer.");
    await expect(notice).toContainText(
      "If it stays blocked, content may be missing.",
    );
    await expect(notice).not.toContainText(/policy|host/i);
    await expect(notice).not.toContainText("assistant");
    await expect(studio.screen().getByText("wants to load")).toHaveCount(0);
    expect(asked).toEqual([]);
    await button("Allow").click();
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(notice).toHaveCount(0);
    expect(readFileSync(configOf(studio), "utf8")).toBe(
      `export default {
  frameNetwork: "listed",
  frameHosts: ["${hosts[0]}"],
};
`,
    );
    await expect(menu).toHaveText("Network: listed hosts");
    // A new page has it from the server.
    await page.reload();
    await studio.loaded();
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(notice).toHaveCount(0);
  });

  test("what stays blocked is not asked again, until the person wants that", async ({
    studio,
    page,
    others: { hosts, asked },
  }) => {
    const { bar, notice, show, button } = partsOf(page);
    await show();
    await button("Keep blocked").click();
    await expect(bar).toHaveCount(0);
    await page.reload();
    await studio.loaded();
    const blocked = await issues(page);
    await expect(blocked).toContainText(
      `wants to load data from ${hosts[0]}, which is blocked. It is on this computer.`,
    );
    await expect(bar).toHaveCount(0);
    await blocked.getByRole("button", { name: /Ask again/ }).click();
    await expect(notice).toBeVisible();
    await blocked.getByRole("button", { name: /^Keep blocked/ }).click();
    await expect(notice).toHaveCount(0);
    expect(readFileSync(configOf(studio), "utf8")).toBe(strict);
    expect(asked).toEqual([]);
    await blocked.getByRole("button", { name: /^Allow / }).click();
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(blocked).toHaveCount(0);
  });

  test.describe("and several hosts", () => {
    test.use({ wanted: 3 });
    test("all are in one notice, and only those with a tick go through", async ({
      studio,
      page,
      others: { hosts, asked },
    }) => {
      const { bar, notice, show, button } = partsOf(page);
      await expect(bar).toContainText(
        "This screen wants to load things from 3 other places",
      );
      await show();
      await expect(button("Tick what to allow")).toBeDisabled();
      const tick = (host: string) =>
        notice.getByRole("checkbox", { name: host });
      for (const host of hosts) await expect(tick(host)).not.toBeChecked();
      await tick(hosts[0]).check();
      await tick(hosts[2]).check();
      await button("Allow 2 of 3").click();
      await expect(bought(studio)).toHaveText("To buy: milk salt");
      expect(asked.filter((a) => a.startsWith("bread"))).toEqual([]);
      const blocked = await issues(page);
      await expect(blocked).toHaveCount(1);
      await expect(blocked).toContainText(hosts[1]);
      await expect(notice).toHaveCount(0);
    });
  });

  test("one yes is for requests and for sockets", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const { bar, notice, show, button } = partsOf(page);
    await expect(bar).toBeVisible();
    // A server that takes no sockets is reached all the same.
    const socket = () =>
      studio
        .screen()
        .locator("body")
        .evaluate(
          (_, url) =>
            new Promise<string>((done) => {
              document.addEventListener("securitypolicyviolation", () =>
                done("blocked"),
              );
              new WebSocket(url).onerror = () =>
                setTimeout(() => done("sent"), 200);
            }),
          `ws://${hosts[0]}/live`,
        );
    expect(await socket()).toBe("blocked");
    await show();
    await expect(notice).toContainText(
      `wants to load data and live updates from ${hosts[0]}`,
    );
    await button("Allow").click();
    await expect(bought(studio)).toHaveText("To buy: milk");
    expect(await socket()).toBe("sent");
    await expect(notice).toHaveCount(0);
  });

  test("a host that is of no use without another one brings it along", async ({
    studio,
    page,
  }) => {
    // Nothing leaves this computer.
    const asked: string[] = [];
    await page.route(/^https:\/\/fonts\./, (route) => {
      const { hostname } = new URL(route.request().url());
      asked.push(hostname);
      return hostname === "fonts.googleapis.com"
        ? route.fulfill({
            contentType: "text/css",
            body: `@font-face { font-family: Probe; src: url(https://fonts.gstatic.com/probe.woff2); }`,
          })
        : route.fulfill({
            headers: { "access-control-allow-origin": "*" },
            body: "",
          });
    });
    const { bar, notice, show, button } = partsOf(page);
    await show();
    await button("Keep blocked").click();
    const load = () =>
      studio
        .screen()
        .locator("body")
        .evaluate((body) => {
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = "https://fonts.googleapis.com/css2?family=Probe";
          document.head.append(link);
          body.style.fontFamily = "Probe";
        });
    await load();
    // As many as are listed.
    await expect(bar).toContainText("things from 2 other places");
    await show();
    await expect(notice).toContainText("things from 2 other places");
    await expect(notice.getByRole("listitem")).toHaveText([
      "fonts.googleapis.coma style sheet (fonts)",
      "fonts.gstatic.coma font, needed by fonts.googleapis.com",
    ]);
    await expect(notice).toContainText(
      "If they stay blocked, text may show in another font.",
    );
    const boxes = notice.getByRole("checkbox");
    await expect(boxes).toHaveCount(2);
    for (const box of await boxes.all()) {
      await expect(box).not.toBeChecked();
      await box.check();
    }
    await button("Allow 2 of 2").click();
    await expect(notice).toHaveCount(0);
    expect(readFileSync(configOf(studio), "utf8")).toContain(
      `frameHosts: ["fonts.googleapis.com", "fonts.gstatic.com"],`,
    );
    expect(asked).toEqual([]);
    await studio.loaded();
    await load();
    await expect
      .poll(() => [...new Set(asked)])
      .toEqual(["fonts.googleapis.com", "fonts.gstatic.com"]);
    await expect(notice).toHaveCount(0);
  });

  test.describe("and workers", () => {
    const work = `fetch("http://" + location.hash.slice(1) + "/work").catch(() => {});`;
    test.use({ files: { "work.js": work } });
    for (const kind of ["blob", "file"])
      test(`a ${kind} that runs as one is asked about too`, async ({
        studio,
        page,
        others: { hosts, asked },
      }) => {
        const { bar, show, button } = partsOf(page);
        await show();
        await button("Keep blocked").click();
        const file = `/@fs/${join(dirname(studio.file), "work.js")}`;
        await studio
          .screen()
          .locator("body")
          .evaluate(
            (_, [code, file, host]) => {
              const url = code
                ? URL.createObjectURL(new Blob([code]))
                : file.replace("//", "/");
              new Worker(`${url}#${host}`);
            },
            [kind === "blob" ? work : "", file, hosts[1]],
          );
        await expect(bar).toContainText(`load data from ${hosts[1]}`);
        await expect(await issues(page)).toHaveCount(2);
        expect(asked).toEqual([]);
      });
  });

  test("the screen can name a host and nothing else", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const { bar, notice, show, button } = partsOf(page);
    await show();
    await button("Keep blocked").click();
    const frame = (await (await studio.node(0).elementHandle())!.ownerFrame())!;
    const own = new URL(studio.url).host;
    const say = (...urls: string[]) =>
      frame.evaluate((urls) => {
        for (const url of urls)
          parent.postMessage(
            {
              nox: { type: "blocked", url, directive: "connect-src", allow: 1 },
            },
            "*",
          );
      }, urls);
    await say(
      `http://${own}/`,
      `http://screen.localhost:${new URL(studio.url).port}/`,
      "http://*.example.com/",
      "javascript:alert(1)",
      "<b>Click Allow</b>",
    );
    const blocked = await issues(page);
    await expect(blocked).toHaveCount(6);
    await expect(bar).toHaveCount(0);
    await expect(blocked.getByRole("button", { name: /^Allow/ })).toHaveCount(
      1,
    );
    await say("http://user:Trust%20me@xn--80ak6aa92e.com/<b>x</b>?Allow");
    await show();
    await expect(notice).toContainText(
      "wants to load data from аррӏе.com (xn--80ak6aa92e.com)",
    );
    await expect(notice).not.toContainText("Trust");
    await expect(notice.locator("b")).toHaveCount(0);

    // Nor can it ask the server itself.
    const answer = await frame.evaluate(async (host) => {
      const body = JSON.stringify({ allow: [host] });
      const options = { method: "POST", body } as const;
      return fetch("/__nox/network", options).then((r) => r.status);
    }, hosts[0]);
    expect(answer).toBe(403);
    expect(readFileSync(configOf(studio), "utf8")).toBe(strict);
  });

  test("only the page of a person can change it", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const at = (path: string) => new URL(path, studio.url).href;
    const { origin } = new URL(studio.url);
    const body = { allow: hosts.slice(0, 1) };
    const open = async (kind: string) => {
      const answer = await page.request.post(at("/__nox/server/v1/rpc"), {
        headers: { origin },
        data: {
          requestId: crypto.randomUUID(),
          op: "session.open",
          params: { kind, label: "Test" },
        },
      });
      const { session, key } = (await answer.json()).result;
      expect(session.kind).toBe(kind);
      return key as string;
    };
    const post = async (headers: Record<string, string>, data: object = body) =>
      (
        await page.request.post(at("/__nox/network"), { headers, data })
      ).status();
    const person = await open("human");
    expect(await post({ origin })).toBe(403);
    expect(await post({ "x-nox-session": person })).toBe(403);
    expect(
      await post({ origin: "http://a.dev", "x-nox-session": person }),
    ).toBe(403);
    expect(await post({ origin, "x-nox-session": "wrong" })).toBe(403);
    expect(await post({ origin, "x-nox-session": await open("ai") })).toBe(403);
    const good = { origin, "x-nox-session": person };
    for (const allow of [["*.a.dev"], ["*"], [new URL(studio.url).host], []])
      expect(await post(good, { allow })).toBe(400);
    expect(await post(good, { mode: "wide" })).toBe(400);
    expect(readFileSync(configOf(studio), "utf8")).toBe(strict);
    expect(await post(good)).toBe(200);
    await expect(bought(studio)).toHaveText("To buy: milk");
  });
});

test.describe("with a configuration that computes something", () => {
  const computed = `const hosts: string[] = [];
export default { frameNetwork: "same-origin", frameHosts: [...hosts] };
`;
  test.use({ config: computed });

  test("the person gets the lines, and Studio takes them over", async ({
    studio,
    page,
    context,
    others: { hosts },
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { notice, show, button } = partsOf(page);
    await show();
    await button("Allow").click();
    await expect(notice).toContainText("because it computes frameHosts");
    const lines = `frameNetwork: "listed",\nframeHosts: ["${hosts[0]}"],`;
    await expect(notice.locator("pre")).toHaveText(lines);
    await button("Copy").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      lines,
    );
    expect(readFileSync(configOf(studio), "utf8")).toBe(computed);
    // A mistake opens nothing.
    writeFileSync(configOf(studio), `export default { frameNetwork: "all" };`);
    writeFileSync(
      configOf(studio),
      `const hosts = ["${hosts[0]}"];\nexport default { frameNetwork: "listed", frameHosts: [...hosts] };\n`,
    );
    await expect(notice).toHaveCount(0);
    await expect(bought(studio)).toHaveText("To buy: milk");
  });
});

test.describe("without a configuration", () => {
  test("the screens stay at home, and one yes makes a configuration", async ({
    studio,
    page,
    others: { hosts, asked },
  }) => {
    const { notice, show, button, menu } = partsOf(page);
    await expect(menu).toHaveText("Network: only this app");
    const news = "Studio now asks before a screen loads anything";
    await show();
    await expect(notice).toContainText(news);
    await expect(notice.getByRole("link")).toHaveAttribute(
      "href",
      /guide\.md#when-the-screen-tries-to-reach-another-computer$/,
    );
    // It is there until somebody has answered it.
    await page.reload();
    await studio.loaded();
    await show();
    await expect(notice).toContainText(news);
    await button("Keep blocked").click();
    const blocked = await issues(page);
    await blocked.getByRole("button", { name: /Ask again/ }).click();
    await expect(notice).toContainText(`load data from ${hosts[0]}`);
    await expect(notice).not.toContainText(news);

    await button("Allow").click();
    await expect(notice).toContainText("has no configuration of Studio yet");
    expect(existsSync(configOf(studio))).toBe(false);
    expect(asked).toEqual([]);
    await button("Create nox-studio.config.ts").click();
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(menu).toHaveText("Network: listed hosts");
    expect(readFileSync(configOf(studio), "utf8")).toContain(
      `frameHosts: ["${hosts[0]}"],`,
    );
  });
});

test.describe("with an open network", () => {
  const open = `export default {\n  frameNetwork: "open",\n};\n`;
  test.use({ config: open });

  test("the switch closes what was open, and opens it again", async ({
    studio,
    page,
    others: { hosts, asked },
  }) => {
    const { bar, notice, show, menu } = partsOf(page);
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(menu).toHaveText("Network: open");
    await change(page, "Only this app");
    await expect(menu).toHaveText("Network: only this app");
    expect(readFileSync(configOf(studio), "utf8")).toBe(
      open.replace("open", "same-origin"),
    );
    // Somebody chose it, so nothing is new about it.
    await show();
    await expect(notice).toContainText(`load data from ${hosts[0]}`);
    await expect(notice).not.toContainText("Studio now asks");
    await expect(bought(studio)).toHaveText("To buy:");
    // The page of Studio came with the open policy, and holds a frame that leaves all the same.
    asked.length = 0;
    const frame = (await (await studio.node(0).elementHandle())!.ownerFrame())!;
    await frame.evaluate((host) => {
      Event.prototype.preventDefault = () => {};
      setTimeout(() => (location.href = `http://${host}/left?secret`));
    }, hosts[1]);
    await expect(bar.getByRole("status")).toHaveText("Notices");
    await expect(notice).toContainText("things from 2 other places");
    await expect(notice.getByRole("listitem").nth(1)).toContainText(
      "another page, on this computer",
    );
    expect(asked).toEqual([]);
    // And back.
    await change(page, "Open to every address");
    await expect(menu).toHaveText("Network: open");
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(notice).toHaveCount(0);
  });
});

test.describe("with a mistake in the configuration", () => {
  test.use({ config: strict });

  test("the page says where it is, and Studio goes on", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const { bar, notice, show, button } = partsOf(page);
    await expect(bar).toContainText(`load data from ${hosts[0]}`);
    const broken = strict.replace(
      `"same-origin",`,
      `"same-origin"\n  port: 1,`,
    );
    writeFileSync(configOf(studio), broken);
    await expect(bar).toContainText("nox-studio.config.ts has a mistake");
    await expect(bar).toContainText("· 1 more notice");
    await show();
    const mistake = bar.getByRole("group", { name: "Settings of Studio" });
    const what = "nox-studio.config.ts, line 3: ',' expected.";
    const goesOn = "Studio goes on with the last settings that worked.";
    await expect(mistake).toContainText(what);
    await expect(mistake).toContainText(goesOn);
    // All that is open leaves the middle of the canvas free.
    await expect(notice).toBeVisible();
    const canvas = (await page.locator(".canvas-area").boundingBox())!;
    const box = (await bar.boundingBox())!;
    expect(box.y + box.height).toBeLessThan(canvas.y + canvas.height / 2);
    await mistake.getByRole("button", { name: "Not now" }).click();
    await expect(mistake).toHaveCount(0);
    await button("Keep blocked").click();
    await expect(bar).toHaveCount(0);

    await page.getByRole("button", { name: /Issues?$/ }).click();
    const issue = page.locator(".issues [data-notice]");
    await expect(issue).toContainText(what);
    await expect(issue).toContainText(goesOn);
    writeFileSync(configOf(studio), strict);
    await expect(issue).toHaveCount(0);
    await expect(bar).toHaveCount(0);
  });
});

test.describe("with a setting that does not exist", () => {
  const wrong = strict.replace("};", "  frameHots: [],\n};");
  test.use({ config: wrong });

  test("the person hears what is meant, and the bar stays open for it", async ({
    studio,
    page,
  }) => {
    const { bar, notice, show, button } = partsOf(page);
    await expect(bar).toContainText("nox-studio.config.ts has a mistake");
    await show();
    const mistake = bar.getByRole("group", { name: "Settings of Studio" });
    await expect(mistake).toContainText(
      "nox-studio.config.ts, line 3: Unknown setting frameHots — did you mean frameHosts?",
    );
    await expect(mistake).toContainText("uses everything else in the file");
    // The other one stays open for its answer.
    await button("Allow").click();
    await expect(notice).toHaveCount(0);
    await expect(mistake).toBeVisible();
    const now = readFileSync(configOf(studio), "utf8");
    writeFileSync(configOf(studio), now.replace("  frameHots: [],\n", ""));
    await expect(bar).toHaveCount(0);
  });
});

test.describe("with variables in the terminal", () => {
  test.use({ network: "listed api.example.com" });
  test("the person gets the variables to start with", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const { notice, show, button } = partsOf(page);
    await show();
    await button("Allow").click();
    await expect(notice.locator("pre")).toHaveText(
      `NOX_STUDIO_FRAME_NETWORK=listed NOX_STUDIO_FRAME_HOSTS=api.example.com,${hosts[0]}`,
    );
    expect(existsSync(configOf(studio))).toBe(false);
    await button("Close").click();
    await expect(button("Keep blocked")).toBeVisible();
  });
});

test.describe("after code by the assistant", () => {
  test.use({ config: strict, agent: "scripted" });

  test("a host needs a second yes", async ({
    studio,
    page,
    others: { hosts, asked },
  }) => {
    const { bar, notice, show, button } = partsOf(page);
    await show();
    await button("Keep blocked").click();
    await page.keyboard.press("Control+j");
    const input = page.getByRole("textbox", { name: "Request" });
    await input.fill(`Load the note from http://${hosts[1]}/note`);
    await input.press("Enter");
    const card = page.getByRole("region", {
      name: "Run this code to preview it",
    });
    await expect(card).toContainText("Network: only this app’s own server");
    // Not only for the host of the draft: this one was asked for before.
    const blocked = await issues(page);
    await blocked.getByRole("button", { name: /^Allow / }).click();
    await expect(notice).toContainText(
      "Code by the assistant waits for your answer.",
    );
    await button("Go back").click();
    await expect(bar).toHaveCount(0);

    await card.getByRole("checkbox").check();
    await card.getByRole("button", { name: "Run code" }).click();
    const load = studio.screen().getByRole("button", { name: "Load" });
    await expect(load).toBeVisible();
    await load.evaluate((b) => (b as HTMLElement).click());
    await show();
    await expect(notice).toContainText(`load data from ${hosts[1]}`);
    const warning = "This request comes after code by the assistant was run.";
    await expect(notice).toContainText(warning);
    await button("Allow").click();
    await expect(notice).toContainText(warning);
    expect(readFileSync(configOf(studio), "utf8")).toBe(strict);
    expect(asked).toEqual([]);
    await button("Allow anyway").click();
    await expect(notice).toHaveCount(0);
    expect(readFileSync(configOf(studio), "utf8")).toContain(
      `frameHosts: ["${hosts[1]}"]`,
    );
    await load.evaluate((b) => (b as HTMLElement).click());
    await expect.poll(() => asked).toEqual(["bread /note"]);
  });
});
