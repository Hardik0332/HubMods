// Keyboard, mouse, headphones, mat and table top, and what somebody has left on it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { group, measured, mesh, mm, rod, slab, surface, tube, turned } from '../shape.js';

const FLAT = -Math.PI / 2;

/** Rows of a 75 % keyboard: [text, width in units, dark?]. */
export const KEYS = [
  [['esc', 1, 1], ...'F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12'.split(' ').map((k, i) => [k, 1, i >= 4 && i < 8 ? 1 : 0]), ['prt', 1, 1], ['del', 1, 1], ['', 1, 1]],
  [...'` 1 2 3 4 5 6 7 8 9 0 - ='.split(' ').map((k) => [k, 1]), ['back', 2, 1], ['home', 1, 1]],
  [['tab', 1.5, 1], ...'Q W E R T Y U I O P [ ]'.split(' ').map((k) => [k, 1]), ['\\', 1.5, 1], ['end', 1, 1]],
  [['caps', 1.75, 1], ...'A S D F G H J K L ; \''.split(' ').map((k) => [k, 1]), ['enter', 2.25, 1], ['pg↑', 1, 1]],
  [['shift', 2.25, 1], ...'Z X C V B N M , . /'.split(' ').map((k) => [k, 1]), ['shift', 1.75, 1], ['↑', 1], ['pg↓', 1, 1]],
  [['ctrl', 1.25, 1], ['win', 1.25, 1], ['alt', 1.25, 1], ['', 6.25], ['alt', 1, 1], ['fn', 1, 1], ['ctrl', 1, 1], ['←', 1], ['↓', 1], ['→', 1]],
];

