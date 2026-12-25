// Follows the light once, stores it in the models and writes them for the web: node bake.mjs [phone] [draft]
//
// Each corner gets four numbers (_LIGHT): the light of the room, what other things throw back of the
// sun (its own light and its shadows are drawn live: experience/materials/sun.js), the light of the
// small lamps, and that of the monitor. So the website can still change each of them. The desk, mat, wall and
// floor get pictures of the first three instead (public/textures/light-*.webp), found by
// TEXCOORD_1, and share one picture for the monitor's light: red is the desk, green the mat, blue
// the wall. Stored is the square root of value / RANGE.
import fs from 'node:fs';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, mergeDocuments, prune, simplifyPrimitive, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { ACROSS, PANES, PLACES, SPLIT, UP, WAY } from '../experience/materials/sun.js';

const PHONE = process.argv.includes('phone');
const DRAFT = process.argv.includes('draft'); // a quick look: fewer directions, coarser pictures
const RANGE = [1.25, 0.6, 2.5, 1.25];
// How much light a surface gives back. Textures are not looked at.
const SHINE = { oak: 0.19, walnut: 0.14, linen: 0.06, wall: 0.5, leaf: 0.12, leaf_light: 0.25, floor: 0.28, fabric: 0.45, board: 0.03, black: 0.03, leather: 0.03, braid: 0.02, screen: 0.02, black_glass: 0.02, potted_plant_04: 0.2, potted_plant_04_leaves: 0.12 };
const PICTURES = { desk_top: [1024, 448], desk_mat: [384, 152], wall: [704, 248], floor: [256, 136], side_top: [1024, 168] };
const NO_SHADOW = /case_glass|_screen|_print$|_rotor$|^lamp_light$|^case_light$|^bulb_glass$|_glow(_|$)/;

const began = Date.now();
const say = (...words) => console.log(((Date.now() - began) / 1000).toFixed(1).padStart(5), 's', ...words);
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const files = Object.fromEntries(await Promise.all(['hub', 'setup', 'devices'].map(async (name) => {
  const document = await io.read(`out/raw/${name}.glb`);
  // The devices are made of the same materials as the desk. The website lends them its pictures by name.
  if (name === 'devices') for (const each of document.getRoot().listTextures()) each.dispose();
  document.setLogger(new Logger(Logger.Verbosity.ERROR));
  return [name, document];
})));

const parts = []; // everything that can be seen, with its place in the world
for (const [file, document] of Object.entries(files)) {
  const done = new Set();
  for (const node of document.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    for (const primitive of node.getMesh().listPrimitives()) {
      if (!PHONE && !done.has(primitive) && !/^hub_|screen|glass|^wall|^floor|^desk_|keycap|leaves|_glow|slats|walnut/.test(node.getName())) simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: 0.72, error: 0.0009, lockBorder: false });
      if (PHONE && !done.has(primitive)) {
        const name = node.getName();
        const share = /^wall_strip|leaves/.test(name) ? 0.8 : /^hub_(chalk|glass|base)$/.test(name) ? 0.6 : /screen|glass|^wall|^floor|^desk_/.test(name) ? 1 : /keycap/.test(name) ? 0.8 : 0.34;
        if (share < 1) simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: share, error: 0.004, lockBorder: false });
      }
      // Fans share their shape, but not their light.
      const own = done.has(primitive) || primitive.listParents().filter((each) => each.propertyType === 'Mesh').length > 1;
      done.add(primitive);
      let chain = node;
      const names = [];
      while (chain) { names.push(chain.getName()); chain = chain.getParentNode?.() ?? null; }
      parts.push({ file, node, primitive, own, name: node.getName(), names, inside: names.includes('pc'), material: primitive.getMaterial()?.getName() ?? '', matrix: new THREE.Matrix4().fromArray(node.getWorldMatrix()) });
    }
  }
}
const world = ({ primitive, matrix }) => {
  const [p, n, i, uv] = [primitive.getAttribute('POSITION'), primitive.getAttribute('NORMAL'), primitive.getIndices(), primitive.getAttribute('TEXCOORD_1')];
  const [v, turn] = [new THREE.Vector3(), new THREE.Matrix3().getNormalMatrix(matrix)];
  const all = (from, act) => { const made = new Float32Array(from.getCount() * 3); for (let k = 0; k < from.getCount(); k++) act(v.fromArray(from.getElement(k, []))).toArray(made, k * 3); return made; };
  return { p: all(p, (each) => each.applyMatrix4(matrix)), n: all(n, (each) => each.applyMatrix3(turn).normalize()), i: i.getArray(), uv };
};
for (const part of parts) Object.assign(part, world(part));

