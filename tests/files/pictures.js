// The module of the widget in `tests/tools/pictures.espuki`: `tests/pictures.mjs` calls `show` to put a picture of another site in it.
import { framedPicture } from '/outside-picture.js';

export default function (element) {
  // It gives what a person would see: the size of the frame, or the words of the failure.
  globalThis.show = async (address, options, width = null) => {
    const place = document.createElement('div');
    if (width) place.style.width = width;
    element.append(place);
    globalThis.place = place;
    try {
      globalThis.frame = await framedPicture(place, address, options);
      const { width: wide, height } = globalThis.frame.getBoundingClientRect();
      return [Math.round(wide), Math.round(height)].join(' ');
    } catch (problem) {
      return `${problem.message} ${place.childNodes.length}`;
    }
  };
}
