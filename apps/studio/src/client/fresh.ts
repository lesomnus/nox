/**
 * Reloads the page if the screen changed while the page was loading. Vite cannot send that
 * change, because the page was not connected yet.
 */
export async function keepFresh(rendered: () => string) {
  const stale = async () => {
    const response = await fetch("/__nox/screen");
    const { revision }: { revision: string } = await response.json();
    return revision !== rendered();
  };
  if (!(await stale())) return;
  // The change may just be on its way.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  if (await stale()) location.reload();
}
