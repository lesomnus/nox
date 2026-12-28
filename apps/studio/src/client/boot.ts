type Boot = {
  /** The server that this document came from. */
  server: string;
  /** Loads the document again once a server can deliver it, and the edit server runs if asked. */
  failed(needsEditServer?: boolean): void;
  /** The document runs. */
  started(): void;
};
declare global {
  /** Written into the document. See `src/boot.js`. */
  var __noxBoot: Boot | undefined;
}
export const boot: Boot | undefined = globalThis.__noxBoot;