// Texture coordinates in metres are numbers with a point, which take the most room of all. Moved to where
// they all have the same size, and rounded to an eighth of a millimetre, half of their bytes are zero.
const tidy = new Set();
for (const { primitive, node } of parts) {
  const uv = primitive.getAttribute('TEXCOORD_0');
  if (!uv || tidy.has(uv) || /_screen|print|potted/.test(node.getName())) continue;
  tidy.add(uv);
  const array = Float32Array.from(uv.getArray());
  if (uv.getNormalized() || array.every((v) => v >= 0 && v <= 1)) continue;
  const base = [0, 1].map((k) => { let least = Infinity; for (let i = k; i < array.length; i += 2) least = Math.min(least, array[i]); return least < -4 ? 0 : 4; });
  uv.setArray(array.map((v, i) => Math.round((v + base[i % 2]) * 8192) / 8192));
}

// What throws shadows and gives light back.
const solid = parts.filter(({ name }) => !NO_SHADOW.test(name));
const corners = solid.reduce((sum, { i }) => sum + i.length, 0);
const positions = new Float32Array(new SharedArrayBuffer(corners * 12));
const albedo = new Float32Array(new SharedArrayBuffer((corners / 3) * 4));
let at = 0;
for (const { p, i, material, primitive } of solid) {
  const [r, g, b] = primitive.getMaterial().getBaseColorFactor();
  const shine = SHINE[material] ?? Math.min(0.7, 0.2126 * r + 0.7152 * g + 0.0722 * b);
  for (let k = 0; k < i.length; k++) {
    positions.set(p.subarray(i[k] * 3, i[k] * 3 + 3), at * 3);
    if (at % 3 === 0) albedo[at / 3] = shine;
    at++;
  }
}

// Points: x, y, z, the way they face, and whether they are in the PC.
const list = [];
const jobs = [];
for (const part of parts) {
  if (PICTURES[part.name]) {
    const [wide, high] = PICTURES[part.name].map((each) => (PHONE || DRAFT ? each >> 1 : each));
    const where = new Int32Array(wide * high).fill(-1);
    const first = list.length / 7;
    let count = 0;
    // Where the edge behind shares its place with the top, the top wins.
    const order = Array.from({ length: part.i.length / 3 }, (_, k) => k * 3).sort((a, b) => part.n[part.i[b] * 3 + 1] - part.n[part.i[a] * 3 + 1]);
    for (const k of order) {
      const [a, b, c] = [0, 1, 2].map((m) => part.i[k + m]);
      const uv = [a, b, c].map((m) => part.uv.getElement(m, []));
      const [ax, ay, bx, by, cx, cy] = uv.flatMap(([u, v]) => [u * wide, v * high]);
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9 || (/^desk_/.test(part.name) && part.n[a * 3 + 1] < -0.5)) continue; // not the underside
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5)); y < Math.min(high, Math.max(ay, by, cy) + 0.5); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)); x < Math.min(wide, Math.max(ax, bx, cx) + 0.5); x++) {
          const [qx, qy] = [x + 0.5, y + 0.5];
          const v = ((qx - ax) * (cy - ay) - (cx - ax) * (qy - ay)) / area;
          const w = ((bx - ax) * (qy - ay) - (qx - ax) * (by - ay)) / area;
          const u = 1 - v - w;
          if (Math.min(u, v, w) < -0.001 || where[y * wide + x] >= 0) continue;
          where[y * wide + x] = first + count++;
          for (const from of [part.p, part.n]) for (let m = 0; m < 3; m++) list.push(from[a * 3 + m] * u + from[b * 3 + m] * v + from[c * 3 + m] * w);
          list.push(0);
        }
      }
    }
    jobs.push({ part, wide, high, where });
  } else if (part.material !== 'lamp_light' && part.material !== 'glow' && part.material !== 'bulb_glass') {
    jobs.push({ part, first: list.length / 7, count: part.p.length / 3 });
    for (let k = 0; k < part.p.length; k += 3) list.push(...part.p.subarray(k, k + 3), ...part.n.subarray(k, k + 3), part.inside ? 1 : 0);
  }
}
const points = new Float32Array(new SharedArrayBuffer(list.length * 4));
points.set(list);
const out = new Float32Array(new SharedArrayBuffer((points.length / 7) * 16));
say(corners / 3, 'triangles,', points.length / 7, 'points');

