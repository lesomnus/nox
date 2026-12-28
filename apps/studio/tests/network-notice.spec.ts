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
  logs: /Content Security Policy|violates the following|ERR_BLOCKED_BY_CSP|Forbidden/,
});

const configOf = (studio: Studio) =>
  join(dirname(studio.file), "nox-studio.config.ts");
const partsOf = (page: Page) => {
  const notice = page.getByRole("status", { name: "Network of the screen" });
  const button = (name: string | RegExp) =>
    notice.getByRole("button", { name });
  return {
    notice,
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
    const { notice, button, menu } = partsOf(page);
    await expect(notice).toContainText(`The screen tried to reach ${hosts[0]}`);
    await expect(notice).toContainText("a program on this computer, at port");
    await expect(notice).not.toContainText("assistant");
    await expect(studio.screen().getByText("tried to reach")).toHaveCount(0);
    expect(asked).toEqual([]);
    await button("Allow this host").click();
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
    const { notice, button } = partsOf(page);
    await button("Keep blocked").click();
    await expect(notice).toHaveCount(0);
    await page.reload();
    await studio.loaded();
    const blocked = await issues(page);
    await expect(blocked).toContainText(`tried to reach ${hosts[0]}`);
    await expect(notice).toHaveCount(0);
    await blocked.getByRole("button", { name: /Ask again/ }).click();
    await expect(notice).toBeVisible();
    await blocked.getByRole("button", { name: /^Keep blocked/ }).click();
    await expect(notice).toHaveCount(0);
    expect(readFileSync(configOf(studio), "utf8")).toBe(strict);
    expect(asked).toEqual([]);
    await blocked.getByRole("button", { name: /^Allow this host/ }).click();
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
      const { notice, button } = partsOf(page);
      await expect(notice).toHaveCount(1);
      await expect(notice).toContainText("The screen tried to reach 3 hosts");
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

  test("the screen can name a host and nothing else", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const { notice, button } = partsOf(page);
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
    await expect(notice).toHaveCount(0);
    await expect(blocked.getByRole("button", { name: /^Allow/ })).toHaveCount(
      1,
    );
    await say("http://user:Trust%20me@xn--80ak6aa92e.com/<b>x</b>?Allow");
    await expect(notice).toContainText(
      "The screen tried to reach аррӏе.com (xn--80ak6aa92e.com)",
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
    const { notice, button } = partsOf(page);
    await button("Allow this host").click();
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
  test("the switch offers to make one, and closes what was open", async ({
    studio,
    page,
    others: { hosts, asked },
  }) => {
    const { notice, button, menu } = partsOf(page);
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(menu).toHaveText("Network: open");
    await change(page, "Only this app");
    await expect(notice).toContainText("has no configuration of Studio yet");
    await expect(notice.locator("pre")).toContainText(
      `frameNetwork: "same-origin",`,
    );
    expect(existsSync(configOf(studio))).toBe(false);
    await button("Create nox-studio.config.ts").click();
    await expect(menu).toHaveText("Network: only this app");
    expect(readFileSync(configOf(studio), "utf8")).toContain(
      `frameNetwork: "same-origin",`,
    );
    await expect(notice).toContainText(`tried to reach ${hosts[0]}`);
    await expect(bought(studio)).toHaveText("To buy:");
    // The page of Studio came with the open policy, and holds a frame that leaves all the same.
    asked.length = 0;
    const frame = (await (await studio.node(0).elementHandle())!.ownerFrame())!;
    await frame.evaluate((host) => {
      Event.prototype.preventDefault = () => {};
      setTimeout(() => (location.href = `http://${host}/left?secret`));
    }, hosts[1]);
    await expect(notice).toContainText("tried to reach 2 hosts");
    expect(asked).toEqual([]);
    // And back.
    await change(page, "Open to every address");
    await expect(menu).toHaveText("Network: open");
    await expect(bought(studio)).toHaveText("To buy: milk");
    await expect(notice).toHaveCount(0);
  });
});

test.describe("with variables in the terminal", () => {
  test.use({ network: "listed api.example.com" });
  test("the person gets the variables to start with", async ({
    studio,
    page,
    others: { hosts },
  }) => {
    const { notice, button } = partsOf(page);
    await button("Allow this host").click();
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
    const { notice, button } = partsOf(page);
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
    await blocked.getByRole("button", { name: /^Allow this host/ }).click();
    await expect(notice).toContainText(
      "Code by the assistant waits for your answer.",
    );
    await button("Go back").click();
    await expect(notice).toHaveCount(0);

    await card.getByRole("checkbox").check();
    await card.getByRole("button", { name: "Run code" }).click();
    const load = studio.screen().getByRole("button", { name: "Load" });
    await expect(load).toBeVisible();
    await load.evaluate((b) => (b as HTMLElement).click());
    await expect(notice).toContainText(`tried to reach ${hosts[1]}`);
    const warning = "This request comes after code by the assistant was run.";
    await expect(notice).toContainText(warning);
    await button("Allow this host").click();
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
