# Packages of JavaScript

A map, a chart or a text editor can come from a package of npm. A `widget` is a part of a page that a JavaScript module
draws. The program gives it a value and gets others back, and the types of both are the ones of the program:

```espuki
import "html.espuki".
import "widgets.espuki".

Struct [$latitude Float64, $longitude Float64, $label U8String?] → Place.
Struct [$latitude Float64, $longitude Float64] → Point.
Sum [$pressed Point] → MapEvent.

core {map of (List of Place) $places} (Html of MapEvent) {
  $section [$class "map"] [
    widget (url "/map.js") showing places sending Point as {MapEvent [$pressed _]}
  ]
}.
```

A widget that sends nothing is `widget (url "/chart.js") showing points`.

## The module

The module exports one function. It gets the element where it draws, the first value, and a function to send values:

```js
import L from 'leaflet';

export default function (element, places, send) {
  const map = L.map(element).setView([9.93, -84.08], 13);
  const markers = L.layerGroup().addTo(map);
  function show(places) {
    markers.clearLayers();
    for (const { latitude, longitude, label } of places) L.marker([latitude, longitude], { title: label ?? '' }).addTo(markers);
  }
  show(places);
  map.on('click', ({ latlng }) => send({ latitude: latlng.lat, longitude: latlng.lng }));
  return { update: show, remove: () => map.remove() };
}
```

