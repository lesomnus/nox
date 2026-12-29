// What the document of a frame loads. Nothing imports this one. Vite gives a file of a package
// another address when it is imported, and then `main.tsx` would run twice.
import "./main";
