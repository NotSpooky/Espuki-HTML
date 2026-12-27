# A site on the internet

A program shows its pages to everybody when `serve` knows its public address:

```espuki
import "html.espuki".
import "pages.espuki" only [PageMoment, {Turn of _ and _}, {send _ to _}].
import "server.espuki".

Struct [$visitor U8String, $presses NaturalNumber] → Page.
Sum [$opened Nothing, $pressed Nothing] → PageEvent.

core {page Page $state} (Html of PageEvent) {
  $main [] [$h1 [] "Hello", $button [$onclick (PageEvent [$pressed nothing])] (U8String of (state $presses))]
}.

core {(Turn of Page and PageEvent) $turn done} Page {
  turn $state → state.
  (turn $event) match [
    $opened {state with [$visitor ((turn $page) $visitor)]},
    $pressed {state with [$presses ((state $presses) plus 1)!]}
  ]
}.

shell {main} Nothing {
  serve "Hello" at 4300 from (Page [$visitor "", $presses 0]) showing {page _} answering {_ done}
    visiting {(PageEvent?) [$some (PageEvent [$opened nothing])]} published at (url "https://hello.example.com")
}.
```

The program still listens only at 127.0.0.1. A proxy on the same computer takes the requests of the internet, encrypts
them, and sends them to the port of the program.

## The first answer

The first answer of the server has the content of the page and its title, so a search engine can read it and a person sees it
before any script runs. The script then goes on with the same elements. What the person typed or chose meanwhile stays, and the
program gets it as events. A program does nothing for this.

The server cannot know whether a browser, a search engine or an attack asks for a page. So divide what a page does when it starts
into two events:

| Event | When the page gets it | What to do there |
| --- | --- | --- |
| the one of `visiting` | before the first answer, for every request | read what the page shows, such as the account and the rows of the database |
| `$joined`, through `with moments` | when a browser has the page | start what costs something or changes something, such as a job or a call to a language model, and add the page to a list of open pages |

This page of a lesson reads its title for the first answer, and asks for a summary only for somebody who is there:

```espuki
Struct [$title U8String, $summary U8String?] → Lesson.
Sum [$opened NaturalNumber, $moment PageMoment, $summarized U8String] → LessonEvent.

core {event for PageMoment $moment} LessonEvent {LessonEvent [$moment moment]}.
core {summarized U8String $summary} LessonEvent {LessonEvent [$summarized summary]}.
core {Lesson $lesson titled U8String $title} Lesson {lesson with [$title title]}.
core {Lesson $lesson summarized as U8String $summary} Lesson {lesson with [$summary summary]}.

shell {
  lesson after (Turn of Lesson and LessonEvent) $turn reading (ShellBlock [$input NaturalNumber, $result U8String]) $read summarizing (ShellBlock [$input U8String, $result U8String]) $summarize
} Lesson {
  turn $page → page.
  turn $state → lesson.
  (turn $event) match [
    # The first answer waits for this.
    $opened {lesson titled (read of _)},
    $moment {
      _ match [
        $joined {
          async {
            summarize of (lesson $title) → summary.
            send (summarized summary) to page.
          }.
        },
        $ended {nothing}
      ].
      lesson
    },
    $summarized {lesson summarized as _}
  ]
}.
```

The program gives the events of these moments to `serve`, after `visiting`:
`serve ... visiting {event at _} with moments {event for _}`.

- What the code does before it gives the state is in the first answer. What an `async` block sends later changes the page.
- `$ended` is the last event of a page, when its browser did not come back or when the code of the program threw an exception. A page
  that no browser joined gets it too, without `$joined` before it. To take the page out of a list, use its `$id`, a text that no
  other page has.
- When the first event goes to another address with `go to _ in _` or `replace address with _ in _`, the answer is
  "303 See Other", and the browser goes there without showing anything.
- A page waits 15 seconds for its browser, and 1,000 pages can wait at the same time. When there are more, or when the code of the
  program throws an exception, the document has no content and the status "503 Service Unavailable". The script then asks for a new
  page, so a person sees the same, only later, and a search engine comes back another day. Do not let the proxy put another page
  in the place of the answers with that status.
- `$html [$status 404] []` in the page gives the first answer that status, so a search engine forgets an address that has nothing
  any more. The page can say so with the design of the site.
- What a person presses while the script waits for the program gets its answer when the first version arrives, after what they wrote.
  Before the script runs, only the links work, and a form does nothing with its fields. That time is short, because browsers keep
  `client.js` until the library has another one. The element `#espuki-page` has the attribute `data-joined` when the page answers,
  for styles and for tests that press something at once.
- No cache keeps a document, because it can have what only its visitor may see. After the button to go back or a reload, the
  browser asks for a new one.

## The proxy

This is the configuration of nginx. It needs nginx with OpenSSL 3.5 or newer, which `nginx -V` prints.

