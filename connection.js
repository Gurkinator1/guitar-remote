const PING_EVERY = 1000;
const DEAD_AFTER = 4000;
const CONNECT_LIMIT = 5000;
const FIRST_DELAY = 500;
const MAX_DELAY = 5000;
const OPEN = 1;

// Keeps one WebSocket to the computer alive.
// States: setup (no link), idle (not started), connecting, connected, denied, asking, unreachable.
// asking: it failed, and the browser's permission prompt has not been answered.
export function createConnection({ WebSocket, timers = globalThis, now, permission, onState, onOpen }) {
  let url = null;
  let started = false;
  let socket = null;
  let since = 0;
  let retry, limit, pinger;
  let delay = FIRST_DELAY;
  let failed = false;
  let denied = false;
  let asking = false;
  let reached = false; // connected to this computer before, so it was allowed
  let waiting = null; // when the oldest unanswered ping was sent
  let rtt = null;
  let last = "";

  const isOpen = () => socket?.readyState === OPEN;

  function state() {
    if (!url) return "setup";
    if (!started) return "idle";
    if (isOpen()) return "connected";
    if (denied) return "denied";
    if (failed) return asking ? "asking" : "unreachable";
    return "connecting";
  }

  function emit() {
    const next = `${state()} ${rtt}`;
    if (next === last) return;
    last = next;
    onState(state(), rtt);
  }

  function abandon() {
    timers.clearTimeout(retry);
    timers.clearTimeout(limit);
    timers.clearInterval(pinger);
    retry = undefined;
    waiting = null;
    rtt = null;
    if (!socket) return;
    const old = socket;
    socket = null;
    old.onopen = old.onclose = old.onmessage = old.onerror = null;
    old.close();
  }

  function connect() {
    abandon();
    if (!url || !started) return emit();
    since = now();
    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      return fail();
    }
    socket = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      if (ws !== socket) return;
      timers.clearTimeout(limit);
      failed = denied = false;
      reached = true;
      delay = FIRST_DELAY;
      pinger = timers.setInterval(ping, PING_EVERY);
      ping();
      emit();
      onOpen();
    };
    ws.onmessage = ({ data }) => {
      if (ws !== socket || typeof data !== "string" || !/^ping \d+(\.\d+)?$/.test(data)) return;
      waiting = null;
      rtt = Math.max(0, now() - Number(data.slice(5)));
      emit();
    };
    ws.onclose = () => {
      if (ws !== socket) return;
      abandon();
      fail();
    };
    limit = timers.setTimeout(hanging, CONNECT_LIMIT);
    emit();
  }

  async function hanging() {
    const attempt = socket;
    const answer = await permission();
    if (attempt !== socket || isOpen()) return;
    // The user is still reading the browser's permission prompt.
    if (answer === "prompt") limit = timers.setTimeout(hanging, CONNECT_LIMIT);
    else {
      abandon();
      fail();
    }
  }

  function fail() {
    failed = true;
    retry = timers.setTimeout(connect, delay);
    delay = Math.min(delay * 2, MAX_DELAY);
    const target = url;
    permission().then((answer) => {
      if (target !== url || isOpen()) return;
      denied = answer === "denied";
      asking = answer === "prompt" && !reached;
      emit();
    });
  }

  function ping() {
    if (!isOpen()) return;
    if (waiting !== null && now() - waiting >= DEAD_AFTER) return connect();
    waiting ??= now();
    socket.send(`ping ${now()}`);
  }

  return {
    state,
    setTarget(next) {
      url = next;
      failed = denied = reached = false;
      delay = FIRST_DELAY;
      connect();
    },
    start() {
      if (started) return this.wake();
      started = true;
      connect();
    },
    // The page became visible or the network came back: do not wait out a delay.
    async wake() {
      if (!url || !started) return;
      if (isOpen()) return ping();
      if (retry !== undefined) return connect();
      const attempt = socket;
      if (now() - since < 1000 || (await permission()) === "prompt") return;
      if (attempt === socket && !isOpen()) connect();
    },
    send(data) {
      if (!isOpen()) return false;
      socket.send(data);
      return true;
    },
    buffered: () => (socket ? socket.bufferedAmount : 0),
  };
}
