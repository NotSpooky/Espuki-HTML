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

The page only runs scripts of the site. If a package wants to load one from another site, copy it to the folder too. It
can still use images, styles and data of other sites with `https:`.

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
- When the module fails, its parts show one after another, so what a person can do there stays.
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

## The values

| Espuki | JavaScript |
| --- | --- |
| `U8String` | a text |
| `Boolean` | `true` or `false` |
| `Integer`, `NaturalNumber`, `Float64` | a number |
| a number with a range, `Bounded [...]` | a number inside the range |
| `List of T` | an array |
| an optional value | the value or `null`, and what the module sends can leave it out |
| a struct | an object with its fields |
| a sum | the name of the variant when it has no value, or an object such as `{ circle: 3 }` |
| a map with texts as keys, only to the module | an object |
| `Json`, `JsonText` | any value |

The compiler refuses a type that is not in the table. A value that the module sends with another form never reaches the
program, and the console of the browser says so. A number with decimals is not an `Integer`.

The program sends the whole value again when a part of it changes. With thousands of points, give the module an address
where it can load them.

When a module fails, its element has the attribute `data-failed`, the console has the error, and the rest of the page goes
on.
