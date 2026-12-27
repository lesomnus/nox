# PageTransition

Keep the toolbar outside a stable page region. The outgoing content fades and
moves 12px in 160ms with ease-in. The incoming content fades in from the
opposite side over 200ms with ease-out. Use `"back"` to reverse the motion.
Reduced motion and browsers without typed transitions switch immediately.

## React state

```tsx
import { useState } from "react";
import { PageTransition, startPageTransition } from "@lesomnus/nox";
import "@lesomnus/nox/styles.css";

function Projects() {
  const [detail, setDetail] = useState(false);
  return (
    <>
      <button
        onClick={() =>
          void startPageTransition(detail ? "back" : "forward", () =>
            setDetail(!detail),
          )
        }
      >
        {detail ? "Back" : "Open"}
      </button>
      <PageTransition name="projects">
        {detail ? <ProjectDetails /> : <ProjectList />}
      </PageTransition>
    </>
  );
}
```

Use a synchronous state update in the callback. Load data beforehand or
render a loading state immediately. The returned promise resolves when the
animation finishes. Each mounted region needs a unique, stable CSS identifier
as its name. The default is `content`. Use `as={SkeletonGroup}` to reuse a
container that forwards style and data attributes.

## Router integration

Place the outlet inside the page region. Keep navigation, history, scroll
restoration and focus management in the application. For a router that starts
its own view transitions, pass the result of `pageTransitionTypes(direction)`
to its transition options. It returns a list of types or `false` to skip.
Use one transition owner per navigation.

For example, with TanStack Router and an application helper that returns
`"forward"`, `"back"` or `false` for a pair of locations:

```tsx
import {
  PageTransition,
  pageTransitionTypes,
  supportsPageTransition,
} from "@lesomnus/nox";

const router = createRouter({
  routeTree,
  defaultViewTransition: supportsPageTransition() && {
    types: ({ fromLocation, toLocation }) => {
      const direction = directionFor(fromLocation, toLocation);
      return direction && pageTransitionTypes(direction);
    },
  },
});

function Layout() {
  return (
    <PageTransition name="projects">
      <Outlet />
    </PageTransition>
  );
}
```

For any router with asynchronous navigation, wait for its DOM commit in
the browser's update callback. A router adapter can accept a function
that resolves once the next screen is mounted:

```ts
async function showDetail(commit: () => Promise<void>) {
  const types = pageTransitionTypes("forward");
  if (!types) return commit();
  await document.startViewTransition({ types, update: commit }).finished;
}
```

Only the named region participates in Nox page motion. Unrelated view
transitions keep their own styles.
