// The rules of the story, checked by calculation: node tests/journey.mjs
import * as THREE from 'three';
import { chapters, pace } from '../experience/chapters.ts';
import { COUNT, newBuffers, placeTiles } from '../experience/tiles.ts';
import { newPose, openAt, restOf, sceneAt, shapeOf, total, spans, viewAt, wayFor } from '../experience/journey.ts';

const faults = [];
const indexOf = (id) => chapters.findIndex((each) => each.id === id);
const STEPS = 20000;
// What stands on the desk before the hub, as boxes: keyboard with its knob, mouse, and the hub's own corners.
const BEFORE = [[[-0.186, 0, 0.163], [0.126, 0.023, 0.288]], [[0.088, 0, 0.166], [0.126, 0.034, 0.191]], [[0.211, 0, 0.164], [0.275, 0.043, 0.286]]].map(([a, b]) => new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b)));
const HUB = [-1, -0.5, 0, 0.5, 1].flatMap((x) => [[x * 0.05, 0.001, 0.028], [x * 0.0669, 0.001, 0.005], [x * 0.089, 0.012, 0.034], [x * 0.089, 0.122, 0.002]]).map((each) => new THREE.Vector3(...each));
const [ray, hit] = [new THREE.Ray(), new THREE.Vector3()];
for (const [name, aspect] of [['1440 x 900', 1.6], ['2560 x 1440', 16 / 9], ['3440 x 1440', 2.39], ['1024 x 768', 1.333], ['768 x 1024', 0.75], ['390 x 844', 0.462], ['844 x 390', 2.164]]) {
  const way = wayFor(aspect, shapeOf(...name.split(' x ').map(Number)));
  const [a, b] = [newPose(), newPose()];
  const at = (p, out) => way(viewAt(p), out);
  let [long, most, where, low] = [0, 0, 0, 9];
  const lengths = [0];
  at(0, a);
  for (let i = 1; i <= STEPS; i++) {
    at(i / STEPS, b);
    const step = b.eye.distanceTo(a.eye);
    long += step;
    lengths.push(long);
    if (step > most) [most, where] = [step, i / STEPS];
    // Nothing on the desk is hit: hub, keyboard, mat, monitor, and the desk itself.
    const { x, y, z } = b.eye;
    low = Math.min(low, y);
    if (y < 0.03 && z < 0.42) faults.push(`${name}: the camera is in the desk at ${i / STEPS}`);
    if (Math.abs(x) < 0.09 && y < 0.13 && z < 0.06) faults.push(`${name}: in the hub at ${i / STEPS}`);
    if (Math.abs(x) < 0.42 && y > 0.14 && y < 0.53 && z < -0.03) faults.push(`${name}: in the monitor at ${i / STEPS}`);
    a.eye.copy(b.eye);
    // While the background is blurred, the hub is drawn over it, so nothing may stand before it (blur.ts).
    if (i % 20 === 0 && openAt(viewAt(i / STEPS)) > 0) for (const point of HUB) {
      ray.origin.copy(b.eye);
      ray.direction.copy(point).sub(b.eye).normalize();
      if (BEFORE.some((box) => ray.intersectBox(box, hit) && hit.distanceTo(b.eye) < point.distanceTo(b.eye))) faults.push(`${name}: something stands before the hub in ${chapters[sceneAt(i / STEPS).index].id}`);
    }
  }
  // No jumps: one of 20000 steps is never more than a small part of the way.
  if (most / long > 0.002) faults.push(`${name}: a jump of ${(100 * most / long).toFixed(2)} % at ${where}`);
  // While a chapter rests, the camera moves by no more than 2 % of the way to its neighbours.
  chapters.forEach(({ id, rest = [1 / 3, 2 / 3] }, i) => {
    const index = (t) => Math.round((spans[i].from + spans[i].size * t) * STEPS);
    const moved = lengths[index(rest[1])] - lengths[index(rest[0])];
    const near = (k) => (k >= 0 && k < chapters.length ? Math.abs(lengths[Math.round(restOf(k) * STEPS)] - lengths[Math.round(restOf(i) * STEPS)]) : 0);
    const share = moved / Math.max(near(i - 1) + near(i + 1), 0.05);
    if (share > 0.03) faults.push(`${name}: ${id} moves by ${(share * 100).toFixed(1)} % while it rests`);
  });
  console.log(name.padEnd(12), `way ${long.toFixed(2)} m, fastest step ${(100 * most / long).toFixed(3)} % at ${chapters[sceneAt(where).index].id}, lowest ${(low * 100).toFixed(1)} cm`);
}
// Always forward, and the same on the way back, because nothing is remembered.
for (let i = 1; i <= STEPS; i++) if (viewAt(i / STEPS) < viewAt((i - 1) / STEPS) - 1e-9) faults.push(`goes back at ${i / STEPS}`);
const there = Array.from({ length: 400 }, (_, i) => JSON.stringify(sceneAt(i / 399)));
const back = Array.from({ length: 400 }, (_, i) => JSON.stringify(sceneAt((399 - i) / 399))).reverse();
if (there.some((each, i) => each !== back[i])) faults.push('not the same on the way back');
// The 32 tiles never jump, rise from the glass and return to it, and stay on the hub.
let before = null;
let last = null;
let fastest = 0;
for (let i = 0; i <= STEPS; i++) {
  const { tiles } = sceneAt(i / STEPS);
  if (!tiles) { if (before && Math.max(...Array.from({ length: COUNT }, (_, k) => before.state[k * 4])) > 0.0003) faults.push(`tiles vanish in the air at ${i / STEPS}`); before = null; last = null; continue; }
  const now = newBuffers();
  placeTiles(tiles, now, 0.00015);
  if (!before && Math.max(...Array.from({ length: COUNT }, (_, k) => now.state[k * 4])) > 0.0003) faults.push(`tiles appear in the air at ${i / STEPS}`);
  for (let k = 0; k < COUNT; k++) {
    const [x, y, w, h] = now.rect.subarray(k * 4, k * 4 + 4);
    if (Math.abs(x) + w / 2 > 0.0776 || Math.abs(y) + h / 2 > 0.0458) faults.push(`tile ${k} leaves the screen at ${i / STEPS}`);
    if (!before) continue;
    const far = Math.hypot(...[0, 1, 2, 3].map((c) => now.rect[k * 4 + c] - before.rect[k * 4 + c]), now.state[k * 4] - before.state[k * 4]);
    fastest = Math.max(fastest, far);
    if (far > 0.0006) faults.push(`tile ${k} jumps ${(far * 1000).toFixed(2)} mm at ${i / STEPS}`);
    // A key that has turned over begins again with the picture it ended with.
    if (tiles.turn && last.b !== tiles.b && last.b !== tiles.a) faults.push(`the keys change their picture without turning at ${i / STEPS}`);
  }
  before = now;
  last = tiles;
}
// Play tour: long enough to read each line, and not longer than people watch.
const words = { deck: [9, 8, 11], display: [8, 7, 5], panel: [9, 9, 5] };
let all = 0;
for (let i = indexOf('deck'); i <= indexOf('panel'); i++) {
  const { id, beats, text } = chapters[i];
  const seconds = beats.map(() => 0);
  let whole = 0;
  for (let k = 0; k < 4000; k++) {
    const at = (k + 0.5) / 4000;
    const time = (spans[i].size / 4000) * total / pace;
    whole += time;
    if (at > text[0] && at < text[1]) seconds[beats.findLastIndex((from) => at >= from)] += time;
  }
  all += whole;
  seconds.forEach((time, k) => { if (time < 1 + words[id][k] / 4) faults.push(`the tour leaves ${time.toFixed(1)} s for line ${k + 1} of ${id}`); });
  console.log(`tour, ${id}: ${whole.toFixed(1)} s, lines ${seconds.map((time) => time.toFixed(1)).join(', ')} s`);
}
if (all > 60) faults.push(`the tour takes ${all.toFixed(0)} s`);
console.log(`tiles: fastest step ${(fastest * 1000).toFixed(3)} mm`);
console.log(faults.length ? [...new Set(faults)].slice(0, 20).join('\n') : 'no faults');
process.exitCode = faults.length ? 1 : 0;