export function keyboard(m) {
  const [unit, gap, rows] = [mm(19), mm(2), KEYS.length];
  const [wide, deep] = [16 * unit + mm(8), rows * unit + mm(10)];
  const letters = document.createElement('canvas');
  [letters.width, letters.height] = [2048, 1024];
  const pen = letters.getContext('2d');
  pen.clearRect(0, 0, 2048, 1024);
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  const [caps, prints] = [{ light: [], dark: [] }, []];
  let cell = 0;
  KEYS.forEach((row, r) => {
    let left = -8 * unit;
    row.forEach(([text, units, dark]) => {
      const size = units * unit - gap;
      const x = left + (units * unit) / 2;
      const z = (r - (rows - 1) / 2) * unit;
      const cap = slab({ w: size, h: unit - gap, d: mm(4.4), r: mm(2.6), e: mm(0.9), back: 0, corner: 5, edge: 3, taper: 0.07 });
      cap.rotateX(FLAT).translate(x, mm(12.2), z);
      caps[dark ? 'dark' : 'light'].push(cap);
      if (text) {
        const [cx, cy] = [(cell % 16) * 128 + 64, Math.floor(cell / 16) * 128 + 64];
        cell++;
        pen.fillStyle = dark ? '#f2f1ee' : '#3a3b3e';
        pen.font = `500 ${text.length > 2 ? 38 : text.length > 1 ? 50 : 62}px "Segoe UI", sans-serif`;
        pen.fillText(text, cx, cy);
        const print = new THREE.PlaneGeometry(mm(12), mm(12)).rotateX(FLAT).translate(x, mm(14.47), z);
        const uv = print.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx - 64 + uv.getX(i) * 128) / 2048, 1 - (cy + 64 - uv.getY(i) * 128) / 1024);
        prints.push(print);
      }
      left += units * unit;
    });
  });
  const ink = new THREE.CanvasTexture(letters);
  ink.colorSpace = THREE.SRGBColorSpace;
  ink.anisotropy = 16;
  const print = new THREE.MeshStandardMaterial({ name: 'key_print', map: ink, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
  const body = group('keyboard_body',
    mesh('keyboard_case', slab({ w: wide, h: deep, d: mm(9), r: mm(7), e: mm(1.6), back: mm(2.5), corner: 10, edge: 5 }), m.aluminium, [0, mm(5.5), 0], [FLAT, 0, 0]),
    mesh('keyboard_plate', slab({ w: 16 * unit + mm(1), h: rows * unit + mm(1), d: mm(0.4), r: mm(4) }), m.black, [0, mm(10.05), 0], [FLAT, 0, 0]),
    mesh('keyboard_keys', mergeGeometries(caps.light), m.keycap),
    mesh('keyboard_keys_dark', mergeGeometries(caps.dark), m.keycap_dark),
    mesh('keyboard_print', mergeGeometries(prints), print),
    mesh('keyboard_knob', turned([[0, 0], [mm(7.4), 0], [mm(7.4), mm(9)], [mm(6.8), mm(9.8)], [0, mm(9.8)]], 40), m.dark_metal, [7.5 * unit, mm(14), -2.5 * unit]));
  body.getObjectByName('keyboard_print').castShadow = false;
  body.rotation.x = THREE.MathUtils.degToRad(3.2);
  body.position.y = mm(3.4);
  const feet = [-1, 1].map((side) => mesh(`keyboard_foot_${side < 0 ? 'left' : 'right'}`, slab({ w: mm(36), h: mm(8), d: mm(6), r: mm(3) }), m.rubber, [side * wide * 0.36, mm(3), -deep * 0.4], [FLAT, 0, 0]));
  return group('keyboard', body, feet);
}

export function mouse(m) {
  const [long, wide, high] = [mm(122), mm(63), mm(39)];
  // Half the width and the height along the mouse, from front (0) to back (1).
  const side = (t) => (wide / 2) * (0.90 + 0.10 * Math.cos((t - 0.72) * 2 * Math.PI)) * Math.min(1, (1 - (2 * t - 1) ** 8)) ** 0.5;
  const back = (t) => high * (0.36 + 0.64 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.60)) ** 1.6) * (1 - Math.max(0, (t - 0.62) / 0.38) ** 2.6) ** 0.62;
  const shell = (from, to, a0, a1, grow = 0) => surface((u, v) => {
    const t = from + (to - from) * v;
    const a = a0 + (a1 - a0) * u;
    const [w, h] = [side(t) + grow, back(t) + grow];
    const [c, s] = [Math.cos(a), Math.max(0, Math.sin(a))];
    return [w * Math.sign(c) * Math.abs(c) ** 0.72, mm(1) + h * s ** 0.62, (t - 0.5) * long];
  }, 32, 32);
  const slit = 0.022;
  return group('mouse',
    mesh('mouse_body', shell(0.002, 0.999, 0, Math.PI, mm(-0.6)), m.black),
    mesh('mouse_shell', shell(0.455, 0.997, 0.03, Math.PI - 0.03), m.graphite_soft),
    mesh('mouse_button_left', shell(0.004, 0.447, Math.PI / 2 + slit, Math.PI - 0.34), m.graphite_soft),
    mesh('mouse_button_right', shell(0.004, 0.447, 0.34, Math.PI / 2 - slit), m.graphite_soft),
    mesh('mouse_side_right', shell(0.004, 0.447, 0.03, 0.32), m.graphite_soft),
    mesh('mouse_side_left', shell(0.004, 0.447, Math.PI - 0.32, Math.PI - 0.03), m.graphite_soft),
    mesh('mouse_wheel', slab({ w: mm(22), h: mm(22), d: mm(7), r: mm(11), e: mm(1.6), corner: 20 }), m.rubber, [0, mm(21.5), mm(-31)], [0, Math.PI / 2, 0]),
    mesh('mouse_wheel_ring', slab({ w: mm(22.5), h: mm(22.5), d: mm(2), r: mm(11.2), e: mm(0.4), corner: 20 }), m.aluminium, [0, mm(21.5), mm(-31)], [0, Math.PI / 2, 0]));
}

