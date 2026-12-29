# Files, images and other responses

Not everything on a site is a page. You might need a health check, a private image, or a file created by your app. For these, add
`responding {...}` to `serve`, after `visiting {...}`. In your block, you get each request to your site. Return a `Response`, or nothing if the
address should be handled as usual, as a file or a page.

```espuki
import "addresses.espuki" only [Address].
import "html.espuki".
import "responses.espuki".
import "server.espuki".

core {response to Request $asked} Response? {
  (((asked $address) $parts) equals ["health"]) match [$true {response "ok"}, $false {nothing}]
}.

core {home} (Html of Never) {$main [] [$h1 [] "Pictures"]}.

shell {main} Nothing {
  serve "Pictures" at 4300 from (Nothing of nothing) showing {_ → state. home} answering {_ $state} visiting {(Never?) of nothing} responding {response to _}
}.
```

As with pages, a `Request` has an `$address`, a `$visitor` and a `$networkAddress` (see [Publishing your app](internet.md)). You can also read a
database or call another service first. In this example, an image is only sent to its owner:

```espuki
Struct [$owner U8String, $path FilePath, $type MediaType] → Picture.

core {asks for a picture Request $asked} Boolean {(first of ((asked $address) $parts)) equals "pictures"}.

# Somebody else gets the same answer as for a picture that is not there.
core {Picture? $found for U8String $visitor} Response {
  (response "There is no such picture.") with [$status 404] → missing.
  found match [
    $none {missing},
    $some {
      _ → picture.
      ((picture $owner) equals visitor) match [
        $false {missing},
        $true {
          (response from file (picture $path) as (picture $type)) with [$keeping (Keeping [$visitor 86_400])]
        }
      ]
    }
  ]
}.

shell {
  response to Request $asked finding (ShellBlock [$input Request, $result Picture?]) $find
} Response? {
  (asks for a picture asked) match [
    $false {nothing},
    $true {(find of asked) for (asked $visitor)}
  ]
}.
```

## Creating a response

| Function | Content |
| --- | --- |
| `response "ok"` | text |
| `response bytes as type` | any bytes, for example from a storage service |
| `response from file path as type` | a file, or "404 Not Found" if it doesn't exist |

You can change these fields using `with [...]`:

* `$status`: the HTTP status, for example 404. The default is 200.
* `$keeping`: how long the response can be cached. By default, it isn't. Use `Keeping [$visitor 86_400]` for the visitor's browser only, or
  `Keeping [$everybody 3600]` to include shared caches, for things that anybody can see.

Be careful with `$keeping` for private files. Cached files stay in the browser, even if somebody else signs in there later.

For the type, use a `MediaType`: `media type "image/png"` in your own code, `media type from text` for a text from somewhere else (which is nothing
if it isn't valid), or `media type of file "photo.png"` to choose it from the name of a file. No type can be used to add a header to the response.
There is a proof of this in `tests/proofs/safety.espuki`.

## Good to know

* Only GET requests are supported. Other systems can't send data to your app this way.
* If there is an exception in your block, the response has the status 500, and your app continues.
* Scripts can't run inside your files and responses, for example in an SVG image or a document.
* Files are loaded completely into memory for every request. For images and documents of a few megabytes, this is fine. For large files, such as popular
  videos, serve them from a folder in your proxy.

## Caching files

Files from `with files in _` are requested again every time they are needed, unless their name includes a hash of their content, like
`app-3f2a9c1b7d4e6f80.css`. Those are cached for a year. If you change the file, its name changes too.

The hash must have at least 16 hexadecimal digits, right before the extension. It can be the whole name, or come after a `-` or a dot. Shorter ones
don't count, because they could be a date or a word. The [proxy](internet.md#the-proxy) configuration follows the same rule.
