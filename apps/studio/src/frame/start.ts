// What the document of a frame loads. Nothing imports this one. Vite gives a file of a package
// another address when it is imported, and then `main.tsx` would run twice.
// Before `react-dom`, also in what `vite/build-part.mjs` makes. There, the files that `main.tsx`
// shares with others come first, and they can import `react-dom`. A page that has loaded it already
// must not get these, so nothing else that a screen imports has them.
import "../client/light-react";
import "./hook";
import "./main";