- `update` gets each new value, and `remove` runs when the widget leaves the page. Both can be missing.
- The function can be `async`. The widget gets the newest value once it is ready.
- The function gets another one as its fifth argument, `fail`, for a module that breaks later, as in an event of its own:
  `fail(problem)` does the same as an exception of the first function ([when a module fails](#when-a-module-fails)).
- The page never changes what is inside the element, and the focus, the scroll and the animations are of the module.
- A module can also draw nothing and listen to the element around its own, for what the library has no event for, such as
  the size of a table or the first row in sight. It never changes that element, and it stops listening in `remove`.
- The element is a block without a height, so give one to it in CSS: `.map espuki-widget { height: 20rem; }`.

A browser does not know the packages of npm, so put the module and its packages in one file, which goes with the other
files of the page:

```sh
npm install leaflet
npx esbuild map.js --bundle --format=esm --minify --outfile=files/map.js
```

The page only runs scripts of the site. If a package wants to load one from another site, copy it to the folder too.

**Pictures, styles, fonts and data of other sites need a permission too**, in
[the settings of the site](../README.md#what-the-pages-can-load). A map with tiles of `https://tiles.example.com` needs that site in
`$pictures`, and a package that asks another site for data needs it in `$connections`.

## Parts of the page inside a widget

A widget can hold parts that the program draws, such as a form inside a map. Each part has a name, and the module only
decides where it goes:

```espuki
Sum [$typed U8String] → SearchEvent.

core {map with search U8String $wanted} (Html of SearchEvent) {
  widget (url "/map.js") showing wanted holding [
    [$name "search", $part ($input [$value wanted, $ariaLabel "Search", $oninput (with text {SearchEvent [$typed _]})] [])]
  ]
}.
```

`sending … as {…}` goes before `holding` in a widget that also sends values. The module gets a fourth argument, which puts
the part with a name inside an element of the module, before another one or at the end:

```js
export default function (element, wanted, send, place) {
  const corner = document.createElement('div');
  element.append(corner);
  place('search', corner);
  return { update(next) { place('search', corner); } };
}
```

- A part is a block, as the widget is. For one in a line of text, use CSS: `.map espuki-part { display: inline; }`.
- The program goes on changing the parts and answering to their events, also the ones of other widgets inside them.
- `place` gives `false` when there is no part with that name. It can move a part again at any time, and a part that has not
  been placed is not in the page.
- `update` also runs when a part arrives or goes away. The page takes away the elements of a part that goes.
- Inside an element with `contenteditable`, give the element around a part `contenteditable="false"`.

## Until the module runs

The first answer of a site has the parts of a widget one after another, so a person and a search engine can read them before any
script runs. A module that then hides one of them, as a notice that somebody accepted already, would make it flash. The element of
a widget has the attribute `data-loading` until its module runs, so one line of CSS hides the parts until then:

```css
espuki-widget[data-loading] { visibility: hidden; }
```

- The hidden parts keep their place in the page, so nothing moves when the module shows them. Use `display: none` when they should
  take no space.
- Write it only for the widgets that need it, as `.notice espuki-widget[data-loading]`, when the parts of others can be read before.
- The attribute goes away right before the function of the module runs, so the module can measure its element and give the focus to
  something inside. It also goes away when the module fails, and the parts are seen then.
- A browser that runs no scripts never shows them. The rule inside `@media (scripting: enabled) { ... }` leaves them there for it.

## When a module fails

The element of the widget has the attribute `data-failed`, the console has the error, and the rest of the page goes on. The parts
that the module did not place show one after another. So the page can say what to do then, in a part that the module never places:

```espuki
Struct [$level NaturalNumber] → Game.

core {game at NaturalNumber $level} (Html of Never) {
  $div [$class "game"] [
    widget (url "/game.js") showing (Game [$level level]) holding [
      [$name "instead", $part ($p [] "Your browser cannot run the game. It needs a newer version.")]
    ]
  ]
}.
```

```css
.game espuki-widget[data-loading] { visibility: hidden; }
```

Without the line of CSS, a person sees that part until the module runs. With several parts, this one leaves only the one for the
failure: `espuki-widget[data-failed] > espuki-part:not([name="instead"]) { display: none; }`.

## A widget written in Espuki

The module of a widget can also be a program in Espuki, for what has to happen in the browser, such as a game. The compiler writes it
for the folder of the files of the site, as WebAssembly with a script that runs it:

```sh
espuki build --target wasm32-unknown-unknown dial.espuki files/dial.wasm
```

It writes `files/dial.js` too, which is the module: `widget (url "/dial.js") showing (Label [...]) sending Pressed as {...}`. The
types of the values are the ones of the program, so the page can import them:
`import "dial.espuki" only [Label, Pressed].`

This program shows a text and how often the person pressed it. `widget_programs.espuki` has what the page and the program say to each
other, and the module "javascript" of the language reaches everything else in the browser:

```espuki
import "javascript".
import "widget_programs.espuki".

Struct [$words U8String] → Label.
Struct [$presses NaturalNumber] → Pressed.

Struct [$words U8String, $presses NaturalNumber] → Dial.
Sum [$label Label, $press Nothing] → DialNews.
# What the browser calls.
Sum [$pressed Nothing] → DialCall.

core {Dial $dial after DialNews $news} Dial {
  news match [$label {dial with [$words (_ $words)]}, $press {dial with [$presses ((dial $presses) plus 1)!]}]
}.
core {words of Dial $dial} U8String {[dial $words, U8String of (dial $presses)] separated by ": "}.
core {presses of Dial $dial after DialNews $news} Pressed? {
  news match [$label {nothing}, $press {Pressed [$presses (dial $presses)]}]
}.

core {shown Label $label} DialNews {DialNews [$label label]}.
core {press} DialNews {DialNews [$press nothing]}.
core {empty dial} Dial {Dial [$words "", $presses 0]}.
core {presses} PageFunction {page function for (DialCall [$pressed nothing])}.

# Lives until the widget goes away, which ends the program.
shell {live as Dial $dial with (Queue of DialNews) $news in JavaScriptObject $element} Nothing {
  take from news; match [
    $none {},
    $some {
      _ → next.
      dial after next → changed.
      element sets "textContent" to (js (words of changed)).
      (presses of changed after next) match [$none {}, $some {send _ to the page}].
      live as changed with news in element
    }
  ]
}.

shell {main} Nothing {
  (page) gets object "element" → element.
  queue DialNews → news.
  answer a widget showing Label hearing DialCall with {
    _ match [
      $shown {put (shown _) in news},
      $called {(_ $call) match [$pressed {put (press) in news}]}
    ]
  }.
  element runs "addEventListener" with [js "click", js (presses)].
  live as (empty dial) with news in element.
}.
```

- `answer a widget showing _ hearing _ with {...}` runs its block for the first value, for each new one, and for each call of a
  function that the program gave to the page. `page function for _` makes such a function from a value of the type after `hearing`,
  such as `DialCall [$pressed nothing]` or `ShopCall [$plant 7]`. The block gets that value in the `$call`, and what the browser gave,
  such as the event, in the `$values`. So the compiler finds a call that the block forgets.
- A program calls it once, before it gives a function to the page. The block runs at once until its first wait, so it can call
  `preventDefault` of an event. A program without functions for the page leaves `hearing _` out, and its block gets each value.
- The program ends with its widget: its pictures and its waits stop, its memory goes away, and an event of `window` that it listened to
  does nothing any more.
- A program that has to do something at its end, such as stop a sound, gives the page a function for it:
  `(page) sets "remove" to (js (page function for (DialCall [$gone nothing])))`. Then the program has to end itself after that call, for example by closing
  the queue where `main` waits.
- `lend ((_ $values) gets object "0") to {...}` gives the event back to the page after the block. The page keeps an object of
  which the program says nothing until the program ends, so a game needs this for each event.
- `place the part "colors" in corner` puts a part of the page at the end of an element, and `place the part "colors" in corner before
  canvas` before something in it.
- Each widget runs a program of its own, with its own memory. The ones with the same module load it once. A tool of the browser shows
  more than 4 MB for each program, which are mostly a place for calls that the program never uses. A small one took about 0.5 MB of
  real memory in Chromium, so a page can have dozens of them. For programs that need much more, as the ones that paint, see
  [one program for many widgets](#one-program-for-many-widgets).
- The browser loads the program after it calls the module. The element is empty until then, so
  `espuki-widget:empty::before { content: "Loading..."; }` shows something meanwhile.
- The program needs Chrome 112, Firefox 121 or Safari 18.2, or a newer one. In others the module fails, and the page shows
  [what it has for that](#when-a-module-fails).
- A failed assertion ends only the program of that widget, also when it comes later. Its report is on the console, what it drew stays
  as it was, and the page shows what it has for a module that fails.
- The browser asks for `dial.js` and `dial.wasm` again in each document, unless their names have a hash of the program, as in
  `files/dial.3f2a9c1b7d4e6f80.wasm` ([files that never change](responses.md)). Compressed files are about a quarter as large, and
  [the proxy](internet.md#the-proxy) can send them.

`examples/garden.espuki` has a canvas with movement and a part of the page inside.

### One program for many widgets

A page with many pictures would start a program for each one, and each program keeps its own drawings. With `in one program`, all the
widgets of the page with that module share one:

```espuki
Struct [$plant U8String] → Seedling.

core {seedling of U8String $plant} (Html of Never) {
  (widget (url "/seedlings.js") showing (Seedling [$plant plant])) in one program
}.
```

The words also go after the other forms of `widget`, with `sending` and `holding`. With `widget_programs.espuki`, the program hears about each widget:

```espuki
Sum [$pressed Widget] → SeedlingCall.

core {listener for Widget $widget} (List of JavaScriptArgument) {
  [js "click", js (page function for (SeedlingCall [$pressed widget]) of widget)]
}.

# What `main` of the program does.
shell {draw the seedlings} Nothing {
  answer the widgets showing Seedling hearing SeedlingCall with {
    _ match [
      $opened {
        _ → new.
        element of (new $widget) → element.
        element sets "textContent" to (js ((new $value) $plant)).
        element runs "addEventListener" with (listener for (new $widget))
      },
      $changed {
        _ → changed.
        (element of (changed $widget)) sets "textContent" to (js ((changed $value) $plant))
      },
      $closed {},
      $called {(_ $call) match [$pressed {(element of _) sets "title" to (js "Pressed")}]}
    ]
  }
}.
```

- The program starts with the first widget and ends after the last one. When a change of the page takes away all of them and brings
  others, it goes on.
- A `Widget` can be a key of a map, for what the program keeps about each one, and a call can say which one it is about.
- `page function for _ of widget` belongs to a widget and does nothing after `$closed`. Without `of widget`, a function is for the whole
  program, such as the one for the next frame of all the pictures.
- `send _ to the page of widget` and `place the part "name" of widget in corner` do for one widget what they do in a program with only one.
- A value of another type or an exception in the block only fails that widget, and the program hears nothing more of it when that
  happens in `$opened`. `fail widget because "There is no such plant."` says that a widget failed at any other time.
- A failed assertion, or an exception outside of the block, stops the program, so all its widgets fail. The next new widget starts another
  one.
- When the block only puts the news in a queue, a widget can be gone before the program comes to its `$opened`. Its element is one that
  nobody sees then, and `$closed` is the next news about it.
- A program for one widget does not run `in one program`, and one for many needs these words. The console says so.

### A whole picture in one call

A picture on a canvas can have ten thousand calls. With `page_steps.espuki`, core code makes them as a value, and the program gives all
of them to the page together:

```text
import "page_steps.espuki".

core {fall} KeptObject {kept object "fall"}.

core {picture of (List of Float64) $places} PageSteps {
  (no steps) keeping (fall) from "createLinearGradient" with [js 0.0, js 0.0, js 0.0, js 90.0]; _ running "addColorStop" with [js 0.0, js "red"] on (fall); _ setting "fillStyle" to (js (fall)); _ running "fillRect" with numbers [0.0, 0.0, 300.0, 90.0]; _ running "stroke" with [js (the same "Path2D" from ("M _ _ L _ _" with numbers places))]
}.

context does (picture of places).
```

- Without `on`, a step is for the object before `does`. After `on` goes a kept object or a JavaScriptObject that the program has.
- `keeping _ from _ with _` keeps what a function gives, `keeping _ as new _ with _` a new object, and `keeping _ from the member _` what a
  member has, such as `style` of an element. Write one core function for each name, so the compiler finds a wrong one.
- `the same _ from _` is an object that the page makes once for the same words and numbers. Use it for each path, and write its words in
  the code: words that the program joins for each picture take longer to read.
- A step that fails throws an exception with its number and its name, and the steps after it do not happen.
- Both modules have a `js _`. A file that needs both gives one of them another name:
  `import "javascript" only [{js _} as {value _}].`
- `picture with [$steps ((picture $steps) running ...)]` in one expression changes the list in its place. When the new steps are ready before,
  each step copies the whole list, which `espuki copies` shows.

## A picture of another site

A mail or a document of somebody else can have pictures of any site. When the page loads one, its site learns the network address of
the reader and when they read the text. So show a button first, and load the picture only after the person presses it.

The page cannot get the permission for one more site then, because a browser never changes what an open page can load. The library
has a function that shows the picture in a small frame, whose document can load pictures of that one site and nothing else:

```js
import { framedPicture } from '/outside-picture.js';

export default function (element, { address, description, button, failure }) {
  const press = document.createElement('button');
  const message = document.createElement('p');
  press.textContent = `${button} ${new URL(address).host}`;
  message.setAttribute('role', 'status');
  press.onclick = async () => {
    press.disabled = true;
    message.textContent = '';
    try {
      await framedPicture(element, address, { description });
      press.remove();
      message.remove();
    } catch {
      message.textContent = failure;
      press.disabled = false;
    }
  };
  element.append(press, message);
}
```

The program gives the address and the words:

```espuki
Struct [$address U8String, $description U8String, $button U8String, $failure U8String] → OutsidePicture.

core {picture at U8String $address described as U8String $description} (Html of Never) {
  widget (url "/outside.js") showing (OutsidePicture [
    $address address,
    $description description,
    $button "Fetch from",
    $failure "The picture did not come. It may be gone, or its site may have moved it."
  ])
}.
```

Show this widget only for whole addresses with `https://`, because `new URL(address)` fails for others. `other site of _` in
`site_settings.espuki` says which ones have a site.

`framedPicture` puts the frame at the end of the element, and gives it once the picture is there. These are its options:

| Option | What it is |
| --- | --- |
| `description` | the text for people who do not see the picture |
| `width`, `height` | the size in pixels. With one of them, the other one follows the proportions of the picture. Without them, it has its own size |
| `patience` | how many milliseconds the picture can take, 30,000 without it |

- The frame is never wider than its element, and it is transparent where the picture is.
- The promise fails when no picture comes, and the frame is gone then. That also happens when the site sends the browser to another
  site, because the person only chose the first one, and with an address that does not start with `https://`.
- Nothing in the frame can run, and it has no forms. The other site never gets the address of the page. In Chromium it gets no
  cookies either, and in other browsers their own rules for cookies decide.
- Keep every `iframe` out of a text that somebody else wrote. One with the address of this document would load its picture before the
  person presses anything.
- The server of the program does not load the picture. It only gives the document of the frame, and only to a frame of its own pages.
- The pointer goes through the frame, so the element around it gets the presses, the wheel and the fingers, and the page still hears the
  keys. Put a `title` or a link on that element. The menu of the browser to save a picture is not there.
- The button had the keyboard, and it goes away. When the page listens to keys, give the focus to the element around the frame, with
  `tabindex="-1"`. In a line of text, that element needs `display: inline-block`, or its focus ring is broken in two.
- A frame that moves to another place of the page loads its picture again.
- When a tool puts the module and its packages in one file, leave this script out of it, as with
  `npx esbuild outside.js --bundle --format=esm --external:/outside-picture.js --outfile=files/outside.js`.

## The values

| Espuki | JavaScript |
| --- | --- |
| `U8String` | a text |
| `Boolean` | `true` or `false` |
| `Integer`, `NaturalNumber`, `Float64` | a number |
| a number with a range, `Bounded [...]` | a number inside the range |
| `List of T` | an array |
| an optional value | the value or `null`, and what the module sends can leave it out |
| `Nothing` | `null` |
| a struct | an object with its fields |
| a sum | the name of the variant when it has no value, or an object such as `{ circle: 3 }` |
| a map with texts as keys, only to the module | an object |
| `Json`, `JsonText` | any value |

The compiler refuses a type that is not in the table. A value that the module sends with another form never reaches the
program, and the console of the browser says so. A number with decimals is not an `Integer`.

The program sends the whole value again when a part of it changes. With thousands of points, give the module an address
where it can load them.
