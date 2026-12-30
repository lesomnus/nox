import type { Usage } from "../client/chat";

/** What an answer cost, in words. Somebody with a login pays for a plan and not for this. */
export function costOf({ cost, plan }: Pick<Usage, "cost" | "plan">) {
  if (cost === undefined) return undefined;
  const sum = cost < 0.01 ? "under $0.01" : `about $${cost.toFixed(2)}`;
  return plan ? `${sum} at API prices` : sum;
}
