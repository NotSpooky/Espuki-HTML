# Publishing your app

This guide is about putting your app on the internet: the proxy you will need, how to let people sign in, and what happens when their
connection fails.

To make your app public, give `serve` its address with `published at`:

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

The app still only listens at 127.0.0.1. To receive requests from the internet, you will need a [proxy](#the-proxy) on the same computer.

## The first answer

When somebody opens a page, the first answer already includes its title and its content. Search engines can read it, and your visitors see it
before any script has loaded. You don't need to do anything for this. If they start typing before the page is connected, their text is kept
and you will receive the events afterwards.

There is one thing to be careful about: you can't tell yet whether the request is from a person, a search engine or an attacker. For this
reason, there are two events at the start of a page:

| Event | When | Use it to |
| --- | --- | --- |
| your event in `visiting` | on every request, before the first answer | load what you need to show the page, like the account and the data |
| `$joined`, in `with moments` | when the page is open in a browser | start anything that costs money or changes something, like a job or a question to a language model. You can also add the page to a list of open pages |

In this example, the title of a lesson is loaded for the first answer. The summary is only requested once somebody is there:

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

Add both to `serve`, in this order: `serve ... visiting {event at _} with moments {event for _}`.

* Everything you do before returning the state is included in the first answer. Anything that you send later from an `async` block is an
  update of the page.
* `$ended` is the last event of a page. You will receive it when the browser doesn't come back, or after an exception in your code. Pages that
  were never open in a browser also have an `$ended`, but no `$joined`. If you keep a list of pages, use the `$id` of the page to remove it.
* If you use `go to _ in _` or `replace address with _ in _` in the first event, the browser is redirected ("303 See Other") without showing
  anything.
* For a page that doesn't exist any more, use `$html [$status 404] []`. Search engines will forget it, and you can still show a page with your
  own design.
* Before the script has loaded, links work, but forms don't. Any clicks while the page is connecting are answered as soon as it's ready. This
  is usually quick, because `client.js` is kept in the browser's cache. In your styles and tests, you can check for the attribute
  `data-joined` in `#espuki-page`.
* The contents of a [widget](packages.md) are also in the first answer. You can
  [hide them until the widget is ready](packages.md#while-a-widget-is-loading).
* Pages are never cached, because they can have private data. After going back or reloading, visitors always get a new one.

A page is kept for 15 seconds while its browser connects, and there can be 1,000 pages waiting at once. If there are more, or if there is an
exception in your code, visitors get an empty page with the status "503 Service Unavailable", which is loaded again automatically. Search
engines will try again another day. Don't replace these answers with an error page in your proxy.

## The proxy

This is a configuration for nginx. You will need a version of nginx with OpenSSL 3.5 or later, which you can check with `nginx -V`.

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

Compress your files when you copy them to the folder, especially scripts, styles and WebAssembly:
`gzip -9 -k files/*.js files/*.css files/*.wasm`.

Never compress the pages themselves. A page can include a secret next to some text written by an attacker. When both have letters in common, the
compressed page is a bit smaller. By looking at the sizes, an attacker could guess the secret, even though the connection is encrypted.

### Encryption

With this configuration, all connections use TLS 1.3 with AES-256-GCM and SHA-384. The keys are agreed with ML-KEM-1024 if the browser supports
it.

> **Warning:** most of your visitors will use X25519MLKEM768, and not ML-KEM-1024. Browsers only offer ML-KEM-1024 if somebody turns it on. Without
> the second option, most people couldn't open your site. X25519MLKEM768 is a combination of ML-KEM-768 and elliptic curves (ECDH). It also
> protects against quantum computers, but with a smaller margin than ML-KEM-1024. Remove it once your visitors don't need it any more.

X25519MLKEM768 has been on by default since Chrome and Edge 131, Firefox 132 (145 on Android) and Safari 26. Older browsers are refused, because
their connections aren't protected against quantum computers.

These browsers already support ML-KEM-1024:

| Browser | How to turn it on |
| --- | --- |
| Chrome, and others based on it | the policy [`PreferSlowKexAlgorithms`](https://chromeenterprise.google/policies/prefer-slow-kex-algorithms/) with the value `cnsa2`, set by an administrator |
| Firefox 154 or later | `security.tls.enable_mlkem1024` in `about:config`, or the policy [`CNSA2KeyAgreementEnabled`](https://firefox-admin-docs.mozilla.org/reference/policies/cnsa2keyagreementenabled/) |
| Safari | not possible, as far as we know |

If all your users have one of them, you can use `ssl_ecdh_curve MLKEM1024;`.

To check your proxy, run these commands on another computer with OpenSSL 3.5 or later. You should see `MLKEM1024` for the first one,
`X25519MLKEM768` for the second one, and `<NULL>` for the third one, which is refused:

```sh
openssl s_client -connect hello.example.com:443 -tls1_3 -groups MLKEM1024 < /dev/null | grep group
openssl s_client -connect hello.example.com:443 -tls1_3 -groups X25519MLKEM768 < /dev/null | grep group
openssl s_client -connect hello.example.com:443 -tls1_3 -groups X25519 < /dev/null | grep group
```

To find out whether you still need X25519MLKEM768, you can log it for every connection. Put the first line outside `server`, and the second one
inside:

```nginx
log_format groups '$time_iso8601 $ssl_protocol $ssl_cipher $ssl_curve';
access_log /var/log/nginx/groups.log groups;
```

For the certificate, use ECDSA with the curve P-384, and not RSA. With certbot, add `--key-type ecdsa --elliptic-curve secp384r1`. The
certificate only proves the identity of your site, and isn't used for the encryption. There are no ML-DSA certificates for browsers yet.

## Knowing who your visitors are

Every browser has a cookie with a secret. It's only sent over HTTPS, scripts can't read it, and you will never see it in your code or in error
reports. What you get is the `$visitor` of the page: a text made from the secret with SHA-256, which is always the same for the same browser.

When somebody signs in, save their `$visitor` in your database, together with their account. When a page is opened, look for it there. If you do
this in the event of `visiting`, you will know the account from the start. Even if somebody could read your database, they couldn't sign in with
a `$visitor`.

### Signing in and out

Always change the secret of the browser when somebody signs in or out. Otherwise, an old copy of the cookie would work again the next time they
sign in. To do this, use `renew the visitor of _ with _`. For an account, add `lasting` with the number of seconds to keep the cookie:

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

In your block, you get the new `$visitor`. The old one is still in the page. Return the address of the next page, or nothing if you don't want to
change the visitor after all.

* The new cookie isn't sent until your block has finished. By then, the session is already in your database.
* You can also use this in the first event of a page, for example when somebody comes back from signing in on another site. They are redirected
  ("303 See Other") with the new cookie.
* If the browser never receives the cookie, there will be a session that nobody can use, and the person has to sign in again.
* All other tabs of the same browser are reloaded with the new visitor, and any text that was being written there is lost. This can take up to
  10 seconds. Until then, you can still receive events from a page of the previous account. Before you change or show anything private, look for
  the `$visitor` in your database again.
* You can also renew the secret of a long session, in the first event of a page. Use the address of the same page. Save the new session and keep
  the old one for another 30 seconds, because it could still be in use in another tab.

### Cookies and sessions

The cookie of a guest is deleted when the browser is closed. The cookie of an account is kept for the number of seconds in `lasting`, up to 400
days, and this time starts again whenever the person uses your site. If it's seven days and they come back on the last one, they have another
seven. To sign somebody out, leave out `lasting`. They are a guest again after that.

* The name of the cookie is `__Host-espuki-visitor`. You will need it for your privacy policy, together with these times. It's the only cookie of
  the library. Some browsers open the tabs from last time, and also keep the cookies of guests for this.
* Give sessions an end date in your database too, because a stolen cookie could be kept forever. Use the same number of seconds, start again when
  a page is opened, and delete old sessions.
* If the cookie expires or is deleted while a page is open, the page is reloaded for a guest the next time the person does something or the page
  reconnects.

### Network addresses

You can find the address of the visitor in the `$networkAddress` of the page. It's useful for limits, such as how many messages somebody can send
without an account. Keep in mind that many people can share one address, and that one person can have many, especially with IPv6.

The address is taken from the header `x-forwarded-for`, and only for published sites. Your proxy must set this header, as in the configuration
above, because anybody could send a false one. If there are several addresses in the header, the last one is used. Without the header, there is no
address.

It's a `NetworkAddress` from `html:addresses.espuki`, and is never shown in error reports. If you convert it with `U8String of address`, it could
be. Only do this for your database or to show it in a page.

## When a connection fails

If the network fails or the computer goes to sleep, the page stays as it is. The `html` element has the attribute `data-disconnected`, and you can
show this to your visitors with CSS:

```css
html[data-disconnected] body { opacity: 0.6; }
```

The page tries to reconnect about once a second, or every 10 seconds if it's in the background. After that, everything continues where it was.
Clicks and text from the meantime are sent then, and you will receive each event only once.

Pages without a browser are kept for 5 minutes, or for the `$patience` in [your settings](components.md#content-from-other-sites). After that, or
if you restart your app, a new page is opened at the same address. Save anything important in a database.

### Slow and silent networks

Sometimes a network accepts everything and never answers, for example on a train or with a weak signal. Browsers can wait for minutes before giving
up. Pages notice it much sooner:

| Situation | Time until `data-disconnected` |
| --- | --- |
| the person does something | 5 seconds without an answer |
| the person is only reading | 8 to 13 seconds |
| the person comes back to the tab or unlocks their phone | 5 seconds |
| the page is in the background | a minute |

* A slow operation in your app isn't treated as a lost connection. Events are confirmed as soon as they arrive.
* On slow networks, the page waits for up to 15 seconds.
* It can take another 15 seconds to reconnect after the network is back, or longer if the browser keeps using a dead connection.
* While the page is visible, there is a short message from the server every 5 seconds. In the background, it's every 25 seconds.
* If the network is silent for more than 30 seconds during an upload, the upload fails and you will receive an event about it.

### When the result is unknown

Imagine that somebody clicks on "Buy" and loses their connection. If the page reconnects in time, they will see the result. If not, a new page is
opened, and there is no way to know whether the click arrived. In that case, `html` has the attribute `data-unanswered` until the person does
something in the new page and gets an answer. Use it to show a message:

```css
.unanswered { display: none; }
html[data-unanswered] .unanswered { display: block; }
```

You could write: "The connection was lost. What you did last may not have arrived, so look whether it worked before you do it again." In a
[widget](packages.md) of the old page, you can check the attribute in `remove`.

## Before you publish

* In nginx, limit the number of requests from each visitor with `limit_req` and `limit_conn`.
* Turn off buffering in your proxy, as with `proxy_buffering off` above. Otherwise, updates will arrive late.
* Don't change the header `content-security-policy` in your proxy. It's used to block [content from other
  sites](components.md#content-from-other-sites).
* Up to 10,000 pages can be open at once, and each one needs a connection. In systemd, set `LimitNOFILE=20000`.
* Run a single copy of your app for each site. Two copies don't share their pages.
* After a failed assertion, your app stops and all open pages are closed. In systemd, restart it automatically with `Restart=always`. Keep the
  output private. The error report has the values from the page, although never a cookie or any other header.
* The limit in `with uploads` is for a single page, and anybody can open many pages. Use a separate disk or a quota for uploads. Files that were
  being uploaded are left there when your app stops. Empty the folder before starting it again.

Events and uploads are only accepted from your own pages (the header `origin` is checked), and every page can only be used by its own visitor.
