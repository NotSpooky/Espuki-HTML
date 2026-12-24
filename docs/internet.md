# A site on the internet

A program shows its pages to everybody when `serve` knows its public address:

```espuki
import "html.espuki".
import "pages.espuki" only [{Turn of _ and _}].
import "server.espuki".

Struct [$visitor U8String, $presses NaturalNumber] → Page.
Sum [$opened Nothing, $pressed Nothing] → PageEvent.

core {page Page $state} (Html of PageEvent) {
  $main [] [$h1 [] "Hello", $button [$onclick (PageEvent [$pressed (nothing)])] (U8String of (state $presses))]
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
    visiting {(PageEvent?) [$some (PageEvent [$opened (nothing)])]} published at (url "https://hello.example.com")
}.
```

The program still listens only at 127.0.0.1. A proxy on the same computer takes the requests of the internet, encrypts
them, and sends them to the port of the program.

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
  ssl_ecdh_curve MLKEM1024;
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
  location @program {
    proxy_pass http://127.0.0.1:4300;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_request_buffering off;
  }
}
```

The connections only use TLS 1.3, with ML-KEM-1024 to agree on the keys, HKDF with SHA-384 to derive them, and AES-256-GCM
for the data. Check it from another computer that has OpenSSL 3.5 or newer. The first command connects, and the second one
fails:

```sh
openssl s_client -connect hello.example.com:443 -tls1_3 -groups MLKEM1024 -ciphersuites TLS_AES_256_GCM_SHA384 -brief
openssl s_client -connect hello.example.com:443 -tls1_3 -groups X25519 -brief
```

**Most browsers cannot open a site with these rules yet**, because they do not offer ML-KEM-1024 until somebody turns it
on:

| Browser | How to turn it on |
| --- | --- |
| Chrome and others made from it | the policy [`PreferSlowKexAlgorithms`](https://chromeenterprise.google/policies/prefer-slow-kex-algorithms/) with the value `cnsa2`, which an administrator sets |
| Firefox 154 or newer | `security.tls.enable_mlkem1024` in `about:config`, or the policy [`CNSA2KeyAgreementEnabled`](https://firefox-admin-docs.mozilla.org/reference/policies/cnsa2keyagreementenabled/) |
| Safari | there is no known way |

So these rules suit a site for the people of an organization, whose computers have the policy. A site for anybody needs
another group after the first one, such as `ssl_ecdh_curve "MLKEM1024 / X25519MLKEM768";`. It protects against quantum
computers too, but it is ML-KEM-768 together with an exchange of elliptic curves.

The certificate proves who the site is, and it does not take part in the encryption. Ask for one of ECDSA with the curve
P-384 instead of RSA, as `certbot --key-type ecdsa --elliptic-curve secp384r1` does. The authorities that browsers trust do
not give certificates of ML-DSA yet.

## Who the visitor is

Each browser gets a cookie with a secret, which only goes through HTTPS and which no script can read. The program never
sees it. It gets `$visitor` in the page of each turn: a text that is always the same for one browser, made from the secret
with SHA-256. To let a person enter, check their password and save the `$visitor` with their account in the database. When
a page opens, look for its `$visitor` there. Somebody who reads the database cannot enter with that text. To leave,
delete it.

`visiting` gives the first event of a page, so the state can have the account from the start.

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
- A search engine that does not run JavaScript sees an empty page.
- One program serves the site. Two copies of it do not share their pages.
