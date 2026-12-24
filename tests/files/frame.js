// A module for a widget that holds parts of the page, which `tests/client.mjs` uses. It puts each part that its value names
// in a box of its own, in the order of the value.

export default function draw(element, names, send, place) {
  if (names.includes('fail')) throw new Error('The module cannot draw this.');
  const frame = document.createElement('article');
  element.insertBefore(frame, null);
  const boxes = new Map();
  function show(next) {
    for (const [name, box] of boxes) if (!next.includes(name)) { box.remove(); boxes.delete(name); }
    for (const name of next) {
      if (!boxes.has(name)) boxes.set(name, document.createElement('section'));
      const box = boxes.get(name);
      box.setAttribute('data-has-part', String(place(name, box)));
      frame.insertBefore(box, null);
    }
  }
  show(names);
  return { update: show };
}
