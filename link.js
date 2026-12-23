const LINK = /^#?((?:\d{1,3}\.){3}\d{1,3}):(\d{1,5}),([0-9a-f]{32})$/;

// "#<ipv4>:<port>,<secret>" to {text, url}, or null if it is not such a link.
export function parseLink(hash) {
  const m = typeof hash === "string" && LINK.exec(hash);
  if (!m) return null;
  const [, host, port, secret] = m;
  if (host.split(".").some((part) => Number(part) > 255)) return null;
  if (Number(port) < 1 || Number(port) > 65535) return null;
  return { text: `${host}:${port},${secret}`, url: `ws://${host}:${port}/${secret}` };
}

// What to do with the address bar's hash, given the saved link.
export function chooseLink(hash, saved) {
  const scanned = hash && hash !== "#";
  const fresh = scanned ? parseLink(hash) : null;
  return { link: fresh ?? parseLink(saved), fresh: fresh !== null, bad: Boolean(scanned) && !fresh };
}
