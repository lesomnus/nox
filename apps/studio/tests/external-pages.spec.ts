import type { Page } from "@playwright/test";
import { test } from "./external";
import { expect } from "./studio";

// Pages that only get data and leave their looks to a view, below a guard that only the file of the
// router knows, as in many hand-written apps.
const router = `import type { ReactNode } from "react";
import { BrowserRouter, Outlet, Route, Routes, useParams } from "react-router-dom";
import { Old } from "./old";
import { Order } from "./pages/order";
import { Orders } from "./pages/orders";
import { Help } from "./pages/help";
import { Bill } from "./pages/bill";
import { Scan } from "./pages/scan";
import { Team } from "./pages/team";

function Shell(props: { who: string; children: ReactNode }) {
  return <><nav>{props.who}</nav>{props.children}</>;
}
function KnownId() {
  const { id = "" } = useParams();
  return /^o-/.test(id) ? <Outlet /> : <p>This is no address of an order.</p>;
}
export function App({ who }: { who: string }) {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell who={who}><Outlet /></Shell>}>
          <Route path="/orders" element={<Orders />} />
          <Route path="/bills/:id" element={<Bill />} />
          <Route path="/team" element={<Team />} />
          <Route path="/scan" element={<Scan />} />
          <Route element={<KnownId />}>
            <Route path="/orders/:id" element={<Order />} />
          </Route>
          <Route element={<Old><Outlet /></Old>}>
            <Route path="/help" element={<Help />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
`;
const files = {
  "src/router.tsx": router,
  "src/old.tsx": `import type { ReactNode } from "react";
import "./old.css";
export const Old = ({ children }: { children: ReactNode }) => <div className="old">{children}</div>;
`,
  "src/old.css": ".old { color: rgb(1, 2, 3); }\n",
  "src/pages/help.tsx": `export function Help() { return <h1>Help</h1>; }\n`,
  "src/pages/order.tsx": `import { useParams } from "react-router-dom";
export function Order() {
  const { id = "" } = useParams();
  if (!id.startsWith("o-")) throw new Error("invalid identifier " + id);
  if (id === "o-gone") throw new Error("nobody has " + id);
  return <main><h1>Order {id}</h1></main>;
}
`,
  // The view is below what loads the data, and the first component only passes something on.
  "src/live.tsx": `import type { ReactNode } from "react";
export function Live({ ids, children }: { ids: string[]; children: ReactNode }) {
  return ids.filter(Boolean).length ? <>{children}</> : null;
}
`,
  "src/pages/bill.tsx": `import { useParams } from "react-router-dom";
import { Live } from "../live.js";
import { BillView, SendView } from "./bill.view.js";
export function Bill() {
  const { id = "" } = useParams();
  return <Live ids={[id]}><BillRead id={id} /></Live>;
}
function BillRead({ id }: { id: string }) {
  if (id === "none") return <p>Nobody has this bill.</p>;
  return <BillShown bill={{ id, total: 42 }} />;
}
function BillShown({ bill }: { bill: { id: string; total: number } }) {
  return <><BillView bill={bill}><i>Paid</i></BillView>{bill.total < 0 && <SendView />}</>;
}
`,
  "src/pages/bill.view.tsx": `import type { ReactNode } from "react";
import { DetailPage, PageHeader, Text } from "@lesomnus/nox";
export function BillView({ bill, children }: { bill: { id: string; total: number }; children: ReactNode }) {
  return <DetailPage><PageHeader title={"Bill " + bill.id} /><Text>Total {bill.total}</Text>{children}</DetailPage>;
}
export function SendView() { return <p>Send</p>; }
`,
  // Tabs in a frame that knows nothing of them, below what gives the app its data.
  "src/team.tsx": `import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
const Team = createContext<{ of(id: Uint8Array): string } | null>(null);
export function useTeam() {
  const team = useContext(Team);
  if (!team) throw new Error("no team");
  return team;
}
export function TeamLive({ children }: { children: ReactNode }) {
  const [here, setHere] = useState(false);
  useEffect(() => setHere(true), []);
  return here ? <Team.Provider value={{ of: (id) => "member " + id.length }}>{children}</Team.Provider> : null;
}
`,
  "src/pages/team.tsx": `import { useState, type ReactNode } from "react";
import { useTeam } from "../team";
import { TeamView } from "./team.view";
import { MembersView } from "./members.view";
import { RolesView } from "./roles.view";
export function Team() {
  const [tab, setTab] = useState("members");
  return (
    <TeamView onTab={setTab}>
      {tab === "members" && <Members id={new Uint8Array([1, 2, 3])} icon={<svg aria-label="Live avatar" />} />}
      {tab === "roles" && <RolesView />}
    </TeamView>
  );
}
function Members({ id, icon }: { id: Uint8Array; icon: ReactNode }) {
  const team = useTeam();
  return <>{icon}<MembersView who={team.of(id)} /></>;
}
`,
  "src/pages/team.view.tsx": `import type { ReactNode } from "react";
import { DetailPage, PageHeader } from "@lesomnus/nox";
export function TeamView({ onTab, children }: { onTab: (tab: string) => void; children: ReactNode }) {
  return (
    <DetailPage>
      <PageHeader title="Team" />
      <button onClick={() => onTab("roles")}>Roles</button>
      <section>{children}</section>
    </DetailPage>
  );
}
`,
  "src/pages/members.view.tsx": `import { Text } from "@lesomnus/nox";
export const MembersView = ({ who }: { who: string }) => (
  <div>
    <Text>Everybody</Text>
    <Text>{who}</Text>
  </div>
);
`,
  "src/pages/roles.view.tsx": `export const RolesView = () => <p>Roles</p>;
`,
  "src/pages/scan.tsx": `import { useEffect, useRef, useState } from "react";
export function Scan() {
  const video = useRef<HTMLVideoElement>(null);
  const [said, say] = useState("");
  useEffect(() => {
    navigator.mediaDevices.getUserMedia({ video: true }).then(async (stream) => {
      video.current!.srcObject = stream;
      await video.current!.play();
      say("on");
    }, (e) => say("refused: " + e.name));
  }, []);
  return <main><h1>Scan</h1><video ref={video} muted /><p>{said}</p></main>;
}
`,
  "src/pages/orders.tsx": `import { useState } from "react";
import OrdersView from "./orders.view.js";
export function Orders() {
  const [picked, pick] = useState("");
  const [orders] = useState(() => [{ id: "o-1", total: 12 }, { id: "o-2", total: 30 }]);
  return <><OrdersView title="Live orders" orders={orders} picked={picked} onPick={pick} /></>;
}
`,
  "src/pages/orders.view.tsx": `import { DetailPage, PageHeader } from "@lesomnus/nox";
export type OrdersViewProps = {
  title: string;
  orders: { id: string; total: number; state?: "open" | "paid" }[];
  picked: string;
  onPick: (id: string) => void;
};
export default function OrdersView({ title, orders, picked, onPick }: OrdersViewProps) {
  return (
    <DetailPage>
      <PageHeader title={title} />
      <h2>All of them</h2>
      <ul>
        {orders.map((o) => (
          <li key={o.id} aria-current={o.id === picked}>
            <button onClick={() => onPick(o.id)}>{o.id}: {o.total}</button>
          </li>
        ))}
      </ul>
    </DetailPage>
  );
}
`,
  "studio/setup.tsx": `import { useState, type ReactNode } from "react";
import { defineSetup } from "@lesomnus/nox-studio";
import { ScreenRouter } from "@lesomnus/nox-studio/react-router";
import { TeamLive } from "../src/team";
let starts = 0;
function Session({ children }: { children: ReactNode }) {
  const [start] = useState(() => ++starts);
  return <div data-session={start} style={{ display: "contents" }}>{children}</div>;
}
export default defineSetup({
  componentExamples: {
    "src/pages/team.tsx#Members": {
      id: new Uint8Array([1]),
      icon: <svg aria-label="Example avatar" />,
    },
  },
  wrapper: ({ children, place }) => (
    <Session>
      <ScreenRouter place={place}>{place.route ? <TeamLive>{children}</TeamLive> : children}</ScreenRouter>
    </Session>
  ),
  shell: ({ children }: { children: ReactNode }) => <><nav>Ada</nav>{children}</>,
});
`,
  "nox-studio.config.ts": `export default { screens: "src/pages/*.tsx", screen: "src/pages/orders.tsx", setup: "studio/setup.tsx" };\n`,
};
test.use({
  example: { name: "studio-sandbox", screen: "src/pages/orders.tsx", files },
});

