import { beforeEach, expect, it, vi } from "vitest";

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.resetModules();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, text: string) => void stored.set(key, text),
    removeItem: (key: string) => void stored.delete(key),
  });
});
/** What a new document of the frame has of the properties. */
async function afterReload(props: Record<string, unknown>) {
  (await import("./given")).keepProps("use", props);
  vi.resetModules();
  return (await import("./given")).propsOf("use");
}

it("keeps values that JSON does not have", async () => {
  const props = {
    id: new Uint8Array([1, 2]),
    count: 12n,
    at: new Date(5),
    names: new Map([["a", new Set([1])]]),
  };
  expect(await afterReload(props)).toEqual(props);
});

it("leaves out only what it cannot write down", async () => {
  const method: Record<string, unknown> = { name: "watch" };
  method.parent = { methods: [method] };
  const ids = [new Uint8Array([7])];
  expect(await afterReload({ method, long: "x".repeat(300_000), ids })).toEqual(
    { ids },
  );
  expect(await afterReload({ method })).toBeUndefined();
});

it("keeps live props and uses examples for missing props and lost slots", async () => {
  const { keepProps, propsOf } = await import("./given");
  const props = {
    alias: "admin",
    icon: <b>Live</b>,
    onClick: vi.fn(),
    selected: false,
    title: null,
  };
  const examples = {
    alias: "example",
    icon: <b>Example</b>,
    onClick: vi.fn(),
    selected: true,
    title: "Example",
    size: 32,
  };
  keepProps("use", props);
  expect(propsOf("use", examples)).toEqual({ ...props, size: 32 });
  expect(propsOf("another", examples)).toEqual(examples);
  vi.resetModules();
  const restored = (await import("./given")).propsOf;
  const next = restored("use", examples);
  expect(next).toEqual({
    ...props,
    size: 32,
    icon: examples.icon,
    onClick: examples.onClick,
  });
  expect(next?.icon).toBe(examples.icon);
  expect(restored("use")?.icon).toMatchObject({ props: { name: "icon" } });
  expect(restored("use")?.onClick).toBeTypeOf("function");
  expect(stored.get("nox-given:use")).not.toContain("Example");
});
