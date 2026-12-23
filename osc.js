const padded = (n) => (n + 4) & ~3; // at least one zero byte, then to 4

// One OSC message. `types` has one letter per value: i, f or d.
export function encode(address, types = "", values = []) {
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

// A bundle with the time tag "immediately".
export function bundle(messages) {
  const bytes = new Uint8Array(messages.reduce((n, m) => n + 4 + m.length, 16));
  const view = new DataView(bytes.buffer);
  bytes.set([..."#bundle"].map((c) => c.charCodeAt(0)));
  view.setUint32(12, 1);
  let at = 16;
  for (const message of messages) {
    view.setInt32(at, message.length);
    bytes.set(message, at + 4);
    at += 4 + message.length;
  }
  return bytes;
}
