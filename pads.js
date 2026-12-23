const REPEAT_EVERY = 100;

// Which buttons are held, and by what (pointers, keys): down while anything holds it.
export function createPads({ send, onChange = () => {}, timers = globalThis }) {
  const held = new Map(); // button number -> set of sources
  let repeat;

  function lift(n) {
    held.delete(n);
    send(n, false);
    onChange(n, false);
    if (!held.size) {
      timers.clearInterval(repeat);
      repeat = undefined;
    }
  }

  function release(source) {
    for (const [n, sources] of held) if (sources.delete(source) && !sources.size) lift(n);
  }

  return {
    press(n, source) {
      if (held.has(n)) return void held.get(n).add(source);
      held.set(n, new Set([source]));
      send(n, true);
      onChange(n, true);
      repeat ??= timers.setInterval(() => held.forEach((_, m) => send(m, true)), REPEAT_EVERY);
    },
    release,
    releaseAll() {
      for (const n of [...held.keys()]) lift(n);
    },
    // After (re)connecting the computer knows nothing.
    sendAll(numbers) {
      for (const n of numbers) send(n, held.has(n));
    },
    any: () => held.size > 0,
  };
}
