import { bundle, encode } from "./osc.js";

export const AXES = ["pitch", "roll", "yaw"];
const RESEND_AFTER = 100;
const BACKLOG = 256; // bytes waiting in the socket, about three bundles

// Sends every new reading, and repeats the last one while the phone is still.
export function createTiltStream({ send, buffered, axes, timers = globalThis }) {
  let last = null;
  let timer;

  function emit() {
    timers.clearTimeout(timer);
    timer = timers.setTimeout(emit, RESEND_AFTER);
    const on = axes();
    const messages = AXES.filter((a) => on[a]).map((a) => encode(`/gyro/${a}`, "f", [last[a]]));
    // Old angles are worthless: rather skip than queue behind a stalled link.
    if (messages.length && buffered() <= BACKLOG) send(bundle(messages));
  }

  return {
    reading(angles) {
      last = angles;
      emit();
    },
    stop() {
      timers.clearTimeout(timer);
      last = null;
    },
  };
}
