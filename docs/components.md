# Components

This guide covers everything you can put in a page. All the examples build on the counter from the [README](../README.md):

```espuki
import "html.espuki".
import "server.espuki".

Sum [$added Integer, $cleared Nothing] → CounterEvent.

core {counter Integer $count} (Html of CounterEvent) {
  $main [] [
    $h1 [] (["Count:", U8String of count] separated by " "),
    $button [$onclick (CounterEvent [$added 1])] "Add one",
    $button [$onclick (CounterEvent [$cleared nothing]), $disabled (count equals 0)] "Start again"
  ]
}.

core {Integer $count after CounterEvent $event} Integer {
  event match [$added {(count plus _)!}, $cleared {0}]
}.

shell {main} Nothing {
  serve "Counter" at 4300 from (Integer of 0) showing {counter _} answering {(_ $state) after (_ $event)}
}.
```

## Elements

Write an element as its name, its attributes and its content, in that order:

```espuki
core {greeting for U8String $name} (Html of Never) {
  $p [$class "greeting", $title "Hello"] [text "Hello, ", $strong [] name]
}.
```

* Names are the same as in HTML. For names with a hyphen, use camelCase: `$ariaLabel`, `$strokeWidth`, `$dataTaskId`.
* Write `[]` when there are no attributes.
* Content can be text, a component, a list of components, or `[]`. Inside a list, wrap text in `text`, because all the items of an Espuki
  list have the same type.
* Optional values are allowed in attributes and styles. An attribute without a value is left out. Use a `Boolean` for attributes like
  `$disabled`.
* For `$class`, use some text or a list: `$class ["task", "done" when (task $done)]`.
* For `$style`, use a list of CSS properties: `$style [$marginTop "4px", $varGap "2px"]`. `$varGap` is the CSS variable `--gap`.

There are also three helpers for content:

* `part when condition`, for a component that you only want to show sometimes
* `group of [...]`, for several components without an element around them
* `no html`, for nothing at all

If you only need a few names from the library, you can list them in the import: `import "html.espuki" only [{_ _ _}, {Html of _}].` The
first one is the function for elements, and the second one is the type of a component.

## Checks at compile time

You will get a compile error, on the line of the element, for:

* elements and attributes that don't exist, or attributes used on the wrong element
* a wrong word in an attribute with fixed options, like `$type "sumbit"`
* a value of the wrong type, like text in `$disabled`
* an element in the wrong place, like a `$div` in a `$ul` or a `$td` outside a `$tr`
* an `$img` without `$alt`, an `$iframe` without `$title` or an `$a` without `$href`
* an event that isn't one of the events of the page

Some words are only known while the app is running. Those are checked with an assertion, and the app stops if the word is wrong.

### Component types

Choose the type of a component by where it will be used:

| Type | Elements | Where to use it |
| --- | --- | --- |
| `Html of Event` | most of them | `$div`, `$p`, `$li`, `$td` and so on |
| `Item of Event` | `$li` | `$ul`, `$ol`, `$menu` |
| `Term of Event` | `$dt`, `$dd`, and a `$div` around them | `$dl` |
| `TablePart of Event` | `$caption`, `$thead`, `$tbody`, `$tfoot` | `$table` |
| `Row of Event` | `$tr` | `$thead`, `$tbody`, `$tfoot` |
| `Cell of Event` | `$td`, `$th` | `$tr` |
| `Choice of Event` | `$option`, `$optgroup` | `$select`, `$datalist`, `$optgroup` |
| `Shape of Event` | SVG elements | `$svg` and other SVG containers |
| `Head of Event` | `$title`, `$meta`, `$link` | `$html` |
| `Effect of Event` | SVG filter steps, like `$feGaussianBlur` | `$filter` and steps with content |
| `Formula of Event` | MathML elements | `$math` and other MathML containers |
| `FormulaRow of Event`, `FormulaCell of Event` | `$mtr`, `$mtd` | `$mtable`, `$mtr` |

`Event` is the type of the events that come out of the component. For a component without events, use `Never`. You can put it in any page.

### Addresses and raw HTML

There are two types for text that isn't escaped like the rest:

