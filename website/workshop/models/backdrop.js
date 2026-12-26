// The wall behind the desk: two panels of wooden slats with strips of light between them, two shelves
// that are not alike, hanging bulbs, a trailing plant, light tiles, a sign, two sticks of light on the
// desk, and what people keep there.
//
// Everything called *_glow, and the strips, is a lamp: bake.mjs follows its light, and the website
// switches it on in the evening.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SIDE } from '/experience/row.js';
import { geometry, group, mesh, mm, rod, slab, surface, tube, turned } from '../shape.js';

const WALL = -0.47;
const FLOOR = -0.735;
/** How high the right shelf is: lower than the left one. */
const SHELF = 0.63;
/** The left panel has all its slats, the right one fewer: nobody's wall is the same on both sides. */
export const PANEL = { from: 0.55, slats: 16, right: 11, slat: mm(27), gap: mm(13), deep: mm(22), high: 0.735, lit: [1, 4, 7, 10, 13] };
const count = (side) => (side < 0 ? PANEL.slats : PANEL.right);
const wideOf = (side) => count(side) * (PANEL.slat + PANEL.gap) - PANEL.gap;
const middleOf = (side) => side * (PANEL.from + wideOf(side) / 2);
const MIDDLE = -middleOf(-1);

/** The same numbers every time. */
function dice(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

/** An upright board with broken edges. Its grain runs along it, and each one is another piece of wood. */
function board(w, h, d, seed) {
  const c = mm(1.5);
  const line = [[-w / 2, 0, -1, 0], [-w / 2, d - c, -1, 0], [-w / 2 + c, d, 0, 1], [w / 2 - c, d, 0, 1], [w / 2, d - c, 1, 0], [w / 2, 0, 1, 0]];
  const rows = Math.round(h / 0.05);
  const [positions, normals, uvs, index] = [[], [], [], []];
  const random = dice(seed);
  const [along, across] = [random(), random()];
  for (let j = 0; j <= rows; j++) line.forEach(([x, z, nx, nz], i) => {
    positions.push(x, (h * j) / rows, z);
    normals.push(nx, 0, nz);
    uvs.push(along + (h * j) / rows, across + (i / 5) * (w + 2 * d));
    if (i < 5 && j < rows) { const a = j * 6 + i; index.push(a, a + 1, a + 7, a, a + 7, a + 6); }
  });
  return geometry(positions, normals, uvs, index);
}

function panel(m, side) {
  const name = side < 0 ? 'left' : 'right';
  const [wide, middle] = [wideOf(side), middleOf(side)];
  const place = (i) => middle + (i - (count(side) - 1) / 2) * (PANEL.slat + PANEL.gap);
  const tall = (side < 0 ? PANEL.high : SHELF - mm(33)) - FLOOR; // up to the shelf
  const slats = Array.from({ length: count(side) }, (_, i) => board(PANEL.slat, tall, PANEL.deep, (i + 3) * 7919 + (side > 0 ? 104729 : 0)).translate(place(i), FLOOR, WALL + mm(5)));
  const strips = PANEL.lit.filter((i) => i < count(side) - 1).map((i, k) => mesh(`wall_strip_${name}_${k + 1}`, slab({ w: PANEL.gap - mm(3), h: tall - mm(6), d: mm(6), r: mm(2), e: mm(2), back: 0, corner: 2, edge: 2, columns: 1, grid: 0.06 }), m.light_amber, [(place(i) + place(i + 1)) / 2, FLOOR + tall / 2, WALL + mm(17)]));
  return group(`panel_${name}`,
    mesh(`panel_back_${name}`, slab({ w: wide, h: tall, d: mm(5), grid: 0.07, corner: 1 }), m.black, [middle, FLOOR + tall / 2, WALL + mm(2.6)]),
    mesh(`panel_slats_${name}`, mergeGeometries(slats), m.walnut), strips);
}

/** `long` is how far it reaches around its middle at `x`, `top` the height of what stands on it. */
function shelf(m, side, x, long, top) {
  const [w, d, h, y] = [long, mm(165), mm(32), top - mm(16)];
  const name = side < 0 ? 'left' : 'right';
  // A plate that lies: made standing, so that its grain runs along it.
  const plate = slab({ w, h: d, d: h, r: mm(4), e: mm(2), corner: 4, edge: 2, grid: 0.045 }).rotateX(-Math.PI / 2);
  const uv = plate.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w + (side > 0 ? 0.4 : 0), uv.getY(i) * d + 0.13);
  const irons = [-1, 1].map((k) => group(`shelf_iron_${name}_${k}`,
    mesh('iron_arm', slab({ w: mm(16), h: d - mm(30), d: mm(5), r: mm(2), e: mm(1), corner: 2, edge: 2, grid: 0.04 }), m.black, [x + k * w * 0.36, y - h / 2 - mm(2.5), WALL + mm(22) + (d - mm(30)) / 2], [-Math.PI / 2, 0, 0]),
    mesh('iron_back', slab({ w: mm(16), h: mm(90), d: mm(5), r: mm(2), e: mm(1), corner: 2, edge: 2, grid: 0.04 }), m.black, [x + k * w * 0.36, y - h / 2 - mm(45), WALL + PANEL.deep + mm(8)])));
  return group(`shelf_${name}`, mesh(`shelf_plate_${name}`, plate, m.walnut, [x, y, WALL + d / 2 + mm(1)]), irons);
}

