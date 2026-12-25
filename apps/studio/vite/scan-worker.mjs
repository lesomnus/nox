// Reads the types of the app beside the thread that serves it, because that takes seconds.
import { parentPort, workerData } from "node:worker_threads";
import { load } from "./load.mjs";

const loading = load(new URL("./scan.ts", import.meta.url)).then(
  ({ Scanner }) => new Scanner(workerData.root),
);
let turn = Promise.resolve();
parentPort.on("message", ({ id, request, moved }) => {
  turn = turn
    .then(async () => (await loading).scan(request, moved))
    .then(
      (scanned) => parentPort.postMessage({ id, scanned }),
      (e) => parentPort.postMessage({ id, error: String(e?.message ?? e) }),
    );
});
