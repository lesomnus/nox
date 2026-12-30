/*
 * Keeps what React hands to its developer tools. Import this before anything that imports
 * `react-dom`. Fast Refresh has put the hook there already.
 */
/** Shows a component with another property until its parent renders it again. */
type OverrideProps = (
  fiber: object,
  path: (string | number)[],
  value: unknown,
) => void;
type Hook = {
  inject?: (renderer: { overrideProps?: OverrideProps | null }) => unknown;
};

let found: OverrideProps | undefined;
const hook = (globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: Hook })
  .__REACT_DEVTOOLS_GLOBAL_HOOK__;
if (hook?.inject) {
  const { inject } = hook;
  hook.inject = function (renderer) {
    found ??= renderer.overrideProps ?? undefined;
    return inject.call(this, renderer);
  };
}
export const overrideProps = () => found;