/** A bulb with a visible wire, on its cord. `at` is its lower end. */
function bulb(m, [x, y, z], n, long) {
  const [r, neck] = [mm(17), y + long];
  const wire = [];
  const loops = 7;
  for (let i = 0; i <= loops * 2; i++) wire.push([x + (i % 2 ? 1 : -1) * mm(5.5) * Math.cos(i * 1.1), y + mm(18) + ((long - mm(36)) * i) / (loops * 2), z + (i % 2 ? 1 : -1) * mm(5.5) * Math.sin(i * 1.1)]);
  return group(`bulb_${n}`,
    mesh('bulb_glass', turned([[0, 0], [r * 0.5, mm(2)], [r * 0.87, mm(8)], [r, mm(17)], [r, long - mm(28)], [r * 0.8, long - mm(10)], [mm(10), long]], 20), m.bulb_glass, [x, y, z]),
    mesh(`bulb_glow_${n}`, tube(wire, mm(0.8), { along: 90, round: 5 }), m.light_bulb),
    mesh('bulb_socket', turned([[0, 0], [mm(15), 0], [mm(16), mm(3)], [mm(16), mm(26)], [mm(13), mm(36)], [mm(5), mm(44)], [0, mm(44)]], 24), m.black, [x, neck - mm(4), z]),
    mesh('bulb_ring', turned([[mm(16.2), 0], [mm(17), mm(1.5)], [mm(16.2), mm(3)]], 24), m.copper, [x, neck + mm(5), z]),
    mesh('bulb_cord', new THREE.CylinderGeometry(mm(2.2), mm(2.2), 2.6 - neck, 6, 12), m.rubber, [x, neck + (2.6 - neck) / 2, z]));
}

/** One leaf: a heart that is folded along its middle, with a soft wave in its edge. Its stem is at 0,
 *  its tip at +y. The texture is laid on as textures.py drew it. */