* `Url`, for addresses. Use `url "/home"` in your own code, and `url from address` for an address written by somebody else, which is
  nothing if it's not safe. To build an address from any text, use `url to ["tasks", name]` from `addresses.espuki`.
* `HtmlText`, for raw HTML. The only way to make one is `trusted html _`. When you review an app, search for those words.

There are proofs of the escaping in `tests/proofs/safety.espuki`: there is no text that can open a tag or end an attribute, and no
`javascript:` address is accepted by `url from _`.

## Events

For the attributes of events, like `$onclick`, write the event that you want to receive. If you need something from the browser, use
`with text`, `with checked`, `with key` or `with pointer`.

```espuki
Sum [$typed U8String, $accepted Nothing, $left Nothing] → NameEvent.

core {name field U8String $name} (Html of NameEvent) {
  $form [$onsubmit (NameEvent [$accepted nothing])] [
    $input [
      $value name, $ariaLabel "Name", $oninput (with text {NameEvent [$typed _]}),
      $onkeydown ((NameEvent [$left nothing]) on key "Escape")
    ] [],
    $button [$type "submit"] "Save"
  ]
}.
```

For the keyboard, use `on key`. `event on key "Enter"` is only for Enter by itself. Combinations have their own names, like `"Shift+Enter"`
or `"Control+b"`. For several keys, use a list: `$onkeydown [saved on key "Enter", left on key "Escape"]`.

A few details to keep in mind:

* The value of a field is always the one in your state. If you don't accept what the user typed, the field goes back to the old value.
  This never happens while they are still typing. If you use `$onchange` without `$oninput`, it happens when they leave the field.
* There are no page loads when a form is sent. To send a form with a `$button`, use `$type "submit"`.
* You can use values of any type for the options of a `$select`:
  `$select [$value (size among sizes), $onchange (with one of sizes {FormEvent [$chose _]})] (options for sizes named by {title of _})`.
* With `$onclick` on a link, or `on key` for a key, the usual action of the browser is turned off.
* Use `$onfocus` and `$onblur` for the element itself. To include the elements inside it, use `$onfocusin` and `$onfocusout`.
* To move the focus to a new element, use `$autofocus true`. Add `$autoselect true` to select its text too.
* Add a `$key` to the items of a list if they can move or be removed. Otherwise the focus and the scroll position can be lost.

## Preventing double clicks

If a user clicks twice on "Buy", you get two events. To avoid this, add `$waits` to a button, a link or a form. Until you have handled the
first click, all others are ignored and the user sees a different text:

```espuki
core {name buttons} (Html of NameEvent) {
  group of [
    $button [$waits "Saving...", $onclick (NameEvent [$accepted nothing])] "Save",
    $form [$waits "Leaving...", $onsubmit (NameEvent [$left nothing])] [$button [$type "submit"] "Leave"]
  ]
}.
```

* Write `$waits` next to the event: with `$onclick` on a button or a link, and with `$onsubmit` on a form. On a form, the text is shown in
  the button that was used to send it.
* The user sees the change right away, even on a slow network. It ends when your `answering` block is finished. For work in an `async`
  block, which takes longer, keep track of it in your state and use `$disabled`.
* If the event is followed by a change of page, the button stays like this until the new page is ready, for 5 seconds at most.
* The text is also read by screen readers. A button with only an icon keeps its icon. With `$waits true` there is no text, and some screen
  readers will only say that the button is unavailable.
* For your own styles, use the attribute `data-waiting`, for example `button:is(:disabled, [data-waiting]) { ... }`. By default, the button
  is faded. It keeps the focus.
* If a click is lost on the network, it is sent again, and you will only receive it once. If the page has expired by then, a new page is
  opened.

This is only for users in a hurry. They can still use two tabs or send events by hand. If something must never happen twice, check it in
your database.

## Countdowns

To show the time left until a given moment, use `$until` in a `$time`. Add `$onended` to receive an event at that moment:

```espuki
import "times.espuki" only [{time units _}].

Sum [$ready NaturalNumber, $asked Nothing] → JobEvent.

core {job NaturalNumber $id ready at NaturalNumber $moment} (Html of JobEvent) {
  $p [] [
    text "Ready in ",
    $time [$until moment, $onended (JobEvent [$ready id])] [],
    text ", or tomorrow in ",
    $time [$until (moment plus 86_400_000)!, $units (time units "day days h min s")] []
  ]
}.
```

