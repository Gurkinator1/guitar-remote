// Orientation as unit quaternions [w, x, y, z] that map phone coordinates to the
// world's: x to the right of the screen, y to its top, z out of it.
//
// The relative angles are the components of the rotation vector (axis times
// angle) of the turn from the centre orientation to the current one, written in
// the phone's axes at the centre. A turn about a single axis gives exactly its
// angle, there is no singular orientation, and the values are continuous up to a
// total turn of 180 degrees, wherever the centre is.

const RAD = Math.PI / 180;

function multiply([a, b, c, d], [e, f, g, h]) {
  return [
    a * e - b * f - c * g - d * h,
    a * f + b * e + c * h - d * g,
    a * g - b * h + c * e + d * f,
    a * h + b * g - c * f + d * e,
  ];
}

const inverse = ([w, x, y, z]) => [w, -x, -y, -z];

function around(axis, degrees) {
  const half = (degrees * RAD) / 2;
  const q = [Math.cos(half), 0, 0, 0];
  q[axis + 1] = Math.sin(half);
  return q;
}

// W3C Device Orientation: intrinsic Z-X'-Y'' by alpha, beta, gamma.
export function orientation(alpha, beta, gamma) {
  return multiply(multiply(around(2, alpha), around(0, beta)), around(1, gamma));
}

export function relativeAngles(centre, current) {
  let [w, x, y, z] = multiply(inverse(centre), current);
  if (w < 0) [w, x, y, z] = [-w, -x, -y, -z];
  const length = Math.hypot(x, y, z);
  const scale = length < 1e-12 ? 0 : (2 * Math.atan2(length, w)) / length / RAD;
  return { pitch: x * scale, roll: y * scale, yaw: z * scale };
}

// The world's "up" seen from the phone. This is all of an orientation that
// survives a reload: the heading (alpha) has an arbitrary zero each time.
export function upVector([w, x, y, z]) {
  return [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}

// The orientation with the remembered "up" that is nearest to `current`, so
// that yaw starts at zero and pitch and roll are as they were set.
export function restoreCentre(up, current) {
  const now = upVector(current);
  const length = Math.hypot(...up);
  const [a, b, c] = up.map((v) => v / length);
  const [d, e, f] = now;
  const dot = a * d + b * e + c * f;
  let turn; // shortest rotation taking the remembered up onto the present one
  if (dot > -0.999999) turn = [1 + dot, b * f - c * e, c * d - a * f, a * e - b * d];
  else turn = Math.abs(a) < 0.9 ? [0, 0, c, -b] : [0, -c, 0, a]; // opposite: any axis across
  const size = Math.hypot(...turn);
  return multiply(current, turn.map((v) => v / size));
}
