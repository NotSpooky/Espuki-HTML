# Coming from Svelte

In Svelte, every component has its own state and runs in the browser. Here, there is one state for the whole page, and it's in your program on the
server. You write one function to turn the state into a page, and another one to calculate the next state after an event. Components are functions
too, and get everything they need from their parent.

This table has the equivalent of most things in Svelte:

| Svelte | Espuki |
| --- | --- |
| a component `Card.svelte` | a core function that returns an `Html of Event` |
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
| `use:enhance`, with `disabled={submitting}` and `{submitting ? 'Saving...' : 'Save'}` | `$waits "Saving..."` in the form or the button ([double clicks](components.md#preventing-double-clicks)) |
| a callback prop | `(component) as {PageEvent [$part _]}` |
| `{@render children()}` and snippets | a parameter with a component type |
| `<dialog>`, and a package for menus | `$dialog` with `$open`, and the styles in [Dialogs and menus](components.md#dialogs-and-menus) |
| `class:done={done}` | `$class ["task", "done" when done]` |
| `style:margin-top="4px"` | `$style [$marginTop "4px"]` |
| `{@html content}` | `$div [] (trusted html content)` |
| `load` of a page | load the data in `answering`, for the event of `visiting` |
| `redirect(303, '/login')` | `replace address with (url to ["login"]) in page` |
| `onDestroy`, and `onMount` in the browser | the events of `with moments` ([the first answer](internet.md#the-first-answer)) |
| `$effect`, `fetch` | the `answering` block, and `send _ to _` for later results |
| `setInterval` for a countdown | `$time [$until moment] []` ([countdowns](components.md#countdowns)) |
| `date.toLocaleDateString(...)` | `$time [$moment moment, $format [...]] []` ([dates](components.md#dates)) |
| stores and context | the state of the page. To share something between tabs, use a queue |
| routes of SvelteKit | `visiting {event at _}`, with a `match` on the state |
| `goto('/done')` | `go to (url to ["done"]) in page` |
| `<svelte:head>` | `$html [] [$title [] "...", $meta [...] []]`, anywhere in the page ([its metadata](components.md#page-title-and-metadata)) |
| `error(404)` and `+error.svelte` | a page with `$html [$status 404] []` |
| `transformPageChunk`, for attributes of `<html>` | `$html [$dataTheme theme] []` |
| `<style>` | a CSS file, with `with styles` and `with files in` |
| `transition:` and `animate:` | CSS transitions |
| `<input type="file" bind:files>` | `$onchange (with files {...})` and `with uploads _` |
| `use:action`, `{@attach ...}`, an npm package | a [`widget`](packages.md) |
| `+server.ts` | `responding {response to _}` ([other responses](responses.md)) |
| `event.getClientAddress()` | the `$networkAddress` of the page or the request |
| `cookies` and `locals.user` | the `$visitor` of the page, with the account in the database |
| `cookies.set` for a session, with its `maxAge` | `renew the visitor of page lasting 604_800 with {...}` ([signing in and out](internet.md#signing-in-and-out)) |
| `cookies.delete` for a session | `renew the visitor of page with {...}` |
| `kit.csp` in `svelte.config.js` | `$loads` in the settings of the site ([content from other sites](components.md#content-from-other-sites)) |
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

In Espuki, define a type for the events, and write a function for each part of the script:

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

The content can have any type of event, and the card has the same one:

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

## Loading data

```svelte
{#await products}
  <p>Loading…</p>
{:then list}
  <Products {list} />
{:catch problem}
  <p role="alert">{problem.message}</p>
{/await}
```

Use your state to keep track of the data. With a `match`, you need to write something for every case. If you forget about errors, you will get a
compile error:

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

Start the work in the `answering` block, and send the result to the page as an event:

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

Convert each address to an event, and use your state to decide what to show. Any other address is "404 Not Found":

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

## Migrating an app

1. Write the state of each page as a `Struct`, and everything a user can do as a `Sum`.
2. Convert your components to functions, starting with the smallest ones. The names of elements and attributes are the same. Use the compile
   errors to find mistakes.
3. Write the function for the next state after each event. You can try it with `espuki call`, without a browser.
4. Move your calls to other services to the `answering` block.
5. Copy your CSS to a file. In Svelte, styles only apply to their own component. Here, you will need a class for each component, with rules like
   `.card h2`.

For anything that needs JavaScript in the browser, like a map or a text editor, use a [widget](packages.md). If you have a Svelte action, you will
hardly need to change it: use its element as the element of the widget, and its parameter as the value.

When you are ready, see [Publishing your app](internet.md).
