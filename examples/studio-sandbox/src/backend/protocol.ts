export type Asset = { id: string; name: string; place: string };
export type Session = { name: string; starts?: number; changes?: number };
export type Input = Record<string, string>;
export type Ask = { id: string; method: string; input: Input; as: string };
export type Answer = { id: string; value?: unknown; error?: string };
/** How the pages reach a server, whichever it is. */
export type Call = <T>(method: string, input?: Input) => Promise<T>;
