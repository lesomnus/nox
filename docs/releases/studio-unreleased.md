# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## From page to page without a new start

Studio gave most pages of an app a new document. A server in the page, such as a payday sandbox, then started again at every address, at every way into a view, and at every way back.

- **The document goes on** between the pages that the app's router leads to, and the views and components that they use, as it does in the app. The server in the page keeps running, and so do caches and other modules.
- A file that the app does not lead to still gets a new document if it, or a screen before it, leaves something behind.
- **What is around `ScreenRouter` goes on as well** when only the path changes. Put what is slow to get around it, such as who is signed in and a catalog.

**To check in your setup:** the wrapper does not start anew any more when only the path of the address changes and the setup uses `ScreenRouter`. If something around the `ScreenRouter` keeps a part of `place.path` in a `useState`, or reads it in an effect without it as a dependency, let it follow `place`. What is inside of `ScreenRouter` starts anew as before, and so does everything after another `?query`.
