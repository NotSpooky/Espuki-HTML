// A module for a widget that draws nothing, which `tests/widgets.mjs` uses. It counts what the page asks from it.

export const counts = { drawn: 0, updated: 0, removed: 0 };

export default function draw() {
  counts.drawn += 1;
  return {
    update() { counts.updated += 1; },
    remove() { counts.removed += 1; },
  };
}
