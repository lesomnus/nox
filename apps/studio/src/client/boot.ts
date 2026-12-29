type Boot = {
  /** The server that this document came from. */
  server: string;
  /** Notes that the start got this far, with the time. `tests/stall.ts` has the order. */
  step(name: string): void;
  /** The last message of a frame. */
  heard?: { type: string; file?: string; revision?: string; at: number };
  /** Loads the document again once a server can deliver it, and the edit server runs if asked. */
  failed(needsEditServer?: boolean): void;
  /** Whether the document loads again as soon as a server can deliver it. */
  leaves(): boolean;
  /** The document runs. */
  started(): void;
};
declare global {
  /** Written into the document. See `src/boot.js`. */
  var __noxBoot: Boot | undefined;
}
export const boot: Boot | undefined = globalThis.__noxBoot;
