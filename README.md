# guitar-remote

A static page that turns a phone into a controller for
guitar-rs: large buttons and the phone's tilt, sent as OSC messages over a
WebSocket on the local network. Made for Chrome on Android.

## Use

1. In guitar-rs, click "Connect phone" and scan the QR code with the phone.
2. Tap Connect and allow access to the local network. The phone and the computer
   must be on the same Wi-Fi.
3. Press the pads. "Tilt off / on" starts the tilt controls; "Set centre" takes
   the way you hold the phone now as zero.
4. "Edit" adds, names and orders buttons, picks the columns, the tilt axes and
   vibration, and can forget the computer.

The page remembers the computer and your layout, and opens without internet
after the first visit ("Add to Home screen" works).

## Link

`https://gurkinator1.github.io/guitar-remote/#<ipv4>:<port>,<secret>`, where the
secret is 32 lowercase hex digits. The page connects to
`ws://<ipv4>:<port>/<secret>`. The part after `#` is not sent to the web host; the
page saves it in the browser and removes it from the address bar.

## Protocol

A binary WebSocket message is one OSC packet (message or bundle) of at most 8192
bytes. Numbers are values. Any address works.

| What | Sent | When |
| --- | --- | --- |
| `/button/<n>` | float, 1 pressed, 0 released | on change; every 100 ms while held; all buttons once on (re)connect |
| `/gyro/pitch` | float, degrees, top edge up positive | in one bundle with the other axes that are on: |
| `/gyro/roll` | float, degrees, right edge down positive | on every sensor reading, and every 100 ms |
| `/gyro/yaw` | float, degrees, counter-clockwise positive | while the phone is still |
| text `ping <ms>` | at most 64 bytes, echoed unchanged | every second |

`<n>` is fixed when a button is created (the lowest free number), so renaming or
reordering keeps its assignment. The page reconnects if no ping comes back for
4 s; the server may drop a client that is silent for 10 s.

### Tilt angles

Alpha, beta and gamma are turned into a quaternion (intrinsic Z-X'-Y'', as in the
W3C Device Orientation specification). The three values are the rotation vector
of the turn from the centre orientation to the current one, in the phone's axes
at the centre: x (pitch), y (roll), z (yaw, out of the screen). A turn about one
axis reads as exactly its angle, and there is no singular pose. In a mixed turn
they are not Euler angles.

Across visits only the direction of gravity at the centre is kept, which holds
pitch and roll. The sensor's heading has no fixed zero, so yaw is zero wherever
the phone points when tilt starts (switched on, page shown again).

## Tests

    node --test

Node 22 or newer, no dependencies.

## Releasing

There is no build step: GitHub Pages serves the files as they are.

1. Run `node --test`. After any change one test fails and prints the new version.
2. Put it into `VERSION` in `sw.js`, run the tests again, commit and push.
3. A new file must also be listed in `FILES` in `sw.js` (a test checks this).

The service worker fills a new cache with all files of a version, past the HTTP
cache, or not at all. A visitor with internet first gets the cached version; the
page then finds the new one and reloads into it within moments, unless it has
already been touched, in which case the next load has it. Files of two versions
are never mixed.
