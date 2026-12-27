// Shows one picture of another site in a page that loads nothing from other sites, for modules of widgets:
//
//   import { framedPicture } from '/outside-picture.js';
//   const frame = await framedPicture(place, 'https://example.com/cat.png', { description: 'A cat' });
//
// The picture is in a small document of the own site, whose policy allows pictures of that one site and nothing else
// (`outside_pictures.espuki`). So only the frame loads it, and the page never gets the permission. `docs/packages.md` says how to ask
// a person before. `outside_picture_script.espuki` has this file as a text.

// How many milliseconds a picture can take.
const PATIENCE = 30_000;

/** The width and the height for a picture: the wanted ones, or the ones of the picture, with its proportions when one is missing. */
export function sizeOf({ naturalWidth, naturalHeight }, wanted) {
  const [width, height] = [wanted.width, wanted.height].map((length) => (/^[1-9]\d{0,4}$/.test(length ?? '') ? Number(length) : null));
  if (width && height) return [width, height];
  if (width) return [width, Math.max(1, Math.round(width * naturalHeight / naturalWidth))];
  if (height) return [Math.max(1, Math.round(height * naturalWidth / naturalHeight)), height];
  return [naturalWidth, naturalHeight];
}

/**
 * Puts a picture at the end of an element, and gives its frame once it is there. The frame has the size of the picture, or the
 * `width` and the `height` in pixels, and is never wider than its place. `description` is for screen readers. When no picture comes in
 * time, the frame goes away and the promise fails.
 */
export function framedPicture(place, address, { description = '', width, height, patience = PATIENCE } = {}) {
  const frame = document.createElement('iframe');
  // The page can read the size of the picture, and nothing in the frame can run.
  frame.setAttribute('sandbox', 'allow-same-origin');
  // Chromium sends no cookies then, neither to the other site nor to this one.
  frame.setAttribute('credentialless', '');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('tabindex', '-1');
  frame.setAttribute('aria-label', description);
  // A frame that a person presses would keep the keys, the wheel and the fingers for itself, so the element around it gets them.
  // With the same color scheme as its document, the frame is transparent.
  const look = 'border: 0; pointer-events: none; color-scheme: light';
  // The frame is there and takes no place until the picture came.
  frame.style.cssText = `position: absolute; width: 0; height: 0; visibility: hidden; ${look}`;
  frame.src = `/outside-picture?address=${encodeURIComponent(address)}`;
  return new Promise((resolve, reject) => {
    let isThere = false;
    const fail = (reason) => {
      clearTimeout(timer);
      frame.remove();
      reject(new Error(`${reason} ${address}`));
    };
    const timer = setTimeout(() => fail('The picture did not arrive in time:'), patience);
    // It also happens when the frame moves in the page, because its document loads again then.
    frame.addEventListener('load', () => {
      const [picture] = frame.contentDocument?.images ?? [];
      if (picture) picture.alt = description;
      if (isThere) return;
      if (!picture?.naturalWidth) {
        fail('The site gives no picture at this address:');
        return;
      }
      isThere = true;
      clearTimeout(timer);
      const [wide, high] = sizeOf(picture, { width, height });
      frame.style.cssText = `width: ${wide}px; max-width: 100%; height: auto; aspect-ratio: ${wide} / ${high}; ${look}`;
      resolve(frame);
    });
    place.append(frame);
  });
}