async function openAddress(page: Page, address: string) {
  await page.keyboard.press("Control+o");
  const find = page.getByRole("dialog", { name: "Open file" });
  await find.getByRole("combobox").fill(address);
  await expect(
    find.getByRole("option", { name: address, exact: false }),
  ).toHaveCount(1);
  await page.keyboard.press("Enter");
}

test("a page is inside of the guards and layouts that its route has", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  const go = async (address: string) => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await find.getByRole("combobox").fill(address);
    await expect(
      find.getByRole("option", { name: address, exact: false }),
    ).toHaveCount(1);
    await page.keyboard.press("Enter");
  };
  await expect(screen).toContainText("Live orders");
  const session = screen.locator("[data-session]");
  const first = (await session.getAttribute("data-session"))!;
  await go("/orders/1");
  await expect(screen).toHaveText("This is no address of an order.");
  await expect(page.locator(".problem-notice")).toHaveCount(0);
  const address = page.getByRole("textbox", { name: "Address of the screen" });
  await address.fill("/orders/o-7");
  await address.press("Enter");
  await expect(screen.getByRole("heading")).toHaveText("Order o-7");
  await expect(screen.getByRole("navigation")).toHaveCount(0);
  // As in the app, what is around the router goes on.
  await expect(session).toHaveAttribute("data-session", first);
  // The text belongs to the switch.
  await page.getByText("With the app around it").first().click();
  await expect(screen.getByRole("navigation")).toHaveText("Ada");
  await expect(screen.getByRole("heading")).toHaveText("Order o-7");
  await go("/help");
  await expect(screen.locator(".old h1")).toHaveCSS("color", "rgb(1, 2, 3)");
  await page.getByText("With the app around it").first().click();
  await expect(screen.getByRole("navigation")).toHaveCount(0);
  await expect(screen.locator(".old h1")).toHaveText("Help");
  await go("/orders");
  await expect(screen).toContainText("Live orders");
});

