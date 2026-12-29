# Espuki HTML

Espuki HTML is a library for building web pages and web apps in Espuki.

With it, you write each part of a page as a component: a function that returns HTML. Mistakes in the HTML, such as a misspelled attribute
or a `<div>` inside a `<ul>`, are compile errors.

Apps run on the server, and there is no JavaScript to write. After each click or form submission, you get an event in your program and
return the new state. Only the parts of the page that are different are updated in the browser. For things like maps and charts, you can
use npm packages.

## Getting started

You will need the [`espuki` compiler](https://github.com/NotSpooky/Espuki). Create a folder for your app and add the library to it:

```sh
espuki library add . html https://github.com/NotSpooky/Espuki-HTML.git <commit>
```

Then save this as `counter.espuki`:

```espuki
import "html:html.espuki".
import "html:server.espuki".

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

Run it, and open the address that it prints:

```sh
espuki run counter.espuki
```

There are three parts in this app. `CounterEvent` is the list of things that can happen on the page. `counter` is the page itself, for a
given count. In the last function, you calculate the new count after an event. Bigger apps are built the same way.

There are two more complete apps in [examples](examples): a task list, and a photo page with uploads and a chart.

## Guides

* [Components](docs/components.md): elements, attributes, events and forms
* [Coming from Svelte](docs/from-svelte.md)
* [Publishing your app](docs/internet.md): HTTPS, user accounts and what happens when a connection is lost
* [Using JavaScript packages](docs/packages.md), and writing widgets in Espuki
* [Files, images and other responses](docs/responses.md)
* [Desktop apps](docs/tauri.md) with Tauri

## Security

All text is escaped, including anything written by your users. To insert raw HTML, use `trusted html _`, and only with HTML that you trust.

Images, fonts and other content from other sites are blocked until you allow them. If something is missing from your page, look in the
browser console for the blocked addresses. See [content from other sites](docs/components.md#content-from-other-sites) to allow one.

During development, only you can open the app. To make it available to other people, see [Publishing your app](docs/internet.md).

## Things to know

* There is a round trip to the server for every event. Use CSS for animations.
* Page state is kept in memory, for up to five minutes after the user leaves. Save anything important in a file or a database.
* You can only have about five tabs of a local app open at once, because of the connection limit in browsers. There is no such limit once
  the app is published.

## Updating

To update to a newer version, run `espuki library add` again with its commit.

In early versions, content from any `https://` address was allowed. If you are updating from one of those, you will need to allow each site
that you use.

## Development

To run the tests, you will need Node.js 24 and OpenSSL 3.5, or later versions:

```sh
tests/run.sh path/to/espuki
```

Set `CHROMIUM` to the path of a Chromium binary to run the browser tests too. They take about a minute.

### Source files

| File | Contents |
| --- | --- |
| `html.espuki` | elements, component types, events, `Url` and `HtmlText` |
| `elements.espuki` | the rules for elements and attributes |
| `writing.espuki` | components as text, and complete documents |
| `times.espuki` | countdowns, the calendar and `time now` |
| `changes.espuki` | the differences between two versions of a page |
| `pages.espuki` | messages between the browser and the server, with `keep page`, `send`, `go to` and `renew the visitor of` |
| `addresses.espuki` | reading and writing addresses |
| `files.espuki` | uploads, and `keep` |
| `widgets.espuki` | `widget` |
| `widget_programs.espuki` | support for widgets written in Espuki |
| `page_steps.espuki` | several operations on a page in one call, such as a whole picture |
| `responses.espuki` | responses that aren't pages, and file types |
| `requests.espuki` | HTTP |
| `routes.espuki` | the meaning of each request, and who can make it |
| `sessions.espuki` | open pages, with their connections and files |
| `site_settings.espuki` | settings, and content from other sites |
| `outside_pictures.espuki` | the frame for a single image from another site |
| `server.espuki` | `serve` |
| `client.js` | the browser side. There is a copy as text in `client.espuki` |
| `page_steps.js` | the browser side of `page_steps.espuki`, with a copy in `page_steps_script.espuki` |
| `outside_picture.js` | `framedPicture`, for widgets, with a copy in `outside_picture_script.espuki` |

To add an element or an attribute, add its rule to `elements.espuki`.

If you change `client.js`, `page_steps.js` or `outside_picture.js`, run `node tests/tools/embed.mjs` afterwards to update the copies. If you
change a message between the browser and the server, change both sides. Search for `@contract page-messages`, `@contract page-steps` and
`@contract shared-widgets` to find them.