export function headphones(m) {
  const [half, ear] = [mm(76), mm(178)]; // half the distance of the cups, and their height
  const top = ear + mm(100);
  const arch = (grow, from = 0.06, to = 0.94) => Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI * (from + ((to - from) * i) / 12);
    return [Math.cos(a) * (half + grow), ear + mm(8) + Math.sin(a) * (top - ear + grow), 0];
  });
  const flat = (points, wide, thick) => { // a band: an oval tube
    const shape = tube(points, 1, { along: 48, round: 16 });
    const line = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    const [p, n] = [shape.attributes.position, shape.attributes.normal];
    for (let j = 0, k = 0; j <= 48; j++) {
      const c = line.getPointAt(j / 48);
      const ends = Math.sin(Math.PI * Math.min(1, Math.max(0.02, j / 48))) ** 0.25;
      for (let i = 0; i <= 16; i++, k++) {
        const [x, y, z] = [p.getX(k) - c.x, p.getY(k) - c.y, p.getZ(k)];
        p.setXYZ(k, c.x + x * thick * ends, c.y + y * thick * ends, z * wide * ends);
        const normal = new THREE.Vector3(n.getX(k) / thick, n.getY(k) / thick, n.getZ(k) / wide).normalize();
        n.setXYZ(k, ...normal.toArray());
      }
    }
    return shape;
  };
  const cup = (side) => {
    const oval = (size, d, e, back = e) => slab({ w: mm(68) * size, h: mm(88) * size, d, r: mm(34) * size, e, back, corner: 16, edge: 6 });
    const cushion = surface((u, v) => {
      const [a, b] = [u * 2 * Math.PI, v * 2 * Math.PI];
      const thick = mm(12) + mm(9.5) * Math.cos(b) * 0.9;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      return [(mm(16) + thick) * c, (mm(26) + thick) * s, Math.sin(b) * mm(10.5)];
    }, 48, 16, { closed: true, size: [0.26, 0.066] });
    const made = group(`headphones_cup_${side < 0 ? 'left' : 'right'}`,
      mesh('cup_shell', oval(1, mm(24), mm(9), mm(3)), m.graphite_soft, [0, 0, mm(6)]),
      mesh('cup_ring', oval(0.86, mm(1.2), mm(0.5)), m.aluminium, [0, 0, mm(17.6)]),
      mesh('cup_cap', oval(0.8, mm(2), mm(0.9)), m.black, [0, 0, mm(17.9)]),
      mesh('cup_cushion', cushion, m.leather, [0, 0, mm(-13)]),
      mesh('cup_pivot', turned([[0, 0], [mm(6.4), 0], [mm(7), mm(0.8)], [mm(7), mm(4)], [mm(6.2), mm(5)], [0, mm(5)]], 28).rotateX(Math.PI / 2), m.aluminium, [0, mm(0), mm(16.5)]),
      mesh('cup_cloth', new THREE.CircleGeometry(mm(24), 40).scale(0.85, 1.2, 1), m.rubber, [0, 0, mm(-7)], [0, Math.PI, 0]));
    made.position.set(side * (half + mm(4)), ear - mm(26), 0);
    made.rotation.set(0, (side * Math.PI) / 2, side * 0.05, 'ZYX');
    return made;
  };
  const yoke = (side) => mesh(`headphones_yoke_${side < 0 ? 'left' : 'right'}`, tube([[side * (half + mm(1.5)), ear + mm(40), 0], [side * (half + mm(4)), ear + mm(22), 0], [side * (half + mm(17)), ear + mm(8), 0], [side * (half + mm(24)), ear - mm(8), 0], [side * (half + mm(24.5)), ear - mm(25), 0]], mm(3.2)), m.aluminium);
  return group('headphones',
    mesh('headphones_band', flat(arch(mm(3), 0.05, 0.95), mm(15), mm(3)), m.graphite_soft),
    mesh('headphones_pad', measured(flat(arch(mm(-4), 0.2, 0.8), mm(13), mm(5.5)), 0.2, 0.06), m.leather),
    cup(-1), cup(1), yoke(-1), yoke(1),
    mesh('stand_foot', turned([[0, 0], [mm(58), 0], [mm(60), mm(1.5)], [mm(60), mm(8)], [mm(58.5), mm(9.6)], [0, mm(9.6)]], 72), m.dark_metal),
    mesh('stand_pole', rod(mm(6), top - mm(12)), m.aluminium, [0, (top - mm(12)) / 2, 0]),
    mesh('stand_rest', surface((u, v) => { // the saddle the band lies on
      const a = Math.PI * (0.27 + 0.46 * u);
      return [Math.cos(a) * mm(58), top - mm(68) + Math.sin(a) * mm(58), (v - 0.5) * mm(42)];
    }, 32, 2, {}), m.dark_metal_thin));
}

