// Goes through many steps for the objects of a page in one call of a program. `page_steps.espuki` has the other side, and
// `page_steps_script.espuki` holds this file as a text (`tests/tools/embed.mjs`), which the compiler puts in the script of each program that
// uses it. @contract page-steps
//
// The numbers of a step are its kind, how many values it has, and then the values. The kinds are:
//   0 changes a member, 1 calls a function, 2 calls a function with values that are only numbers, 3 keeps what a function gives,
//   4 keeps a new object of a constructor, 5 keeps what a member has, 6 forgets a kept object. With 8 more, the step is for a kept object
//   and not for the one of `_ does _`, and with 16 more, for the object whose number is before the values.
// A value has a kind and then what follows:
//   0 nothing, 1 false, 2 true, 3 a number, 4 a text, 5 the number of an object, 6 a function, 7 a kept object, 8 a count and
//   the numbers of a text with places, 9 a count and the numbers of a list, 10 a count and the numbers of an object that the page makes
//   once.
// The texts have the name of the kept object of each step, if it is for one, the name of the member, the function or the constructor, the
// name under which it is kept, if it is, and the texts of its values. An object that the page makes once has the name of its
// constructor and then the text with places.

/** How many objects of `the same _ from _` a page has before it forgets all of them, since the ones of an old picture stay unused. */
const MOST_LASTING_OBJECTS = 10000;

export default function (program) {
  // The program has no memory before it starts.
  let numbers = new Float64Array(0);
  let words;
  /** Looks at the memory again, which is another one after the program grows. The one of before has no length then. */
  function look() {
    if (numbers.length === 0) ({ numbers, words } = program.memory());
  }

  const kept = new Map();
  function keptAs(name) {
    const object = kept.get(name);
    if (object === undefined) throw new Error(`The page keeps no object with the name ${name}.`);
    return object;
  }
  function callable(object, name) {
    const found = object[name];
    if (typeof found !== 'function') throw new TypeError(`${name} is not a function of this object.`);
    return found;
  }

  // The parts of each text with places for numbers, which a program has once for each place in its code.
  const partsOf = new Map();
  /** A text with a number in the place of each `_`. */
  function filled(text, place, count) {
    let parts = partsOf.get(text);
    if (parts === undefined) {
      parts = text.split('_');
      if (partsOf.size === MOST_LASTING_OBJECTS) partsOf.clear();
      partsOf.set(text, parts);
    }
    if (parts.length !== count + 1) throw new Error(`"${text}" has ${parts.length - 1} places for numbers and got ${count}.`);
    let whole = parts[0];
    for (let index = 0; index < count; index += 1) whole += numbers[place + index] + parts[index + 1];
    return whole;
  }

  // The objects that the page made once, by a number that comes from their words and their numbers.
  const lasting = new Map();
  let lastingCount = 0;
  /** The object that a constructor made for a text with these numbers, or a new one. The text is only written for a new one. */
  function sameObject(constructor, text, place, count) {
    let key = text.length;
    for (let index = 2 * place; index < 2 * (place + count); index += 1) {
      key = Math.imul(key ^ words[index], 0x9e3779b1);
      key ^= key >>> 15;
    }
    const known = lasting.get(key);
    for (let entry = known; entry !== undefined; entry = entry.next) {
      let isSame = entry.text === text && entry.constructor === constructor && entry.numbers.length === count;
      for (let index = 0; isSame && index < count; index += 1) isSame = entry.numbers[index] === numbers[place + index];
      if (isSame) return entry.object;
    }
    const object = new (callable(globalThis, constructor))(filled(text, place, count));
    if (lastingCount === MOST_LASTING_OBJECTS) {
      lasting.clear();
      lastingCount = 0;
    }
    lasting.set(key, { constructor, text, numbers: numbers.slice(place, place + count), object, next: lasting.get(key) });
    lastingCount += 1;
    return object;
  }

  /** Calls a function of an object with some of the numbers of the program. Few numbers go without a list, which is faster. */
  function callWithNumbers(owner, name, at, count) {
    const found = callable(owner, name);
    const from = numbers;
    switch (count) {
      case 0: owner[name](); break;
      case 1: owner[name](from[at]); break;
      case 2: owner[name](from[at], from[at + 1]); break;
      case 3: owner[name](from[at], from[at + 1], from[at + 2]); break;
      case 4: owner[name](from[at], from[at + 1], from[at + 2], from[at + 3]); break;
      case 5: owner[name](from[at], from[at + 1], from[at + 2], from[at + 3], from[at + 4]); break;
      case 6: owner[name](from[at], from[at + 1], from[at + 2], from[at + 3], from[at + 4], from[at + 5]); break;
      default: found.apply(owner, from.slice(at, at + count));
    }
  }

  return {
    page_steps_go(object, start, count, texts) {
      look();
      let place = start >>> 3;
      const end = place + count;
      let item = texts >>> 2;
      let step = 0;
      let name = '';
      function text() {
        item += 2;
        return program.textAt(words[item - 2]);
      }
      function number() {
        place += 1;
        return numbers[place - 1];
      }
      /** Where the next numbers start, after their count. */
      function numbersOf(size) {
        place += size;
        return place - size;
      }
      function value() {
        switch (number()) {
          case 0: return undefined;
          case 1: return false;
          case 2: return true;
          case 3: return number();
          case 4: return text();
          case 5: return program.objectAt(number());
          case 6: return program.functionOf(text());
          case 7: return keptAs(text());
          case 8: {
            const size = number();
            return filled(text(), numbersOf(size), size);
          }
          case 9: {
            const size = number();
            const from = numbersOf(size);
            return Array.from(numbers.subarray(from, from + size));
          }
          default: {
            const size = number();
            const constructor = text();
            return sameObject(constructor, text(), numbersOf(size), size);
          }
        }
      }
      function values(size) {
        const list = [];
        for (let index = 0; index < size; index += 1) list.push(value());
        return list;
      }
      /** What a step keeps under its second name. */
      function made(kind, owner, size) {
        if (kind === 3) return callable(owner, name).apply(owner, values(size));
        if (kind === 4) return new (callable(globalThis, name))(...values(size));
        return owner[name];
      }
      try {
        const first = program.objectAt(object);
        while (place < end) {
          step += 1;
          const written = number();
          const size = number();
          const kind = written & 7;
          let owner = first;
          if (written >= 16) owner = program.objectAt(number());
          name = text();
          if ((written & 8) !== 0) {
            owner = keptAs(name);
            name = text();
          }
          if (kind === 2) callWithNumbers(owner, name, numbersOf(size), size);
          else if (kind === 0) owner[name] = value();
          else if (kind === 1) callable(owner, name).apply(owner, values(size));
          else if (kind === 6) kept.delete(name);
          else {
            const own = text();
            const object = made(kind, owner, size);
            if (object === undefined || object === null) throw new TypeError(`${name} gave no object.`);
            kept.set(own, object);
          }
          // The page can have called the program meanwhile, whose memory can have grown.
          look();
        }
        return program.kindOf(undefined);
      } catch (cause) {
        return program.caught(cause, `the step ${step}, \`${name}\`, gave `);
      }
    },
    page_steps_kept(name) {
      try {
        return program.kindOf(keptAs(program.textAt(name)));
      } catch (cause) {
        return program.caught(cause);
      }
    },
  };
}
