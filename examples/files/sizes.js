// Draws the sizes of some photos as bars, and sends the place of the one that the person presses. `photos.espuki` shows it
// with a widget.

const [WIDTH, HEIGHT, GAP] = [320, 80, 4];

export default function drawSizes(element, first, send) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: WIDTH, height: HEIGHT });
  canvas.setAttribute('role', 'img');
  element.append(canvas);
  let sizes = [];

  function update(next) {
    sizes = next;
    canvas.setAttribute('aria-label', `The sizes of ${sizes.length} photos`);
    const pen = canvas.getContext('2d');
    pen.clearRect(0, 0, WIDTH, HEIGHT);
    pen.fillStyle = getComputedStyle(element).color;
    const largest = Math.max(1, ...sizes);
    const step = WIDTH / sizes.length;
    for (const [place, size] of sizes.entries()) {
      const height = Math.max(2, (HEIGHT * size) / largest);
      pen.fillRect(place * step, HEIGHT - height, Math.max(1, step - GAP), height);
    }
  }

  canvas.addEventListener('click', ({ offsetX }) => {
    const place = Math.floor((offsetX / canvas.clientWidth) * sizes.length);
    if (place >= 0 && place < sizes.length) send(place);
  });
  update(first);
  return { update };
}
