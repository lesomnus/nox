# Nox Studio guide

Studio shows a screen of your app as it really runs. You select what you see and change it, and Studio writes the change into the React file of that screen. Developers go on with the same file, so nothing has to be handed over or drawn again.

![Studio with a screen on the canvas, its layers on the left and the properties of the selected Stack on the right](images/overview.png)

On the left are **Layers** and **Components**, in the middle the canvas, and on the right **Properties** and **Assistant**. The bar at the bottom has **Code**, **Issues** and **History**, and says on the right whether your change is saved.

This guide uses `Ctrl`. On a Mac, press ⌘ instead. Press `?` in Studio for the list of [all shortcuts](#shortcuts).

- [Start](#start)
- [Open a screen](#open-a-screen)
- [Make a new screen](#make-a-new-screen)
- [Move around](#move-around)
- [Select](#select)
- [Change something](#change-something)
- [Add and arrange](#add-and-arrange)
- [Texts](#texts)
- [Narrow and wide screens](#narrow-and-wide-screens)
- [Components of the app](#components-of-the-app)
- [Make it do something](#make-it-do-something)
- [Try the screen](#try-the-screen)
- [Ask the assistant](#ask-the-assistant)
- [Tidy](#tidy)
- [Take something back](#take-something-back)
- [Work with others](#work-with-others)
- [When something is wrong](#when-something-is-wrong)
- [Shortcuts](#shortcuts)

## Start

In the Nox repository, you need [Node](https://nodejs.org) 22.12 or later and [Rust](https://rustup.rs). Then run:

```sh
npm ci
npm run dev:studio
```

The first start takes a few minutes. Open the address that it prints, which is normally <http://127.0.0.1:6010>, in Chrome or another browser based on Chromium, where all of Studio is tested. The basics also work in Firefox. In Safari, some changes that the app makes by itself can be missed, so use another browser for now.

For your own app, a developer [sets Studio up once](../package/README.md). After that, `npx nox-studio` starts it. The first start there also compiles the edit server of Studio, which can take several minutes. The terminal says how far it is. Every later start takes seconds.

**Studio saves every change to the file at once.** There is no separate save button. Commit your work in Git before you try things out, or work on a copy of a screen.

## Open a screen

- **From the menu** — The name next to **Studio** at the top opens the list of screens.
- **From the list** — **Screens**, above the layers, has the screens that you opened. Click one to go back to it.
- **By name** — `Ctrl+O` finds any screen file of the project. Type parts of its name, such as `fixt gal` for `fixtures/gallery.tsx`, and press Enter. Files that cannot be shown say why.

![The dialog that finds a file by parts of its name](images/open-file.png)

![The Screens list above the layers, with three open screens](images/screens.png)

If a screen needs data that the app normally gives it, use **Preview states…**, or ask a developer to add an example to the [setup of Studio](../package/README.md#screens-that-need-something).

## Make a new screen

![The dialog for a new screen, with a name, a folder and four templates](images/new-screen.png)

1. Choose **New screen…** in the list of screens, or at the top of the dialog of `Ctrl+O`. The `+` next to **Screens**, above the layers, does the same.
2. Give it a name, and check the folder. A name with spaces, such as “Team settings”, becomes the file `team-settings.tsx`.
3. Start with **Blank**, **Form**, **List** or **Dashboard**, and press **Create screen**.

Studio writes the file and opens it with its outermost Stack selected, so that `/` adds the first component to it. A developer still has to connect the screen to the app, for example with a route.

## Move around

- Scroll to pan, or hold Space and drag. Hold `Ctrl` and scroll to zoom at the pointer.
- `Shift+1` shows everything, `Shift+2` the selection, and `Ctrl+0` the real size.
- The moon or the sun in the toolbar switches between dark and light, for Studio and for the screen separately. **Automatic** shows the screen like Studio, unless the page of the app is always light or always dark.
- Drag the inner edge of a side panel to resize it. The button in its corner hides it. `Ctrl+\` hides everything except the canvas.

## Select

- **Click** an element on the canvas. **Double-click** to go inside it, or on a text to type in it, however deep it is. Press `Esc` for the one around it.
- `Ctrl+Click` selects the innermost element at once.
- `Shift+Click` adds an element or takes it out. Dragging a rectangle from an empty part of the canvas selects what it touches.
- `Tab` goes to the next element beside this one, and `Shift+Tab` back. After the last one, `Tab` leaves the canvas and goes on to the controls of Studio.
- In **Layers**, click a row. You can search there by name, too.
- `Ctrl+Shift+L` locks what is selected. Clicks and rectangles on the canvas then go to what is behind it, the arrow keys leave it where it is, and it has no handles. In Layers you can still select it and change its properties. The lock in its row does the same.
- `Ctrl+Shift+H` hides what is selected while you design, with everything in it, and shows it again. The eye in its row does the same. A dialog or a drawer, which is hidden until something opens it, is shown and closed instead.
- Hold `Alt` and point at another element to see how far apart the two are.

Locked and hidden layers are only so in your browser. The file does not change, and **Preview** shows the screen as it is.

Double-click a row in Layers or press `F2` to give a layer a name. It appears in Layers, in History and for the assistant.

## Change something

Select an element. Its properties are on the right.

- **Numbers** — Type a value, press the arrow keys for 1 or with Shift for 10, or drag the label of the property. A field also takes `24*2`, a CSS value such as `50%`, or the name of a token such as `sm`. Enter saves it and goes back to the canvas, and Tab goes to the next field, for example from **Width** to **Height**. The right arrow key at the end of a field goes on to its buttons, such as Fixed, Hug and Fill, the unit and the × that resets it. Between Fixed, Hug and Fill, the arrow keys choose another one. To remove a value, empty its field and press Enter. A field that you only leave empty keeps its value.
- **Tokens** — `sm`, `md` and the others are sizes of the design system. Keep them where you can, because they stay the same on every screen. The unit at the end of a field switches between a token and pixels.
- **Size** — The three buttons beside **Width** and **Height** are Fixed, Hug and Fill. Fixed keeps the size. Hug follows the content. Fill takes the space that is left.
- **On the canvas** — Drag the handles of the selection to resize it, and the hatched areas to change padding and gaps. Red lines show what a size is equal to. Hold `Ctrl` to turn snapping off, and Shift to write the nearest token. The padding or the gap can come from a [style sheet](#style-sheets), which is changed then. A component of your app has no handles here, because its size belongs to the component.
- **Guides** — Drag from a ruler onto the canvas to make a line (`Shift+R` shows the rulers). An edge that you resize and an item of a Layer that you move stop at it. Drag a line to move it, and back onto the ruler to remove it. **Clear guides** in the menu of a right click removes all of them. They are only in your browser, for each screen.
- **Opacity** — Press a number on the canvas or in Layers: 5 is 50 %, 0 is 100 %, and 2 and 5 quickly after one another are 25 %. A component without an opacity, such as Button, stays as it is.
- **Padding** — The buttons beside **Sides** choose one value for all sides, one for each axis, or one for each side. The components of Nox have no margin. Use the gap of the container to put space between them. Elements of HTML also have a **Margin**.
- **Round corners** — Drag one of the round handles inside the corners. Hold `Alt` for that corner only. The change goes to where the radius comes from, which can be a [style sheet](#style-sheets). An element has them when it has a radius, a background, a border or a shadow, and when its shorter side is at least 24 pixels long on the screen. Zoom in for a smaller one. Corners that are ellipses, such as `40px / 20px`, have none.
- **Remove a property** — Click the × next to its label. The element then has its default again.
- **Less common properties** are behind **More** in each section.

A drag is saved when you release it. `Esc` cancels it. A field that is grey and shows code is decided by a developer, and Studio says on which line. **Set in code** in an empty field means that the component has a value of its own there, which only its code knows.

With several elements selected, you change all of them. **Mixed** marks what differs.

### Align

Select elements and press `Alt+A`, `Alt+H` or `Alt+D` to align them left, in the middle or right, and `Alt+W`, `Alt+V` or `Alt+S` for the top, the middle or the bottom. `Alt+Shift+H` and `Alt+Shift+V` distribute them.

A container decides where the elements in it are, so Studio changes what the container says and writes no positions:

- **Everything in a Stack, a Grid or a flex or grid element** — Its **Align** or **Justify** changes, which is what the control **Alignment** in Properties does.
- **Some of it** — Those elements get an **Align self** or, in a grid, a **Justify self**. Along the direction of a Stack there is no such thing. Studio then says so.
- **An HTML element that puts what is in it one below another**, which most do — One element with a width gets margins of `auto`, and one with text gets a **Text align**. If all of them are selected, the container becomes a flex column with the alignment, in one step. The status bar says what was written. Where that does not work, it says what does.
- **In a Box** and other components without a direction, nothing is aligned. Press `Shift+A` to put a Stack around it first.
- **The outermost element** has only the page around it. An HTML element with a width or a max width gets margins of `auto`. Around a component, put something with `Shift+A` first.

A container in the middle is only as wide as what is in it. If that makes it narrower than before, the status bar says so, and **Fill** gives it the full width again.

Distributing puts the free space between the elements, so it needs all of them, and a container that is larger than they are.

### Give another element the same look

`Ctrl+Alt+C` copies the properties of an element, and `Ctrl+Alt+V` gives them to everything that is selected, in one step. Both are in the menu of a right click, too. It works from one screen to another.

- **Copied** are the layout, the spacing, the typography and the appearance that the element has of its own, with the `style` and the classes of HTML. Its text, what is in it, its name, its handlers and its place in a Grid or a Layer stay behind.
- **Pasted** is what the other element has a property for. What it has besides stays as it is. The status bar tells what was left out, such as “Pasted 5 properties; Button has no gap.”
- **The width and the height**, with their limits, stay as they are. **Paste properties with size** in the menu takes them along, from one element to another of the same component.
- **What would do nothing** is left out, such as a gap in an element that is not a flex or grid one.
- **Between components and HTML**, the names and values change: `radius` becomes `borderRadius`, `direction` becomes `flexDirection`, and a token such as `md` becomes its pixels where there are no tokens. The status bar tells that, too.
- A property that code decides is neither copied nor replaced.

### How it looks

![The Appearance section of a Stack, with its background and its corners](images/appearance.png)

**Appearance** and **Typography** have the background, the border, the corners, the shadow, the opacity, and the color, size, weight, alignment and line height of text.

- **Grey values** are not set on the element. They come from the component, a style sheet or an element around it. For the columns of a grid they say how many there are. Type over one to set it here.
- **Also 32px from 768px up, by md:p-8** — A class or a rule of a style sheet can say something else at some widths, on hover or in the dark theme. The line under the field tells, and a click on it goes to a rule that can be changed under **Style sheet**. A value that you set here counts everywhere and wins over that, and the line then says what it **overrides**. The menu beside it has the choice: **At every width** leaves it so, **Only from 768px up** puts the value in place of the other one, in the rule for that width, and **Only below 768px** moves the value to where the other one still counts, which is the rule of the class, a class of Tailwind if the project has the setting for it, or a breakpoint of a Stack or a Grid. Where Studio cannot write that, it says why, and **Ask the assistant** begins the request for you.
- **Below 600px of its own width, the rule with sm wins here** — The Stack or Grid has a breakpoint that says something else for this field, and **the element itself** is narrower than that now, which it can be in a wide frame as well. The value for all widths is saved, but shows only where the element is wider. Choose **Below 600** under **Layout edits apply to** to change what you see here.
- **Colors** — Click the swatch. The colors of the design system come first and look as they do in the theme that the screen shows. Their names are beside them, because dark ones look alike. Below them you can choose any other color.
- **Border, Corners and Shadow** — A border has a width, a style and a color. The buttons beside **Corners** choose one radius for all or one for each. Those beside **Sides** do the same for the border, for a line on one side only.

Studio writes a change to the first of these places that applies:

1. Where the element already says it.
2. The property of the component, such as `radius` of a `Box`.
3. A Tailwind class, if the project switched that on. It is an experiment and needs Tailwind 4. An element with a `style` and no class keeps to its `style`.
4. For an element of HTML, the rule of its class, if Studio can edit that.
5. The `style` of the element.

**New values go to** says which of the last two it is, and lets you choose:

- **.card** — The value is saved in the style sheet, so another one can count on a phone or on hover. If other elements have the class, Studio asks before it changes them. A dot next to a field means that its value comes from a class. A change goes to the rule that counts at the width of the frame, which can be one for some widths, and the tip of the dot names it.
- **This element only** — The value is saved in the `style` of the element. It wins at every width. The choice is for this selection.
- **Move to .card** below a field moves a value of the element that wins over a rule of its class into the class. **Move all to .card** does that with everything the element says for itself. Both are one step for undo, and say what they replace.
- If a rule that Studio cannot edit would win over the class, such as `main.title`, the value goes to the element.
- A class whose rule is in `@layer`, or that a framework makes, is not in the list, and values go to the element. A helper that says one thing, such as `.p-4` in a style sheet of the app, has to be chosen.

### Style sheets

If an element has a class, **Style sheet** shows the rules of that class. Values that you can type in are saved in the style sheet, and `Ctrl+Z` takes them back like any other change. The link beside a rule opens it in **Code**.

![A section with a class of a CSS Module. Style sheet shows its rule and says that two elements have it](images/style-sheet.png)

Studio reads two kinds of files:

- **CSS Modules**, such as `className={styles.card}` with `card.module.css`.
- **Plain CSS** that the screen, something it uses or the [setup of Studio](../package/README.md#screens-that-need-something) imports, such as `import "./page.css"`. The class has to be a text, such as `className="card"`. One that code chooses is not looked up. A class of plain CSS is **global**: an element of any file can have it, and Studio says so.

It does not read Sass and Less.

A class that nothing on the page has a rule for says **No rule for .card yet** under **Classes**. **Create .card in page.css** adds an empty one at the end of the style sheet that the screen imports, and its values can be set under **Style sheet** then. With several elements selected, it is there for a class that all of them have.

- **Used by 3 elements** means that a change applies to all of them. Studio counts them first, which can take a second or two. Until then nothing can be edited. To change one alone, choose **This element only** under **New values go to**.
- **May be used through code** means that nobody can count them, because code puts the class together or passes it on, such as `styles[size]`. A developer can tell you more. Studio names the files.
- The round handles in the corners and the areas of padding and gaps change the rule as well, if the value comes from it and not from the element. The badge at the pointer then names the class. If other elements have it too, Studio asks once before it saves.
- Numbers can be calculated here as well, such as `4*3`. A color can be typed by its name in the design system, such as `brand`. The style sheet gets the variable behind it.
- If somebody else changes a value while you type in its field, yours is not saved, and Studio says so.
- **Up to 640px** and **From 768px up** are headings above rules that count only at some widths, which is `@media` in the code. Their values change in place, and those for every width stay. A field whose rule the frame does not show says **Does not apply at this width**. **Show at 800px** next to it changes the width of the frame, and **Back to 480px** returns. If two rules are for the same widths, they are called **1st rule** and **2nd rule**.
- **Add a property** — The buttons below a rule add what people need most, and **More…** has every other one that Studio can edit, also for a rule that counts only at some widths.
- **Where a value counts** — The button at the end of a field has a menu. **Another value up to 640px** adds a second value for these widths, and you can type it at once. **Only up to 640px** moves the value there, so that it does not count at other widths any more, and **At every width** moves it back. Studio writes the rule if there is none. It offers the widths that the style sheet has already, those that apply in the frame first, and one that includes the width of the frame. The menu says which ones do not apply in the frame and what a value **replaces**. A rule that has nothing left goes away.
- **Another rule wins here** means that a value does nothing at this width, because of another rule or a value of the element itself. A click goes to that rule. If Studio cannot edit it, its selector is there, and a click shows it in **Code**. What you type is saved, but the canvas does not change.
- **Give it a class** is there for an element of HTML without one, if the screen uses a style sheet and the project has not switched Tailwind on. Studio writes a class in the style sheet that the screen uses, named after the layer, and moves what the element says for itself into it. If the screen has no style sheet, the assistant can add one. In an app with Nox, Studio offers nothing then, because its components have breakpoints of their own.
- Rules for a state, such as `:hover`, and those inside `@container`, `@layer` or `@supports` are only shown. So is a value that another rule for the class can replace, and one that is marked as `!important`. Studio says why.

## Add and arrange

![The search for a component. What does not fit at this place is grey](images/insert.png)

- **Insert** — Press `/`, type a name and press Enter. It goes into the selected container, or next to the element you selected. A form field that has its input is full, so the next field goes after it. A new dialog or drawer is open until you select something outside of it. What cannot go there is grey and says why. Other names work as well, such as `card`, `dropdown` or `price`. After a `<`, as in `<table`, the elements of HTML come first. You can also drag from **Components**.
- **Tables** — A new Table has a header and rows to start with. Select it or a cell, and use **Table** on the right or in the menu of a right click to add and remove rows and columns. A cell from `/` adds a whole column, so that all rows stay equally long. **Select all cells of this column** includes its header.
- **Text** — `T` inserts a text, and you can type at once.
- **Containers** — `F` and then a drag on the canvas makes a Stack, and `R` a Box. A Stack puts its children in a row or a column. A Box is one area with a background or padding. In an app without Nox both draw a `div`, with its children in a column or a background.
- **Reorder** — Drag an element, or press the arrow keys. A line shows where it will be. An arrow key that cannot move it says why. Text between elements counts as one of them.
- **Move into a container** — Drag onto the container and hold still until the bar in the label is full, or hold `Ctrl`. Moving across a container never goes inside.
- **Group** — `Shift+A` or `Ctrl+G` puts a Stack around the selection. `Ctrl+Shift+G` takes it away again.
- **Settings** — A Switch does not show its label. **Setting row** is a text with a Switch that has the same label, and when you change one of them, the other follows.
- **Sections** — The theme decides about the space inside a Section. The Stack in it has a gap and a padding to change. The label of the Section follows its heading.
- **Copy** — `Ctrl+D` duplicates. Copy and paste work between screens, too. Components of Nox and plain HTML with fixed values can also come from elsewhere, with links and with pictures of your own app, and other text becomes a text. What would load something from another site is refused, and the message names the element and the property.
- **Delete** — `Del`.

A right click on an element has all of this in a menu.

**Which one do I need?**

| You want                                    | Use                                                          |
| ------------------------------------------- | ------------------------------------------------------------ |
| Things side by side, or below each other    | Row or Column, which are both a Stack                        |
| Tags that continue on a new line            | Wrap                                                         |
| A title with a button at the end of the row | A Row. Set the width of the title to Fill                    |
| Columns that line up over several rows      | Grid                                                         |
| One third and two thirds                    | Split 1:2                                                    |
| A badge on a photo                          | A Layer with the photo, and a LayerItem with an anchor in it |
| A page that does not get too wide           | Container                                                    |

[Layout primitives](../../../docs/primitives.md) describes each one.

## Texts

![A text while it is edited on the canvas](images/text.png)

Double-click a text on the canvas, also deep inside other elements, or select it there or in Layers and press `Enter`. Type, then press Enter or click elsewhere to save.

A component can have several texts, such as the number and the label of a Stat. A double-click edits the one under the pointer, and `Enter` the most important one. This is the same for components of Nox and of your app. If two texts say the same, or the text is not one that this use gives, Studio goes to a field in **Properties** instead.

**Variant** decides how a text looks, and **Element** what it means, such as a heading for screen readers. **Truncate** keeps it on one line and ends it with “…”. **Lines**, under **More**, sets how many lines it may have.

A text such as `{name}` comes from the app. You can change how it looks but not what it says.

## Narrow and wide screens

Choose 320, 480 or 960 in the toolbar, or drag the right edge of the frame. The button beside the widths, **Compare widths**, shows all three next to each other. You can edit in each.

![The same screen in three widths, with a Grid selected that becomes one column in narrow ones](images/responsive.png)

To change a layout only where it is narrow:

1. Select a Stack or a Grid.
2. Choose **Add breakpoint**. The rule applies while **this element itself** is narrower than the width that you enter, without its padding. The width of the screen does not count: a row in a page that is never wider than 720 pixels is below 750 on every screen. The rule shows how wide the element is now, and says **Always applies** if the element never gets as wide.
3. Add what changes to the rule with its `+`, such as fewer columns or a smaller gap. The new field starts with the value of now and is ready to type over.

A breakpoint has no padding, because it measures the width inside of the padding and could switch itself on and off. For smaller margins on a phone, use a rule for a width in a [style sheet](#style-sheets), such as **Up to 640px**, or ask the assistant to write one.

If you work in a narrow frame of **Compare widths**, **Applies to** at the top of the properties decides whether your next change is for all widths or only below that one.

## Components of the app

![The Components panel](images/components.png)

**Components** has everything that Nox offers. The components of the app itself are listed under **This project**. Studio knows their properties from the code. A developer can [describe them better](../package/README.md#the-apps-own-components).

- **Repeated** at the top of the properties means that the element is in a list. A change shows in every copy, so Studio asks first.
- A Dialog, a Drawer or a menu is closed while you design. The eye in its row in Layers opens it so that you can edit what is inside. This does not change the file.

### Change a component of the app

On a screen, a component of the app is one element, like an instance in Figma. You can move it, delete it, change its properties and what was put into it. Its inside belongs to the component, and a change there shows wherever the component is used.

![A component on a screen. Its properties are those of this use](images/instance.png)

To change the inside, open the component:

1. Select it and choose **Edit component** in its properties or in the menu of a right click. Enter opens it as well if this use has nothing of its own to go into. Otherwise it selects what was put into the component, or edits the text that this use gives it.
2. The canvas shows the component alone, with the properties of the one you came from. The bar above it says how many places use it.
3. Change it like a screen.
4. Click the name of the screen in the bar, or press Esc until the bar is gone.

![An open component. The bar above it leads back to the screen](images/edit-component.png)

A file that only has a component of a screen opens like this as well, for example from **Open file** or when Undo or the Assistant leads there. It is not in the list of screens. If the component goes away, because you undo what made it, Studio goes back by itself.

Where a component shows what each use puts into it, Layers has a row such as **children** that says “What a use puts here”. If the use you came from puts nothing there, the canvas shows a dashed box with that name.

A component inside of it opens in the same way. A component cannot go into itself, or into one that it contains, because it would then never end. Studio says which one contains which. If the code has such a loop already, the canvas says that the component renders itself without end, and you can still remove one of the elements that make it.

You can copy a use of a component and paste it into another file, also together with other elements. Studio adds the import. A component that its file does not export cannot be used elsewhere, and Studio says so. A use has no name of its own in Layers, because it is called like its component.

It makes no difference whether a component has a file of its own or is in the file of the screen.

### Let every use have its own

A text, a look or the content of an open component is the same wherever the component is used, until you make it a property:

1. In the open component, select the element.
2. Choose **Make a property…** in Properties, in the menu of a right click or with `Ctrl+/`.
3. Choose what to make a property: its text, another value that is set, or **What is inside**.
4. Type a name for it and choose **Make property**.

Nothing looks different at first, because every use keeps what was there. Go back to the screen, select a use and give it its own value in Properties. What was inside becomes the content of the component, so you can then put other elements into a use.

If the code of the component does not allow it, Studio says why and changes nothing. A developer can add the property in the source then.

### Make a component

Select an element, or several that are next to each other, and choose **Create component…** in the menu of a right click or with `Ctrl+/`. Type a name, such as “order count”, and choose a new file or the file of the screen. A new file goes into the folder that most components of your app are in. If that is another one than the folder of the screen, you can also put it next to the screen. The dialog says what the component and its file will be called. Your selection becomes the first use of the new component.

![The dialog for a new component](images/create-component.png)

What the selection takes from the screen, such as a title, becomes a property of the component. A click that changes something on the screen still does, because the screen hands it to the component. A comment or a condition between the elements goes along with them. If something cannot be passed on safely, Studio says what is in the way and changes nothing.

Undo puts the elements back and removes the new file, unless it is used elsewhere by then. What you changed inside the component comes first, and Studio offers to open it and undo that. If something else changed the file, Studio asks: the content can go back into the screen as it is now, or the file stays.

## Make it do something

A new Switch or Dialog does nothing yet, because the app has to remember whether it is on or open. Simple cases need no developer:

- **Something that turns on and off** — Select it and choose **Add state** in its properties. The Close button in a Dialog then closes it. The state is called like the label and follows it when that changes.
- **A button** — Choose under **Interaction** what happens **On click**: open a dialog of this screen, turn something on or off, or go to an address. For an address, **Screen** lists the screens of the app and fills it in. The same list is there for everything else with an address, such as a List item or a Link button.
- **A link** — Choose **Make it a link** in the menu of a right click on a text. For a part of it, press Enter to edit the text, select the words and press `Ctrl+K` or the button above them. A text that comes from code, such as `{name}`, becomes a link as a whole.

A copy of something with a state gets a state of its own, so that the two do not change together. If they should, choose the same one for both under **State**. **Issues** lists controls that share a state until you say **Keep it shared**.

Studio first shows the code that it would add. **Apply** writes it, and `Ctrl+Z` takes it back. Try the result in Preview. For anything else, such as saving data, ask the assistant or a developer.

## Try the screen

`P` starts **Preview**, where the screen works as in the app. You can click, type and use the keyboard. `Ctrl+E` goes back to Design. It works everywhere, while `V` belongs to the app once you have clicked in it. If the app goes to the address of another screen, **Open** in the notice shows that one, so you can click through several.

To use the app for a moment without leaving Design, hold `Ctrl` and `Alt` and click.

Preview runs the code of the app. If the screen is connected to a real account, what you do there is real.

## Ask the assistant

`Ctrl+J` opens the assistant. A developer has to [turn it on](../README.md#set-it-up) first.

1. Select what you mean. “This” in your request is the selected element.
2. Write what should change, and check the switches below the request. They say what the assistant may do.
3. Watch the draft on the canvas. New code runs only after you choose **Run code**.
4. **Save** writes the result to the file. **Discard** leaves the file as it was. Or write another message to go on.

### When the assistant asks to run code

New code runs in the screen, on your computer, and can do what the app can. So Studio reads it first and lists what it newly does, for example **Talks to example.com with fetch** or **Loads left-pad, which is not in package.json**. **Uses nothing new** means that Studio found nothing of that kind.

- **A tick for each address** — If the code talks to a computer that the file did not call before, **Run code** and **Save** stay off until you tick **Let it talk to example.com**. Tick it only if you know why the screen needs that address.
- **An address worked out at run time** — Studio cannot tell where the code sends something, or whether a style loads a picture from somewhere. Choose **Read it first**, or ask the assistant to write the address out.
- **Code that this list cannot read** — A worker or a text runs as code. Studio lists the addresses that it finds in there, and there can be more.
- **If you are not sure** — Choose **Don't run**, or **Discard**. Nothing has happened until then.

The list is a reading of the code, not a guarantee, because code can hide what it does. That is also true of **Uses nothing new**. Below the list, the card says where the [network of the screen](#when-the-screen-tries-to-reach-another-computer) is open to. The question also says which addresses stay blocked, whatever you tick, and **Issues** names what the screen wanted to load.

![A finished draft with its summary, which waits for Save or Discard](images/assistant.png)

You can type `@` to mention a layer or a file, and paste a picture.

To ask without leaving the canvas, select something and press `Ctrl+K`. A box opens next to it. Write what should change, or click an idea. When the draft is ready, **Save** keeps it, **Discard** takes it back, and another request in the box refines it. `Esc` puts the box away.

![The box for a request next to the selected element](images/ask.png)

Each changed layer has a small mark above its corner, and one that was removed at the gap where it was. Click it to see the code before and after. **Take back** undoes only that change and leaves the rest of the draft, also for one rule of a style sheet.

A draft belongs to its screen. If you open another screen meanwhile, the box names the file of the draft and offers to go there. A request that you write on the new screen is about the new screen.

If another program saves the file, a finished draft moves on to the new version. If both changed the same layer, Studio tells you on the canvas, and you can bring back what still fits or copy the changes.

While the assistant works, you cannot edit the file yourself. When its draft is finished, you can go on by hand: your edits go into the draft, and `Ctrl+Z` takes them back one by one. **Save** keeps all of it as one step in History, and **Discard** takes all of it back.

If you close the window that asked, the draft is not lost. Open the screen in another window and choose **Take over this draft**. **Discard…** works in every window, after a question.

![A bar above a draft whose window was closed, with the button to take it over](images/take-over.png)

## Tidy

Put values in the quick way: a gap of 14, a color you picked, a `style` here and there. Tidy moves them afterwards to what the project really uses.

If Studio finds something, **Properties** has a line such as **Tidy · 9**, about the selected layer and everything in it, or about the whole screen with nothing selected. Click it for the list, which is in groups such as **Raw values with a token**. Each line names its layer with its text and says what changes, such as gap 14 → lg (16). Point at a line to see the layer on the canvas, and click it to select the layer. **Apply** at its end does what the line says, also if that changes the look, and `Enter` on the line does the same and goes on to the next one. Where two values would do, there is a button for each, such as `lg (16)` and `xl (24)`. **Apply all** next to the name of a group does the lines of that group. Every click is one step for `Ctrl+Z`. The switch above the list shows only what is exact, or only what changes the screen:

- **Exact** — The screen stays as it is: a gap of 16 is the token `lg`, a `style` says what the component has a property for, a value applies anyway, or a container does nothing. **Apply 7 exact ones** does all of them as one step, without the assistant.
- **Changes** — A value is near a token, and the line says by how much the screen changes. If two values that differ now would become the same token, both lines say so. Or Studio cannot tell alone, for example with a color that five layers repeat, or a Button with a padding of its own. For a value that no token comes near, the line names those on both sides, such as "41 is between xl (24) and 2xl (48)", and you choose one, or the assistant does. A component of the file that nothing uses any more is listed too, since taking it away is code. **Ask the assistant** at a line or a group is about that alone, and **Ask the assistant for the other 2** makes a draft of them, which says what moved and by how much. **Save** or **Discard** it like any other.

You can also ask in your own words with **Tidy this screen**, or `/tidy` in the box of `Ctrl+K`. The assistant then does both kinds in one draft and lists them apart.

While **Compare widths** is on, a group **Does not fit at a width** lists words that break in the middle and layers that are cut off or too large for their place, such as "At 320 px, “Visa” breaks in the middle of the word." The same is in **Issues** for every width on the canvas, with a dashed mark on the layer in that frame.

A color that is equal to one of the theme looks the same now. As a token it also follows light and dark, so look at the other theme once.

![The list of what is untidy on a screen, with a button for each row and the ways to tidy up all of them](images/tidy.png)

## Take something back

`Ctrl+Z` takes back your last change in the open file, and `Ctrl+Shift+Z` repeats it. One drag is one step, and so is a whole request to the assistant. If your last change was in another file, Studio offers to open that file and undo it there. A change cannot be undone after another program saved the file, or while the file is deleted, and Studio says so.

`H` opens **History** with what was saved in Studio, the newest first. Click an entry to see what it changed. Its **Undo** takes back that entry.

![History with a request to the assistant, and what it changed](images/history.png)

`Ctrl+Z` takes back only what you did in this window. Both are still there after you load the page again or restart Studio. For older versions, use Git.

## Work with others

Several windows can have the same screen open, on this computer. Each has a color, and you see what the others have selected.

![A colored outline around the element that is selected in Window 2](images/windows.png)

One window changes a file at a time. While somebody else drags or an assistant works, your controls are disabled for that moment, and the toolbar says who is editing. A field that you are typing in stays open, and your value is saved when the other one is done. If a developer saves the file in an editor, you see the new version at once and keep your selection.

## When something is wrong

![A screen that has an error. The last version that worked stays on the canvas](images/problem.png)

| What you see                                          | What to do                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The canvas has an error                               | The last version that worked stays visible. Click the error to see the line in **Code**. `Ctrl+Z` helps if it was you                                                                                                                                                                   |
| The screen needs properties                           | Choose **Preview states…** and give it example values                                                                                                                                                                                                                                   |
| A property cannot be changed                          | Code decides it. The field names the line                                                                                                                                                                                                                                               |
| A component cannot be put somewhere                   | Studio says why. A Text, for example, holds no other components                                                                                                                                                                                                                         |
| “Your change was not saved”                           | Somebody changed the same property or text, or the element is gone. Look at the new version and make the change again                                                                                                                                                                   |
| Everything is disabled                                | Look at the toolbar for who is editing. New code of the assistant may wait for your answer                                                                                                                                                                                              |
| Issues has a number                                   | Open it. It lists missing labels, buttons without an action and similar things. Most have a button that fixes them                                                                                                                                                                      |
| Studio is disconnected                                | Check the terminal where it was started. Start it again if it has ended. Values that you type in Properties meanwhile are saved then, but not those under **Style sheet**. If somebody else changed the same property or text, Studio lists what it could not save, and you can copy it |
| The terminal says that another edit server is running | Only one Studio can run for a project. Use the one that is open, or end it                                                                                                                                                                                                              |
| “The screen does not load”                            | The browser does not open `screen.localhost`. Try Chrome                                                                                                                                                                                                                                |

### When the screen tries to reach another computer

**Network** in the bottom bar says where the code of the screen may go: everywhere, only to this app, or to the hosts of a list. It is a setting of the project, so your choice is written to `nox-studio.config.ts` and holds for everybody who works on it.

At first it is only this app. If the screen wants something from elsewhere, a line above it says so. Choose **Show** to see what it is:

![A notice above the screen with three places, each with a box to tick](images/network.png)

- **What it is** — Behind each name stands what the screen wanted from there, such as a picture, a font or data. The text below says what the screen is like without it.
- **Allow** — Lets the screen load from there, and loads the screen again. Choose it for the backend of your app, its fonts or its pictures. With several places, tick those that you know.
- **on this computer** — Another program on your computer, most often the backend of your app. Allow it if you know that yours has the port at the end of the name.
- **needed by fonts.googleapis.com** — Fonts of Google come from two places. Tick both.
- **Keep blocked** — Leaves it blocked and does not ask again in this tab. **Issues** keeps it in the list, with **Ask again** and **Allow**.
- **A name in two spellings** — Some letters look like others. Compare the name in brackets, and keep it blocked if you do not know it.
- **This request comes after code by the assistant was run** — The code of the assistant could be what asks. Studio wants a second yes.

To have no such questions, choose **Open to every address** under **Network**. Code of the assistant can then send something anywhere as well.

If Studio cannot edit the file, it shows the lines to paste. The screen follows as soon as you save them. If there is a mistake in the file, the line above the screen names the place, and Studio goes on with the last settings that worked.

## Shortcuts

`?` shows this list in Studio. Single letters work while no field is being edited.

While the keyboard is on a control in Properties, shortcuts do not change or select layers, so `Ctrl+A`, `Ctrl+D` or pasting do nothing there. Click the canvas first, or press Enter in a field. What is about all of Studio works everywhere: undo and redo, `Ctrl+K`, `Ctrl+/`, `Ctrl+J`, `Ctrl+O`, `Ctrl+E`, `Ctrl+\` and the zoom.

### Tools

| Keys           | Action                                                 |
| -------------- | ------------------------------------------------------ |
| `V`            | Design, unless the app has the keyboard                |
| `P`            | Preview the running screen                             |
| `Ctrl+E`       | Switch between Design and Preview, also inside the app |
| `T`            | Insert a text and type                                 |
| `F`            | Draw a Stack, or a div without Nox                     |
| `R`            | Draw a Box, or a div without Nox                       |
| `/`            | Insert a component                                     |
| `Ctrl+/`       | Find any command, component or screen                  |
| `C`            | Show or hide code                                      |
| `H`            | Show or hide history                                   |
| `Ctrl+J`       | Ask the assistant                                      |
| `Ctrl+K`       | Ask about the selection, next to it                    |
| `Ctrl+O`       | Open a file                                            |
| `Ctrl+Z`       | Undo                                                   |
| `Ctrl+Shift+Z` | Redo                                                   |
| `Ctrl+Y`       | Redo                                                   |
| `?`            | Show this list                                         |

### View

| Keys                 | Action                     |
| -------------------- | -------------------------- |
| `Scroll`             | Pan                        |
| `Shift+Scroll`       | Pan sideways               |
| `Space+Drag`         | Pan                        |
| `Middle button+Drag` | Pan                        |
| `Ctrl+Scroll`        | Zoom at the pointer        |
| `Ctrl+=`             | Zoom in                    |
| `Ctrl+-`             | Zoom out                   |
| `Ctrl+0`             | Zoom to 100%               |
| `Shift+1`            | Zoom to fit                |
| `Shift+2`            | Zoom to selection          |
| `Shift+R`            | Show or hide rulers        |
| `Ctrl+\`             | Show or hide the interface |

### Selection

| Keys                   | Action                                                |
| ---------------------- | ----------------------------------------------------- |
| `Double-click`         | Go inside, or edit text                               |
| `Ctrl+Click`           | Select the innermost element                          |
| `Shift+Click`          | Add to the selection, or take out                     |
| `Drag on empty canvas` | Select everything in an area                          |
| `Ctrl+A`               | Select all siblings                                   |
| `Enter`                | Select the children, edit text or open the component  |
| `↑ ↓`                  | Previous or next row in Layers                        |
| `← →`                  | Close or open a row in Layers                         |
| `Shift+Enter`          | Select the parent                                     |
| `Esc`                  | Select the parent, or leave an open component         |
| `Tab`                  | Next sibling, and after the last one the next control |
| `Shift+Tab`            | Previous sibling                                      |
| `Alt+Hover`            | Measure distances                                     |
| `Ctrl+Alt+Click`       | Use the app without leaving Design                    |

### Edit

| Keys             | Action                                                            |
| ---------------- | ----------------------------------------------------------------- |
| `Arrows`         | Reorder among siblings, or offset a LayerItem                     |
| `Shift+Arrows`   | Offset a LayerItem by 10                                          |
| `Ctrl+[ ]`       | Move towards the start or the end                                 |
| `Alt+↑ ↓`        | Reorder in Layers                                                 |
| `Drag`           | Reorder, or hold still over a container for a second to go inside |
| `Ctrl+Drag`      | Move into a container at once                                     |
| `Alt+Drag`       | Drag a copy of the selection                                      |
| `Ctrl+Drag`      | Resize or space without snapping                                  |
| `Shift+Drag`     | Turn dragged spacing into a token                                 |
| `Shift+Drag`     | Keep the proportions while you resize or draw                     |
| `Shift+A`        | Wrap in a Stack, or a div without Nox                             |
| `Ctrl+G`         | Group in a Stack, or a div without Nox                            |
| `Ctrl+Shift+G`   | Ungroup                                                           |
| `Ctrl+⌫`         | Unwrap a container                                                |
| `Ctrl+C / X / V` | Copy, cut and paste                                               |
| `Ctrl+Alt+C`     | Copy the properties of a layer                                    |
| `Ctrl+Alt+V`     | Paste them on the selection                                       |
| `Alt+A`          | Align left                                                        |
| `Alt+H`          | Align horizontal centers                                          |
| `Alt+D`          | Align right                                                       |
| `Alt+W`          | Align top                                                         |
| `Alt+V`          | Align vertical centers                                            |
| `Alt+S`          | Align bottom                                                      |
| `Alt+Shift+H`    | Distribute horizontally                                           |
| `Alt+Shift+V`    | Distribute vertically                                             |
| `0 – 9`          | Opacity: 5 is 50%, 0 is 100%, 2 and 5 are 25%                     |
| `Ctrl+Shift+L`   | Lock on the canvas, or unlock                                     |
| `Ctrl+Shift+H`   | Hide while designing, or show                                     |
| `Ctrl+D`         | Duplicate                                                         |
| `F2`             | Rename                                                            |
| `Ctrl+R`         | Rename                                                            |
| `Del`            | Delete                                                            |
| `⌫`              | Delete                                                            |
| `↑ ↓`            | Change a number by 1                                              |
| `Shift+↑ ↓`      | Change a number by 10                                             |
| `→ ←`            | Go from the end of a field to its buttons, and back               |
| `Enter / Esc`    | Finish typing on the canvas, which saves the text                 |
| `Esc`            | Cancel a drag, or what was typed in a field                       |
