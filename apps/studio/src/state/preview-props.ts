import { getState, setState } from "./store";

const PATH = "/__nox/preview-props";
/** What was typed before, for every screen of the workspace. */
export async function loadPreviewProps() {
  const answer = await fetch(PATH);
  if (answer.ok) setState({ previewProps: await answer.json() });
}
/** Passes other properties to a screen. An empty object stops it. */
export async function savePreviewProps(
  path: string,
  props: Record<string, unknown>,
) {
  const given = Object.keys(props).length ? props : null;
  const answer = await fetch(PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, props: given }),
  });
  if (!answer.ok)
    throw new Error((await answer.text()) || "The properties were not saved.");
  const { [path]: _, ...others } = getState().previewProps;
  setState({ previewProps: given ? { ...others, [path]: given } : others });
}
