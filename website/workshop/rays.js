// One of the workers of bake.mjs: follows light backwards from many points.
import { parentPort, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const { positions, albedo, points, out, next, lamps, room, directions, lift } = workerData;
const shape = new THREE.BufferGeometry();
shape.setAttribute('position', new THREE.BufferAttribute(positions, 3));
const order = new Uint32Array(positions.length / 3).map((_, i) => i);
shape.setIndex(new THREE.BufferAttribute(order, 1));
const bvh = new MeshBVH(shape, { maxLeafSize: 4 }); // sorts the index, so it leads to the triangle
const index = shape.index.array;

const ray = new THREE.Ray();
const EPS = 0.0004;
const cast = (x, y, z, dx, dy, dz, far) => {
  ray.origin.set(x, y, z);
  ray.direction.set(dx, dy, dz);
  return bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
};
// Directions all around, the same for each point: that gives smooth steps instead of grain.
const AROUND = Array.from({ length: directions }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / directions;
  const [r, a] = [Math.sqrt(1 - y * y), i * Math.PI * (3 - Math.sqrt(5))];
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});
const sky = (dy) => 0.55 + 0.45 * dy; // the room is brighter above
const OPEN = AROUND.reduce((sum, [, y]) => sum + (y > 0 ? y * sky(y) : 0), 0);

/** Light of a strip: rays to points that lie at even angles, so close to it as good as far away.
 *  Without `rays`, a guess that asks for no shadows. */
function strip({ from, way, axis, long, power }, x, y, z, nx, ny, nz, rays) {
  const [ox, oy, oz] = [x - from[0], y - from[1], z - from[2]];
  const near = ox * axis[0] + oy * axis[1] + oz * axis[2]; // the nearest point, along the strip
  const far = Math.max(Math.hypot(ox - near * axis[0], oy - near * axis[1], oz - near * axis[2]), 0.004);
  const [low, high] = [Math.atan(-near / far), Math.atan((long - near) / far)];
  const count = rays || 2;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const at = near + far * Math.tan(low + ((high - low) * (i + 0.5)) / count);
    let [dx, dy, dz] = [from[0] + axis[0] * at - x, from[1] + axis[1] * at - y, from[2] + axis[2] * at - z];
    const away = Math.hypot(dx, dy, dz) || 1e-6;
    dx /= away; dy /= away; dz /= away;
    const here = nx * dx + ny * dy + nz * dz;
    const there = -(way[0] * dx + way[1] * dy + way[2] * dz);
    if (here <= 0 || there <= 0) continue;
    if (rays && cast(x + nx * EPS, y + ny * EPS, z + nz * EPS, dx, dy, dz, away - 0.002)) continue;
    sum += here * there;
  }
  return (sum * (high - low) * power) / (count * far);
}
/** The same for a lamp that is not a strip, without shadows. */
function guess(lamp, x, y, z, nx, ny, nz) {
  if (lamp.axis) return strip(lamp, x, y, z, nx, ny, nz, 0);
  const [sx, sy, sz] = lamp.spots[lamp.spots.length >> 1];
  const [dx, dy, dz] = [sx - x, sy - y, sz - z];
  const far = Math.hypot(dx, dy, dz) || 1e-6;
  const here = (nx * dx + ny * dy + nz * dz) / far;
  const there = lamp.ball ? 1 : -(lamp.way[0] * dx + lamp.way[1] * dy + lamp.way[2] * dz) / far;
  return ((Math.max(0, here) + 0.15) * Math.max(0, there) * lamp.power) / Math.max(far * far, 0.0004);
}
/** Light that all lamps together give back from one point: rays only to the two that matter most. */
function litBy(lamps, x, y, z, nx, ny, nz) {
  let [all, a, b, first, second] = [0, 0, 0, null, null];
  for (const lamp of lamps) {
    const value = guess(lamp, x, y, z, nx, ny, nz);
    all += value;
    if (value > a) [b, second, a, first] = [a, first, value, lamp]; else if (value > b) [b, second] = [value, lamp];
  }
  if (all < 0.004 || !first) return 0;
  let sum = lit(first, x, y, z, nx, ny, nz, 1);
  if (second) sum += lit(second, x, y, z, nx, ny, nz, 1);
  return (sum * all) / (a + b);
}

