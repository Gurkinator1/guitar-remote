// Encodes one OSC message. `types` has one letter per value: i, f or d.
export function encode(address, types = "", values = []) {
  const padded = (n) => (n + 4) & ~3; // at least one zero byte, then to 4
  const tags = "," + types;
  const size = [...types].reduce((n, t) => n + (t === "d" ? 8 : 4), 0);
  const bytes = new Uint8Array(padded(address.length) + padded(tags.length) + size);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const text of [address, tags]) {
    for (let i = 0; i < text.length; i++) bytes[at + i] = text.charCodeAt(i);
    at += padded(text.length);
  }
  [...types].forEach((t, i) => {
    if (t === "i") view.setInt32(at, values[i]);
    else if (t === "f") view.setFloat32(at, values[i]);
    else if (t === "d") view.setFloat64(at, values[i]);
    else throw new Error(`unknown OSC type ${t}`);
    at += t === "d" ? 8 : 4;
  });
  return bytes;
}

// "#192.168.1.20:9001,secret" to a WebSocket URL, or null.
export function target(hash) {
  const m = /^#(\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}),([0-9a-f]{32})$/.exec(hash);
  return m && `ws://${m[1]}/${m[2]}`;
}