```nginx
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  http2 on;
  server_name hello.example.com;

  ssl_certificate /etc/ssl/hello/chain.pem;
  ssl_certificate_key /etc/ssl/hello/key.pem;
  ssl_protocols TLSv1.3;
  # WARNING: X25519MLKEM768 is only for the browsers that do not offer ML-KEM-1024 yet. Remove it when they do.
  ssl_ecdh_curve "MLKEM1024 / X25519MLKEM768";
  ssl_conf_command Ciphersuites TLS_AES_256_GCM_SHA384;

  # The most that a person can send in one file.
  client_max_body_size 20m;

  # The files of `with files in`, and the program for everything else.
  root /srv/hello/files;
  include mime.types;
  location / {
    try_files $uri @program;
    add_header x-content-type-options nosniff;
  }
  # A file whose name has a hash of its content never changes.
  location ~ "[/.-][0-9a-f]{16,}\.[0-9a-z]+$" {
    try_files $uri @program;
    add_header cache-control "public, max-age=31536000, immutable";
    add_header x-content-type-options nosniff;
  }
  location @program {
    proxy_pass http://127.0.0.1:4300;
    # The address of who connected to this proxy, in the place of whatever they wrote in this header.
    proxy_set_header x-forwarded-for $remote_addr;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_request_buffering off;
  }
}
```

The connections only use TLS 1.3, with HKDF and SHA-384 to derive the keys and AES-256-GCM for the data. To agree on the
keys, the proxy asks for ML-KEM-1024 whenever the browser has it.

> **Warning: most visitors connect with X25519MLKEM768, and not with ML-KEM-1024.** Browsers do not offer ML-KEM-1024 until
> somebody turns it on, so without the second group they could not open the site. X25519MLKEM768 joins ML-KEM-768 with an
> exchange of elliptic curves (ECDH). It protects against quantum computers as long as ML-KEM-768 does, with a smaller margin
> than ML-KEM-1024. Remove the second group when the browsers of your visitors have the first one.

X25519MLKEM768 is on by default in Chrome and Edge since version 131, in Firefox since 132 (145 on Android) and in Safari
since 26. The proxy refuses older browsers, because the groups that they have do not protect against quantum computers.

These browsers can use ML-KEM-1024 already:

| Browser | How to turn it on |
| --- | --- |
| Chrome and others made from it | the policy [`PreferSlowKexAlgorithms`](https://chromeenterprise.google/policies/prefer-slow-kex-algorithms/) with the value `cnsa2`, which an administrator sets |
| Firefox 154 or newer | `security.tls.enable_mlkem1024` in `about:config`, or the policy [`CNSA2KeyAgreementEnabled`](https://firefox-admin-docs.mozilla.org/reference/policies/cnsa2keyagreementenabled/) |
| Safari | there is no known way |

A site only for people whose computers have one of them can use `ssl_ecdh_curve MLKEM1024;`.

Check the proxy from another computer that has OpenSSL 3.5 or newer. The first command says `MLKEM1024`, the second one says
`X25519MLKEM768`, and the third one says `<NULL>`, because the proxy refuses it:

```sh
openssl s_client -connect hello.example.com:443 -tls1_3 -groups MLKEM1024 < /dev/null | grep group
openssl s_client -connect hello.example.com:443 -tls1_3 -groups X25519MLKEM768 < /dev/null | grep group
openssl s_client -connect hello.example.com:443 -tls1_3 -groups X25519 < /dev/null | grep group
```

To know when the second group is not needed any more, write the group of each connection in the log. The first line goes
outside of `server`, and the second one inside:

```nginx
log_format groups '$time_iso8601 $ssl_protocol $ssl_cipher $ssl_curve';
access_log /var/log/nginx/groups.log groups;
```

The certificate proves who the site is, and it does not take part in the encryption. Ask for one of ECDSA with the curve
P-384 instead of RSA, as `certbot --key-type ecdsa --elliptic-curve secp384r1` does. The authorities that browsers trust do
not give certificates of ML-DSA yet.

## Who the visitor is

Each browser gets a cookie with a secret, which only goes through HTTPS and which no script can read. The code of your
program never sees it, and neither do the reports of its failures. It gets `$visitor` in the page of each turn: a text
that is always the same for one browser, made from the secret with SHA-256. To let a person enter, check their password
and save the `$visitor` with their account in the database. When a page opens, look for its `$visitor` there. Somebody
who reads the database cannot enter with that text. To leave, delete it.

`visiting` gives the first event of a page, so the state can have the account from the start.

The page also has their `$networkAddress`, for limits such as the messages that somebody without an account can send. It comes
from the header `x-forwarded-for`, which anybody can write, so the proxy has to put the real address there, as the configuration
above does. The program takes the last address of the header, and only when the site is published. It is nothing when the proxy
sends none. Many people can share one address, and one person can have many, most of all with IPv6.

## Connections that fail

When the network fails or the computer sleeps, the page stays as it is, with the attribute `data-disconnected` in the
element `html`. This style shows it:

```css
html[data-disconnected] body { opacity: 0.6; }
```

The browser tries again about every second. When it is back, it goes on with the same page, and what the person did meanwhile
reaches the program once. The program keeps a page for 5 minutes without its browser. After that, or when the program
starts again, a new page opens at the same address. Keep in a database what has to last longer.

## Limits

- Only the page of the site can send events and files: the program checks the header `origin`, and each page belongs to its
  visitor.
- The program keeps 10,000 pages open at most, and each one uses a connection. Let the program have that many files:
  `LimitNOFILE=20000` in a service of systemd.
- An assertion that fails stops the program, with all its pages, and its report has the values of the page. Let the system
  start the program again, with `Restart=always` in a service of systemd, and keep its output private.
- The limit of `with uploads` is for one page, and a person can open many. Give the folder a disk or a quota of its own. The
  files stay there when the program stops, so empty the folder before the program starts.
- The proxy has to limit how many requests somebody sends, with `limit_req` and `limit_conn` in nginx.
- One program serves the site. Two copies of it do not share their pages.
