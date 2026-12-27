# Answers that are not pages

A program can answer to a request itself, for a health check, a picture that only its owner may see, or a file that it makes.
`responding {...}` goes after `visiting {...}` in `serve`. Its block gets each request for an address of the site, and gives a
`Response`, or nothing for the addresses that are not its own. The files and the pages of the site come after it.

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

The `Request` has the same as a page: the `$address`, the `$visitor` and the `$networkAddress`
([A site on the internet](internet.md)). `responding` is a shell block, so it can read a database or ask a storage service before
it decides. This one gives a picture to its owner:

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

## What a response has

| Function | Content |
| --- | --- |
| `response "ok"` | a text |
| `response bytes as type` | some bytes, such as the ones of a storage service |
| `response from file path as type` | a file of this computer, or "404 Not Found" when it is not there |

`with [...]` changes the rest:

- `$status 404` is the status. It is 200 without it.
- `$keeping` says who can keep the response, and for how many seconds. It is nobody without it. `Keeping [$visitor 86_400]` is
  for the browser of the person who asked, and `Keeping [$everybody 3600]` also for the caches on the way, so use it only for
  what every visitor may see.

A browser that keeps a response shows it again without asking, also when another person enters in the same browser. Leave out
`$keeping` for what the next person at that computer must not see.

The type is a `MediaType`: `media type "image/png"` checks the one that the program writes, `media type from text` gives an
optional value for a text from outside, and `media type of file "photo.png"` finds it from the end of a name.
`tests/proofs/safety.espuki` proves that no type can add a header to the answer.

A drawing or a document of a response cannot run code as the site, and neither can the files. When the code of the block throws an
exception, the answer has the status 500, and the program goes on.

The block only gets requests with the method GET, so another system cannot send data to the program this way. The program reads a
file whole before it sends it, and each request for it needs that much memory meanwhile. That is fine for pictures and documents
of some megabytes. For longer files, such as videos for many people, let the proxy give them from a folder of its own.

## Files that browsers keep

A browser asks again for each file of `with files in _` when it needs it. It keeps one for a year when its name has a hash of its
content, as `app-3f2a9c1b7d4e6f80.css`: at least 16 digits of base 16 before the end of the name, alone or after a `-` or a point.
A file with other content then has another name. Shorter ones do not count, because they could be a date or a word.
[The proxy](internet.md#the-proxy) has the same rule.