// The lamps, as small squares of light.
function square(middle, way, wide, high, across, up, power) {
  const side = new THREE.Vector3(0, 1, 0).cross(way);
  if (side.length() < 0.01) side.set(1, 0, 0);
  side.normalize();
  const top = way.clone().cross(side);
  const spots = [];
  for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) spots.push(new THREE.Vector3(...middle).addScaledVector(side, ((i + 0.5) / across - 0.5) * wide).addScaledVector(top, ((j + 0.5) / up - 0.5) * high).toArray());
  return { spots, way: way.toArray(), power };
}
const find = (name) => { const { p } = parts.find((each) => each.name === name); const box = new THREE.Box3().setFromArray(p); return { middle: box.getCenter(new THREE.Vector3()).toArray(), size: box.getSize(new THREE.Vector3()).toArray() }; };
/** A strip of light, along the longest side of a part, and a lamp that shines to all sides. */
const bar = (name, axis, way, power) => { const { middle, size } = find(name); const long = size.reduce((sum, v, i) => sum + v * axis[i], 0); const out = new THREE.Vector3(...way).normalize().toArray(); return { from: middle.map((v, i) => v - (axis[i] * long) / 2 + out[i] * (size[i] / 2 + 0.003)), axis, way: out, long, power }; };
const ball = (name, count, power) => { const { middle, size } = find(name); return { spots: Array.from({ length: count }, (_, i) => middle.map((v, k) => v + ((i + 0.5) / count - 0.5) * size[k] * (size[k] === Math.max(...size) ? 0.8 : 0))), way: [0, 1, 0], ball: true, power }; };
const [lamp, monitor, strip] = ['lamp_light', 'monitor_screen', 'case_light'].map(find);
const lamps = {
  sun: { way: WAY.toArray(), across: ACROSS.toArray(), up: UP.toArray(), places: PLACES.map((each) => each.toArray()), split: SPLIT, panes: PANES },
  // White from edge to edge: the website multiplies it by what the monitor shows.
  monitor: square([0, monitor.middle[1], monitor.middle[2] + 0.02], new THREE.Vector3(0, 0, 1), 0.72, 0.28, 6, 3, 0.16),
  // What shines in the evening: the lamp on the desk, and everything on the wall (models/backdrop.js).
  evening: [
    square(lamp.middle.map((v, i) => (i === 1 ? v - 0.004 : v)), new THREE.Vector3(0, -1, 0), 0.12, 0.12, 3, 3, 0.16),
    ...parts.filter(({ name }) => name.startsWith('wall_strip_')).map(({ name }) => bar(name, [0, 1, 0], [0, 0, 1], 0.055)),
    bar('desk_strip', [1, 0, 0], [0, 0.78, -0.62], 0.03),
    bar('side_strip', [1, 0, 0], [0, 0.92, -0.39], 0.075),
    ...parts.filter(({ name }) => name.startsWith('bulb_glow_')).map(({ name }) => ball(name, 3, 0.017)),
    ...parts.filter(({ name }) => name.startsWith('stick_glow_')).map(({ name }) => ball(name, 3, 0.0042)),
    ball('spring_glow', 3, 0.009), ball('sign_glow', 4, 0.007),
    ...['left', 'right'].map((side) => { const { middle, size } = find(`tiles_glow_${side}`); return square([middle[0], middle[1], middle[2] + 0.012], new THREE.Vector3(0, 0, 1), size[0] * 0.7, size[1] * 0.7, 3, 3, 0.07); }),
  ],
  case: [
    { spots: Array.from({ length: 6 }, (_, i) => [strip.middle[0] + (i / 5 - 0.5) * 0.14, strip.middle[1] - 0.012, strip.middle[2] - 0.02]), way: [0, -1, 0], ball: true, power: 0.034 },
    { spots: Array.from({ length: 4 }, (_, i) => [strip.middle[0] - 0.02, 0.09, -0.24 + i * 0.09]), way: [0, 1, 0], ball: true, power: 0.007 },
  ],
};
const next = new Int32Array(new SharedArrayBuffer(4));
const helpers = Math.max(2, Math.min(18, os.cpus().length - 8)); // leaves some for the user
await Promise.all(Array.from({ length: helpers }, () => new Promise((done, fail) => {
  const worker = new Worker(new URL('rays.js', import.meta.url), { workerData: { positions, albedo, points, out, next, lamps, room: 0.75, directions: DRAFT ? 72 : 144, lift: 0.0016 } });
  worker.on('message', done).on('error', fail);
})));
say('light followed by', helpers, 'workers');