test("a page that throws in one window does not trouble another one", async ({
  studio,
}) => {
  const { page } = studio;
  const problem = page.locator(".problem-notice");
  const other = await page.context().newPage();
  await other.goto(page.url());
  const go = async (p: typeof page, address: string) => {
    await p.keyboard.press("Control+o");
    await p
      .getByRole("dialog", { name: "Open file" })
      .getByRole("combobox")
      .fill(address);
    await expect(
      p.getByRole("option", { name: address, exact: false }),
    ).toHaveCount(1);
    await p.keyboard.press("Enter");
  };
  await go(page, "/orders/o-1");
  const heading = studio
    .screen()
    .locator("#root")
    .getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Order o-1");
  await go(other, "/orders/o-gone");
  await expect(other.locator(".problem-notice")).toContainText(
    "nobody has o-gone",
  );
  await expect(problem).toHaveCount(0);
  await expect(page.locator(".studio-status")).not.toContainText("problem");
  // And in the same window, once another address works.
  const address = other.getByRole("textbox", { name: "Address of the screen" });
  await address.fill("/orders/o-2");
  await address.press("Enter");
  await expect(other.locator(".problem-notice")).toHaveCount(0);
  await other.close();
});

test("a page leads to its view, which keeps the data of the page", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  await expect(screen).toContainText("Live orders");
  const kept = studio.screen().locator("body[data-kept]");
  await studio
    .screen()
    .locator("body")
    .evaluate((body) => body.setAttribute("data-kept", ""));
  // The heading is that of the view.
  await page.getByRole("button", { name: /Issue/ }).first().click();
  await expect(page.getByText("no main heading")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit OrdersView" }).click();
  const path = page.getByRole("navigation", { name: /component/i });
  await expect(path).toContainText("OrdersView");
  await expect(screen).toContainText("Live orders");
  await expect(screen.getByRole("button")).toHaveText(["o-1: 12", "o-2: 30"]);
  await expect(page.getByText("no main heading")).toHaveCount(0);
  await expect(page.getByText("past the right edge")).toHaveCount(0);
  await path.getByRole("button", { name: "orders" }).first().click();
  // The app has all of them in one document, so nothing that runs in it starts again.
  await expect(kept).toHaveCount(1);
  // The use of it is selected again.
  await expect(
    page.getByRole("button", { name: "Edit component" }),
  ).toBeVisible();
  // A double click means nothing before the page has its layout again.
  await expect(studio.selection()).toBeVisible();

  // The same by a double click, and from the list of files.
  // Out of the view, and out of the fragment around it.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Edit OrdersView" }),
  ).toBeVisible();
  await studio.click(screen.getByRole("listitem").first(), { clickCount: 2 });
  await expect(path).toContainText("OrdersView");
  const openView = async () => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await find.getByRole("combobox").fill("orders.view");
    await page.keyboard.press("Enter");
  };
  const rows = screen.getByRole("button");
  // Also for somebody who is faster than the way back, or than the page on the canvas.
  await path.getByRole("button", { name: "orders" }).first().click();
  await openView();
  await expect(path).toContainText("OrdersView");
  await expect(rows).toHaveText(["o-1: 12", "o-2: 30"]);
  await openView();
  await expect(rows).toHaveText(["o-1: 12", "o-2: 30"]);
  await page.route(/nox-screen/, async (route) => {
    await new Promise((done) => setTimeout(done, 1000));
    await route.continue();
  });
  await path.getByRole("button", { name: "orders" }).first().click();
  await expect(path).toHaveCount(0);
  // What the page showed is still there until the view has loaded.
  const came = page.waitForResponse(/orders\.view\.tsx\?.*nox-screen/);
  await openView();
  await expect(path).toContainText("OrdersView");
  await came;
  await studio.loaded();
  await expect(rows).toHaveText(["o-1: 12", "o-2: 30"]);
});