export const mat = (m) => group('mat', mesh('desk_mat', slab({ w: mm(900), h: mm(340), d: mm(3), r: mm(8), e: mm(0.8), corner: 8, grid: 9 }), m.linen, [0, mm(1.5), 0], [FLAT, 0, 0]));

export const table = (m) => group('table', mesh('desk_top', slab({ w: 1.9, h: 0.8, d: mm(32), r: mm(12), e: mm(3), corner: 12, edge: 6, wrap: true, grid: 9 }), m.oak, [0, mm(-16), 0], [FLAT, 0, 0]),
  ...[-1, 1].flatMap((side) => {
    const name = side < 0 ? 'left' : 'right';
    return [
      mesh(`desk_leg_${name}`, slab({ w: mm(86), h: mm(664), d: mm(56), r: mm(1), e: mm(3), edge: 3, corner: 2 }), m.white, [side * mm(680), mm(-378), mm(-30)]),
      mesh(`desk_foot_${name}`, slab({ w: mm(80), h: mm(680), d: mm(26), r: mm(10), e: mm(3), edge: 2, corner: 4, grid: 0.045 }), m.white, [side * mm(680), mm(-722), mm(0)], [FLAT, 0, 0]),
      mesh(`desk_bar_${name}`, slab({ w: mm(60), h: mm(620), d: mm(22), r: mm(4), e: mm(1), edge: 2, corner: 4, grid: 0.045 }), m.white, [side * mm(680), mm(-43), 0], [FLAT, 0, 0])];
  }),
  mesh('desk_beam', slab({ w: mm(1300), h: mm(60), d: mm(30), r: mm(3), e: mm(1), edge: 2, grid: 0.06 }), m.white, [0, mm(-62), mm(-60)]));

/** A wall, a floor and the board between them. */
export const room = (m) => group('room',
  mesh('wall', new THREE.PlaneGeometry(9.6, 3.4), m.wall, [-1.8, -0.735 + 1.7, -0.47]),
  mesh('floor', new THREE.PlaneGeometry(9.6, 5), m.floor, [-1.8, -0.735, 2.03], [FLAT, 0, 0]),
  mesh('skirting', slab({ w: 9.6, h: mm(76), d: mm(14), r: mm(1), e: mm(1), edge: 2, grid: 0.12 }), m.white, [-1.8, -0.735 + mm(38), -0.463]));

/** A slim lamp: a rod with an arm, and a flat round head that shines down. */
export function lamp(m) {
  const [tall, reach] = [mm(430), mm(170)];
  const head = [-reach, tall - mm(20), 0];
  return group('lamp',
    mesh('lamp_foot', turned([[0, 0], [mm(68), 0], [mm(70), mm(2)], [mm(70), mm(12)], [mm(68), mm(14)], [0, mm(14)]], 72), m.white),
    mesh('lamp_pole', tube([[0, mm(10), 0], [0, tall * 0.5, 0], [0, tall - mm(46), 0], [mm(-6), tall - mm(12), 0], [mm(-40), tall, 0], [-reach * 0.7, tall, 0], [-reach, tall, 0]], mm(5.5), { along: 48, round: 14 }), m.white),
    mesh('lamp_neck', rod(mm(5.5), mm(26)), m.white, [-reach, tall - mm(9), 0]),
    mesh('lamp_head', turned([[0, 0], [mm(80), 0], [mm(82), mm(-2)], [mm(82), mm(-14)], [mm(80), mm(-16)], [mm(76), mm(-16)], [mm(76), mm(-12)], [0, mm(-12)]].reverse(), 80), m.white, head),
    mesh('lamp_light', new THREE.CircleGeometry(mm(75), 64), m.lamp_light, [head[0], head[1] - mm(12.5), 0], [Math.PI / 2, 0, 0]),
    mesh('lamp_switch', turned([[0, 0], [mm(9), 0], [mm(9), mm(2)], [0, mm(2)]], 28), m.aluminium, [0, mm(14), mm(42)]));
}