function leaf(size, fold, curl, wave) {
  const [rows, across] = [6, 4];
  const [positions, uvs, index] = [[], [], []];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= across; i++) {
    const [t, s] = [j / rows, (i / across) * 2 - 1];
    const x = s * 0.47 * Math.max(0, Math.sin(Math.PI * (t ** 0.72 * 0.86 + 0.14))) ** 0.85;
    const y = t * 1.08 - 0.13 * Math.abs(s) ** 1.4 * (1 - t) ** 3;
    const z = -Math.abs(x) * fold - y * y * curl + s * s * 0.045 * Math.sin(t * 9 + wave + (s > 0 ? 2 : 0));
    positions.push(x * size, y * size, z * size);
    uvs.push(x / 1.1 + 0.5, (y + 0.09) / 1.2);
    if (i < across && j < rows) { const a = j * (across + 1) + i; index.push(a, a + 1, a + across + 2, a, a + across + 2, a + across + 1); }
  }
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  made.setIndex(index);
  made.computeVertexNormals();
  made.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return made;
}
/** A shoot that hangs down: `points` is its way, and leaves stand out from it on all sides. */
function shoot(points, seed, into) {
  const random = dice(seed);
  const line = new THREE.CatmullRomCurve3(points.map((each) => new THREE.Vector3(...each)), false, 'centripetal');
  const long = line.getLength();
  into.stems.push(new THREE.TubeGeometry(line, Math.round(long / 0.03), mm(1.3), 4));
  const [at, turn] = [new THREE.Vector3(), new THREE.Matrix4()];
  for (let s = 0.012, i = 0; s < long; s += mm(15) + random() * mm(9), i++) {
    line.getPointAt(Math.min(1, s / long), at);
    const size = (mm(27) + random() * mm(13)) * (1 - 0.4 * (s / long));
    // To the left and right in turn, towards the room, and hanging.
    const way = new THREE.Vector3((i % 2 ? 1 : -1) * (0.45 + random() * 0.7), -0.55 - random() * 0.6, 0.15 + random() * 0.5).normalize();
    const face = new THREE.Vector3((random() - 0.5) * 0.9, 0.35 + random() * 0.4, 1).normalize();
    const across = way.clone().cross(face).normalize();
    turn.makeBasis(across, way, across.clone().cross(way)).setPosition(at.clone().addScaledVector(way, mm(6)));
    into[random() < 0.34 ? 'light' : 'dark'].push(leaf(size, 0.25 + random() * 0.3, 0.1 + random() * 0.3, random() * 6).applyMatrix4(turn));
  }
}
function plants(m) {
  const into = { stems: [], dark: [], light: [] };
  const y = PANEL.high + mm(33);
  const pots = [[-PANEL.from - 0.15, 11]].map(([x, seed], k) => {
    const z = WALL + mm(95);
    const random = dice(seed * 977);
    const side = Math.sign(x);
    for (let i = 0; i < 5; i++) {
      const [dx, down] = [(i - 2) * mm(24) - side * mm(10), [0.2, 0.42, 0.29, 0.52, 0.16][(i + k * 2) % 5]];
      const wave = () => (random() - 0.5) * mm(36);
      shoot([[x, y + mm(62), z], [x + dx * 0.6, y + mm(82), z + mm(38)], [x + dx, y + mm(30), z + mm(86)], [x + dx * 1.15 + wave() * 0.3, y - mm(60), z + mm(92)], [x + dx * 1.2 + wave(), y - down * 0.6, z + mm(84)], [x + dx * 1.2 + wave(), y - down, z + mm(80)]], seed * 100 + i * 13 + 1, into);
    }
    for (let i = 0; i < 4; i++) { const a = random() * 6.3; shoot([[x, y + mm(55), z], [x + Math.cos(a) * mm(30), y + mm(95), z + Math.sin(a) * mm(24)], [x + Math.cos(a) * mm(62), y + mm(92), z + Math.sin(a) * mm(40)]], seed * 31 + i * 7 + 5, into); }
    return mesh(`plant_pot_${k}`, turned([[0, 0], [mm(34), 0], [mm(37), mm(3)], [mm(44), mm(66)], [mm(41), mm(67)], [mm(38), mm(56)], [0, mm(55)]], 32), m.white, [x, y, z]);
  });
  return group('plants', pots, mesh('plant_stems', mergeGeometries(into.stems), m.stem), mesh('plant_leaves', mergeGeometries(into.dark), m.leaf), mesh('plant_leaves_light', mergeGeometries(into.light), m.leaf_light));
}

