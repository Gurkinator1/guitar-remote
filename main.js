import { createConnection } from "./connection.js";
import { chooseLink } from "./link.js";
import { encode } from "./osc.js";
import { createPads } from "./pads.js";
import { MAX_BUTTONS, MAX_NAME, addButton, createStore, fitColumns, moveButton } from "./settings.js";
import { AXES, createTiltStream } from "./tilt-stream.js";
import { orientation, relativeAngles, restoreCentre, upVector } from "./tilt.js";
import { keepUpdated } from "./update.js";

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let storage = null;
try { storage = localStorage; } catch { /* blocked: settings last for this visit */ }
const store = createStore(storage);
const settings = store.load();
const save = () => store.save(settings);
let link = null;
let linkSaved = true;
let editing = false;

// ---- connection ----

const TEXT = {
  setup: ["Not set up", ""],
  idle: ["Not connected", "Tap Connect. If the browser asks about your local network, allow it."],
  connecting: ["Connecting", "If the browser asks about your local network, allow it."],
  connected: ["Connected", ""],
  denied: ["Permission denied", "Tap the icon left of the address, then Permissions, then Local network, and allow it."],
  asking: ["Cannot connect yet", "If the browser asks about your local network, allow it. If it does not ask: is guitar-rs running with phone control on? Same Wi-Fi?"],
  unreachable: ["Cannot reach the computer", "Is guitar-rs running with phone control on? Same Wi-Fi? If the address or code changed, scan the code again."],
};

let permissionStatus;
async function permission() {
  // Never ask for "local-network-access": it crashes older Chrome versions.
  try {
    const status = await navigator.permissions.query({ name: "local-network" });
    if (!permissionStatus) {
      permissionStatus = status;
      status.onchange = () => connection.wake();
    }
    return status.state;
  } catch {
    return undefined;
  }
}

const connection = createConnection({
  WebSocket,
  timers: window,
  now: () => performance.now(),
  permission,
  onState: showState,
  onOpen: () => pads.sendAll(settings.buttons.map((b) => b.n)),
});

function showState(state, rtt) {
  const [title, hint] = TEXT[state];
  const changed = document.body.dataset.state !== state;
  document.body.dataset.state = state;
  $("rtt").textContent = rtt === null ? "" : `${Math.round(rtt)} ms`;
  if (!changed) return;
  $("state").textContent = title;
  $("hint").textContent = hint;
  $("hint").hidden = !hint;
  $("setup").hidden = state !== "setup";
  $("connect").hidden = state !== "idle";
  $("pads").hidden = state === "setup" || state === "idle";
  $("tilt").hidden = state === "setup";
  layoutPads();
}

function readHash() {
  const choice = chooseLink(location.hash, store.link() ?? link?.text);
  // The secret must not stay in the history or show up in screenshots.
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  if (choice.bad) $("notice").hidden = false;
  if (choice.fresh) {
    $("notice").hidden = true;
    linkSaved = store.saveLink(choice.link.text);
  }
  return choice;
}

function useLink(next) {
  link = next;
  connection.setTarget(link?.url ?? null);
  if (link) keepAwake();
}

addEventListener("hashchange", () => {
  const choice = readHash();
  if (choice.fresh) useLink(choice.link);
});
$("dismiss").onclick = () => { $("notice").hidden = true; layoutPads(); };
$("connect").onclick = () => {
  connection.start();
  keepAwake();
};
addEventListener("online", () => connection.wake());

// ---- pads ----

const pads = createPads({
  timers: window,
  send: (n, down) => connection.send(encode(`/button/${n}`, "f", [down ? 1 : 0])),
  onChange: (n, down) => {
    $("pads").querySelector(`[data-n="${n}"]`)?.classList.toggle("down", down);
    if (down && settings.vibrate) navigator.vibrate?.(15);
  },
});

const label = (button) => button.name.trim() || `Button ${button.n}`;

