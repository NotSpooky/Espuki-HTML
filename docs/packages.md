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
- The element is a block without a height, so give one to it in CSS: `.map espuki-widget { height: 20rem; }`.

A browser does not know the packages of npm, so put the module and its packages in one file, which goes with the other
files of the page:

```sh
npm install leaflet
npx esbuild map.js --bundle --format=esm --minify --outfile=files/map.js
```

The page only runs scripts of the site. If a package wants to load one from another site, copy it to the folder too. It
can still use images, styles and data of other sites with `https:`.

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
