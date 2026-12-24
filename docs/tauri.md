# Pages in a desktop window

An app made with [espuki-tauri](../../espuki-tauri/README.md) can show the same components in its window. The program of
the app keeps the page, and the messages go through the window. Copy the files of this library to the folder `backend`
of the app, next to `tauri.espuki`, and `client.js` to the folder `ui`.

`ui/index.html` has an empty element, `<div id="page"></div>`, and this is `ui/main.js`:

```js
import { openPage } from './client.js';
import { invoke, listen } from './espuki.js';

let last = Promise.resolve();
const page = openPage(document.getElementById('page'), (message) => {
  // One message after another, in their order.
  last = last.then(() => invoke('page', message));
});
await listen('page', page.receive);
await invoke('open');
```

`backend/main.espuki` starts a new page each time that the window opens or loads its page again:

```espuki
import "html.espuki".
import "json" only [{json null}].
import "pages.espuki" only [
  BrowserMessage, {News of _}, {browser message in _}, {browser news for _ with _}, {empty screen for _}, {last news for _},
  {page hearing _ for visitor _},
  {keep page _ of _ seen until _ hearing _ showing _ visiting _ changing _ telling _}
].
import "tauri.espuki".

Sum [$added Integer] → CounterEvent.

core {counter Integer $count} (Html of CounterEvent) {
  $main [] [$h1 [] (U8String of count), $button [$onclick (CounterEvent [$added 1])] "Add one"]
}.
core {Integer $count after CounterEvent $event} Integer {event match [$added {(count plus _)!}]}.

core {TauriRequest $request opens a page} Boolean {(request $command) equals "open"}.
core {message in TauriRequest $request} (Validated of BrowserMessage) {
  (request $payload) match [$invalid {(Validated of BrowserMessage) [$invalid _]}, $valid {browser message in _}]
}.

shell {show page hearing (Queue of (News of CounterEvent)) $news} Nothing {
  keep page (empty screen for CounterEvent) of (Integer of 0) seen until 0 hearing (page hearing news for visitor "") showing {counter _} visiting {nothing}
    changing {(_ $state) after (_ $event)} telling {print (tauri event "page" with _)}
}.

# Passes what the window says on to its page. A page that opens takes the place of the one before.
shell {hear window for (Queue of (News of CounterEvent)) $news} Nothing {
  next tauri message; match [
    $invalid {throw (_ $message)},
    $valid {
      _ match [
        $closed {put (last news for CounterEvent) in news},
        $request {
          _ → request.
          (request opens a page) match [
            $true {
              put (last news for CounterEvent) in news.
              queue (News of CounterEvent) → next.
              async {show page hearing next}.
              print (answer to request with (json null)).
              hear window for next.
            },
            $false {
              (message in request) match [
                $invalid {print (refusal of request because (_ $message))},
                $valid {
                  put (browser news for CounterEvent with _) in news.
                  print (answer to request with (json null)).
                }
              ].
              hear window for news.
            }
          ]
        }
      ]
    }
  ]
}.

shell {main} Nothing {
  queue (News of CounterEvent) → news.
  hear window for news.
}.
```

The widgets of [Packages of JavaScript](packages.md) work in the window too. A field for files does not, because
there is no server to take them: use the dialog of the app, which gives the path of a file.
