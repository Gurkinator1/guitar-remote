import test from "node:test";
import assert from "node:assert/strict";
import { orientation, relativeAngles, restoreCentre, upVector } from "../tilt.js";

const RAD = Math.PI / 180;
let seed = 1;
const random = (from, to) => from + ((seed = (seed * 48271) % 2147483647) / 2147483647) * (to - from);
const anyOrientation = () => orientation(random(0, 360), random(-180, 180), random(-90, 90));

// A further turn about one of the phone's own axes.
function turn([a, b, c, d], axis, degrees) {
  const s = Math.sin((degrees * RAD) / 2);
  const [e, f, g, h] = [Math.cos((degrees * RAD) / 2), ...[0, 1, 2].map((i) => (i === axis ? s : 0))];
  return [a * e - b * f - c * g - d * h, a * f + b * e + c * h - d * g,
    a * g - b * h + c * e + d * f, a * h + b * g - c * f + d * e];
}

const close = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);
const expect = (angles, pitch, roll, yaw, tolerance) => {
  close(angles.pitch, pitch, tolerance);
  close(angles.roll, roll, tolerance);
  close(angles.yaw, yaw, tolerance);
};

const CENTRES = {
  flat: orientation(0, 0, 0),
  upright: orientation(40, 90, 0),
  upsideDown: orientation(200, -90, 0),
  faceDown: orientation(10, 180, 0),
  onItsSide: orientation(300, 0, -90),
};

test("the quaternion matches the rotation matrix of the W3C specification", () => {
  for (let i = 0; i < 500; i++) {
    const [alpha, beta, gamma] = [random(0, 360), random(-180, 180), random(-90, 90)];
    const [cX, cY, cZ] = [beta, gamma, alpha].map((v) => Math.cos(v * RAD));
    const [sX, sY, sZ] = [beta, gamma, alpha].map((v) => Math.sin(v * RAD));
    const spec = [
      cZ * cY - sZ * sX * sY, -cX * sZ, cY * sZ * sX + cZ * sY,
      cY * sZ + cZ * sX * sY, cZ * cX, sZ * sY - cZ * cY * sX,
      -cX * sY, sX, cX * cY,
    ];
    const [w, x, y, z] = orientation(alpha, beta, gamma);
    [
      1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
      2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
      2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
    ].forEach((v, k) => close(v, spec[k], 1e-9));
  }
});

test("signs, lying flat", () => {
  const flat = CENTRES.flat;
  expect(relativeAngles(flat, orientation(0, 30, 0)), 30, 0, 0); // top edge up
  expect(relativeAngles(flat, orientation(0, 0, 30)), 0, 30, 0); // right edge down
  expect(relativeAngles(flat, orientation(30, 0, 0)), 0, 0, 30); // counter-clockwise
  // "Up" moves as the signs say: towards the top edge, and towards the left edge.
  assert.ok(upVector(orientation(0, 30, 0))[1] > 0);
  assert.ok(upVector(orientation(0, 0, 30))[0] < 0);
});

test("a single-axis turn reads as that angle, from any centre", () => {
  const centres = [...Object.values(CENTRES), ...Array.from({ length: 300 }, anyOrientation)];
  for (const centre of centres) {
    for (let axis = 0; axis < 3; axis++) {
      for (const degrees of [-80, -45, -1, 0, 1, 45, 80]) {
        const wanted = [0, 0, 0];
        wanted[axis] = degrees;
        expect(relativeAngles(centre, turn(centre, axis, degrees)), ...wanted);
      }
    }
  }
});

test("continuous through mixed turns, also where beta and gamma flip", () => {
  const centres = [...Object.values(CENTRES), ...Array.from({ length: 100 }, anyOrientation)];
  for (const centre of centres) {
    const to = [random(-80, 80), random(-80, 80), random(-80, 80)];
    let previous = { pitch: 0, roll: 0, yaw: 0 };
    for (let t = 0; t <= 1; t += 0.01) {
      const current = to.reduce((q, degrees, axis) => turn(q, axis, degrees * t), centre);
      const angles = relativeAngles(centre, current);
      for (const key in angles) assert.ok(Math.abs(angles[key] - previous[key]) < 4, key);
      previous = angles;
    }
  }
});

test("the sign of the quaternion does not matter", () => {
  const current = turn(CENTRES.upright, 0, 20);
  expect(relativeAngles(CENTRES.upright, current.map((v) => -v)), 20, 0, 0);
});

test("readings as a browser reports an upright phone being pitched", () => {
  // Past upright, beta goes on beyond 90 degrees.
  expect(relativeAngles(orientation(0, 80, 0), orientation(0, 100, 0)), 20, 0, 0);
  // The same pose can be written two ways; both must read alike.
  expect(relativeAngles(orientation(0, 100, 0), orientation(180, 80, -180)), 0, 0, 0);
});

test("a restored centre keeps pitch and roll and starts yaw at zero", () => {
  const centres = [...Object.values(CENTRES), ...Array.from({ length: 300 }, anyOrientation)];
  for (const centre of centres) {
    const up = upVector(centre);
    // Same pose, but the sensor's heading now starts elsewhere.
    const later = turnWorld(centre, random(0, 360));
    expect(relativeAngles(restoreCentre(up, later), later), 0, 0, 0, 1e-5);
    // Any pose: the restored centre has the remembered "up".
    const current = anyOrientation();
    upVector(restoreCentre(up, current)).forEach((v, i) => close(v, up[i], 1e-5));
  }
  const flat = orientation(123, 0, 0);
  expect(relativeAngles(restoreCentre([0, 0, 1], orientation(123, 25, 0)), orientation(123, 25, 0)), 25, 0, 0);
  upVector(restoreCentre([0, 0, -1], flat)).forEach((v, i) => close(v, [0, 0, -1][i]));
  upVector(restoreCentre([1, 0, 0], orientation(0, 0, 90))).forEach((v, i) => close(v, [1, 0, 0][i]));
});

function turnWorld([a, b, c, d], degrees) {
  const [e, h] = [Math.cos((degrees * RAD) / 2), Math.sin((degrees * RAD) / 2)];
  return [e * a - h * d, e * b - h * c, e * c + h * b, e * d + h * a];
}
