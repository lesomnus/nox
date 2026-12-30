import { expect, it } from "vitest";
import { withOwnTime } from "./preview";

const url = "/@fs/app/a.tsx?nox-screen";
const code = (own: string) =>
  `import.meta.hot = create("${url}");
import { Row } from "/@fs/app/row.tsx?t=1";
import * as own from "${own}";
if (0) import("${own}");`;

it("lets a module import itself as it is now, and not the version before", () => {
  for (const before of [url, "/@fs/app/a.tsx?t=17&nox-screen"]) {
    const result = { code: code(before), etag: "x", map: null };
    const now = withOwnTime(result, url, 42);
    expect(now.code).toContain(
      `import * as own from "/@fs/app/a.tsx?t=42&nox-screen"`,
    );
    // Vite calls the module by the name without a time, and the others stay.
    expect(now.code).toContain(`create("${url}")`);
    expect(now.code).toContain(`"/@fs/app/row.tsx?t=1"`);
    expect(now.etag).toBeUndefined();
  }
});

it("does the same without a query, and leaves other modules alone", () => {
  const own = (path: string) => ({ code: `import * as own from "${path}";` });
  for (const before of ["/a.tsx", "/a.tsx?t=1"])
    expect(withOwnTime(own(before), "/a.tsx", 2)).toEqual(own("/a.tsx?t=2"));
  for (const path of ["/ab.tsx?t=1", "/a_tsx?t=1", "/a.tsx?raw", "/b/a.tsx"]) {
    const other = own(path);
    expect(withOwnTime(other, "/a.tsx", 2)).toBe(other);
  }
});
