# From Svelte to Espuki

In Svelte, each component keeps its own state and the browser runs its code. Here a page has one state in the program, a
core function makes the page from it, and another function gives the next state after an event. A component is a function
too, so its parent gives it everything that it shows.

| Svelte | Espuki |
| --- | --- |
| a component `Card.svelte` | a core function that gives an `Html of Event` |
| `let { name } = $props()` | the parameters of the function |
| `$state` | a field of the state of the page |
| `$derived` | a core function, or a variable inside one |
| `{#if}` | `match`, or `part when condition` |
| `{#each tasks as task (task.id)}` | `tasks map {task row _}`, with `$key` in the element of each one |
| `{#await}` | a `Sum` in the state: waiting, ready or failed |
| `onclick={() => add(1)}` | `$onclick (Event [$added 1])` |
| `bind:value` | `$value` and `$oninput (with text {...})` |
| `bind:value` of a `<select>` with objects | `(chosen among items)`, `(with one of items {...})` and `(options for items named by {...})` |
| `bind:checked`, `bind:group` | `$checked` and `$onchange` |
| `use:enhance`, with `disabled={submitting}` and `{submitting ? 'Saving...' : 'Save'}` | `$waits "Saving..."` in the form or the button ([presses that wait](../README.md#presses-that-wait-for-an-answer)) |
| a function in a property, for the parent | `(component) as {PageEvent [$part _]}` |
| `{@render children()}` and snippets | a parameter with the type of a part |
| `<dialog>`, and a package for menus beside a button | `$dialog` with `$open`, and the styles in "Dialogs and menus" of the README |
| `class:done={done}` | `$class ["task", "done" when done]` |
| `style:margin-top="4px"` | `$style [$marginTop "4px"]` |
| `{@html content}` | `$div [] (trusted html content)` |
| `load` of a page | what `answering` reads for the event of `visiting`, before the first answer |
| `redirect(303, '/login')` | `replace address with (url to ["login"]) in page` |
| `onDestroy`, and `onMount` in the browser | the events of `with moments` ([the first answer](internet.md#the-first-answer)) |
| `$effect`, `fetch` | the shell block of `answering`, and `send _ to _` for what comes later |
| `setInterval` for the time that is left | `$time [$until moment] []` ([countdowns](../README.md#countdowns)) |
| `date.toLocaleDateString(...)` | `$time [$moment moment, $format [...]] []` ([dates](../README.md#dates-in-the-time-zone-of-the-person)) |
| stores and context | the state of the page, or a queue of the program for what several tabs share |
| routes of SvelteKit | `visiting {event at _}`, with a `match` on the state |
| `goto('/done')` | `go to (url to ["done"]) in page` |
| `<svelte:head>` | `$html [] [$title [] "...", $meta [...] []]`, anywhere in the page ([its head](../README.md#the-title-and-the-head-of-a-page)) |
| `error(404)` and `+error.svelte` | a page with `$html [$status 404] []` |
| `transformPageChunk`, for attributes of `<html>` | `$html [$dataTheme theme] []` |
| `<style>` | a file of CSS, with `with styles` and `with files in` |
| `transition:` and `animate:` | transitions of CSS |
| `<input type="file" bind:files>` | `$onchange (with files {...})` and `with uploads _` |
| `use:action`, `{@attach ...}`, a package of npm | a `widget`, which a JavaScript module draws |
| `+server.ts` | `responding {response to _}` ([answers that are not pages](responses.md)) |
| `event.getClientAddress()` | the `$networkAddress` of the page or the request |
| `cookies` and `locals.user` | the `$visitor` of the page, with the account in the database |
| `cookies.set` for a session, with its `maxAge` | `renew the visitor of page lasting 604_800 with {...}` ([entering and leaving](internet.md#entering-and-leaving)) |
| `cookies.delete` for a session | `renew the visitor of page with {...}` |
| `kit.csp` in `svelte.config.js` | `$loads` in the settings of the site ([what the pages can load](../README.md#what-the-pages-can-load)) |
| an adapter of SvelteKit | `published at _`, with a proxy in front of the program |

## A component with state

```svelte
<script>
  let { product } = $props();
  let amount = $state(1);
  const total = $derived(amount * product.price);
</script>

<h2>{product.name}</h2>
<button onclick={() => amount += 1}>One more</button>
<p>{total} colones</p>
```

The state and the events have a type, and each part of the script has its own function:

```espuki
import "addresses.espuki" only [Address, {url to _}].
import "html.espuki".
import "pages.espuki" only [{Turn of _ and _}, {go to _ in _}, {send _ to _}].

Struct [$id NaturalNumber, $name U8String, $price NaturalNumber] → Product.
Sum [$more Nothing] → AmountEvent.

core {total of NaturalNumber $amount of Product $product} NaturalNumber {(amount times (product $price))!}.

core {amount of Product $product with NaturalNumber $amount} (Html of AmountEvent) {
  group of [
    $h2 [] (product $name),
    $button [$onclick (AmountEvent [$more nothing])] "One more",
    $p [] ([U8String of (total of amount of product), "colones"] separated by " ")
  ]
}.

core {NaturalNumber $amount after AmountEvent $event} NaturalNumber {event match [$more {(amount plus 1)!}]}.
```

## Children

```svelte
<section class="card">
  <h2>{title}</h2>
  {@render children()}
</section>
```

The content can send events of any type, and the card sends the same ones:

```espuki
core {card U8String $title around (Html of (Type $event)) $content} (Html of event) {
  $section [$class "card"] [$h2 [] title, content]
}.
```

## Conditions, lists and fields

```svelte
<select bind:value={order}>…</select>
{#each products as product (product.id)}
  <li><label><input type="radio" bind:group={chosen} value={product.id} />{product.name}</label></li>
{:else}
  <p>There are no products.</p>
{/each}
```

```espuki
Sum [$ordered U8String, $chose NaturalNumber, $amount AmountEvent, $asked Nothing, $arrived (List of Product), $failed U8String] → ShopEvent.

core {order field U8String $order} (Html of ShopEvent) {
  $label [] [
    text "Order",
    $select [$value order, $onchange (with text {ShopEvent [$ordered _]})] [$option [$value "name"] "Name", $option [$value "price"] "Price"]
  ]
}.

core {choice of Product $product with NaturalNumber? $chosen} (Item of ShopEvent) {
  $li [$key (product $id)] [
    $label [] [
      $input [
        $type "radio", $name "product", $checked (chosen equals ((NaturalNumber?) [$some (product $id)])),
        $onchange (ShopEvent [$chose (product $id)])
      ] [],
      text (product $name)
    ]
  ]
}.

core {choices of (List of Product) $products with NaturalNumber? $chosen} (Html of ShopEvent) {
  ((length of products) equals 0) match [
    $true {$p [] "There are no products."},
    $false {$ul [] (products map {choice of _ with chosen})}
  ]
}.
```

## Data that arrives later

```svelte
{#await products}
  <p>Loading…</p>
{:then list}
  <Products {list} />
{:catch problem}
  <p role="alert">{problem.message}</p>
{/await}
```

The state says what the page has. The compiler asks for a part for each case, so an error cannot be forgotten:

```espuki
Sum [$waiting Nothing, $ready (List of Product), $failed U8String] → Products.
Struct [$products Products, $order U8String, $chosen NaturalNumber?, $amount NaturalNumber] → Shop.

core {shop page Shop $state} (Html of ShopEvent) {
  $main [] [
    $h1 [] "Shop",
    $button [$onclick (ShopEvent [$asked nothing])] "Load the products",
    (state $products) match [
      $waiting {$p [$ariaBusy true] "Loading…"},
      $failed {$p [$role "alert"] _},
      $ready {card "Products" around (group of [order field (state $order), choices of _ with (state $chosen)])}
    ]
  ]
}.
```

The shell block of `answering` starts the work, and the answer comes back as an event:

```espuki
core {asks for products ShopEvent $event} Boolean {event equals (ShopEvent [$asked nothing])}.
core {arrived (List of Product) $products} ShopEvent {ShopEvent [$arrived products]}.

shell {load products (ShellBlock [$input Nothing, $result (List of Product)]) $read for (Turn of Shop and ShopEvent) $turn} Nothing {
  (asks for products (turn $event)) match [
    $true {
      turn $page → page.
      async {
        read of nothing → products.
        send (arrived products) to page.
      }.
    },
    $false {nothing}
  ]
}.
```

## Routes

An address becomes an event, and the state says what to show. An address without an event is "404 Not Found":

```espuki
Sum [$opened NaturalNumber, $listed Nothing] → RouteEvent.

core {route at Address $address} RouteEvent? {
  address $parts → parts.
  ((length of parts) equals 0) match [
    $true {(RouteEvent?) [$some (RouteEvent [$listed nothing])]},
    $false {
      (((parts at 0) equals "products") and ((length of parts) equals 2)) match [
        $false {nothing},
        $true {(NaturalNumber from (parts at 1)) match [$none {nothing}, $some {(RouteEvent?) [$some (RouteEvent [$opened _])]}]}
      ]
    }
  ]
}.

core {link to Product $product} (Html of Never) {
  $a [$href (url to ["products", U8String of (product $id)])] (product $name)
}.
```

## How to move an app

1. Write the state of each page as a `Struct`, and what a person can do in it as a `Sum`.
2. Turn the components into core functions, from the smallest ones to the pages. The tags and the attributes keep their
   names, and the compiler lists the mistakes of the HTML.
3. Write the function that gives the next state after each event. `espuki call` runs it with any state, without a browser.
4. Move the calls to other systems to the shell block of `answering`.
5. Copy the CSS to a file. The styles of Svelte only apply to their component, so give each component a class and write
   its rules under it, as in `.card h2`.

A part that needs JavaScript in the browser, such as a map or a text editor, stays in JavaScript as a
[widget](packages.md). An action moves almost without changes: its element is the one of the widget, and its parameter is the
value. [A site on the internet](internet.md) says how to publish the app.
