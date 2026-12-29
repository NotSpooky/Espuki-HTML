# A site on the internet

A program shows its pages to everybody when `serve` knows its public address:

```espuki
import "html.espuki".
import "pages.espuki" only [
  PageMoment, {Page of _}, {Turn of _ and _}, {renew the visitor of _ lasting _ with _},
  {renew the visitor of _ with _}, {send _ to _}
].
import "server.espuki".

Struct [$visitor U8String, $presses NaturalNumber] → Greeting.
Sum [$opened Nothing, $pressed Nothing] → PageEvent.

core {page Greeting $state} (Html of PageEvent) {
  $main [] [$h1 [] "Hello", $button [$onclick (PageEvent [$pressed nothing])] (U8String of (state $presses))]
}.

core {(Turn of Greeting and PageEvent) $turn done} Greeting {
  turn $state → state.
  (turn $event) match [
    $opened {state with [$visitor ((turn $page) $visitor)]},
    $pressed {state with [$presses ((state $presses) plus 1)!]}
  ]
}.

shell {main} Nothing {
  serve "Hello" at 4300 from (Greeting [$visitor "", $presses 0]) showing {page _} answering {_ done}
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
- The parts of a [widget](packages.md) are in the first answer before its module runs. A line of CSS
  [hides them until then](packages.md#until-the-module-runs).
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
  # A file goes compressed when there is one with `.gz` at the end of its name beside it. Nothing else is compressed.
  gzip off;
  gzip_static on;
  gzip_vary on;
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

Compress the files of the folder when you put them there, which matters most for scripts, styles and WebAssembly:
`gzip -9 -k files/*.js files/*.css files/*.wasm`. Never compress what the program answers. A page can have a secret and also a
text that somebody else chose. The size of a compressed answer changes when both have the same letters, so somebody who only sees
the sizes of encrypted answers could guess the secret.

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
that is always the same for one secret, made from it with SHA-256. The database has the `$visitor` of each person who
entered, with their account, so look for it there when a page opens. Somebody who reads the database cannot enter with that
text. `visiting` gives the first event of a page, so the state can have the account from the start.

### Entering and leaving

Give the browser another secret each time that a person enters or leaves. Otherwise, a copy that somebody took of the cookie works
again when the person enters again. `renew the visitor of _ with _` does it, and `lasting` says for how many seconds the browser
keeps the cookie of an account:

```espuki
Struct [$visitor U8String, $account U8String] → Session.

core {session of U8String $account for U8String $visitor} Session {Session [$visitor visitor, $account account]}.

# For a person whose password is right, or who comes back from the site where they entered.
shell {
  enter U8String $account in (Page of PageEvent) $page saving (ShellBlock [$input Session, $result Nothing]) $save
} Nothing {
  # Seven days.
  renew the visitor of page lasting 604_800 with {
    _ → visitor.
    save of (session of account for visitor).
    url "/"
  }
}.

shell {leave (Page of PageEvent) $page deleting (ShellBlock [$input U8String, $result Nothing]) $delete} Nothing {
  renew the visitor of page with {
    delete of (page $visitor).
    url "/"
  }
}.
```

The block gets the `$visitor` that the browser will have, and the `$visitor` of the page is still the one before. The address that
the block gives is the one that the browser loads as the new visitor. When the block gives nothing, the browser stays as it was.

- The browser can only get the new cookie after the block ended, so the session is already in the database when it comes.
- In the first event of a page, as at the address where another site sends a person who entered there, the answer is "303 See
  Other" with the new cookie. In a page that is open, `client.js` asks for the cookie, and asks again when the network loses the
  answer.
- A browser that never gets the cookie leaves a session that nobody can use, and the person enters again.
- The other tabs of the browser load again as the new visitor, and lose what the person was writing there. When the browser never
  gets the cookie, they load again after 10 seconds. Until then, their pages can still send events, and their state can have an
  account that left already. So look for the `$visitor` in the database again before you change or show something that only the
  account may.
- To give a long session another secret near its end, do the same in the first event of a page, with the address of that page. Save
  the new session, and let the one before work for 30 seconds more, because other tabs can still be asking with it.

### How long the cookie lasts

A browser forgets the cookie of a guest when it closes. It keeps the one of an account for the seconds of `lasting`, up to 400
days. That time starts again while the person uses the site, so somebody who comes back on the last of seven days has seven more.
Somebody who leaves is a guest again, because the example renews their visitor without `lasting`.

- The privacy policy of a site can name the cookie `__Host-espuki-visitor`, which is the only one of the library, and these times.
  Browsers that open the tabs of the last time again also keep the cookies of guests for that.
- Give each session an end in the database too, because somebody with a copy of the cookie does not have to forget it. Use the same
  time, start it again when a page opens, and delete the sessions that are over.
- When the cookie ends while a page is open, or the person deletes it, the page loads again as the one of a guest. That happens the
  next time that the person does something there, or when the page connects again.

### The network address

The page also has the `$networkAddress` of the person, for limits such as the messages that somebody without an account can send.
It comes from the header `x-forwarded-for`, which anybody can write, so the proxy has to put the real address there, as the
configuration above does. The program takes the last address of the header, and only when the site is published. It is nothing
when the proxy sends none. Many people can share one address, and one person can have many, most of all with IPv6.

It is a `NetworkAddress` of `html:addresses.espuki`, a text that no report of a failure shows. `U8String of address` gives the plain text, which a report does show, so convert it
only where a database or a page needs it.

## Connections that fail

When the network fails or the computer sleeps, the page stays as it is, with the attribute `data-disconnected` in the
element `html`. This style shows it:

```css
html[data-disconnected] body { opacity: 0.6; }
```

The page tries again about every second, and every 10 seconds when nobody looks at it. When it is back, it goes on where it was. What
the person did meanwhile reaches the program once, also when a request arrives twice or late. The program keeps a page for 5 minutes
without its browser, or for the `$patience` in [the settings of the site](components.md#content-from-other-sites). After that, or when
the program starts again, a new page opens at the same address. Keep in a database what has to last longer.

### A network that is silent

A phone with a weak signal, a train or a router without internet can take everything and never answer. The browser waits for minutes
then, so the page finds it out itself:

| What happens | When the page has `data-disconnected` |
| --- | --- |
| the person does something | after 5 seconds without an answer of the server |
| the person only reads | after 8 to 13 seconds |
| the person comes back to the tab, or unlocks the phone | after 5 seconds |
| nobody looks at the page | after a minute. The page does not ask for anything |

- An answer of the server says that it took what the person did. The program can need much longer for its work, so a slow answer of the
  program is no lost connection.
- In a slow network, the page gives each answer up to 15 seconds.
- After the network is back, the page can need up to 15 seconds more. A browser can also hold on to a dead connection for some time.
- The server says the time every 5 seconds to a page that somebody looks at, and every 25 seconds to the others.
- A file that was on its way when the network went silent for more than 30 seconds did not arrive. The page tells the program so.

### When nobody knows what happened

The network can go away after the person pressed a button and before the answer. When the page comes back in time, the program says what
became of it. When a new page takes its place, nobody knows whether the program did it. The element `html` has the attribute
`data-unanswered` then, until the program answers something that the person does in the new page. The site can say so with a part that
is always there:

```css
.unanswered { display: none; }
html[data-unanswered] .unanswered { display: block; }
```

Its text can be "The connection was lost. What you did last may not have arrived, so look whether it worked before you do it again."
A [widget](packages.md) of the old page can read the attribute in its `remove`.

## Limits

- Only the page of the site can send events and files: the program checks the header `origin`, and each page belongs to its
  visitor.
- The pages load nothing from other sites, except what [the settings of the site](components.md#content-from-other-sites) allow. The
  program sends these rules to the browser in the header `content-security-policy`, so do not let the proxy change it.
- The program keeps 10,000 pages open at most, and each one uses a connection. Let the program have that many files:
  `LimitNOFILE=20000` in a service of systemd.
- A page only gets the answers of the server in time when the proxy passes them on at once, as with `proxy_buffering off` above.
- An assertion that fails stops the program, with all its pages, and its report has the values of the page. It never has the value of a header, such as a cookie. Let the system
  start the program again, with `Restart=always` in a service of systemd, and keep its output private.
- The limit of `with uploads` is for one page, and a person can open many. Give the folder a disk or a quota of its own. The
  files stay there when the program stops, so empty the folder before the program starts.
- The proxy has to limit how many requests somebody sends, with `limit_req` and `limit_conn` in nginx.
- One program serves the site. Two copies of it do not share their pages.