/** Light tiles: triangles that lie side by side. */
function tiles(m) {
  const side = 0.155;
  const high = (side * Math.sqrt(3)) / 2;
  const corner = new THREE.Shape([[-side / 2, -high / 3], [side / 2, -high / 3], [0, (2 * high) / 3]].map(([x, y]) => new THREE.Vector2(x * 0.88, y * 0.88)));
  const one = new THREE.ExtrudeGeometry(corner, { depth: mm(5), bevelEnabled: true, bevelThickness: mm(1.5), bevelSize: mm(1.5), bevelSegments: 2 });
  const place = (cells, x, y) => cells.map(([i, j]) => { const up = (i + j) % 2 === 0; return one.clone().rotateZ(up ? 0 : Math.PI).translate(x + (i * side) / 2, y + j * high + (up ? 0 : high / 3), WALL + mm(1.6)); });
  const left = place([[1, 0], [2, 0], [3, 0], [1, 1], [2, 1], [3, 1], [5, 1], [4, 2], [5, 2], [6, 2], [3, 2], [6, 1], [5, 3], [0, 2], [2, 3]], -1.95, 0.17);
  return group('tiles', mesh('tiles_glow_left', mergeGeometries(left), m.light_white));
}

/** The sign: a small display on its foot, with keys. */
function sign(m) {
  const round = (w, h, r, x = 0, y = 0) => {
    const line = new THREE.CurvePath();
    const p = (a, b) => new THREE.Vector3(x + a, y + b, 0);
    const [a, b] = [w / 2, h / 2];
    for (const [from, corner, to] of [[p(-a + r, b), p(a, b), p(a, b - r)], [p(a, -b + r), p(a, -b), p(a - r, -b)], [p(-a + r, -b), p(-a, -b), p(-a, -b + r)], [p(-a, b - r), p(-a, b), p(-a + r, b)]]) {
      if (line.curves.length) line.add(new THREE.LineCurve3(line.curves.at(-1).getPoint(1), from));
      else line.add(new THREE.LineCurve3(p(-a + r, b), p(a - r, b)));
      const start = line.curves.length === 1 ? p(a - r, b) : from;
      line.add(new THREE.QuadraticBezierCurve3(start, corner, to));
    }
    return line;
  };
  const [thin, thick] = [mm(2), mm(3)];
  const keys = [0, 1].flatMap((j) => [0, 1, 2, 3].map((i) => new THREE.TubeGeometry(round(mm(24), mm(24), mm(5), (i - 1.5) * mm(37), (0.5 - j) * mm(37)), 24, thin, 6)));
  const shape = [new THREE.TubeGeometry(round(mm(188), mm(114), mm(20)), 72, thick, 7), tube([[mm(-62), mm(-70), 0], [mm(-40), mm(-80), 0], [0, mm(-84), 0], [mm(40), mm(-80), 0], [mm(62), mm(-70), 0]], thick, { along: 24, round: 7 }), ...keys].map((each) => { each.deleteAttribute('uv'); return each.toNonIndexed(); });
  const [x, y, z] = [1.06, PANEL.high + mm(120), WALL + mm(20)];
  const pins = [[-80, 57], [80, 57], [-80, -57], [80, -57]].map(([a, b], i) => mesh(`sign_pin_${i}`, rod(mm(3), mm(20), 10), m.aluminium, [x + mm(a), y + mm(b), WALL + mm(10)], [Math.PI / 2, 0, 0]));
  return group('sign', mesh('sign_glow', mergeGeometries(shape), m.light_sign, [x, y, z]), pins);
}

