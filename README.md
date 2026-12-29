# HTML components in Espuki

With this library you can write HTML components in Espuki and show them in a browser. The compiler checks the elements, their
attributes, what goes inside what, and the events. The state stays in the program, and the browser only receives what changed.

This is a whole program:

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

Save it in this folder and run it with `espuki run counter.espuki`. It prints the address to open. The list of tasks in
`examples/tasks.espuki` has forms, a list whose items change, addresses and styles, and `examples/photos.espuki` takes files
and draws a chart with JavaScript. Run them from this folder too.

A project in another folder lists the library, and then names it in its imports, as in `import "html:html.espuki".`:

```sh
espuki library add . html <address or path of this repository> <commit>
```

This writes the version in `libraries.espuki` and copies the library to `.espuki/libraries`, a folder that you do not have to
commit. After you clone the project, run `espuki library fetch .` to make the copies again.

> **Warning: before you bring an app up to date, look for what its pages load from other sites.** Pictures, sounds, videos, fonts,
> frames and requests of other sites stop until the app [allows them](#what-the-pages-can-load). Earlier versions allowed every
> address with `https://`.

If a file only needs some names, list them: `import "html.espuki" only [{_ _ _}, {Html of _}].` imports the elements, whose
function is `{_ _ _}`, and the type of the parts.

You need the `espuki` compiler at commit b9f8590 or newer.

If you know Svelte, read [the guide for Svelte](docs/from-svelte.md).

## Elements

An element is always its name, its attributes and its content:

```espuki
core {greeting for U8String $name} (Html of Never) {
  $p [$class "greeting", $title "Hello"] [text "Hello, ", $strong [] name]
}.
```

- The names are the same as in HTML, but in camelCase when they have a `-`: `$ariaLabel`, `$strokeWidth`, `$dataTaskId`.
- The attributes are `[]` when there are none.
- The content is a text, a part, a list of parts, or `[]`. Texts inside a list need `text`, because all the items of a
  list in Espuki have one type.
- An attribute or a style with an optional value is left out when there is no value. Attributes that are either there or not, such
  as `$disabled`, take a Boolean.
- `$class` takes a text or a list of them: `$class ["task", "done" when (task $done)]`.
- `$style` takes CSS properties: `$style [$marginTop "4px", $varGap "2px"]`, where `$varGap` is the variable `--gap`.
- `part when condition` shows a part only when the condition holds, `group of [...]` puts several parts together without
  an element around them, and `no html` is nothing.

## What the compiler checks

A mistake in this list is a compile error in the line with the element:

- an element or an attribute that HTML does not have, or an attribute of another element
- a wrong word in an attribute with a few possible ones, such as `$type "sumbit"`
- a value of another type, such as a text in `$disabled`
- content in the wrong place, such as a `$div` in a `$ul` or a `$td` outside of a `$tr`
- an `$img` without `$alt`, an `$iframe` without `$title` or an `$a` without `$href`
- an event of a type that the page does not have

The type of a component determines where you can put it:

| Type | Elements | Goes inside |
| --- | --- | --- |
| `Html of Event` | most of them | `$div`, `$p`, `$li`, `$td` and the others |
| `Item of Event` | `$li` | `$ul`, `$ol`, `$menu` |
| `Term of Event` | `$dt`, `$dd`, and a `$div` around them | `$dl` |
| `TablePart of Event` | `$caption`, `$thead`, `$tbody`, `$tfoot` | `$table` |
| `Row of Event` | `$tr` | `$thead`, `$tbody`, `$tfoot` |
| `Cell of Event` | `$td`, `$th` | `$tr` |
| `Choice of Event` | `$option`, `$optgroup` | `$select`, `$datalist`, `$optgroup` |
| `Shape of Event` | the ones of SVG | `$svg` and the shapes that hold others |
| `Head of Event` | `$title`, `$meta`, `$link` | `$html` |
| `Effect of Event` | the steps of a filter of SVG, such as `$feGaussianBlur` | `$filter` and the steps that hold others |
| `Formula of Event` | the ones of MathML | `$math` and the parts that hold others |
| `FormulaRow of Event`, `FormulaCell of Event` | `$mtr`, `$mtd` | `$mtable`, `$mtr` |

`Event` is the type of what the part sends. A part of `Never` sends nothing and goes anywhere.

There are two types that keep unsafe texts out of a page:

- `Url` is an address that cannot run code. `url "/home"` checks a text of the program, `url from address` gives an
  optional value for a text from outside, and `url to ["tasks", name]` of `addresses.espuki` makes an address of the site
  from any texts.
- `HtmlText` is HTML that goes into the page as it is. The only way to make one from a text is `trusted html _`, so you can search
  for these words to find every place to review. Every other text is escaped.

In `tests/proofs/safety.espuki` there is a proof, for every possible text, that it cannot open a tag or end an attribute, and that
`url from _` refuses it after `javascript:`.

For an attribute with a few possible words, such as `$type "submit"`, any other word in the code does not compile. If the word is
only known while the program runs, an assertion stops the program when it is not one of them.

## Events and fields

`$onclick` and the other attributes of events take the value that the program gets. To read something from the event, use
`with text`, `with checked`, `with key` or `with pointer`. `event on key "Enter"` only answers to that key, without others
like Shift. A combination has its own name, as `"Shift+Enter"` or `"Control+b"`, and a list answers to several keys:
`$onkeydown [saved on key "Enter", left on key "Escape"]`.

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

- The program decides the value of a field. If it does not accept what the person typed, the field goes back to the value that the
  program has. Nothing changes in the field while the person is still typing. With `$onchange` and without `$oninput`, that is
  until they leave the field.
- A form never loads another page, and a `$button` only sends its form with `$type "submit"`.
- The options of a `$select` can stand for values of any type:
  `$select [$value (size among sizes), $onchange (with one of sizes {FormEvent [$chose _]})] (options for sizes named by {title of _})`.
- With `$onclick` in a link or `on key` for a key, you replace what the browser does by itself with them.
- `$onfocus` and `$onblur` are for the element itself, and `$onfocusin` and `$onfocusout` also for the ones inside it.
- `$autofocus true` gives the focus to an element when it appears. With `$autoselect true` too, the text of the field is
  selected, so that the person can write another one in its place.
- Give `$key` to the items of a list that can move or go away. Then each one keeps its element, its focus and its scroll position.

## Presses that wait for an answer

Each press is an event, so two fast ones on "Buy" buy two things. A button, a link or a form with `$waits` takes no other press
until the program has worked through the last one, and shows other words meanwhile:

```espuki
core {name buttons} (Html of NameEvent) {
  group of [
    $button [$waits "Saving...", $onclick (NameEvent [$accepted nothing])] "Save",
    $form [$waits "Leaving...", $onsubmit (NameEvent [$left nothing])] [$button [$type "submit"] "Leave"]
  ]
}.
```

- `$waits` goes beside the event: `$onclick` in a button or a link, and `$onsubmit` in a form, which shows the words in the button
  that sent it. Everything without it sends every event, as a counter, a field and a game need.
- The wait starts in the browser at once, also when the network is slow. It ends when the code of `answering` for that event has
  ended, also when nothing on the page changed. What an `async` block does goes on after that, so say in the state that it is on its
  way, and use `$disabled`.
- When the answer goes to another address, the wait goes on until that page is there, for 5 seconds at most.
- A screen reader says the words. A button with only a drawing keeps it, and only the screen reader says the words of `$waits`.
  `$waits true` changes no words, and a screen reader may only say that the button is not available.
- The element, and the button that sent a form, have the attribute `data-waiting`. The library makes the button paler, and the styles
  of the site go before that: `button:is(:disabled, [data-waiting]) { ... }`. The button keeps the focus.
- A press that the network loses goes again, and the program gets it once. When the page ends meanwhile, a new one opens, where
  nothing waits.
- `$waits` only helps with people in a hurry. Somebody can also press in two tabs or send events by hand, so check in the database
  what must not happen twice.

## Countdowns

Use `$until` in a `$time` to show how much time is left until a moment, and `$onended` to get an event when it comes:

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

- The browser writes the number, so the program gets no event for each second. It is a clock, as `4:59` or `1:04:59`. With `$units`,
  which has the words for one day, several days, hours, minutes and seconds, it has the largest units: `45 s`, `12 min`,
  `3 h 20 min`, `1 day 4 h`. It never says less time than there is, except the minutes of more than a day.
- A moment is in milliseconds since the start of 1970, by the clock of the computer of the program. `time now` of `times.espuki`
  gives the current one. The number is right even if the person's clock is wrong, because the page uses the time of the server.
- The event comes once for each moment, also when it was over before the page opened. It comes from the browser of the person, so
  check the time in the program before you give something for it.
- A screen reader reads the number when the person gets to it, but not each time that it changes. When something is ready, say it
  in a part of the page with `$ariaLive "polite"`.
- `time text of 720 seconds in units` writes the same words for something else, such as how long a job takes.

## Dates in the time zone of the person

Use `$moment` in a `$time` to show a date in the time zone of the reader and in the language of the page:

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

- A moment is a number, as for a countdown: the milliseconds since the start of 1970. PostgreSQL gives it with
  `floor(extract(epoch from started_at) * 1000)::bigint`. A value of a type of your own, such as a range with a name, goes there
  with `Integer of _`.
- `$format` has the parts to show and how to write each one, with the names of `Intl.DateTimeFormat` of JavaScript: `$weekday`,
  `$year`, `$month`, `$day`, `$hour`, `$minute`, `$second` and `$timeZoneName`. The compiler checks them. Without it, the text is as
  `Mar 29, 2026, 2:30 PM`.
- The first answer of the server cannot know the time zone, so it says the moment in UTC, as `2026-03-29 20:30 UTC` or `2026-03-29
  UTC`. That is right for everybody, also without JavaScript, and the browser replaces it when the script runs. For search
  engines, the library also writes the attribute `datetime`.
- `$lang ""` in the `$time` writes the date in the language of the browser instead of the one of the page.
- You cannot put the date in an attribute such as `$ariaLabel`, because only the browser knows it. Give the element the text of
  another one with `$ariaLabelledby`, as the button does above. The other one can be hidden.

## Dialogs and menus

The program decides whether a `$dialog` is open. While it is, people cannot use the rest of the page below it, and they can close
it with Escape. Handle `$onclose`, so that the program knows:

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

- With `$closedby "any"`, a press outside of the dialog closes it too.
- The element whose click or key opened a dialog has the attribute `data-opener` until the dialog closes. With these
  styles, the menu is beside that element, on the side with enough room. A dialog that something else opened is in the
  middle of the window:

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

## The head of a page

Use `$html` for what is around the page. Its attributes go to the element `html`, and its content to the `head`:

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

- You can write it anywhere in a page, so a component can have its own, and nothing appears at that place. If several give a title
  or the same attribute, the last one counts.
- It is in the first answer of the server, and it changes with the state of the page as everything else does. The title can be
  `(3) My shop` while three things are ready.
- Without a `$title`, the title of the tab is the first `$h1` and the title of the site.
- `$html [$status 404] []` gives a page the status "404 Not Found", so that you can write your own page for an address where there
  is nothing. For that, `visiting` has to give an event for every address.
- Write whole addresses in `og:image` and `og:url`, with `https://`, because the sites that show a link need them.

## Files

Use `with files` for the files that a person chooses, and `$ondrop` and `$onpaste` for the ones that they drop or paste on any
element. When the event arrives, the files are already in a folder of the server:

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

- `serve` needs a place for the files: `with uploads (at most 20_000_000 bytes in (FilePath of "uploads"))`. The number is
  for all the files of one page together.
- The server deletes the files of a page when the page ends. `keep file at place` keeps one, and never replaces
  another file. The place has to be on the same disk as the folder.
- The name and the type of a file come from the browser, so they can be false. Do not make a path with them. Choose the extension
  from the types that you expect, as in `examples/photos.espuki`.
- While the files travel, the element has the attribute `data-uploading`, and its CSS variable `--uploaded` goes from 0 to
  1.

## Components inside components

A component is a core function that gives a part. When its events have another type, use `as` to convert them to the events of the
page:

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

If you forget it, the compiler tells you where the page has to convert the events.

## Work that takes a while

`answering` is a shell block, so it can read files, ask other systems and start async work. It gets a turn with the
`$state`, the `$event` and the `$page`. `send _ to _` gives the page an event later:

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

With `with moments {event for _}`, the page also gets an event when a browser joins it, and a last one when it ends. [The first
answer](docs/internet.md#the-first-answer) explains what to do in each one, with an example.

## Addresses

With `visiting {event at _}`, the page has something at each address for which the block gives an event. A link to one of them
does not load the page again, and the back button works. An address without an event is "404 Not Found", with a short text. To
show your own page there, use [`$status`](#the-head-of-a-page). To go to an address from the program, as a link does, use `go to _
in _`. If an address only sends the person to another one, such as the page where they sign in, use `replace address with _ in _`,
so that the back button skips it.

```espuki
import "addresses.espuki" only [Address].

core {event at Address $address} CounterEvent? {
  ((address $parts) separated by "/") equals "ten" → isTen.
  isTen match [$true {(CounterEvent?) [$some (ten more)]}, $false {nothing}]
}.
```

`serve` also takes `with styles [url "/app.css"]`, `with files in (FilePath of "files")` for the files that the page can use, and
`in "es"` for the language of the page. A file `favicon.ico` in that folder is the icon of the tab. The server knows the type of a
file by the end of its name: styles, scripts, fonts, and the usual pictures, sounds and videos (`file types` in
`responses.espuki`). Any other file is "404 Not Found".

With `responding {response to _}`, you can answer some requests yourself, such as a health check or a picture that only its owner
may see. In [Answers that are not pages](docs/responses.md) there are examples, and an explanation of which files browsers keep.

## Who can open the pages

By default, only you can open the pages: the program listens at 127.0.0.1, and the address that it prints has a key, so other
computers, other users and other pages of the browser cannot use it.

With `published at (url "https://tasks.example.com")`, everybody can open them, through a proxy with HTTPS. [A site on the
internet](docs/internet.md) explains how to configure the proxy, how to know who the visitor is, how people sign in and out, and
what happens when a connection fails.

## What the pages can load

A page loads nothing from other sites until you allow it. This way, a mistake in your HTML or a text from a stranger cannot tell
another site who reads the page. The browser refuses the rest, and you can see each address in its console.

You can also give `serve` everything about a site in one value, its settings. The other sites go in `$loads`:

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

| In `$loads` | What it allows |
| --- | --- |
| `$pictures` | pictures, also the ones of CSS |
| `$media` | sounds and videos |
| `$styles` | style sheets that another sheet or a script loads. A sheet in the `$styles` of the settings needs nothing here |
| `$fonts` | the fonts of style sheets |
| `$frames` | pages of other sites in an `$iframe` |
| `$connections` | what scripts ask for, as the module of a widget with `fetch` or a `WebSocket` |

- `the sites [...]` allows only the ones of the list. A site is `https://` and the name of a host, perhaps with a port, and the program
  stops at any other text. For an address that comes from outside, `other site of _` gives its site, or nothing when it has none.
- `every https site` allows all of them. Use it only when people choose the addresses, as in a program for notes with pictures.
- The addresses of the site itself always work. The same goes for pictures from `data:` and `blob:`, fonts from `data:`, and
  sounds, videos and workers from `blob:`.
- Scripts only come from the site itself, and no setting changes that.
- The settings are the same for all the pages of the program, because the browser keeps those of the first page while the person
  goes to others.
- For a picture in a text of somebody else, such as a mail, [ask the person first](docs/packages.md#a-picture-of-another-site) and leave
  the page closed.
- The settings also have the `$title`, the `$language`, the `$styles`, the `$files`, the `$uploads`, the `$published` address, and the
  `$patience`: how long a page waits for its browser. After them, `serve` takes `visiting`, `responding` and `with moments`.

## Packages of JavaScript

`widget (url "/map.js") showing places` is a part that a JavaScript module draws, such as a map or a chart of a package of
npm. The compiler checks the values that go to the module and the ones that come back.
[Packages of JavaScript](docs/packages.md) shows how to write a module. The module can also be
[a program in Espuki](docs/packages.md#a-widget-written-in-espuki), such as a game.

## HTML without a server

`written part` of `writing.espuki` gives the HTML of a part, for a file or an email, and `page "Title" in "en" showing
part` gives a whole document. They have an assertion against elements that a browser would move, such as a `$div` in a
`$p`.

`keep page _ of _ ...` of `pages.espuki` shows a page through any connection. `client.js` is the other side of its
messages. [Pages in a desktop window](docs/tauri.md) shows how an app of espuki-tauri uses them.

## What it does not have

- Every event goes to the program and back. Use the transitions of CSS for animations, and a widget to draw with the
  pointer.
- The state of a page ends 5 minutes after its browser leaves, or with the program. Keep what has to last in a file or a
  database.
- On your own computer, a browser opens six connections at most to one program, and each tab keeps one open. The page stops
  answering in the sixth tab. Through the proxy, the tabs share one connection.

## Files of the library

| File | What it has |
| --- | --- |
| `html.espuki` | the elements, the types of the parts, the events, `Url` and `HtmlText` |
| `elements.espuki` | the rules: the elements, their attributes and the values that they take |
| `writing.espuki` | the HTML of a part as a text, and whole documents |
| `times.espuki` | the texts of the countdowns, the calendar, and `time now` |
| `changes.espuki` | the changes between two versions of a page |
| `pages.espuki` | the messages between a page and its program, and `keep page`, `send`, `go to` and `renew the visitor of` |
| `addresses.espuki` | how to read and write the addresses of a site |
| `files.espuki` | the files that a person sends, and `keep` |
| `widgets.espuki` | `widget`, for the parts that a JavaScript module draws |
| `widget_programs.espuki` | what a program in Espuki needs to be such a module |
| `page_steps.espuki` | many steps for the objects of a page in one call, such as a whole picture |
| `responses.espuki` | the answers that are not pages, and the types of files |
| `requests.espuki` | the part of HTTP that the server needs |
| `routes.espuki` | what each request asks for, and who can ask for it |
| `sessions.espuki` | the pages that are open, with their connections and their files |
| `site_settings.espuki` | the settings of a site, and what its pages can load |
| `outside_pictures.espuki` | the document that shows one picture of another site in a frame |
| `server.espuki` | `serve`, which shows pages in browsers |
| `client.js` | the side of the browser, and `client.espuki` has it as a text |
| `page_steps.js` | the side of the browser of the steps, and `page_steps_script.espuki` has it as a text |
| `outside_picture.js` | `framedPicture` for the modules of widgets, and `outside_picture_script.espuki` has it as a text |

To add an element or an attribute, change its rule in `elements.espuki`. After a change in `client.js`, `page_steps.js` or
`outside_picture.js`, run `node tests/tools/embed.mjs`. When you change a message or a step, change both sides, which have the
tags `@contract page-messages`, `@contract page-steps` and `@contract shared-widgets`.

## Tests

`tests/run.sh path/to/espuki` runs every check in a few seconds. You need Node.js 24 or newer and OpenSSL 3.5 or newer. The tests
use a small copy of the DOM in `tests/tools/dom.mjs`. If you set the environment variable `CHROMIUM` to the path of Chromium, that
browser is also used, without a window, to test the menus, the pictures of other sites, the widgets of one program and a network
that goes silent. The last test takes about a minute.