function renderPads() {
  pads.releaseAll();
  $("pads").replaceChildren(...settings.buttons.map((button) => {
    const pad = make("button", { type: "button", className: "pad" },
      make("span", { textContent: label(button) }));
    pad.dataset.n = button.n;
    pad.onpointerdown = (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      try { pad.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      pads.press(button.n, e.pointerId);
    };
    pad.onkeydown = (e) => {
      if (e.code !== "Space" && e.key !== "Enter") return;
      e.preventDefault();
      if (!e.repeat) pads.press(button.n, `key ${e.code}`);
    };
    return pad;
  }));
  layoutPads();
}

function layoutPads() {
  const grid = $("pads");
  const count = grid.children.length;
  if (!count || grid.hidden || !grid.clientHeight) return;
  const columns = fitColumns(count, settings.columns, grid.clientWidth, grid.clientHeight);
  grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
  const spare = (columns - (count % columns)) % columns;
  [...grid.children].forEach((pad, i) => {
    pad.style.gridColumnEnd = i === count - 1 && spare ? `span ${spare + 1}` : "";
  });
}
new ResizeObserver(layoutPads).observe($("pads"));

for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  addEventListener(type, (e) => pads.release(e.pointerId), true);
}
addEventListener("keyup", (e) => pads.release(`key ${e.code}`), true);
addEventListener("blur", () => pads.releaseAll());
addEventListener("pagehide", () => pads.releaseAll());
$("play").addEventListener("contextmenu", (e) => e.preventDefault());

// ---- tilt ----

const stream = createTiltStream({
  timers: window,
  send: (data) => connection.send(data),
  buffered: () => connection.buffered(),
  axes: () => settings.tilt,
});
let listening = false;
let current = null; // latest orientation
let centre = null;
let up = settings.centre; // of the centre, to find it again after a pause
let silence;

const meters = Object.fromEntries(AXES.map((axis) => {
  const dot = make("i");
  const value = make("output", { textContent: "–" });
  const name = axis[0].toUpperCase() + axis.slice(1);
  const row = make("div", { className: "meter" }, make("span", { textContent: name }),
    make("span", { className: "track" }, dot), value);
  $("meters").append(row);
  return [axis, { row, dot, value }];
}));

function showAngles(angles) {
  for (const axis of AXES) {
    const { row, dot, value } = meters[axis];
    const on = settings.tilt[axis];
    const degrees = angles ? Math.round(angles[axis]) || 0 : null;
    row.classList.toggle("off", !on);
    dot.style.left = `${50 + Math.max(-90, Math.min(90, degrees ?? 0)) / 1.8}%`;
    value.textContent = !on ? "off" : degrees === null ? "–" : `${degrees > 0 ? "+" : ""}${degrees}°`;
  }
}

function sensorMessage(text) {
  $("sensor").textContent = text;
  $("sensor").hidden = !text;
}

function onOrientation({ alpha, beta, gamma }) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return;
  clearTimeout(silence);
  sensorMessage("");
  current = orientation(alpha, beta, gamma);
  // The heading's zero may differ after every restart, so only "up" carries over.
  centre ??= up ? restoreCentre(up, current) : current;
  up ??= upVector(centre);
  const angles = relativeAngles(centre, current);
  $("centre").disabled = false;
  showAngles(angles);
  stream.reading(angles);
}

// Starts or stops the sensor to match the setting and the page's visibility.
function updateTilt() {
  const wanted = settings.tilt.on && !document.hidden;
  $("tilt-on").textContent = settings.tilt.on ? "Tilt on" : "Tilt off";
  $("tilt-on").setAttribute("aria-pressed", settings.tilt.on);
  $("tilt").classList.toggle("on", settings.tilt.on);
  showAngles(current && relativeAngles(centre, current));
  if (wanted === listening) return;
  listening = wanted;
  if (wanted) {
    addEventListener("deviceorientation", onOrientation);
    silence = setTimeout(() => sensorMessage(
      "No tilt data. Allow motion sensors in the site settings, or this device has none."), 2000);
  } else {
    removeEventListener("deviceorientation", onOrientation);
    clearTimeout(silence);
    stream.stop();
    sensorMessage("");
    current = centre = null;
    $("centre").disabled = true;
    showAngles(null);
  }
}

$("tilt-on").onclick = () => {
  settings.tilt.on = !settings.tilt.on;
  save();
  updateTilt();
};
$("centre").onclick = () => {
  if (!current) return;
  centre = current;
  settings.centre = up = upVector(current);
  save();
  const zero = relativeAngles(centre, current);
  showAngles(zero);
  stream.reading(zero);
};

