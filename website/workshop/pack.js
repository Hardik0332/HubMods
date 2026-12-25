// Turns the models into raw files for bake.mjs: joins what never moves, lays the textures on in
// their real size.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { materials } from './materials.js';
import { PLACES, SCALES, TURNS, parts as make } from './models/setup.js';
import { boxed, group } from './shape.js';

// These keep their names, because the website moves them, lights them or draws on them.
const KEEP = [/^hub_(screen|screen_edge|glass|base)$/, /^monitor_(screen|glass|light)$/, /^case_(glass_|light$)/, /^lamp_light$/, /^keyboard_print$/, /^desk_(top|mat)$/, /^(wall|floor)$/, /^wall_strip_/, /_glow(_|$)/, /^(desk|side)_strip$/, /^bulb_glass$/, /^side_top$/, /^device_screen_/];
const TURNING = [/^case_fan_\d\d$/, /^card_fan_\d$/];
/** Their light is a picture of its own. */
const LIT = ['desk_top', 'desk_mat', 'wall', 'floor', 'side_top'];
const fits = (rules, name) => rules.some((rule) => rule.test(name));

function shape(each, place) {
  let made = each.geometry.clone().applyMatrix4(place);
  const { map, normalMap, clearcoatRoughnessMap, roughnessMap, userData } = each.material;
  for (const extra of Object.keys(made.attributes)) if (!['position', 'normal', 'uv'].includes(extra)) made.deleteAttribute(extra);
  if (LIT.includes(each.name)) {
    // Where it finds its light: the coordinates it was made with, squeezed into 0..1.
    const uv = made.attributes.uv.clone();
    const ends = [0, 1].map((k) => { const all = Array.from({ length: uv.count }, (_, i) => uv.getComponent(i, k)); return [Math.min(...all), Math.max(...all)]; });
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ...[0, 1].map((k) => (uv.getComponent(i, k) - ends[k][0]) / (ends[k][1] - ends[k][0])));
    made.setAttribute('uv1', uv);
  }
  if (!map && !normalMap && !clearcoatRoughnessMap && !roughnessMap) made.deleteAttribute('uv');
  else if (!userData.own && each.name !== 'keyboard_print') made = boxed(made);
  return mergeVertices(made.index ? made.toNonIndexed() : made, 1e-6);
}
function join(meshes, root, name) {
  const back = root.matrixWorld.clone().invert();
  const by = new Map();
  for (const each of meshes) {
    if (!by.has(each.material)) by.set(each.material, []);
    by.get(each.material).push(shape(each, back.clone().multiply(each.matrixWorld)));
  }
  return [...by].map(([material, shapes]) => {
    const made = new THREE.Mesh(shapes.length > 1 ? mergeGeometries(shapes) : shapes[0], material);
    made.name = /fan_\d+$/.test(name) ? `${name}_rotor` : `${name}_${material.name}`;
    return made;
  });
}
function pack(name, root) {
  root.updateMatrixWorld(true);
  const [still, kept] = [[], []];
  (function walk(each) {
    if (fits(TURNING, each.name)) {
      const made = new THREE.Group();
      root.matrixWorld.clone().invert().multiply(each.matrixWorld).decompose(made.position, made.quaternion, made.scale);
      made.name = each.name;
      const inside = [];
      each.traverse((part) => part.isMesh && inside.push(part));
      made.add(...join(inside, each, each.name));
      return kept.push(made);
    }
    if (each.isMesh && fits(KEEP, each.name)) {
      const made = new THREE.Mesh(shape(each, root.matrixWorld.clone().invert().multiply(each.matrixWorld)), each.material);
      made.name = each.name;
      return kept.push(made);
    }
    if (each.isMesh) still.push(each);
    each.children.forEach(walk);
  })(root);
  const made = group(name, join(still, root, name), kept);
  return made;
}

window.pack = async () => {
  const all = await make(await materials());
  const packed = {};
  for (const [name, part] of Object.entries(all)) {
    const made = packed[name] = name === 'plant' ? group('plant', part) : pack(name, part);
    made.position.set(...(PLACES[name] ?? [0, 0, 0]));
    made.rotation.y = TURNS[name] ?? 0;
    made.scale.setScalar(SCALES[name] ?? 1);
  }
  const later = ['side', 'devices']; // loaded after everything else
  const files = { hub: packed.hub, setup: group('setup', Object.entries(packed).filter(([name]) => name !== 'hub' && !later.includes(name)).map(([, made]) => made)), devices: group('later', later.map((name) => packed[name])) };
  const done = {};
  for (const [name, made] of Object.entries(files)) {
    const bytes = new Uint8Array(await new GLTFExporter().parseAsync(made, { binary: true, onlyVisible: false, maxTextureSize: 2048 }));
    done[name] = URL.createObjectURL(new Blob([bytes]));
  }
  return done;
};
window.ready = true;
