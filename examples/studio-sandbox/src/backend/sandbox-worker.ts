/// <reference lib="webworker" />
// The server of the app, for a page without one. It has its data in the private files of the
// origin, so the next page goes on with them. `sandbox.ts` sees to it that there is only one.
import type { Answer, Ask, Asset } from "./protocol";

type Data = { starts: number; last: number; assets: Asset[] };
const seed: Data = {
  starts: 0,
  last: 0,
  assets: ["Laptop", "Projector", "Label printer", "Camera"].map((name, i) => ({
    id: `a-${i + 1}`,
    name,
    place: ["Seoul", "Busan"][i % 2],
  })),
};

/** The page that had them before can still be closing. */
async function openFile() {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle("stock.json", { create: true });
  for (;;)
    try {
      return await handle.createSyncAccessHandle();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

const file = await openFile();
const before = new Uint8Array(file.getSize());
file.read(before, { at: 0 });
const text = new TextDecoder().decode(before);
const data: Data = text ? JSON.parse(text) : seed;
function save() {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  file.truncate(0);
  file.write(bytes, { at: 0 });
  file.flush();
}

// Counts the changes, in memory that threads could share.
const memory = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
const { instance } = await WebAssembly.instantiateStreaming(
  fetch("/sandbox.wasm"),
  { env: { memory } },
);
const next = instance.exports.next as (address: number) => number;
new Int32Array(memory.buffer)[0] = data.last;
data.starts++;
save();

function answer({ method, input, as }: Ask): unknown {
  switch (method) {
    case "session":
      return { name: as || "Ada", starts: data.starts, changes: data.last };
    case "assets":
      return data.assets;
    case "asset": {
      const asset = data.assets.find(({ id }) => id === input.id);
      if (!asset) throw new Error("There is no such asset.");
      return asset;
    }
    case "rename": {
      const asset = data.assets.find(({ id }) => id === input.id);
      if (!asset) throw new Error("There is no such asset.");
      asset.name = String(input.name);
      data.last = next(0);
      save();
      return asset;
    }
    default:
      throw new Error(`The sandbox has no ${method}.`);
  }
}
self.onmessage = ({ data: ask }: MessageEvent<Ask>) => {
  let said: Answer;
  try {
    said = { id: ask.id, value: answer(ask) };
  } catch (e) {
    said = { id: ask.id, error: (e as Error).message };
  }
  self.postMessage(said);
};
self.postMessage({ ready: true });