// ---- edit mode ----

function renderList(focus) {
  $("list").replaceChildren(...settings.buttons.map((button, i) => {
    const name = make("input", { type: "text", value: button.name, maxLength: MAX_NAME, placeholder: `Button ${button.n}` });
    name.setAttribute("aria-label", `Name of /button/${button.n}`);
    name.oninput = () => { button.name = name.value; save(); };
    const action = (text, aria, run, disabled = false) => {
      const b = make("button", { type: "button", textContent: text, disabled, onclick: run });
      b.setAttribute("aria-label", `${aria} /button/${button.n}`);
      return b;
    };
    const move = (by) => () => {
      moveButton(settings.buttons, i, by);
      save();
      renderList([button.n, by < 0 ? 0 : 1]);
    };
    return make("li", {}, name,
      make("code", { textContent: `/button/${button.n}` }),
      action("Up", "Move up", move(-1), i === 0),
      action("Down", "Move down", move(1), i === settings.buttons.length - 1),
      action("Delete", "Delete", () => {
        settings.buttons.splice(i, 1);
        save();
        renderList();
        $("add").focus();
      }));
  }));
  $("add").disabled = settings.buttons.length >= MAX_BUTTONS;
  if (focus) {
    const row = $("list").children[settings.buttons.findIndex((b) => b.n === focus[0])];
    const buttons = [...row.querySelectorAll("button")];
    (buttons[focus[1]].disabled ? buttons[1 - focus[1]] : buttons[focus[1]]).focus();
  }
}

let forgetArmed;
function armForget(armed) {
  clearTimeout(forgetArmed);
  forgetArmed = armed ? setTimeout(() => armForget(false), 4000) : undefined;
  $("forget").textContent = armed ? "Tap again to forget" : "Forget this computer";
}

function setEditing(on) {
  editing = on;
  pads.releaseAll();
  $("play").hidden = on;
  $("editor").hidden = !on;
  if (on) {
    renderList();
    armForget(false);
    $("forget").disabled = !link;
    $("done").focus();
  } else {
    renderPads();
    updateTilt();
    $("edit").focus();
  }
}

// A stray thumb while a pad is held must not leave the pads.
$("edit").onclick = () => { if (!pads.any()) setEditing(true); };
$("done").onclick = () => setEditing(false);
$("add").onclick = () => {
  const button = addButton(settings.buttons);
  if (!button) return;
  save();
  renderList();
  $("list").lastElementChild.querySelector("input").select();
};
for (const radio of document.querySelectorAll('input[name="columns"]')) {
  radio.checked = Number(radio.value) === settings.columns;
  radio.onchange = () => { settings.columns = Number(radio.value); save(); };
}
for (const [id, object, key] of [...AXES.map((a) => [`axis-${a}`, settings.tilt, a]), ["vibrate", settings, "vibrate"]]) {
  $(id).checked = object[key];
  $(id).onchange = () => { object[key] = $(id).checked; save(); };
}
$("forget").onclick = () => {
  if (!forgetArmed) return armForget(true);
  armForget(false);
  store.saveLink(null);
  link = null;
  connection.setTarget(null);
  $("forget").disabled = true;
};

// ---- screen ----

let wakeLock;
async function keepAwake() {
  if (!link || document.hidden || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch { /* the screen may turn off */ }
}

if (document.documentElement.requestFullscreen && document.fullscreenEnabled) {
  $("fullscreen").hidden = false;
  $("fullscreen").onclick = async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      // Tilting the phone must not turn the layout under the player's thumb.
      await screen.orientation?.lock?.(screen.orientation.type);
    } catch { /* not allowed, or no orientation lock here */ }
  };
  addEventListener("fullscreenchange", () => {
    $("fullscreen").textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pads.releaseAll();
  else {
    connection.wake();
    keepAwake();
  }
  updateTilt();
});

// ---- start ----

renderPads();
updateTilt();
$("centre").disabled = !current;
const first = readHash();
useLink(first.link);
showState(connection.state(), null);
permission().then((state) => {
  if (state === "granted") connection.start();
});

// A new version is only swapped in while nobody is using the page.
keepUpdated(() => !editing && linkSaved);
