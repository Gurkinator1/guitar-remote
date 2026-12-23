import { parseLink } from "./link.js";

export const MAX_BUTTONS = 16;
export const MAX_NAME = 24;
const LINK_KEY = "guitar-remote:link";
const KEY = "guitar-remote:settings";

export const defaults = () => ({
  buttons: [{ n: 1, name: "Next sound" }, { n: 2, name: "Button 2" }],
  columns: 1,
  vibrate: true,
  tilt: { on: false, pitch: true, roll: true, yaw: true },
  centre: null,
});

// Takes anything that was in storage and returns valid settings.
export function sanitize(data) {
  const out = defaults();
  if (!data || typeof data !== "object") return out;
  if (Array.isArray(data.buttons)) {
    const used = new Set();
    out.buttons = [];
    for (const b of data.buttons) {
      if (out.buttons.length === MAX_BUTTONS) break;
      if (!b || !Number.isInteger(b.n) || b.n < 1 || b.n > MAX_BUTTONS || used.has(b.n)) continue;
      used.add(b.n);
      out.buttons.push({ n: b.n, name: typeof b.name === "string" ? b.name.slice(0, MAX_NAME) : "" });
    }
  }
  if ([1, 2, 3].includes(data.columns)) out.columns = data.columns;
  if (typeof data.vibrate === "boolean") out.vibrate = data.vibrate;
  for (const key of Object.keys(out.tilt)) {
    if (typeof data.tilt?.[key] === "boolean") out.tilt[key] = data.tilt[key];
  }
  const c = data.centre;
  if (Array.isArray(c) && c.length === 3 && c.every(Number.isFinite)) {
    const length = Math.hypot(...c);
    if (length > 0.5 && length < 2) out.centre = c.map((v) => v / length);
  }
  return out;
}

// The lowest free number, so that renaming or reordering never moves an assignment.
export function addButton(buttons) {
  if (buttons.length >= MAX_BUTTONS) return null;
  let n = 1;
  while (buttons.some((b) => b.n === n)) n++;
  const button = { n, name: `Button ${n}` };
  buttons.push(button);
  return button;
}

export function moveButton(buttons, index, by) {
  const to = index + by;
  if (to < 0 || to >= buttons.length) return;
  [buttons[index], buttons[to]] = [buttons[to], buttons[index]];
}

// More columns than chosen only if the pads would otherwise be too flat to hit.
export function fitColumns(count, chosen, width, height, gap = 10) {
  let columns = chosen;
  const rowHeight = () => {
    const rows = Math.ceil(count / columns);
    return (height - gap * (rows - 1)) / rows;
  };
  while (count && rowHeight() < 56 && columns < count && width / (columns + 1) >= 72) columns++;
  return columns;
}

// `storage` is localStorage, or null where the browser blocks it.
export function createStore(storage) {
  const read = (key) => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  };
  return {
    load() {
      try {
        return sanitize(JSON.parse(read(KEY)));
      } catch {
        return defaults();
      }
    },
    save: (settings) => write(KEY, JSON.stringify(settings)),
    link: () => parseLink(read(LINK_KEY))?.text ?? null,
    saveLink: (text) => write(LINK_KEY, text),
  };
}