/** Books side by side, from `left` on. The last number is how far one leans. */
const books = (m, all, left, y, z) => {
  let at = left;
  return all.map(([material, w, h, d, lean = 0], i) => {
    const made = mesh(`book_${i}`, slab({ w: mm(w), h: mm(h), d: mm(d), r: mm(3), e: mm(1), corner: 2, edge: 2, grid: 0.05 }), m[material], [at + mm(w) / 2 + Math.sin(Math.abs(lean)) * mm(h) / 2, y + (mm(h) / 2) * Math.cos(lean) + (mm(w) / 2) * Math.sin(Math.abs(lean)), z + mm((i * 7) % 5)], [0, 0, lean]);
    at += mm(w + 1.5);
    return made;
  });
};
/** What stands on the left shelf: a lamp like a spring, and a few books, one of them leaning. */
function things(m) {
  const y = PANEL.high + mm(33);
  const [x, z] = [-MIDDLE - mm(10), WALL + mm(88)];
  const spring = Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * 2 * Math.PI * 2.6; const r = mm(30) - mm(5) * (i / 40); return [x + Math.cos(a) * r, y + mm(18) + (mm(170) * i) / 40, z + Math.sin(a) * r]; });
  const row = books(m, [['keycap', 24, 176, 122], ['black', 31, 188, 128], ['cloth_green', 19, 170, 118], ['card', 27, 182, 124], ['graphite_soft', 22, 164, 120, 0.2]], -MIDDLE - mm(262), y, z + mm(4));
  return group('things',
    mesh('spring_foot', turned([[0, 0], [mm(38), 0], [mm(39), mm(2)], [mm(39), mm(12)], [mm(37), mm(14)], [0, mm(14)]], 36), m.black, [x, y, z]),
    mesh('spring_glow', tube(spring, mm(4.2), { along: 110, round: 7 }), m.light_white), row);
}

/** What stands on the right shelf: a framed photograph that leans on the wall, two books that lie, and a small camera. */
function keepsakes(m) {
  const [x, y, z] = [PANEL.from + 0.2, SHELF, WALL + mm(70)];
  const frame = group('frame',
    mesh('frame_wood', slab({ w: mm(236), h: mm(186), d: mm(16), r: mm(2), e: mm(1.5), corner: 2, edge: 2, grid: 0.05 }), m.black),
    mesh('frame_paper', slab({ w: mm(212), h: mm(162), d: mm(1), r: mm(1), corner: 1, grid: 0.05 }), m.paper, [0, 0, mm(8.2)]),
    mesh('frame_print', new THREE.PlaneGeometry(mm(164), mm(114)), m.print, [0, 0, mm(8.9)]));
  frame.position.set(x - mm(40), y + mm(93), z - mm(18));
  frame.rotation.x = -0.12;
  const lying = [['card', 168, 26, 118, 0.12], ['keycap', 150, 20, 104, -0.08]].map(([material, w, h, d, turn], i) => mesh(`lying_${i}`, slab({ w: mm(w), h: mm(h), d: mm(d), r: mm(3), e: mm(1), corner: 2, edge: 2, grid: 0.05 }), m[material], [x + mm(170), y + mm(i ? 36 : 13), z + mm(18)], [0, turn, 0]));
  const camera = group('camera',
    mesh('camera_body', slab({ w: mm(118), h: mm(66), d: mm(36), r: mm(9), e: mm(3), corner: 6, edge: 3 }), m.black, [0, mm(33), 0]),
    mesh('camera_top', slab({ w: mm(116), h: mm(14), d: mm(34), r: mm(5), e: mm(2), corner: 5, edge: 3 }), m.aluminium, [0, mm(70), 0]),
    mesh('camera_lens', turned([[0, 0], [mm(27), 0], [mm(28), mm(2)], [mm(28), mm(24)], [mm(25), mm(27)], [mm(20), mm(23)], [0, mm(21)]], 36), m.black, [mm(-4), mm(34), mm(17)], [Math.PI / 2, 0, 0]),
    mesh('camera_dial', turned([[0, 0], [mm(9), 0], [mm(9), mm(6)], [0, mm(6)]], 24), m.aluminium, [mm(38), mm(76), 0]));
  camera.position.set(x + mm(172), y + mm(46), z + mm(20));
  camera.rotation.y = -0.3;
  return group('keepsakes', frame, lying, camera);
}

