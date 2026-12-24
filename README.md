# HTML components in Espuki

With this library, a program in Espuki makes HTML from components and shows it in a browser. The compiler checks the
elements, their attributes, what goes inside what, and the events. The program has the state, and the browser gets only
what changed.

This is a whole program:

```espuki
import "html.espuki".
import "server.espuki".

Sum [$added Integer, $cleared Nothing] → CounterEvent.

core {counter Integer $count} (Html of CounterEvent) {
  $main [] [
    $h1 [] (["Count:", U8String of count] separated by " "),
    $button [$onclick (CounterEvent [$added 1])] "Add one",
    $button [$onclick (CounterEvent [$cleared (nothing)]), $disabled (count equals 0)] "Start again"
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
`examples/tasks.espuki` has forms, a list whose items change, addresses and styles. Run it from this folder too.

A file that only uses some names can say so: `import "html.espuki" only [{_ _ _}, {Html of _}].` has the elements, whose
function is `{_ _ _}`, and the type of the parts.

The library needs the `espuki` compiler of the commit 19dc957 or a newer one.

If you know Svelte, read [the guide for Svelte](docs/from-svelte.md).

## Elements

An element is always its name, its attributes and its content:

```espuki
core {greeting for U8String $name} (Html of Never) {
  $p [$class "greeting", $title "Hello"] [text "Hello, ", $strong [] name]
}.
```

- The names are the ones of HTML. A name with a `-` is in camelCase: `$ariaLabel`, `$strokeWidth`, `$dataTaskId`.
- The attributes are `[]` when there are none.
- The content is a text, a part, a list of parts, or `[]`. Texts inside a list need `text`, because all the items of a
  list in Espuki have one type.
- An attribute with an optional value is not there when the value is missing. One that is there or not, such as
  `$disabled`, takes a Boolean.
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

A component says in its type where it can go:

| Type | Elements | Goes inside |
| --- | --- | --- |
| `Html of Event` | most of them | `$div`, `$p`, `$li`, `$td` and the others |
| `Item of Event` | `$li` | `$ul`, `$ol`, `$menu` |
| `Term of Event` | `$dt`, `$dd` | `$dl` |
| `TablePart of Event` | `$caption`, `$thead`, `$tbody`, `$tfoot` | `$table` |
| `Row of Event` | `$tr` | `$thead`, `$tbody`, `$tfoot` |
| `Cell of Event` | `$td`, `$th` | `$tr` |
| `Choice of Event` | `$option`, `$optgroup` | `$select`, `$datalist`, `$optgroup` |
| `Shape of Event` | the ones of SVG | `$svg` and the shapes that hold others |

`Event` is the type of what the part sends. A part of `Never` sends nothing and goes anywhere.

Two types keep unsafe texts out of a page:

- `Url` is an address that cannot run code. `url "/home"` checks a text of the program, `url from address` gives an
  optional value for a text from outside, and `url to ["tasks", name]` of `addresses.espuki` makes an address of the site
  from any texts.
- `HtmlText` is HTML that goes into the page as it is. Only `trusted html _` makes one from a text, so a search for these
  words finds every place to review. Every other text is escaped.

For any text, `tests/proofs/safety.espuki` proves that it cannot open a tag or end an attribute, and that `url from _`
refuses it after `javascript:`.

An attribute with a few possible words, such as `$type "submit"`, refuses any other word that the program writes. A word
that only the running program knows has an assertion, which stops the program when the word is another one.

## Events and fields

`$onclick` and the other attributes of events take the value that the program gets. To read something from the event, use
`with text`, `with checked`, `with key` or `with pointer`. `event on key "Enter"` only answers to that key.

```espuki
Sum [$typed U8String, $accepted Nothing, $left Nothing] → NameEvent.

core {name field U8String $name} (Html of NameEvent) {
  $form [$onsubmit (NameEvent [$accepted (nothing)])] [
    $input [
      $value name, $ariaLabel "Name", $oninput (with text {NameEvent [$typed _]}),
      $onkeydown ((NameEvent [$left (nothing)]) on key "Escape")
    ] [],
    $button [$type "submit"] "Save"
  ]
}.
```

- The program says the value of a field. If it does not accept what the person typed, the field goes back to the value of
  the program. Nothing changes in the field while the person is still typing.
- A form never loads another page, and a `$button` only sends its form with `$type "submit"`.
- The browser does nothing else with a link that has `$onclick`, or with a key that `on key` names.
- Give `$key` to the items of a list that can move or go away. Then each one keeps its element, its focus and its scroll.

## Components inside components

A component is a core function that gives a part. When its events have another type, `as` turns them into the ones of the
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

If a component sends other events, the compiler says in which place the page has to turn them.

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

## Addresses

With `visiting {event at _}`, the page has something at each address for which the block gives an event. A link to one of
them does not load the page again, and the back button works. An address without an event is "404 Not Found".
`go to _ in _` goes to an address from the program. The title of the tab is the first `$h1` and the title of the site.

```espuki
import "addresses.espuki" only [Address].

core {event at Address $address} CounterEvent? {
  ((address $parts) separated by "/") equals "ten" → isTen.
  isTen match [$true {(CounterEvent?) [$some (ten more)]}, $false {nothing}]
}.
```

`serve` also takes `with styles [url "/app.css"]`, `with files in (FilePath of "files")` for the files that the page can
use, and `in "es"` for the language of the page.

The server is for programs that a person opens on their own computer. It only listens at 127.0.0.1, and the address that
it prints has a key, so other computers, other users and other pages of the browser cannot use it.

## HTML without a server

`written part` of `writing.espuki` gives the HTML of a part, for a file or an email, and `page "Title" in "en" showing
part` gives a whole document. They have an assertion against elements that a browser would move, such as a `$div` in a
`$p`.

`keep page _ of _ ...` of `pages.espuki` shows a page through any connection. `client.js` is the other side of its
messages. [Pages in a desktop window](docs/tauri.md) shows how an app of espuki-tauri uses them.

## What it does not have

- Every event goes to the program and back, so it does not suit animations or drawing with the pointer. Use the
  transitions of CSS for those.
- The state of a tab ends when its connection does. Keep what has to last in a file or a database.
- A browser opens six connections at most to one program, and each tab keeps one open. The page stops answering in the
  sixth tab.
- A field for files only gives the name of the file.
- Components cannot run JavaScript or use packages of npm.

## Files

| File | What it has |
| --- | --- |
| `html.espuki` | the elements, the types of the parts, the events, `Url` and `HtmlText` |
| `elements.espuki` | the rules: the elements, their attributes and the values that they take |
| `writing.espuki` | the HTML of a part as a text, and whole documents |
| `changes.espuki` | the changes between two versions of a page |
| `pages.espuki` | the messages between a page and its program, and `keep page`, `send` and `go to` |
| `addresses.espuki` | how to read and write the addresses of a site |
| `requests.espuki` | the part of HTTP that the server needs |
| `server.espuki` | `serve`, which shows pages in the browsers of this computer |
| `client.js` | the side of the browser, and `client.espuki` has it as a text |

To add an element or an attribute, change its rule in `elements.espuki`. After a change in `client.js`, run
`node tests/tools/embed.mjs`. Whoever changes a message changes both sides, which have the tag
`@contract page-messages`.

`tests/run.sh path/to/espuki` runs every check in a few seconds. It needs Node.js 22 or newer. The tests use a small copy
of the DOM in `tests/tools/dom.mjs`.
