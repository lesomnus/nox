# Nox Studio

Studio shows a running React screen on a canvas and writes what you change into the screen's TSX file.

![The Studio canvas with a selected Stack, the layer tree and its properties](docs/studio.png)

New here? The [guide](docs/guide.md) shows how to design a screen, with pictures. This page has the details.

Run `npm ci` and `npm run dev:studio` at the repository root. This also builds and starts the edit server, which needs [Rust](https://rustup.rs). The first build takes a few minutes. Open the local URL printed by Vite (normally http://127.0.0.1:6010). `npm run dev:studio -- --port 6020` takes another port. The example edits **apps/studio/fixtures/profile.tsx on disk**. Use a clean working tree or a copy of the file when experimenting.

## Editing

Press `?` for every shortcut, or Ctrl/Cmd+/ to find any command, component or screen by name.

- **Canvas** — Scroll, hold Space and drag, or drag with the middle button to pan. Space does that wherever you clicked last. Only while you type a text it is a space, and a number that is not saved yet is saved first. Ctrl/Cmd+scroll zooms at the pointer. Drag the frame's right edge or pick 320, 480 or 960 to test the screen at another width. Shift+1 fits everything and Shift+2 the selection. A screen that is too tall to fit opens at its top. The frame you work in stays in view when its width changes. **Compare widths** shows all of them side by side. Each frame runs the same screen in a viewport of that width, with its own state, and you can select and edit in any of them. The sun in the toolbar has a theme for Studio and one for the screen. Rulers measure from the frame you work in and mark the selection. Shift+R hides them, and Ctrl/Cmd+\ hides everything but the canvas.
- **Select** — Click an element, double-click to go inside it or right into a text, press Esc for its parent and Tab for its next sibling. After the last sibling, Tab goes on to the next control of the page. Ctrl/Cmd+click selects the innermost element. Hold Alt and hover to measure distances. Colored outlines show what other windows and agents have selected. Shift+click adds an element, and so does dragging a rectangle from an empty part of the canvas. In Layers, Shift takes a range and Ctrl/Cmd a single row. Enter selects the children.
- **Several layers** — The inspector shows the properties they share, with **Mixed** where they differ. A change, a drag, Delete, Duplicate or Shift+A applies to all of them as one step.
- **Change** — Drag the selection's handles, the hatched gap and padding regions, or a property label. Arrow keys change a number by 1, or 10 with Shift. A token stays a token until you choose `px` or type a number, and a field also takes a token name, a CSS value such as `50%` or simple math such as `24*2`. Enter saves and gives the keyboard back to the canvas, and Tab goes to the next field. Studio says why it does not take a value, and Esc then puts the old one back. Around a small element the handles are outside of it at every zoom, so that a drag inside always moves it. They get thinner as the element gets smaller on the screen, and one that is too small to resize has none, so that its neighbors can still be selected. Where there is a padding, only the edge itself is about the size. The running app follows a drag, but nothing is written until you release or press Enter, and Esc cancels. Clear a field and press Enter, or use the `×` next to its label, to remove the property. A field that is left empty keeps its value. After a dialog or a menu closes, the keyboard belongs to the canvas again, unless you came from a text field or opened the menu with the keyboard.
- **Text** — Press Enter on a text, or double-click it, to type on the canvas. The editor grows with the text. Enter, Esc and a click elsewhere save it, as in Figma, and Ctrl/Cmd+Z takes it back. Text between code or other elements is edited piece by piece, and the inspector shows what stands between the pieces.
- **Snap** — A size snaps to the parent and to its siblings, and an offset to the edges and the middle of its Layer. Red lines show what it meets. Gaps and padding snap to the spacing tokens and to spacing elsewhere on the screen, which is marked while it is equal. A drag writes pixels, and holding Shift writes the token next to the pointer. A token stays a token. Ctrl/Cmd turns snapping off.
- **Padding** — One value for all sides, one per axis, or one per side. The buttons next to **Sides** switch. Going back to fewer values keeps those of the left and the top. A region on the canvas starts from what the element has and writes where that comes from, which can be `style` or a class. Of a value for several sides, such as `8px 24px`, only the dragged one changes, and the inspector has a field for each. A gap works the same. The primitives have no margin: the `gap` of the container puts space between elements.
- **Size** — Each axis is Fixed, Hug or Fill. Colors come from the theme or the picker, and a border such as `2px dashed brand` can use them too. Less common properties are under **More**.
- **Responsive** — **Breakpoints** in the inspector lists the `below` rules. Add or remove one, and change its width and what it overrides. Grid tracks can be edited one by one. While you work in a frame of **Compare widths** that is narrow enough for a rule, **Applies to** says whether a change is for every width or only below that one.
- **Rows** — An element inside `.map` has the badge **Repeated**, with their number. Studio asks once per session before the first change, because it shows in every copy.
- **Components of the app** — On a screen, an instance is one layer, whether this file or another one declares it. Its properties and what is passed into it are edited there, and its inside is not. **Edit component**, or Enter, opens the component by itself, with the properties of that instance and inside the providers of the app. The bar above the canvas leads back and says how many places use it, and so does Esc once its outermost layer is selected, wherever the keyboard is. A file that only has a component of a screen opens the same way and is not in the list of screens. Layers and the canvas mark where the component shows what a use passes into it. If the open component goes away, for example with Undo, Studio goes back to the screen. A component cannot be put into one that it contains, also through others, and Studio names the way. A loop that is in the files already is stopped and reported in place of the canvas. **Create component…** in the menu of a right click makes one of the selected siblings, in a new file next to the screen or in the same file. Comments and conditions between them go along. What they use of the screen becomes properties, and a handler such as `onClick={() => setCount(0)}` stays on the screen as one. Studio refuses what it cannot pass on soundly, such as a value whose type it cannot work out, and says why. **Make a property…** in an open component gives it a prop for a text, a value or the children of an element, with a default of what is there now, so that no use changes. It needs a function with the type of its props in the same file, or one that takes none yet, also in `memo` or `forwardRef`. If others use that type as well, only this component gets more.
- **HTML and own components** — Elements of HTML are layers like the others. The inspector has their text, common attributes, `className` and the members of a static `style`, and the rules of the CSS Module or the plain CSS that the class comes from. If the project uses Tailwind, classes are chips, and an experimental setting writes values as classes. A component that the app imports has the properties its types name. See [package/README.md](package/README.md).
- **Arrange** — Drag an element on the canvas or in Layers to reorder it or to move it into another container. On the canvas, the edges of a container mean next to it. To go into one that has content, hold still over its middle until the bar in the label is full, which takes almost a second, or hold Ctrl/Cmd. Moving across a container never goes inside. The label and the app always show the same place. Arrow keys, or Ctrl/Cmd+`[` and `]`, move the selection by one place per press. In Layers, the middle of a row means inside and its edges mean next to it. Drag from Components, or press `/`, to insert into the selected container or next to another selection. What does not belong there goes into the nearest container around it that takes it, and the dialog says which one that is. What fits nowhere says why, and Enter never picks something else instead. The finder has the usual elements of HTML as well, such as `<section>` and `<ul>`. The app shows the new layout before you release, and a line marks the place until then. A closed dialog opens while something is dragged into it in Layers. Near the pointer, the dots beside a selected container insert between its children, and an empty container offers **Add**. T inserts a Text and starts typing, and one undo takes both back. F and R draw a Stack and a Box in the container under the pointer. Shift+A or Ctrl/Cmd+G wraps the selection in a Stack that keeps its layout, with the direction, the gap and the alignment it has now, and Ctrl/Cmd+Shift+G or Ctrl/Cmd+Backspace unwraps it, also in a property. A container that has to stay says why. Ctrl/Cmd+A selects the siblings of the selection, or the outermost layers. It never selects the text of the interface, which only the Code panel, the chat and messages let you do. Ctrl/Cmd+D duplicates the selection and Delete removes it. Nothing is selected afterwards, except in Layers, where the next sibling is. **Change component** turns a Stack, Grid or Box into another and keeps the properties both have. A right click offers all of this. A container that cannot hold a component says why. A new Dialog or Drawer has a title and content, is selected and is shown while designing.
- **Tables** — A new Table has a header and three rows with three columns. With a table or anything in it selected, **Table** in the inspector and in the menu of a right click adds and removes rows and columns, and every row keeps as many cells as the others. This works for `<table>` too, and each is one undo step.
- **Name** — Double-click a row in Layers, press F2 or Ctrl/Cmd+R, or choose **Rename** in the menu to name a layer. Layers, its search, the inspector, the canvas, History and the assistant use the name. It is written as `data-nox-name`, which the app ignores. An empty name removes it.
- **Copy** — Ctrl/Cmd+C, X and V copy layers as TSX, so they can go to another screen or into an editor. Alt+drag places a copy. A copy on the same screen keeps its code. From elsewhere, only Nox components and components of the app with fixed values are pasted, and other text becomes a Text. Studio adds the imports, and says so if a component is not exported from its file.
- **Check** — Issues in the status bar counts missing labels and alternative text, unconnected handlers, inputs that are announced as something else than their label, a page without an `h1`, nesting problems, unused imports and IDs that are used twice. Most have a button that fixes them. Deleting the last use of a Nox component also removes its import.
- **Behavior** — A new Switch or Dialog has no state, so nothing happens when you use it. **Add state** in the inspector shows the lines it adds to the component, and writes them after **Apply**. The **Interaction** of a Button opens or toggles something on this screen, or goes to an address. Each is one undo step. If the shape of the code does not allow it, such as in a list, Studio says why and changes nothing.
- **New screen** — The menu of the screen, Ctrl/Cmd+O and Ctrl/Cmd+/ offer **New screen…**, and so does the `+` next to **Screens** above the layers. It writes a file with a blank Stack, a form, a list or a dashboard into a folder of the project, in the format of the app, and opens it. A name such as “QA Settings” becomes the file `qa-settings.tsx`. A screen that returns nothing offers the same templates, and takes components as any other.
- **Use the app** — Hold Ctrl/Cmd+Alt over the canvas to click and type in the app without leaving Design. Press P or Ctrl/Cmd+E for Preview, which hides the editor, and Ctrl/Cmd+E to return. V returns as well, but only while the app does not have the keyboard: single letters belong to the app once you click in it. The app keeps its state while you edit, as with React Fast Refresh. It starts over if the file exports something besides components, or if the hooks of a component change. A link or a form that would leave the screen does nothing, and Studio shows where it goes.
- **Dialogs and menus** — A Dialog, Drawer, ValueMenu or DatePicker has an eye in Layers, and **Show while designing** in its menu. It keeps that component open in Design so that you can select and edit what is inside. The file does not change, and the app decides again in Preview.
- **Problems** — If the file has a syntax error or the screen throws, the canvas keeps the last version that worked. The errors are listed with their lines, and a click opens the line in the Code panel. An import of something that a module does not export is named with its file and line. If the screen needs properties, **Preview states…** takes them as JSON. They stay in the state directory.

One drag is one undo step. Undo waits for an edit that is still being saved, and takes back only what this window did, or an AI agent on its behalf. The keys and the toolbar stay in the open file, and its latest step goes first. A step that changed other files as well takes back all of them, and a message names them. When the open file has no step left, or its step has to wait for a later one in another file, Studio names that step and offers to open its file and take it back. If the file was saved outside Studio, Studio says that the step cannot be undone, and stops. If another window changed the same layer since, Studio says so, and offers **Undo anyway** if both changes fit together.

Windows are called Window 1, Window 2 and so on, and an AI session has the name of its agent and chat. While others are here, the status bar lists them with their colors. The one that is changing the file is bold, and a dot in Layers marks what each has selected. A window that closes in the middle of a drag gives the file back within 2 seconds.

If the file changes in another editor, Studio shows the new version, ends a drag and keeps your selection. An edit that started from the old version is still made if its layer is the same as before, and is rejected if somebody changed that layer. A text that you are typing on the canvas stays open. If its layer changed or is gone, Studio says so and lets you copy your text or use it anyway.

History in the status bar, or `H`, lists what was saved, newest first. A drag, an edit and a whole request to the assistant are one entry each. Open an entry for the changes per file and the code. Its Undo and Redo take back or repeat the entry with all its files, also if none of them is open. If a file is saved outside Studio, the entries that contain it cannot be undone any more and say so.

One session edits a file at a time. A window has the file during a drag, until an edit is saved, and while an agent works on its request. In every other window the toolbar says who is editing meanwhile, and selecting, zooming and Preview still work. A choice in the inspector, such as an option or a switch, is shown with the word **Waits** and saved once the file is free. If that takes longer than four seconds, Studio drops it and says so, and the controls are disabled until then. They are at once while an agent has the file. The field that you are typing in stays open. What you typed is saved once the file is free, unless somebody changed the same layer, and Studio says so then. Opening another screen does not change that. Esc takes it back until then. If the field goes away because its layer did, your next keys change nothing until you click somewhere or press Esc.

**Disconnected** — While Studio cannot reach its server, a notice covers the canvas and says how many changes are not saved yet. Values that you type or choose in Properties are kept. They are saved in order once the server is back, also if the page loads again meanwhile. If the file was saved elsewhere in that time, each value goes into the new version, as long as its element is still there and nobody changed the same property or text. A notice lists the layer, the property and the value of the others, says how many were saved, and has **Copy**. It stays until somebody closes it. Everything else has to wait and changes nothing: deleting, duplicating, inserting, moving, cutting, pasting, drags, undo and values in style sheets.

**Panels** — Drag the edge of a side panel to resize it, or hide it with the button in its corner. Properties and Assistant are tabs. The button above them shows them side by side where the window has room. The canvas always keeps at least 320 px, and a narrow window has the rest of the toolbar in a menu.

Zoom, frame widths, panel sizes and the selection are kept in this browser's localStorage. They are never written to the product. Every window shows its own screen, also after a reload and when you restart Studio. A new window starts with the screen that was opened last. If a screen opens or the page loads again while you type in a field, that text is not saved, and keys do nothing until you click or press Esc. Values that you type while Studio is disconnected are saved when it is back. **Screens** in the left panel follows files that get another name and marks those that were deleted. If the running app leaves something behind in a frame, **Reload frame** in the quick actions starts it anew.

## The assistant

Open it with the Assistant button or Ctrl/Cmd+J, and ask for a change in your own words. “This” means the selected element, which you see above the request and can remove there. With several selected elements, each one is listed.

![A request that added a button, with its summary and code](docs/assistant.png)

1. **Scope** — The switches under the request say what the agent may do: change layout and text, write custom elements, add behavior, and change imports from the listed modules. The first one limits it to the component around the selection, or to the one that is open, or allows the whole file. On a screen, the agent works with instances like you do, and has to open a component of the file to change its inside. If a request needs more, the agent asks and tells why. If you refuse, it goes on inside the first scope or stops.
2. **Work** — The canvas follows the draft. Changed elements have an orange outline there, which the eye above the canvas hides, and a dot in Layers. You can select, zoom, pan and use Preview meanwhile. The controls are off until the draft is finished, so that the two of you do not change the same thing. A message that you send waits until the agent is done. **Stop** discards the draft and gives you the file back.
3. **New code** — Code that the agent wrote runs only after you choose **Run code**. The question is in the chat, and the canvas has a button that leads there. Until then the canvas shows the version without it. The question lists what the code newly does: which computers it talks to, what it imports, and whether it uses storage, the clipboard or other windows. If it talks to a computer that the file did not call before, or Studio cannot tell where, tick that by name first. A change of layout or text by itself shows at once.
4. **Result** — Nothing is written to the file until you choose **Save**. **Discard** leaves it as it was. Until then you can go on by hand. Your edits go into the draft, Ctrl/Cmd+Z takes them back one by one, and Save and Discard are about all of it. Both are above the request and on the canvas. Another message goes on with the same draft. **Compare** shows the code or pictures of the screen, before and after, at the width of the window, and a change of the layout selects its elements. After saving, **Undo this change** takes back everything the request did.

A draft waits for the window that asked for it, and the file is only for viewing in the others. If that window is closed, any other one offers **Take over this draft** a moment later, and then Save, Discard and edits by hand work there. A window that only loads again keeps its draft. **Discard…** is there in every window at any time and asks first, because it discards the draft for everybody.

**On the canvas** — With something selected, press Ctrl/Cmd+K, choose **Ask assistant…** in the menu, or click the sparkles next to its size. A box opens beside the selection with ideas for it. It shows what the agent does, a light runs over the layers it works on, and the finished draft has **Save** and **Discard** there, as the banner and the panel have. Write in the box again to refine it. The box opens where it covers nothing that is selected. It is the same conversation as in the panel, so you can go on in either. `↑` in an empty field brings back earlier requests, `/` lists short actions, and Esc puts the box away while the agent goes on.

**One change at a time** — A changed, added or removed layer has a mark above its corner. Click it for the code before and after. In a finished draft, **Take back** removes only this change, and undo brings it back. Saving is always about the whole draft: take back what you do not want, then save. A layer that only moved goes back to its place.

More to give the agent:

- **Pictures** — Paste or drop up to four into the request, or choose them with the button beside **Send**. Studio makes them smaller before it sends them.
- **Layers and files** — Type `@` and a part of the name. A file is for reading until you turn on **May change** next to it, which adds it to the files that the agent may change. The request then lists all of them, and one review covers them.
- **Its own eyes** — The agent can take a picture of the screen, of one element, or of the screen at another width. You see the same picture in the chat.

**A draft belongs to its files.** On another screen, the box and the panel name the file of the draft and have a button that goes there. What you ask on that screen is a request of its own, in a conversation of its own. If the agent is busy it waits, and it stays about what was selected when you wrote it. Go back to the first screen and its draft and conversation are there.

**When the file is saved outside** — A finished draft moves on to the new version, with your edits by hand, as long as nobody changed the same layers. If somebody did, the canvas says so. **Apply what still fits** opens the draft again with everything whose place is still the same, **Show changes** and **Copy changes** give you all of it as code, and **Try again on the new version** sends the same request once more. If the agent was still at work, its draft is stopped in the same way. A finished draft also survives a restart of Studio.

**Tidy** — The assistant also cleans up after quick edits. Studio finds the rough values by itself, without a model: raw values that equal a token or come near one, `style` that the component has a property for, defaults, containers that do nothing, and values that several layers repeat. **Tidy** in Properties lists them for the selection or the screen. What leaves the screen as it is, you apply in one step, also without an assistant. The rest goes to the assistant with the list, and comes back as a draft that says what changed by how much. See the [guide](docs/guide.md#tidy).

The pencil below your last message lets you change it, and what the message did is taken back. Earlier conversations are behind the button at the top of the panel. The number of tokens stands below an answer, with the cost if the provider tells it. With a Claude Code login, that is what it would cost with a key.

### Set it up

Studio is complete without an assistant. To turn it on, start Studio with one of these:

| Variable                    | Effect                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY=…`       | Requests go to Claude with your key                                                 |
| `NOX_STUDIO_CLAUDE_LOGIN=1` | Uses your Claude Code login. **This tells the model your account's email address**  |
| `NOX_STUDIO_AGENT=scripted` | A demo without a model or a network. It knows the suggested requests and a few more |

The terminal says at the start which model answers, or why none does.

The model gets your request, the conversation, the selection, and the source, layers and paths of the files that it reads with the Studio tools. It has no shell, no other files and no web access. Conversations are stored in the state directory, not in the product.

`NOX_STUDIO_EXECUTION_POLICY` decides about new code: `ask` (default), `trusted-session` to run it without a question, or `never` to run it only after it is saved.

**An agent you already use** can connect over MCP. The panel shows the command for Claude Code and the configuration for others, also behind the link button at the top of it. The agent then appears at the top of the panel. It gets a file only when you send it a request there, with the same scope and review.

### Limits

- A scope holds for edits through Studio. An agent with its own file or shell tools can write files directly. Studio notices that but cannot prevent it.
- Code that you run can do what the screen can: use the network and read the source files of the project. It cannot reach the edit server or your keys. See [The screen runs elsewhere](#the-screen-runs-elsewhere).
- What the question about new code says is advice and not a sandbox. Studio reads the changed files and not the modules that they import, and code can hide what it does. To be sure that nothing leaves, set [the network of the screen](#the-network-of-the-screen).
- You cannot change the file yourself while the agent works, or while new code waits for your answer.
- The agent can take pictures only of the screen that is open in the window that asked. They lack iframes of other sites, and a layout that a script computes from the width of the window looks as it does on the canvas.
- A review can be answered only in the window that made the request.

[agent/README.md](agent/README.md) describes the MCP tools, the model settings and what is sent.

## Another screen

The menu next to the Studio name switches between the screens in `fixtures/`. **Open file…** in it, or Ctrl/Cmd+O, searches the TSX files of this checkout. Type parts of the name or the path, choose with the arrow keys and press Enter. Without a text, recent files come first. Files with a default export, as screens have, come before the parts of screens. Files that cannot be shown are last and say why, such as one that exports no component. Studio's own sources, dependencies and ignored files are left out. A file that is only ignored still opens by its whole path. **Screens**, above the layers, lists what was open, and a click goes back to it. The `×` takes a screen off the list and leaves the file alone. Only this window switches, without loading again; other windows stay on the screen they have. Zoom and selection are kept per file. `NOX_SCREEN=apps/studio/copy.tsx npm run dev:studio` starts with that file.

The edit server refuses paths outside the checkout, files that are neither TSX nor CSS, and Studio's own sources. Open only files you trust. Use a local development machine and keep the server on loopback. A screen runs in frames of another origin than Studio, which keeps its code away from the edit server. See [The screen runs elsewhere](#the-screen-runs-elsewhere).

The screen should default-export a component. If it needs props, give them under **Preview states** in Properties while nothing is selected. Import editable components from `@lesomnus/nox` by name or as a namespace. The editor recognizes aliases. Keep any required providers in the screen. The inspector edits static literals and explicitly supported properties. Dynamic values, spread props and JSX inside function calls are read-only; the inspector shows the expression and its line. A component declared in the same file, and one from another module, is a layer with the props its instance has. An element that code places cannot be moved, and Studio says why. A condition or a list with a single element moves, copies and deletes as a whole. The editor shows the rules of CSS Modules and of plain CSS that the screen imports, not of Sass or Less, and does not evaluate code.

## Another project

`examples/studio-app` is an app of its own that uses Studio as a dev tool. [package/README.md](package/README.md) describes how to set that up. `node scripts/pack-studio.mjs <directory>` writes `@lesomnus/nox-studio`, a separate package, so that the published Nox stays free of the editor. `tests/external.spec.ts` installs both archives in a copy of the example and edits its screens. `tests/external-tailwind.spec.ts` does the same with `examples/studio-tailwind`, whose CSS comes from Tailwind 4 and which switches the experimental classes on, and `tests/external-tailwind-off.spec.ts` with that example without them. They need access to the npm registry. `NOX_VERSION=0.0.9` tests Studio with a published Nox instead of the one in the checkout.

## Development

The editor is a dev-only Vite app. `server` holds the edit server, the only writer of the files. It maps JSX source ranges and validates a revision and a typed command before it changes the corresponding range. [PROTOCOL.md](server/PROTOCOL.md) specifies it. No editing metadata is written to the component, apart from names you give to layers.

`vite` holds the Vite plugin. It starts the server and stops it with Vite, forwards the browser's requests to it, and serves the draft of an open task instead of the file, so that others see it before it is saved. `src/client` is the browser's side; its [README](src/client/README.md) explains how a page uses it.

### The screen runs elsewhere

Studio is served from `http://127.0.0.1:6010`. The screen is in iframes from `http://screen.localhost:6010`, which the same Vite server answers. Browsers resolve every name below `localhost` to this machine and treat it as another site, so the screen has its own process, storage, styles and viewport. If a browser cannot reach that address, the frame says so.

| Part                              | Does                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| `vite/origins.ts`                 | Tells the two origins apart and sets who may frame which                             |
| `vite/network.ts`                 | The policy for the network of the screen                                             |
| `vite/reading.ts`                 | Which files a screen may have                                                        |
| `src/frame/protocol.ts`           | The messages between Studio and a frame. Nothing else crosses                        |
| `src/frame/`                      | The document in the frame: runs the screen, draws drafts, measures, forwards input   |
| `src/canvas/link.ts`, `frames.ts` | Studio's end: one `FrameLink` per frame                                              |
| `src/canvas/mirror.ts`            | The elements of a frame as they were measured last, for hit testing, overlays, drags |
| `src/canvas/follow.ts`            | What is drawn over the screen follows a drag here, without React                     |
| `src/frame/live.ts`               | Draws the positions of a drag on the elements themselves                             |

- **What the screen's code can reach.** It has no session key and no token, and its origin answers no request to the edit server, the agent or the screen list. It can read the source files of the project, and it can use the network unless [a policy](#the-network-of-the-screen) limits it. The iframe is sandboxed, so it cannot replace Studio's page or open windows. Studio takes the layers and the text of a version from Vite, never from the frame, and ignores input that a frame reports at a time when the person is not using the app.
- **What the screen's code cannot start.** Vite has endpoints with effects, such as `/__open-in-editor`. Only a page of Studio gets an answer from them, not the screen and not another site.
- **Who can frame what.** Only Studio can frame the screen, and only Studio's own origin can frame Studio.
- **Coordinates.** A frame reports positions inside its own viewport. `rectOf` adds where the frame starts on the canvas, and the view adds zoom and pan. A frame reports again when anything in it moves.
- **Versions.** Node IDs belong to one version, and a frame can show the next one before Studio hears of it. So Studio sends what to draw for each version that may come, and a snapshot names the version it was measured in.
- **Height.** The viewport of a frame is 800 px high, and grows with a longer page so that all of it is shown. If the page grows with its viewport, as with `100vh` and something below it, the frame stays at 800 px and scrolls. A page with `min-height: 100vh` is as tall as its frame, so after each change the frame tries 800 px again to find out whether less is enough. A frame gets at most 20,000 px high, and scrolls beyond that. The canvas shows only the part of a short page that has content, unless something is fixed to the viewport.
- **Pictures.** `src/frame/capture.ts` draws the page for the agent. It copies the document with its styles, fonts and images into an SVG file, lays that out in a hidden frame at the width that was asked for, and draws it on a canvas. This needs no other program and no network, and the frame that you see stays as it is. The screen makes the picture itself, so its code could make up another one.
- **Edits.** A frame is not loaded again for an edit. It follows the file with React Fast Refresh.
- **Another screen.** Nothing is loaded again for it either. Every window has its own screen, and the dev server serves all of them at once: `vite/preview.ts` gives a file that somebody shows as a screen a second module, `card.tsx?nox-screen`, which has the marks of the editor. Whoever imports the file gets it without them. The address of a frame names its screen, `/?nox-screen=…`. `src/state/screens.ts` asks the dev server for the file, opens an `EditSession` for the file, and the frames import its module into the document that they have, where Nox and React already are. Style sheets that only the last screen needs are turned off, and the others get the order that a new page has them in. If a module of the last screen does more than declare components and constants, or keeps something that changes, the frame starts a new document instead, so that nothing of it stays. `vite/traces.ts` decides that from the text of the modules, and `src/frame/traces.ts` compares the page itself before and after. What they cannot tell counts as a trace. Such a switch takes about 0.2 s longer.
- **Start.** The browser gets Studio as one script and one style sheet. The package contains them. In this repository, `vite/prebuilt.ts` builds them, and Nox for the frames, into `node_modules/.cache/nox-studio` when a source has changed, which takes half a minute. When you edit a source of Studio or Nox while the server runs, the open pages load again from the sources. `NOX_STUDIO_SOURCE=1` always serves the sources.
- **Dialogs.** The screen module gets its JSX runtime from `src/frame/jsx-dev-runtime.ts`, which passes `open` to the dialogs and drawers that are shown while designing. Menus keep their state to themselves, so their buttons are pressed.

### The network of the screen

The app on the canvas talks to its own backend, so a screen can use the network like any page. `NOX_STUDIO_FRAME_NETWORK`, or `frameNetwork` in `nox-studio.config.ts`, closes that with a `Content-Security-Policy` that the browser enforces:

| Mode          | The code of a screen reaches                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `open`        | Everything, as in any browser. This is the default.                                                                                   |
| `listed`      | The server of Studio, and the hosts of `NOX_STUDIO_FRAME_HOSTS` or `frameHosts`: `api.example.com`, `*.example.com`, `localhost:8080` |
| `same-origin` | Only the server of Studio, with what the app proxies through it                                                                       |

- The policy covers requests, sockets, scripts, styles, fonts, pictures, media, frames, workers and forms, also of documents and workers that the screen makes itself. Studio's own page holds a frame that tries to go to another address. Embedded objects such as PDF files are off in both strict modes. Updates, fonts and files of the project still work.
- **An answer to the assistant does not widen it.** If you tick a host that the policy does not list, the question says that it stays blocked.
- **The first request that is blocked asks.** A notice in Studio's own page names the host, with **Allow this host** and **Keep blocked**. Several hosts share one notice, each with a tick. **Issues** keeps the list, with the same two actions. Requests that a worker makes are blocked without a word.
- **Allow this host** writes it to `frameHosts` and sets `frameNetwork` to `listed`. Studio edits `nox-studio.config.ts` only if the options are written out in a plain object, also inside of `defineConfig`. For a file that computes them it shows the lines to paste. If there is no file, it offers to create one. If the variables are set, it shows those, because they win.
- **Network** in the bottom bar has the current mode and changes it in the same way.
- The policy changes while Studio runs, for all windows, also when you edit the file yourself: the frames load again. A configuration that cannot be read leaves the last policy in place.
- **Only a person can allow a host.** The dev server takes a change only from Studio's own page with the session key of a person. The screen and the sessions of agents are refused. What the screen says about a blocked request counts as the name of a host and nothing else: no wildcards, and not Studio's own address. A name with other letters is shown in both spellings, and an IP address or a program on this computer is named as one.
- If code by the assistant waits for an answer or ran in this tab, the notice says so, and whatever opens the network asks once more.
- **Keep blocked** holds for the tab until it is closed. **Ask again** in Issues takes it back.
- A proxy in the Vite configuration of the app is a way out that the app has chosen, and stays open.
- The policy does not cover WebRTC, and a browser can look up the name of a host before it blocks the request. Both can carry a little data out. Do not run code that you know is hostile.
- A service worker that a screen registered while the network was open keeps its own policy. Remove it in the developer tools of the browser after you close the network.
- A name that is not a host stops the start.

### What a screen can read

The code of a screen can ask the Vite server for files, as every module does.

- It gets the files of the project: the directory of the Studio configuration, `root`, the installed packages, packages of the same workspace that the app depends on, targets of `resolve.alias`, and what the app names in `server.fs.allow`. It does not get other directories of a monorepo.
- It never gets `.env` files, `*.pem` and `*.crt`, `.git`, the state directory with the token for agents, or what other tools keep in `node_modules/.cache`.
- Vite by itself serves every file that a module imports, wherever it is. Studio does not: an import of a file outside of these places fails, also as text with `?raw` or `?url`, and so does a request below `/@fs/`. `vite/reading.ts` decides that.
- A screen can read all sources of the project and not only those that it imports. Limiting it to its own modules would break imports that load later.

### Servers and directories

- Only one edit server can run per checkout. If another Studio is open, a second one waits three seconds for it to end, then exits and says so. `NOX_STUDIO_STATE_DIR` gives the second one a separate state directory. Use it only if the two do not edit the same files.
- The undo history is kept in the state directory, so it is there after a reload and a restart. Steps of files that changed while no server ran cannot be undone any more, and the History panel says so.
- A server that crashes is started again. Unsaved drafts are lost. If it crashes twice within a minute, Studio offers a button that starts it.
- `NOX_STUDIO_SERVER` names a server that is already built. Cargo is not needed then.

| Directory    | Contents                                                        |
| ------------ | --------------------------------------------------------------- |
| `state/`     | The store, tree and clipboard helpers, nesting and issue checks |
| `canvas/`    | View, frames, hit testing, overlays, rulers, snapping and drags |
| `inspector/` | Property sections and fields, generated from `tooling/catalog`  |
| `layers/`    | The layer tree                                                  |
| `palette/`   | The Components panel, quick insert and quick actions            |
| `code/`      | The read-only source panel                                      |
| `panels/`    | The panel registry and the resizable areas                      |
| `toolbar/`   | Toolbar, shortcuts, help and status bar                         |
| `frame/`     | The document that runs the screen, in its own origin            |
| `agent/`     | The assistant: requests, conversation, review cards             |
| `history/`   | Saved changes, current work and who edits which file            |
| `source/`    | The TypeScript edit engine, the reference for tests             |

Overlays live in a separate layer above the frames. While designing, a frame is `inert` and hit testing uses element bounds, so Studio never adds elements between the screen's own.

While the pointer moves, a drag involves neither React nor the server. Studio sends the position to the frame, one at a time and always the latest. `frame/live.ts` writes the styles on the elements that change, or moves them among their siblings, and the frame answers with the boxes of only those elements that something is drawn on. `canvas/follow.ts` then puts the selection, the guides and the rulers in their places. After a rest of about 100 ms the whole page is measured, and after 150 ms the session sends the draft, which shows the exact result in the running app. Before React renders in the frame, the elements get back exactly what they had. Moves into another container are the exception: they go to the server at once. `tests/speed.spec.ts` measures all of this, and `tests/live-drags.spec.ts` compares what a drag shows with what it saves.

Every edit is one command from `tooling/catalog`. The response tells where each layer went, so the selection can follow it. Several commands made together are one step, which is written completely or not at all. A drag saves once, and when the pointer rests it sends its position to a draft that every page previews. A change without a drag is a single `task.run` request.

Large screens stay fast as long as unchanged things stay the same objects: the client keeps the parts of its state that a message did not change, Layers draws only the rows in view, and the Vite plugin transforms each version once. The edit server is built with optimizations for the same reason.

### The edit engine

`fixtures/engine/cases.json` holds the expected result of every kind of edit and is shared with the Rust engine. After an intended change in behavior, run `UPDATE_ENGINE_CASES=1 npx vitest run corpus` and review the diff.

The engine changes as little source as it can, by these rules:

- **Text** — `content` is the text as React renders it, with collapsed white space and decoded entities. A write keeps the indentation and every line and entity the change does not touch. Text that was wrapped wraps again at the width of a line.
- **Code between text** — `content` is then locked with its source, and the literal parts are `content.0`, `content.2` and so on.
- **New properties** — They follow the last property that comes before them in the order of the catalog. `true` is written as `wrap`, not `wrap={true}`.
- **Layout** — An element that an edit touches is laid out the way Prettier prints it, if it was before the edit or is new. Otherwise it keeps its layout, unless its line becomes too long. Text and the elements in it fill the lines. An element with nothing but code in it goes onto one line once an edit makes that code short enough. The code that connects a state or a click gets the same layout. `prettier.test.ts` compares random edits with Prettier, and `code-corpus.test.ts` the code that the edit server writes.
- **HTML** — Every element with a known tag is a layer. The parts of an `<svg>` have `drawing` and can only be selected; the `<svg>` itself has a size and colors. `style` is edited through `path`, such as `["padding"]`, and appears with its first member and goes with its last. `tooling/catalog/html.ts` has the content model: what an element may be put into, with the reason if it may not, and which tags `retag` can exchange. The page and both engines check the direct parent and everything around it, such as a button somewhere in a link, and give the same reason. An edit is refused only for what it adds, so a problem that a file has already does not lock it. `vite/scan.ts` reads from the source of a component of the app which element it always returns (`root`), and that one counts then.
- **Slots** — An element that is the value of a property, such as `icon={<Bell />}`, is a layer with that `prop`. `insert`, `paste` and `reparent` take a `slot` to put one there. `insert` and `paste` replace what is in it, and `reparent` fails with `occupied_slot`. Removing or moving the element away removes the property.
- **Components of the app** — The catalog that the server gets at its start can have a `project` with their fields and modules (`tooling/catalog/project.ts`). They are matched by import, whatever path or alias a file uses. `insert` takes their `id` and adds an import in the style of the file: its relative imports tell whether a path ends in `.js`, then those of the app, then its `moduleResolution`.
- **Format** — `vite/format.ts` reads the Prettier configuration of the app with its overrides, or else `.editorconfig`, and gives both engines `printWidth`, `tabWidth`, `useTabs`, `semi`, `singleQuote`, `jsxSingleQuote`, `bracketSameLine`, `singleAttributePerLine`, `trailingComma`, `bracketSpacing`, `arrowParens`, `objectWrap` and `quoteProps` where they write such code. Without one, it is 80 columns, and indentation and import quotes follow the file.
- **CSS strings** — They are checked against the type of the property. `invalid_css` says what is allowed. `10px` becomes the number `10` where a property takes numbers. `out_of_range` refuses lengths beyond 100,000.
- **Structured values** — `below`, tracks, and objects and arrays in the types of the app's components have `parts`, which `path` addresses: `{ "type": "set", "id": "n0", "name": "below", "path": [0, "columns"], "value": 2 }`. `list` inserts, removes or moves an item.
- **Components of a file** — The model lists them as `components`, with where each starts and ends and what it is exported as. `src/state/component.ts` decides from that which layers belong to what is open; the engines know all of them. The mark of a component stays a layer, and what is inside of it on the canvas selects that layer. To show a component alone, the preview registers the components at the top of a file under their names, and `src/frame` renders one within the setup of the app. Its properties are those of the instance, else the last ones it had, else samples that `vite/component-home.ts` and `src/state/samples.ts` take from its uses, types and defaults. One that is declared inside of another is shown within that.
- **New components** — `extract` moves siblings with what is between them to a component and leaves an instance, in one step. `src/source/locals.ts` finds the names that the elements use from around them, and `values.ts` what the source says about their types without a type checker: annotations, literals, templates, arithmetic, comparisons, states, and members and methods of texts, numbers and lists. An import goes along, and a value becomes a property. A handler that needs a setter or something without a type stays where it is, as a property with the type that the element gives it. A type of the file is imported by the new one, and gets an `export` for that. Everything else is refused with `needs_scope`: results of functions without a type, hooks and `this` outside of a handler, variables that change, components declared inside, and values that a condition around the elements has narrowed in a way that a property would lose.
- **New properties** — `expose` in `src/source/expose.ts` adds a member to the type of the props, or `& { … }` behind one that others use, and a default to the parameters. Without a place for a default, which is so with `props` as a whole or for content that uses the state of the component, the element has it: `{props.label ?? "Buy"}`. It is refused if the type comes from another file or takes types of its own, for classes, for wrappers other than `memo` and `forwardRef`, and if code uses `props` as a whole. `src/source/prop-name.ts` knows which names no property can have and suggests others. With `module`, the command only leaves the import and the instance, and `document.extract` returns the file, which is written and undone with it.
- **Classes** — `{ "type": "class", "id": "h0", "add": ["p-6"], "remove": ["p-4"] }` changes some classes of a `className` that is plain text, and leaves the others as they are in the version that it is applied to. What is added takes the place of the first one that goes, else it comes last. The page sends a whole list only if a class is in it twice, since a list would undo what the page has not heard of yet. `src/source/classes.ts` and `crates/engine/src/classes.rs` are the two versions. In a drag, each position is about the classes from before the drag.
- **Shared elements** — A locked field with `unlock` accepts a command that repeats the value as its `scope`: `template` changes every item of a loop, `definition` every instance of a component.
- **Conditions and lists** — Braces with a single element in them, such as `{open && <Text />}` or `{items.map(…)}`, count as one child and move, copy and delete as a whole. `removable` is a branch of a condition: deleting it leaves `null`.
- **Places in shared elements** — `scoped` has what a layer would allow if it was not repeated. Commands that insert, move or delete take the same `scope`. With `list`, they concern the whole list.
- **Where a look is written** — `src/state/html.ts` decides. A value stays where it is already set and in effect: in `style`, in a property or in a class. A new one goes to the property of the component, else to a Tailwind class if the project switched that on, else to `style`. An element with a `style` and no class keeps to `style`. There, a token is written as `var(--ui-…)`, and only offered in files that use a component of Nox, because others may not load its CSS. `src/state/shorthand.ts` reads and writes the parts of `border`, `boxShadow` and `borderRadius`.
- **Style sheets** — For the engines, a `*.css` file is a model whose layers are its rules, `r0`, `r1` and so on, and whose fields are declarations. `set` and `unset` change them with the names of CSS. A locked field says why: only plain declarations in the one unconditional rule of a single class are editable. `src/source/sheet.ts` and `crates/engine/src/sheet.rs` are the two versions. An edit has its own lease and history entry, and `EditSession.follow` lets the open screen undo it. `vite/style-uses.ts` counts which elements name a class. It searches the source and does not see classes that code puts together.
- **Classes of Tailwind** — An experiment that is off unless the project says `tailwind: true` in `nox-studio.config.ts`, or with `NOX_STUDIO_TAILWIND=1`. `vite/tailwind-setting.ts` decides, and only for Tailwind 4: version 3 is not supported. Off, `vite/tailwind.ts` and `vite/draft-classes.ts` are not even loaded, `AppInfo` has no `utilities`, and everything below follows from that. The engines do not know what a class means. `src/state/tailwind.ts` turns a style into a class and back, with the theme from `vite/tailwind.ts`, and the command is `class`. While the page has no CSS for a new class, it draws the class as a style (`frame/classes.ts`).
- **Copies** — Static IDs in a duplicate get a new number, together with the references to them in the copy.
- **Duplicate IDs** — `renumber` gives an element another `id`, together with the references that follow it.

IDs are `n0`, `n1` and so on for catalog components, `h0`, `h1` for HTML, and `x0`, `x1` for local components, other modules and fragments. The model on the wire leaves out what the catalog already says; `expand` in `tooling/catalog` joins the two.

`server/crates/engine` is the same engine in Rust, parsed with Oxc. It reads `tooling/catalog/catalog.json`. After changing the catalog, run `node tooling/catalog/export.ts`. A test fails while the file is out of date. Run `cargo test` in `server` to compare the engine with the recorded cases.

### Add a panel

```tsx
import { registerPanel } from "./panels/registry";

registerPanel({
  id: "notes",
  title: "Notes",
  slot: "bottom", // or "left", "right", "aside"
  component: Notes,
});
```

Register before the app renders, for example in `panels/builtin.tsx`. `right` and `aside` are tabs of one area until somebody shows them side by side. `aside` gets a toolbar button. `bottom` panels open from the status bar. Read state with `useStudio` from `state/store.ts` and change properties with `setProps`, which shares the undo history.

### Tests

Run `npm run check`, `npm test`, and `npm run test:studio` (Playwright Chromium). Each browser test edits a temporary copy on its own port and compares the exact file text. Set `NOX_CHROMIUM` for a local Chromium executable.

`large.spec.ts` measures an edit of a screen with 501 layers and prints how long it takes to reach the disk and the canvas. Its limits are generous, so a failure is a real regression or a very busy machine.

The tests never use your key or login: they start Studio with the assistant off or scripted. `NOX_STUDIO_SCRIPTED_PACE` is the pause between the steps of the scripted agent in milliseconds.

The tests build the edit server first; `NOX_SKIP_STUDIO_SERVER=1 npm test` leaves out the tests that need it.