test("a page leads to a view that is deep in its file", async ({ studio }) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  const go = async (address: string) => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await find.getByRole("combobox").fill(address);
    await expect(
      find.getByRole("option", { name: address, exact: false }),
    ).toHaveCount(1);
    await page.keyboard.press("Enter");
  };
  const path = page.getByRole("navigation", { name: "Open component" });
  const edit = page.getByRole("button", { name: /^Edit / });
  await go("/bills/none");
  await expect(screen).toHaveText("Nobody has this bill.");
  // Neither what waits for the data nor a view that is not there.
  await expect(edit).toHaveCount(0);
  await go("/bills/b-3");
  await expect(edit).toHaveText("Edit BillView");
  await edit.click();
  await expect(path).toContainText("BillView");
  await expect(screen).toContainText("Total 42");
  await expect(screen.getByText("Paid")).toBeVisible();
  await expect(page.locator(".problem-notice")).toHaveCount(0);

  await path.getByRole("button", { name: "Close component" }).click();
  await expect(path).toHaveCount(0);
  await expect(screen).toContainText("Total 42");
  await expect(edit).toHaveText("Edit BillView");
  await studio.click(screen.getByText("Total 42"), { clickCount: 2 });
  await expect(path).toContainText("BillView");
  await expect(screen).toContainText("Total 42");
});

test("a view without examples says so, and gets some from its types", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  const open = async (name: string) => {
    await page.keyboard.press("Control+o");
    const find = page.getByRole("dialog", { name: "Open file" });
    await find.getByRole("combobox").fill(name);
    await page.keyboard.press("Enter");
  };
  await open("help");
  await expect(screen).toHaveText("Help");
  await open("orders.view");
  const notice = page.locator(".problem-notice");
  await expect(notice).toContainText(
    "orders.view.tsx needs example properties",
  );
  await expect(notice).toContainText("title, orders, picked");
  await expect(notice).not.toContainText("undefined");
  await expect(
    notice.getByRole("button", { name: "Show it in orders" }),
  ).toBeVisible();
  await notice.getByRole("button", { name: "Give examples…" }).click();
  const dialog = page.getByRole("dialog", { name: "Preview states" });
  const text = dialog.getByRole("textbox", { name: "Props as JSON" });
  expect(JSON.parse(await text.inputValue())).toEqual({
    title: "Title",
    orders: [{ id: "Id", total: 1 }],
    picked: "Picked",
  });
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(screen.getByRole("button")).toHaveText("Id: 1");
  await expect(notice).toHaveCount(0);
  // The function that the types want does nothing.
  await page.getByRole("radio", { name: "Preview" }).check();
  await screen.getByRole("button").click();
  await expect(notice).toHaveCount(0);
});

