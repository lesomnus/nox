import type { Call } from "./protocol";

/** Calls the real server. The browser sends the cookie of the session along. */
export const http: Call = async (method, input = {}) => {
  const answer = await fetch(`/api/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!answer.ok) throw new Error(await answer.text());
  return answer.json();
};