/** Two notes stuck to the wall beside the monitor, written by hand, their lower edges curling. */
function notes(m) {
  const lines = (n) => mergeGeometries(Array.from({ length: n }, (_, i) => tube(Array.from({ length: 9 }, (_, k) => [mm(-26 + k * (6.4 - (i === n - 1 ? 2.4 : 0))), mm(17 - i * 12) + Math.sin(k * 2.3 + i * 5) * mm(1.6), mm(0.9)]), mm(0.45), { along: 24, round: 3 })));
  return group('notes', [[0.492, 0.4, 0.05, 4], [0.503, 0.305, -0.08, 3]].map(([x, y, turn, n], i) => {
    const sheet = surface((u, v) => [(u - 0.5) * mm(74), (v - 0.5) * mm(74), mm(0.4) + (1 - v) ** 3 * mm(9 + i * 5)], 6, 10, { size: [0.074, 0.074] });
    const made = group(`note_${i}`, mesh(`note_sheet_${i}`, sheet, m.note), mesh(`note_ink_${i}`, lines(n), m.ink));
    made.position.set(x, y, WALL + mm(0.8));
    made.rotation.z = turn;
    return made;
  }));
}

/** Sticks of light with a wooden handle. They lie on the desk, behind the hub. */
function sticks(m) {
  return group('sticks', [[-0.255, -0.2, 0.42], [0.225, -0.245, -0.5]].map(([x, z, turn], i) => {
    const handle = turned([[0, 0], [mm(9), 0], [mm(11), mm(2)], [mm(11), mm(108)], [mm(9.5), mm(112)], [0, mm(112)]], 20);
    const uv = handle.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getY(k) * 0.112 + i * 0.3, uv.getX(k) * 0.07);
    const made = group(`stick_${i + 1}`, mesh('stick_handle', handle, m.walnut), mesh(`stick_glow_${i + 1}`, turned([[mm(9.6), 0], [mm(10.4), mm(2)], [mm(10.4), mm(96)], [mm(8), mm(104)], [0, mm(107)]], 20), m.light_white, [0, mm(112), 0]));
    made.position.set(x, mm(11.2), z);
    made.rotation.set(0, turn, Math.PI / 2 * (i ? -1 : 1));
    return made;
  }));
}

export const backdrop = (m) => group('backdrop', [-1, 1].map((side) => panel(m, side)),
  shelf(m, -1, -MIDDLE, wideOf(-1) + mm(50), PANEL.high + mm(33)), shelf(m, 1, PANEL.from + 0.23, 0.52, SHELF),
  bulb(m, [-0.565, 0.585, WALL + mm(130)], 1, mm(120)), bulb(m, [-1.28, 0.7, WALL + mm(150)], 2, mm(120)),
  plants(m), tiles(m), sign(m), things(m), keepsakes(m), notes(m), sticks(m),
  // Lies behind the desk and shines up the wall.
  mesh('desk_strip', slab({ w: 1.02, h: mm(9), d: mm(9), r: mm(3), e: mm(1), corner: 2, edge: 1, grid: 0.05 }), m.light_amber, [0, mm(-3), WALL + mm(48)]),
  // The same behind the sideboard.
  mesh('side_strip', slab({ w: SIDE.wide - 0.3, h: mm(9), d: mm(9), r: mm(3), e: mm(1), corner: 2, edge: 1, grid: 0.08 }), m.light_amber, [SIDE.x, mm(-3), WALL + mm(18)]));