* There are no events while the countdown is running. By default it looks like a clock: `4:59` or `1:04:59`. To use units, add `$units` with
  your words for day, days, hours, minutes and seconds. You will get `45 s`, `12 min`, `3 h 20 min` or `1 day 4 h`. The time shown is never
  less than the time left, except for the minutes when there is more than a day.
* Moments are in milliseconds since the start of 1970. For the current one, use `time now` from `times.espuki`. The clock of the server is
  used, and it doesn't matter if the user's clock is wrong.
* You will receive `$onended` once for each moment, even if it had already passed when the page was opened. It is sent from the user's
  browser. Always check the time in your program before you give them anything.
* With a screen reader, users hear the time when they move to it, but not every change. To tell them when something is ready, put a message
  in an element with `$ariaLive "polite"`.
* To write any other duration in the same way, use `time text of 720 seconds in units`.

## Dates

To show a date in the user's time zone and in the language of the page, use `$moment` in a `$time`:

```espuki
core {attempt NaturalNumber $id started at Integer $moment} (Html of CounterEvent) {
  [$year "numeric", $month "short", $day "numeric"] → day.
  $p [] [
    text "Started on ",
    $time [$moment moment, $format day] [],
    text ", in detail: ",
    $time [$moment moment] [],
    # The name of the button for a screen reader has the date too.
    $span [$id (["open", U8String of id] separated by "-"), $hidden true] [text "Open the attempt of ", $time [$moment moment, $format day] []],
    $button [$ariaLabelledby (["open", U8String of id] separated by "-"), $onclick (CounterEvent [$added 1])] "Open"
  ]
}.
```

* Moments are the same as in countdowns: milliseconds since the start of 1970. In PostgreSQL, you can get them with
  `floor(extract(epoch from started_at) * 1000)::bigint`. If you have your own type for moments, convert it with `Integer of _`.
* For `$format`, use the options of `Intl.DateTimeFormat` in JavaScript: `$weekday`, `$year`, `$month`, `$day`, `$hour`, `$minute`,
  `$second` and `$timeZoneName`. By default, you get `Mar 29, 2026, 2:30 PM`.
* There is no way to know the user's time zone before the page is open. Until then, the date is in UTC: `2026-03-29 20:30 UTC` or
  `2026-03-29 UTC`. This is also what users without JavaScript see. For search engines, there is a `datetime` attribute.
* To use the language of the browser and not the one of the page, add `$lang ""` to the `$time`.
* You can't use a date in an attribute like `$ariaLabel`. Use `$ariaLabelledby` with the id of an element that has the date, as in the
  example. That element can be hidden.

## Dialogs and menus

Keep in your state whether a `$dialog` is open. While it is, the rest of the page can't be used. Users can close a dialog with Escape.
Use `$onclose` to update your state when they do:

```espuki
Sum [$opened Nothing, $closed Nothing, $deleted Nothing] → MenuEvent.

core {task menu Boolean $isOpen} (Html of MenuEvent) {
  group of [
    $button [$onclick (MenuEvent [$opened nothing]), $ariaHaspopup "menu"] "Actions",
    $dialog [$class "menu", $open isOpen, $closedby "any", $onclose (MenuEvent [$closed nothing])] [
      $button [$onclick (MenuEvent [$deleted nothing])] "Delete"
    ]
  ]
}.
```

Add `$closedby "any"` to let users close the dialog with a click outside it.

To show a menu next to its button, use this CSS. While the dialog is open, the element that was clicked has the attribute `data-opener`, and
the menu is placed on whichever side has enough room:

```css
[data-opener] { anchor-name: --opener; }

.menu {
  position-anchor: --opener;
  position-area: block-end span-inline-end;
  position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px);
}

.menu::backdrop { background: none; }
```

Dialogs that weren't opened with a click or a key are in the middle of the window.

## Page title and metadata

Use `$html` to set the title of the page, its metadata and the attributes of the `html` element:

```espuki
core {product page U8String $name in U8String $theme} (Html of Never) {
  $main [] [
    $html [$dataTheme theme, $style [$colorScheme theme]] [
      $title [] ([name, "My shop"] separated by " · "),
      $meta [$name "description", $content "What this product is for."] [],
      $meta [$name "theme-color", $content "#204060"] [],
      $meta [$property "og:title", $content name] [],
      $meta [$property "og:image", $content "https://shop.example.com/cover.png"] [],
      $link [$rel "canonical", $href (url "https://shop.example.com/products/3")] [],
      $link [$rel "icon", $href (url "/icon.png")] []
    ],
    $h1 [] name
  ]
}.
```

* You can write it anywhere in the page, even inside a component. If there are several, the last title and the last value of each attribute
  are used.
* It's part of your page like everything else. You could change the title to `(3) My shop` when three items are ready.
* Without a `$title`, the title is the first `$h1` of the page and the title of the site.
* For your own "404 Not Found" page, use `$html [$status 404] []`. You will also need an event for every address in `visiting`.
* In `og:image` and `og:url`, write complete addresses with `https://`. Otherwise there won't be a preview when somebody shares a link.

## Uploads

Use `with files` to receive files from an input. To let users drop or paste files on any element, use `$ondrop` and `$onpaste`:

```espuki
import "files.espuki".

Sum [$chose (List of ChosenFile)] → PhotosEvent.

core {photos field} (Html of PhotosEvent) {
  $label [$class "photos", $ondrop (with files {PhotosEvent [$chose _]})] [
    text "Choose photos or leave them here",
    $input [$type "file", $multiple true, $accept "image/*", $onchange (with files {PhotosEvent [$chose _]})] []
  ]
}.

core {line for ChosenFile $file} U8String {
  file match [
    $arrived {[_ $name, U8String of (_ $size), "bytes"] separated by " "},
    $refused {
      _ → refused.
      (refused $problem) match [$large {"is too large."}, $failed {"did not arrive."}] → problem.
      [refused $name, problem] separated by " "
    }
  ]
}.
```

You also need to choose a folder and a maximum size in `serve`: `with uploads (at most 20_000_000 bytes in (FilePath of "uploads"))`. The
size is for all the files of a page together. When you receive the event, the files are already in the folder.

* Files are deleted when the page is closed. To keep one, use `keep file at place`. If there is already a file at that place, it won't be
  replaced. Choose a place on the same disk as the uploads folder.
* Never trust the name or the type of a file. They are sent by the browser and can be false. Don't use them in a path. Choose the extension
  yourself from the types that you accept, as in `examples/photos.espuki`.
* To show the progress of an upload, use the CSS variable `--uploaded`, from 0 to 1. During the upload, the element also has the attribute
  `data-uploading`.

## Components inside components

You can use a component inside another one like any other function. If its events are of a different type, convert them with `as`:

```espuki
Struct [$name U8String, $count Integer] → Page.
Sum [$name NameEvent, $counter CounterEvent] → PageEvent.

core {page Page $state} (Html of PageEvent) {
  $main [] [
    (name field (state $name)) as {PageEvent [$name _]},
    (counter (state $count)) as {PageEvent [$counter _]}
  ]
}.
```

If you forget the `as`, you will get a compile error with the place where it's needed.

## Async work

In the `answering` block, you can read files, call other services and start async work. You have the `$state`, the `$event` and the `$page`
there. To update the page later, send it an event with `send _ to _`:

```espuki
import "pages.espuki" only [{Turn of _ and _}, {send _ to _}].

core {ten more} CounterEvent {CounterEvent [$added 10]}.
core {CounterEvent $event clears} Boolean {event match [$added {false}, $cleared {true}]}.

shell {(Turn of Integer and CounterEvent) $turn with ten more later} Integer {
  ((turn $event) clears) match [
    $true {
      turn $page → page.
      async {
        wait 1000 milliseconds.
        send (ten more) to page.
      }.
    },
    $false {nothing}
  ].
  (turn $state) after (turn $event)
}.
```