const packed = (value, k) => Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, value / RANGE[k]))));
fs.mkdirSync('../public/models', { recursive: true });
const suffix = PHONE ? '-phone' : '';
const GLOW = PHONE ? [128, 64] : [256, 128];
const glows = [];
await Promise.all(jobs.map(async ({ part, wide, high, where, first, count }) => {
  if (where) {
    // Fills the corners outside, so that nothing dark runs in at the edges.
    for (let round = 0; round < 6; round++) {
      const before = where.slice();
      for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) if (before[y * wide + x] < 0) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = (y + dy) * wide + x + dx; if (x + dx >= 0 && x + dx < wide && before[q] >= 0) where[y * wide + x] = before[q]; }
    }
    const pixels = new Uint8Array(wide * high * 3);
    where.forEach((point, k) => { const row = (high - 1 - Math.floor(k / wide)) * wide + (k % wide); for (let c = 0; c < 3; c++) pixels[row * 3 + c] = point < 0 ? 0 : packed(out[point * 4 + c], c); });
    const which = ['desk_top', 'desk_mat', 'wall'].indexOf(part.name);
    if (which >= 0) {
      const single = new Uint8Array(wide * high);
      where.forEach((point, k) => { single[(high - 1 - Math.floor(k / wide)) * wide + (k % wide)] = point < 0 ? 0 : packed(out[point * 4 + 3], 3); });
      glows[which] = await sharp(single, { raw: { width: wide, height: high, channels: 1 } }).resize(...GLOW, { fit: 'fill' }).blur(0.6).extractChannel(0).raw().toBuffer();
    }
    await sharp(pixels, { raw: { width: wide, height: high, channels: 3 } }).blur(/^(desk|side)/.test(part.name) ? 0.75 : 0.6).webp({ nearLossless: true, quality: 50 }).toFile(`../public/textures/light-${part.name}${suffix}.webp`);
    return;
  }
  const document = files[part.file];
  let values = out.subarray(first * 4, (first + count) * 4);
  if (/_rotor$/.test(part.name)) {
    // It turns, so its light has to be the same all around: the mean of all corners that are as far
    // from the middle and face the same way, seen from there.
    const [p, n] = [part.primitive.getAttribute('POSITION'), part.primitive.getAttribute('NORMAL')];
    const alike = new Map();
    const keys = Array.from({ length: count }, (_, k) => {
      const [[x, y, z], [nx, ny, nz]] = [p.getElement(k, []), n.getElement(k, [])];
      const r = Math.hypot(x, y) || 1e-6;
      const key = [r / 0.009, z / 0.007, (nx * x + ny * y) / r * 2, (ny * x - nx * y) / r * 2, nz * 3].map(Math.round).join();
      const sum = alike.get(key) ?? [0, 0, 0, 0, 0];
      for (let c = 0; c < 4; c++) sum[c] += values[k * 4 + c];
      sum[4]++;
      alike.set(key, sum);
      return key;
    });
    values = values.map((_, k) => { const sum = alike.get(keys[k >> 2]); return sum[k % 4] / sum[4]; });
  }
  const stored = document.createAccessor().setType('VEC4').setNormalized(true).setArray(Uint8Array.from(values, (value, k) => packed(value, k % 4))).setBuffer(document.getRoot().listBuffers()[0]);
  if (part.own) {
    const copy = part.primitive.clone().setAttribute('_LIGHT', stored);
    part.node.setMesh(document.createMesh(part.name).addPrimitive(copy));
  } else part.primitive.setAttribute('_LIGHT', stored);
}));
const together = Buffer.alloc(GLOW[0] * GLOW[1] * 3);
glows.forEach((from, c) => from.forEach((value, k) => { together[k * 3 + c] = value; }));
await sharp(together, { raw: { width: GLOW[0], height: GLOW[1], channels: 3 } }).webp({ nearLossless: true, quality: 40 }).toFile(`../public/textures/light-monitor${suffix}.webp`);
// Both in one file, because they share textures.
mergeDocuments(files.setup, files.hub);
{
  const root = files.setup.getRoot();
  const [scene, ...others] = root.listScenes();
  for (const other of others) { other.listChildren().forEach((each) => scene.addChild(each)); other.dispose(); }
  const [buffer, ...more] = root.listBuffers();
  root.listAccessors().forEach((each) => each.setBuffer(buffer));
  more.forEach((each) => each.dispose());
}
await Promise.all([['setup', files.setup], ['devices', files.devices]].map(async ([name, document]) => {
  // The pictures are known by their materials.
  for (const each of document.getRoot().listMaterials()) for (const slot of ['BaseColor', 'Normal', 'MetallicRoughness']) { const picture = each[`get${slot}Texture`](); if (picture && !picture.getName()) picture.setName(`${each.getName()}_${slot}`); }
  const compress = (limit, quality, pattern) => textureCompress({ encoder: sharp, targetFormat: 'webp', quality, resize: [limit, limit], pattern });
  await document.transform(
    weld(), dedup(), prune({ keepLeaves: true, keepAttributes: true }),
    // Soft pictures with little contrast fall apart into blocks first.
    compress(PHONE ? 512 : 1024, PHONE ? 80 : 86, /wall|leather/),
    compress(PHONE ? 256 : 512, 72, /board/), // seen only through the glass of the PC
    compress(PHONE ? 512 : 2048, PHONE ? 72 : 78, /^(?!.*(wall|leather|board))/),
    meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeTexcoord: 16, quantizeNormal: 9, quantizeGeneric: 8 }),
  );
  const bytes = await io.writeBinary(document);
  fs.writeFileSync(`../public/models/${name}${suffix}.glb`, bytes);
  const pictures = document.getRoot().listTextures().map((each) => [each.getImage().byteLength, each.getSize().join('x'), each.getName() || each.getURI()]).sort((a, b) => b[0] - a[0]);
  say(`${name}${suffix}.glb`, Math.round(bytes.length / 1024), 'KB, of it pictures', Math.round(pictures.reduce((sum, [size]) => sum + size, 0) / 1024), 'KB:', pictures.slice(0, 7).map(([size, shape]) => `${Math.round(size / 1024)} (${shape})`).join(' '));
}));