/** Light of one lamp at a point: the share of its little squares that can be seen. */
function lit(lamp, x, y, z, nx, ny, nz, few) {
  if (lamp.axis) return strip(lamp, x, y, z, nx, ny, nz, few || 7);
  let sum = 0;
  const step = few ? Math.max(1, Math.floor(lamp.spots.length / few)) : 1;
  let count = 0;
  for (let i = few ? step >> 1 : 0; i < lamp.spots.length; i += step) {
    count++;
    const [sx, sy, sz] = lamp.spots[i];
    let [dx, dy, dz] = [sx - x, sy - y, sz - z];
    const far = Math.hypot(dx, dy, dz);
    dx /= far; dy /= far; dz /= far;
    const here = nx * dx + ny * dy + nz * dz;
    const there = lamp.ball ? 1 : -(lamp.way[0] * dx + lamp.way[1] * dy + lamp.way[2] * dz);
    if (here <= 0 || there <= 0) continue;
    if (cast(x + nx * EPS, y + ny * EPS, z + nz * EPS, dx, dy, dz, far - 0.002)) continue;
    sum += (here * there) / Math.max(far * far, 0.0004);
  }
  return (sum / count) * lamp.power;
}

/** The sun: through the panes of the nearer window, if nothing stands in its way. */
const { sun } = lamps;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const pane = (x, k) => { const [wide, open, soft] = [sun.panes.wide[k], sun.panes.open[k], sun.panes.soft[k]]; const t = Math.min(1, Math.max(0, (Math.abs(x - Math.min(1, Math.max(-1, Math.round(x / wide))) * wide) - open + soft) / (2 * soft))); return 1 - t * t * (3 - 2 * t); };
function sunny(x, y, z, nx, ny, nz) {
  const here = nx * sun.way[0] + ny * sun.way[1] + nz * sun.way[2];
  if (here <= 0) return 0;
  const [px, py, pz] = sun.places[x < sun.split ? 1 : 0];
  const from = [x - px, y - py, z - pz];
  const light = pane(dot(from, sun.across), 0) * pane(dot(from, sun.up), 1);
  if (light < 0.01 || cast(x + nx * EPS, y + ny * EPS, z + nz * EPS, ...sun.way, 12)) return 0;
  return (light * here) / sun.way[1];
}

const total = points.length / 7;
for (;;) {
  const from = Atomics.add(next, 0, 512);
  if (from >= total) break;
  for (let k = from; k < Math.min(total, from + 512); k++) {
    const [ox, oy, oz, nx, ny, nz, inside] = points.subarray(k * 7, k * 7 + 7);
    // A little above the surface: thin things that lie on it, such as slots and prints, darken nothing.
    const [x, y, z] = [ox + nx * lift, oy + ny * lift, oz + nz * lift];
    const [px, py, pz] = [x, y, z];
    const mine = inside ? lamps.case : lamps.evening;
    let [open, glow, screen] = [0, 0, inside ? 0 : lit(lamps.monitor, x, y, z, nx, ny, nz)];
    for (const lamp of mine) if (guess(lamp, x, y, z, nx, ny, nz) > 0.002) glow += lit(lamp, x, y, z, nx, ny, nz);
    let [bounceKey, bounceGlow, bounceScreen, weight] = [0, 0, 0, 0];
    for (const [dx, dy, dz] of AROUND) {
      const c = nx * dx + ny * dy + nz * dz;
      if (c <= 0) continue;
      weight += c;
      const hit = cast(px, py, pz, dx, dy, dz, 12);
      if (!hit) { open += c * sky(dy); continue; }
      // Light that comes from other things: once around the corner.
      const shine = albedo[(index[hit.faceIndex * 3] / 3) | 0];
      let [hx, hy, hz] = [hit.face.normal.x, hit.face.normal.y, hit.face.normal.z];
      if (hx * dx + hy * dy + hz * dz > 0) { hx = -hx; hy = -hy; hz = -hz; }
      const { x: qx, y: qy, z: qz } = hit.point;
      open += c * shine * room * Math.min(1, 0.25 + hit.distance * 2) * sky(hy) * 0.8;
      bounceKey += c * shine * sunny(qx, qy, qz, hx, hy, hz);
      if (hit.distance > 1.5) continue;
      bounceGlow += c * shine * litBy(mine, qx, qy, qz, hx, hy, hz);
      if (!inside) bounceScreen += c * shine * lit(lamps.monitor, qx, qy, qz, hx, hy, hz, 1);
    }
    out[k * 4] = open / OPEN;
    out[k * 4 + 1] = weight ? bounceKey / weight : 0;
    out[k * 4 + 2] = glow + (weight ? bounceGlow / weight : 0);
    out[k * 4 + 3] = screen + (weight ? bounceScreen / weight : 0);
  }
}
parentPort.postMessage('done');
