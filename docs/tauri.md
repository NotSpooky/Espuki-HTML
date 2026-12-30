# Desktop apps

You can use the same components in a desktop app made with [Espuki-Tauri](https://github.com/NotSpooky/Espuki-Tauri). There is no server in this case. The
messages go through the window.

First, add both libraries to your app, and copy `client.js` from the same commit to its `ui` folder:

```sh
espuki library add . html https://github.com/NotSpooky/Espuki-HTML.git <commit>
espuki library add . tauri https://github.com/NotSpooky/Espuki-Tauri.git <commit>
```

The window of your app must use the crates `window` and `build` of the same commit of Espuki-Tauri.

In `ui/index.html`, add an empty element: `<div id="page"></div>`. This is `ui/main.js`:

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

And this is `backend/main.espuki`. A new page is started every time the window is opened or reloaded:

```espuki
import "html:html.espuki".
import "json" only [{json null}].
import "html:pages.espuki" only [
  BrowserMessage, {News of _}, {browser message in _}, {browser news for _ with _}, {empty screen for _}, {last news for _},
  {page hearing _ for visitor _},
  {keep page _ of _ seen until _ hearing _ showing _ visiting _ changing _ telling _}
].
import "tauri:tauri.espuki".

Sum [$added Integer] → CounterEvent.

The {counter Integer $count} (Html of CounterEvent) {
  $main [] [$h1 [] (U8String of count), $button [$onclick (CounterEvent [$added 1])] "Add one"]
}.
The {Integer $count after CounterEvent $event} Integer {event match [$added {(count plus _)!}]}.

The {TauriRequest $request opens a page} Boolean {(request $command) equals "open"}.
The {message in TauriRequest $request} (Result of BrowserMessage) {
  (request $payload) match [$failed {(Result of BrowserMessage) [$failed _]}, $succeeded {browser message in _}]
}.

To {show page hearing (Queue of (News of CounterEvent)) $news} Nothing {
  keep page (empty screen for CounterEvent) of (Integer of 0) seen until 0 hearing (page hearing news for visitor "") showing {counter _} visiting {nothing}
    changing {(_ $state) after (_ $event)} telling {send the event "page" with _}
}.

# Passes what the window says on to its page. A page that opens takes the place of the one before.
To {hear TauriWindow $window for (Queue of (News of CounterEvent)) $news} Nothing {
  next message of window; match [
    $failed {throw (_ $message)},
    $succeeded {
      _ match [
        $closed {put (last news for CounterEvent) in news},
        $request {
          _ → request.
          (request opens a page) match [
            $true {
              put (last news for CounterEvent) in news.
              queue (News of CounterEvent) → next.
              async {show page hearing next}.
              answer request with (json null).
              hear window for next
            },
            $false {
              (message in request) match [
                $failed {refuse request because (_ $message)},
                $succeeded {
                  put (browser news for CounterEvent with _) in news.
                  answer request with (json null).
                }
              ].
              hear window for news
            }
          ]
        }
      ]
    }
  ]
}.

To {main} Nothing {
  open the tauri window → window.
  queue (News of CounterEvent) → news.
  hear window for news
}.
```

## Differences from a website

* To allow content from other sites, use the `csp` in your `tauri.conf.json`. The settings of `serve` aren't used here.
* [Widgets](packages.md) work, except for `/outside-picture.js`, which needs a server.
* File inputs don't work, for the same reason. Use a file dialog in your app to get the path of a file.