You can also receive an event when a browser connects to a page and when the page is closed, using `with moments {event for _}`. See
[The first answer](internet.md#the-first-answer) for an example.

## Addresses

With `visiting {event at _}`, you can have several addresses in one app. For each address, return the event that you want to receive when a
user goes there:

```espuki
import "addresses.espuki" only [Address].

core {event at Address $address} CounterEvent? {
  ((address $parts) separated by "/") equals "ten" → isTen.
  isTen match [$true {(CounterEvent?) [$some (ten more)]}, $false {nothing}]
}.
```

Links between these addresses work without a page load, and so does the back button. For any other address, users get a short "404 Not
Found" page. You can [replace it with your own](#page-title-and-metadata).

To move the user to another address, use `go to _ in _`. For redirects, such as to a login page, use `replace address with _ in _`, and the
address won't be in their history.

These are the other options of `serve`:

* `with styles [url "/app.css"]`, for your stylesheets
* `with files in (FilePath of "files")`, for a folder with images and other files. If there is a `favicon.ico`, it's used as the icon of the
  tab. Only the usual types of styles, scripts, fonts, images, audio and video are served. They are listed in `file types`, in
  `responses.espuki`.
* `in "es"`, for the language of the site
* `responding {response to _}`, for anything that isn't a page, such as a health check or a private image. See
  [Files, images and other responses](responses.md).
* `published at (url "https://tasks.example.com")`, to [publish your app](internet.md)

Until you publish it, you can only open the app with the address printed at the start, which has a secret key. It can't be opened from other
computers, by other users of your computer or from other websites.

## Content from other sites

By default, everything from other sites is blocked. Without this, a mistake in your HTML or a message from a stranger would be enough to tell
another site who is reading the page.

To allow a site, use `$loads` in the settings, which you can give to `serve` as one value:

```espuki
import "site_settings.espuki".

core {settings of the atlas} SiteSettings {
  (settings of the site "Atlas") with [
    $files (FilePath of "files"),
    $loads ((only own addresses) with [
      $pictures (the sites [other site "https://tiles.example.com"]),
      $media (every https site)
    ])
  ]
}.

shell {show atlas} Nothing {
  serve (settings of the atlas) at 4300 from (Integer of 0) showing {counter _} answering {(_ $state) after (_ $event)}
}.
```

| In `$loads` | For |
| --- | --- |
| `$pictures` | images, including those in CSS |
| `$media` | audio and video |
| `$styles` | stylesheets loaded from another stylesheet or a script. You don't need this for the ones in the `$styles` setting |
| `$fonts` | fonts |
| `$frames` | pages in an `$iframe` |
| `$connections` | requests from scripts, such as `fetch` or a `WebSocket` in a widget |

* Use `the sites [...]` for a list of sites. Write each one as `https://` and a host, with a port if you need it. The app won't start with
  anything else. If the address comes from outside your code, use `other site of _` to get its site, or nothing if it isn't valid.
* Use `every https site` only when your users choose the addresses, as in an app for notes with images.
* You don't need to allow your own site, images from `data:` and `blob:`, fonts from `data:`, or audio, video and workers from `blob:`.
* Scripts from other sites are never allowed.
* These settings are for the whole app, and can't be different for each page.
* For images in a text written by somebody else, like an email, it's better to
  [ask the user first](packages.md#a-picture-of-another-site).

The other settings are `$title`, `$language`, `$styles`, `$files`, `$uploads`, `$published` and `$patience`, which is how long a page is kept
after its browser disconnects. You can still add `visiting`, `responding` and `with moments` after the settings.

## JavaScript widgets

Use `widget (url "/map.js") showing places` for something made with JavaScript, such as a map or a chart. The values that you send and receive
are checked by the compiler. See [Using JavaScript packages](packages.md). You can also
[write a widget in Espuki](packages.md#a-widget-written-in-espuki), for example for a game.

## HTML without a server

You can also use components to make a file or an email. Use `written part`, from `writing.espuki`, to get the HTML of a component, or `page
"Title" in "en" showing part` for a complete document. Elements that a browser would move to another place, like a `$div` in a `$p`, fail an
assertion.

To show pages over some other connection, use `keep page _ of _ ...` from `pages.espuki`, with `client.js` on the other side. This is how
[desktop apps](tauri.md) work.
