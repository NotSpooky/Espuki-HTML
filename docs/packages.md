# Using JavaScript packages

You can use npm packages in your pages, for example for a map, a chart or a text editor. To do this, write a small JavaScript module and add it to
your page with `widget`. You choose the types of the values that go in and out:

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

If you don't need any values back, use `widget (url "/chart.js") showing points`.

## Writing the module

Export a single function. You get the element to draw in, the first value, and a function for sending values back:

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

* Return an object with `update`, for new values, and `remove`, for when the widget is removed from the page. You can leave out either of them.
* The function can be `async`. When it's ready, you will get the latest value.
* If something goes wrong later, for example in one of your own events, call `fail(problem)`. `fail` is the fifth argument of the function. See
  [when a widget fails](#when-a-widget-fails).
* The page never touches the inside of your element. You are in charge of its focus, scrolling and animations.
* You don't have to draw anything. You can also use a widget to listen to the element around it, for example to find out the size of a table. Don't
  change that element, and stop listening in `remove`.
* The element is a block with no height. Set one in your CSS: `.map espuki-widget { height: 20rem; }`.

Then bundle your module with its packages into a single file, and put it in the folder with your other files:

```sh
npm install leaflet
npx esbuild map.js --bundle --format=esm --minify --outfile=files/map.js
```

Scripts can only be loaded from your own site. If a package needs a script from another one, copy it to your folder. For images, styles, fonts and
data, you can [allow other sites](components.md#content-from-other-sites). For example, for a map with tiles from `https://tiles.example.com`, add
that site to `$pictures`. If a package makes requests to another site, add it to `$connections`.

## Putting components inside a widget

You can also put your own components inside a widget, such as a form on top of a map. Give each one a name:

```espuki
Sum [$typed U8String] → SearchEvent.

core {map with search U8String $wanted} (Html of SearchEvent) {
  widget (url "/map.js") showing wanted holding [
    [$name "search", $part ($input [$value wanted, $ariaLabel "Search", $oninput (with text {SearchEvent [$typed _]})] [])]
  ]
}.
```

If you also use `sending … as {…}`, write it before `holding`.

In your module, there is a fourth argument, for placing a component in an element of yours. It goes at the end, or before another element if you give
one:

```js
export default function (element, wanted, send, place) {
  const corner = document.createElement('div');
  element.append(corner);
  place('search', corner);
  return { update(next) { place('search', corner); } };
}
```

* The component is still part of your page. It's updated as usual, and you will receive its events, even from other widgets inside it.
* You can move it to another place at any time. Components that you haven't placed aren't in the page. If there is no component with that name,
  you get `false`.
* `update` is also called when a component is added or removed.
* A component is a block, like the widget itself. To use it in a line of text, add this CSS: `.map espuki-part { display: inline; }`.
* If you are using `contenteditable`, set `contenteditable="false"` on the element around the component.

## While a widget is loading

The components inside a widget are visible before the module has loaded. Sometimes this isn't what you want, for example for a notice that the visitor
has already closed. While the widget is loading, it has the attribute `data-loading`. Use this CSS to hide it:

```css
espuki-widget[data-loading] { visibility: hidden; }
```

* With `visibility: hidden`, there is an empty space until the widget is ready, and nothing moves afterwards. If you don't want the space, use
  `display: none`.
* Use it only where you need it, for example with `.notice espuki-widget[data-loading]`.
* The attribute is removed just before your function is called. You can already measure the element or move the focus there. It's also removed if the
  widget fails.
* Without JavaScript, the widget would be hidden forever. To avoid this, put the rule inside `@media (scripting: enabled) { ... }`.

## When a widget fails

If there is an error in a widget, you will see it in the browser console, and the rest of the page continues to work. The widget has the attribute
`data-failed`, and all the components that you haven't placed are shown. You can use this for a message:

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

The CSS hides the message while the widget is loading. If there are more components in the widget, add this rule to show only the message:
`espuki-widget[data-failed] > espuki-part:not([name="instead"]) { display: none; }`.

## Writing a widget in Espuki

You can also write a widget in Espuki, for anything that needs to run in the browser, such as a game. It's compiled to WebAssembly:

```sh
espuki build --target wasm32-unknown-unknown dial.espuki files/dial.wasm
```

You also get `files/dial.js`, which is the module for your page: `widget (url "/dial.js") showing (Label [...]) sending Pressed as {...}`. Import the
types of the values from your widget: `import "dial.espuki" only [Label, Pressed].`

This widget shows a text and counts the clicks on it. `widget_programs.espuki` is for talking to the page, and the module "javascript" of the language is
for everything else in the browser:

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

There is a bigger example, with a canvas and animations, in `examples/garden.espuki`.

**Talking to the page**

* Call `answer a widget showing _ hearing _ with {...}` once, before you use any `page function for _`. Your block runs for the first value, for every new
  value, and for every call from the browser. If you don't have any page functions, leave out `hearing _`.
* Use `page function for _` to get a function for the browser, for example for an event listener. Give it a value of your own type, such as
  `DialCall [$pressed nothing]` or `ShopCall [$plant 7]`. In your block, you will find it in `$call`, and the arguments from the browser in `$values`. If you
  forget about one of your calls, you will get a compile error.
* To get the event of a listener, use `(_ $values) gets object "0" → press`. You can only use it until the end of that block.
* Your block runs immediately, until it has to wait for something. This means that you can call `preventDefault` there.
* To place a component, use `place the part "colors" in corner`, or `place the part "colors" in corner before canvas`.

**Starting and stopping**

* Your program is loaded after the page. Until then the element is empty, and you can show something with CSS:
  `espuki-widget:empty::before { content: "Loading..."; }`.
* When the widget is removed, your program ends, along with its animations and timers. Its event listeners don't do anything after that.
* If you have something to do at the end, such as stopping a sound, use
  `(page) sets "remove" to (js (page function for (DialCall [$gone nothing])))`. You will then have to end the program yourself, for example by closing the
  queue in `main`.
* After a failed assertion, only this widget stops. Its last drawing stays there, the report is in the console, and [your message](#when-a-widget-fails) is shown.

**Browsers and size**

* You need Chrome 112, Firefox 121, Safari 18.2, or a later version. In older browsers, the widget fails.
* `dial.js` and `dial.wasm` are requested again for every page, unless there is a hash in their names, like in `files/dial.3f2a9c1b7d4e6f80.wasm` (see
  [caching files](responses.md#caching-files)). You can also compress them to about a quarter of their size and serve them from
  [the proxy](internet.md#the-proxy).
* Every widget is a separate program with its own memory, although the file is only loaded once. The browser tools show more than 4 MB for each one, but most of it is never used. A small one
  took about 0.5 MB in Chromium. Dozens of them on a page are fine. If they need more memory, use [one program for all of
  them](#one-program-for-many-widgets).

### One program for many widgets

If there are many widgets of the same kind on a page, for example many small pictures, you can use a single program for all of them. Add `in one program`:

```espuki
Struct [$plant U8String] → Seedling.

core {seedling of U8String $plant} (Html of Never) {
  (widget (url "/seedlings.js") showing (Seedling [$plant plant])) in one program
}.
```

You can also use it together with `sending` and `holding`. In your program, you get an event for each widget:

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

* The program starts with the first widget, and ends after the last one. If you replace all the widgets at once, it keeps running.
* You can use a `Widget` as the key of a map, for the data of each one.
* `page function for _ of widget` only works until that widget is closed. Without `of widget`, the function is for the whole program, for example for the
  next frame of an animation.
* Use `send _ to the page of widget` and `place the part "name" of widget in corner` for a single widget.
* If there is an exception in your block, or a value of the wrong type, only that widget fails. After a failure in `$opened`, there are no more events for
  it. If you find a problem yourself, use `fail widget because "There is no such plant."`.
* After a failed assertion, or an exception outside the block, all the widgets fail. The program is started again for the next new widget.
* If you put events in a queue, a widget might already be gone when you get to its `$opened`. You can still use its element, but nobody will see it. The next
  event for that widget is `$closed`.
* A program for a single widget doesn't work with `in one program`, and a program for many doesn't work without it. You will see an error in the console.

### Drawing with fewer calls

There can be thousands of calls in a single picture on a canvas. With `page_steps.espuki`, you can prepare them all in a core function and run them at once:

```text
import "page_steps.espuki".

core {fall} KeptObject {kept object "fall"}.

core {picture of (List of Float64) $places} PageSteps {
  (no steps) keeping (fall) from "createLinearGradient" with [js 0.0, js 0.0, js 0.0, js 90.0]; _ running "addColorStop" with [js 0.0, js "red"] on (fall); _ setting "fillStyle" to (js (fall)); _ running "fillRect" with numbers [0.0, 0.0, 300.0, 90.0]; _ running "stroke" with [js (the same "Path2D" from ("M _ _ L _ _" with numbers places))]
}.

context does (picture of places).
```

* Each step is for the object before `does`. For another object, add `on`, with a kept object or any JavaScriptObject.
* To keep the result of a function for later steps, use `keeping _ from _ with _`. For a new object, use `keeping _ as new _ with _`. For a property, like
  the `style` of an element, use `keeping _ from the member _`. Write a function for each name, as with `fall` above. If you misspell one, you will get a
  compile error.
* Use `the same _ from _` for paths. An object with the same words and numbers is only created once. Write the words directly in your code. If you build
  them again for each picture, it will be slower.
* If a step fails, you get an exception with its number and its name. The rest of the steps don't run.
* There is a `js _` in both modules. If you need both, rename one: `import "javascript" only [{js _} as {value _}].`
* Add steps in a single expression, like `picture with [$steps ((picture $steps) running ...)]`. If you create the new steps first, the whole list is copied
  every time. You can check this with `espuki copies`.

## Images from other sites

There can be images from any site in an email or a document written by somebody else. If you load them automatically, those sites will learn the address of
your user and when they read it. It's better to show a button first, and load the image after a click.

You can't allow a new site while a page is open. Use `framedPicture` instead. The image is shown in a small frame, where only that site is allowed:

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

In your page, add the address and the texts:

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

Only use this widget for complete `https://` addresses. `new URL(address)` fails with anything else. You can check an address with `other site of _`, from
`site_settings.espuki`.

The frame is added at the end of the element. You get it when the image is ready. There are some options:

| Option | Use it for |
| --- | --- |
| `description` | the text for people who can't see the image |
| `width`, `height` | the size in pixels. If you only use one, the proportions are kept. If you use neither, the image has its own size |
| `patience` | the maximum time to load it, in milliseconds. The default is 30,000 |

* If the image can't be loaded, the promise fails and the frame is removed. The same happens if the address doesn't start with `https://`, or if there is a
  redirect to another site, because the user only agreed to the first one.
* Scripts and forms don't work inside the frame.
* The other site doesn't get the address of your page. In Chromium, it doesn't get any cookies either. In other browsers, it depends on their settings.
* Remove any `iframe` from texts written by other people. Otherwise, somebody could use the address of this frame to load an image without a click.
* The image is loaded by the user's browser, and not by your server.
* Clicks, scrolling and touches go through the frame to the element around it, and you can still use keyboard events in your page. If you want a `title` or a link, put it on that element. The browser's menu
  for saving an image isn't available.
* After the click, the button is gone, and so is the focus. If you use the keyboard in your page, move the focus to the element around the frame, with
  `tabindex="-1"`. In a line of text, use `display: inline-block` for that element. Otherwise its focus ring is broken in two.
* The frame is never wider than its element, and it's transparent. If you move it to another place in the page, the image is loaded again.
* When you bundle your module, leave this script out:
  `npx esbuild outside.js --bundle --format=esm --external:/outside-picture.js --outfile=files/outside.js`.

## Types

These are the types that you can use for the values of a widget:

| Espuki | JavaScript |
| --- | --- |
| `U8String` | a string |
| `Boolean` | `true` or `false` |
| `Integer`, `NaturalNumber`, `Float64` | a number |
| `Bounded [...]` | a number in that range |
| `List of T` | an array |
| an optional value | the value or `null`. When you send one from JavaScript, you can also leave it out |
| `Nothing` | `null` |
| a struct | an object with the same fields |
| a sum | the name of the variant, or an object like `{ circle: 3 }` if it has a value |
| a map with texts as keys | an object. You can only send these to the module, and not back |
| `Json`, `JsonText` | any value |

With any other type, you will get a compile error. If you send a value of the wrong type from JavaScript, such as a number with decimals for an `Integer`, it's
rejected with an error in the console.

When something changes, the whole value is sent again. If you have thousands of points, load them from an address in your module.
