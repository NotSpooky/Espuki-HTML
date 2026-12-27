// A module for a widget, which `tests/client.mjs` uses: it writes what the program gives to it in its element, and keeps
// what it gets in `calls`.

export const calls = [];

export default function draw(element, value, send, place, fail) {
  calls.push(['draw', value]);
  Object.assign(element, { send, fail });
  return {
    update(next) { calls.push(['update', next]); },
    remove() { calls.push(['remove']); },
  };
}