/** What somebody has left on the desk: a mug of coffee on a coaster, and a notebook with a pen on it. */
export function used(m) {
  const wall = turned([[0, mm(6)], [mm(33), mm(6)], [mm(37), mm(12)], [mm(39), mm(40)], [mm(39.5), mm(88)], [mm(41), mm(91)], [mm(41.6), mm(89)], [mm(42), mm(40)], [mm(40), mm(8)], [mm(34), mm(1)], [0, mm(1)]].reverse(), 56);
  const mug = group('mug',
    mesh('mug_coaster', slab({ w: mm(98), h: mm(98), d: mm(5), r: mm(48.9), e: mm(1), corner: 18, edge: 2 }), m.black, [0, mm(2.5), 0], [FLAT, 0, 0]),
    mesh('mug_body', wall, m.glaze, [0, mm(5), 0]),
    mesh('mug_coffee', new THREE.CircleGeometry(mm(39), 48), m.coffee, [0, mm(74), 0], [FLAT, 0, 0]),
    mesh('mug_handle', tube([[mm(39), mm(76), 0], [mm(58), mm(74), 0], [mm(67), mm(56), 0], [mm(63), mm(34), 0], [mm(41), mm(24), 0]], mm(5.2), { along: 36, round: 12 }), m.glaze, [0, mm(5), 0]));
  mug.position.set(0.335, 0, -0.01);
  mug.rotation.y = -0.6;
  const cover = () => slab({ w: mm(142), h: mm(206), d: mm(2), r: mm(6), e: mm(0.6), corner: 5, edge: 2 });
  const notebook = group('notebook',
    mesh('notebook_back', cover(), m.card, [0, mm(1), 0], [FLAT, 0, 0]),
    mesh('notebook_pages', slab({ w: mm(137), h: mm(202), d: mm(11), r: mm(4), corner: 4 }), m.paper, [mm(0.5), mm(7.5), 0], [FLAT, 0, 0]),
    mesh('notebook_front', cover(), m.card, [0, mm(14), 0], [FLAT, 0, 0]),
    mesh('notebook_band', slab({ w: mm(6), h: mm(207.4), d: mm(16.4), r: mm(1), e: mm(0.5), corner: 2, edge: 1 }), m.black, [mm(56), mm(7.7), 0], [FLAT, 0, 0]),
    mesh('pen_body', turned([[0, 0], [mm(1), 0], [mm(4.4), mm(13)], [mm(4.8), mm(16)], [mm(4.8), mm(128)], [mm(3.8), mm(134)], [0, mm(134)]], 20), m.black, [mm(-62), mm(20), mm(38)], [0, 0.5, -Math.PI / 2 + 0.02]),
    mesh('pen_clip', slab({ w: mm(2.6), h: mm(36), d: mm(1.2), r: mm(1), e: mm(0.4), corner: 2, edge: 1 }), m.aluminium, [mm(36), mm(25.4), mm(-15.5)], [FLAT, 0, 0.5 - Math.PI / 2]));
  notebook.position.set(-0.55, 0, 0.272);
  notebook.rotation.y = 0.2;
  return group('used', mug, notebook);
}