test("every view of a page is one click away, and from one view to the next", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  const path = page.getByRole("navigation", { name: "Open component" });
  const edit = (name: string) =>
    page.getByRole("button", { name: `Edit ${name}` });
  await openAddress(page, "/team");
  await expect(screen).toContainText("member 3");
  await expect(edit("TeamView")).toBeVisible();
  await expect(edit("RolesView")).toHaveCount(0);
  await edit("MembersView").click();
  await expect(path).toContainText("MembersView");
  await expect(screen).toHaveText("Everybodymember 3");
  await edit("TeamView").click();
  await expect(path).toContainText("TeamView");
  await expect(screen).toContainText("Roles");
  await edit("MembersView").click();
  await expect(path).toContainText("MembersView");
  await expect(screen).toHaveText("Everybodymember 3");

  // A double click goes into the one below the pointer.
  await path.getByRole("button", { name: "Close component" }).click();
  await expect(edit("TeamView")).toBeVisible();
  // The view is on the canvas until the page has its data again.
  await expect(screen.getByRole("button", { name: "Roles" })).toBeVisible();
  await expect(screen).toContainText("member 3");
  await studio.loaded();
  await studio.click(screen.getByText("Everybody"), { clickCount: 2 });
  await expect(path).toContainText("MembersView");
});

test("a part of a page has what the page gets from the app", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  await openAddress(page, "/team");
  await expect(screen).toContainText("member 3");
  // It has the icon inside, so the button that folds it comes first.
  await page.getByRole("treeitem", { name: /^Collapse Members\b/ }).click();
  const kept = studio.screen().locator("body[data-kept]");
  await studio
    .screen()
    .locator("body")
    .evaluate((body) => body.setAttribute("data-kept", ""));
  await page.getByRole("button", { name: "Edit component" }).click();
  await expect(
    page.getByRole("navigation", { name: "Open component" }),
  ).toContainText("Members");
  await expect(screen).toHaveText("Everybodymember 3");
  await expect(screen.getByLabel("Live avatar")).toHaveCount(1);
  await expect(screen.getByLabel("Example avatar")).toHaveCount(0);
  // From one component to the next in the same document, and back.
  await page.getByRole("treeitem", { name: /^MembersView\b/ }).click();
  await page.getByRole("button", { name: "Edit component" }).click();
  await expect(screen.getByLabel("Live avatar")).toHaveCount(0);
  await expect(screen).toHaveText("Everybodymember 3");
  await page
    .getByRole("navigation", { name: "Open component" })
    .getByRole("button", { name: "Members", exact: true })
    .click();
  await expect(screen.getByLabel("Live avatar")).toHaveCount(1);
  await expect(screen).toHaveText("Everybodymember 3");
  await expect(kept).toHaveCount(1);
  // The new frame keeps the selected id and takes the lost JSX from the setup.
  await page.reload();
  await expect(screen).toHaveText("Everybodymember 3");
  await expect(screen.getByLabel("Example avatar")).toHaveCount(1);
  await expect(screen.getByLabel("Live avatar")).toHaveCount(0);
  await expect(kept).toHaveCount(0);
  await expect(page.locator(".problem-notice")).toHaveCount(0);
});

test("a page that wants the camera gets a picture of none", async ({
  studio,
}) => {
  const { page } = studio;
  const screen = studio.screen().locator("#root");
  await openAddress(page, "/scan");
  await expect(screen).toContainText("on");
  await expect
    .poll(() =>
      screen
        .locator("video")
        .evaluate((video: HTMLVideoElement) => video.videoWidth),
    )
    .toBe(640);
});
