// The other screens HubMods can open on, in their real sizes, without any maker's name: a phone, smart
// displays of 5.5 to 15.6 inches, a tablet and a laptop. They stand on a sideboard left of the desk.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROW, SIDE } from '/experience/row.js';
import { group, mesh, mm, slab, surface } from '../shape.js';
import { hub } from './hub.js';

const SHAPE = 1024 / 600; // of the picture HubMods draws
const rad = THREE.MathUtils.degToRad;

/** A front of glass that leans back. `y` is how high its lower edge is, `front` how far to the front. The glass is `glass`
 *  wide and high, and the picture fills it as far as its shape allows. */
function front(m, id, { w, h, d, r, e = mm(1), back = e, body, bezel = 'black_glass', glass, at = [0, 0], fills = 1, shape = SHAPE, lean, y, z, inset = mm(1) }) {
  const [gw, gh] = glass;
  const wide = Math.min(gw * fills, gh * fills * shape);
  const all = group(`${id}_front`,
    mesh(`${id}_shell`, slab({ w, h, d, r, e, back, corner: 10, edge: 4, grid: 0.03 }), m[body]),
    mesh(`${id}_bezel`, slab({ w: w - inset * 2, h: h - inset * 2, d: mm(1), r: Math.max(r - inset, mm(1)), e: mm(0.4), back: 0, corner: 10, edge: 3, grid: 0.03 }), m[bezel], [0, 0, d / 2 + mm(0.1)]),
    bezel === 'black_glass' ? [] : mesh(`${id}_edge`, slab({ w: gw + mm(5), h: gh + mm(5), d: mm(0.1), r: mm(2.5), grid: 0.04 }), m.black_glass, [at[0], at[1], d / 2 + mm(0.66)]),
    mesh(`device_screen_${id}`, new THREE.PlaneGeometry(wide, wide / shape), m.screen, [at[0], at[1], d / 2 + mm(0.8)]));
  all.rotation.x = -rad(lean);
  const [up, away] = [h / 2, -d / 2];
  all.position.set(0, y + up * Math.cos(rad(lean)) + away * Math.sin(rad(lean)), z - up * Math.sin(rad(lean)) + away * Math.cos(rad(lean)));
  return all;
}
/** The body behind such a front: from a wide foot to a narrow edge. */
function body(m, id, material, { wide, top, tall, near, far, lean, power = 2.6, size = [1, 0.3] }) {
  const wall = (u, v) => {
    const round = Math.min(1, v / 0.06);
    const y = v * tall;
    const inset = mm(3) * (1 - Math.sqrt(1 - (1 - round) ** 2));
    const [a, b] = [near - y * Math.tan(rad(lean)), far + (near - tall * Math.tan(rad(lean)) - mm(6) - far) * v ** 1.8];
    const [middle, deep, half] = [(a + b) / 2, Math.max((a - b) / 2, mm(2)), (wide + (top - wide) * v ** 2) / 2];
    const [c, s] = [Math.cos(u * 2 * Math.PI), Math.sin(u * 2 * Math.PI)];
    return [(half - inset) * Math.sign(c) * Math.abs(c) ** (2 / power), mm(0.8) + y, middle - (deep - inset) * Math.sign(s) * Math.abs(s) ** (2 / power)];
  };
  return mesh(`${id}_body`, surface(wall, 56, 14, { closed: true, size }), m[material]);
}

const make = {
  phone: (m) => group('phone',
    front(m, 'phone', { w: mm(147), h: mm(71), d: mm(7.8), r: mm(10), e: mm(1.6), back: mm(1.6), body: 'graphite', glass: [mm(139), mm(64)], fills: 0.98, lean: 20, y: mm(15), z: mm(30), inset: mm(1.6) }),
    // A stand of bent metal.
    mesh('phone_stand', slab({ w: mm(70), h: mm(76), d: mm(3), r: mm(5), e: mm(0.8), corner: 5, edge: 2 }), m.aluminium, [0, mm(43), mm(4)], [-rad(20), 0, 0]),
    mesh('phone_foot', slab({ w: mm(70), h: mm(82), d: mm(4), r: mm(8), e: mm(1), corner: 6, edge: 2 }), m.aluminium, [0, mm(2), mm(-4)], [-Math.PI / 2, 0, 0]),
    mesh('phone_lip', slab({ w: mm(58), h: mm(9), d: mm(3), r: mm(1.5), e: mm(0.8), corner: 3, edge: 2 }), m.aluminium, [0, mm(14), mm(34)], [-rad(20), 0, 0]),
    mesh('phone_shelf', slab({ w: mm(58), h: mm(20), d: mm(3), r: mm(1.5), e: mm(0.8), corner: 3, edge: 2 }), m.aluminium, [0, mm(11), mm(26)], [-Math.PI / 2 - rad(20), 0, 0])),
  small: (m) => group('small',
    front(m, 'small', { w: mm(148), h: mm(82), d: mm(9), r: mm(12), e: mm(1), back: mm(4), body: 'black', glass: [mm(124), mm(63)], lean: 18, y: mm(5), z: mm(36) }),
    body(m, 'small', 'fabric_dark', { wide: mm(146), top: mm(128), tall: mm(76), near: mm(30), far: mm(-38), lean: 18, size: [16, 3.6] })),
  hub: (m) => {
    const made = hub(m);
    for (const name of ['hub_cable', 'hub_plug']) made.remove(made.getObjectByName(name));
    made.traverse((each) => { each.name = each.name === 'hub_screen' ? 'device_screen_hub' : each.name.replace('hub', 'seven'); });
    return made;
  },
  eight: (m) => group('eight',
    front(m, 'eight', { w: mm(263), h: mm(172), d: mm(11), r: mm(15), e: mm(1.4), back: mm(5), body: 'white', bezel: 'chalk_glass', glass: [mm(181), mm(112)], at: [mm(27), 0], lean: 13, y: mm(4), z: mm(40) }),
    (() => { // the loudspeaker beside the picture, behind small holes
      const holes = [];
      for (let i = 0; i < 9; i++) for (let j = 0; j < 27; j++) holes.push(new THREE.CircleGeometry(mm(1.15), 7).translate((i - 4) * mm(4.3), (j - 13) * mm(4.3), 0));
      const made = mesh('eight_holes', mergeGeometries(holes), m.rubber, [mm(-98), 0, 0]);
      const plate = group('eight_sound', made);
      plate.rotation.x = -rad(13);
      const [up, away] = [mm(86), mm(0.75)];
      plate.position.set(0, mm(4) + up * Math.cos(rad(13)) + away * Math.sin(rad(13)), mm(40) - up * Math.sin(rad(13)) + away * Math.cos(rad(13)));
      return plate;
    })(),
    body(m, 'eight', 'oak', { wide: mm(190), top: mm(150), tall: mm(120), near: mm(30), far: mm(-62), lean: 13, power: 5 })),
  ten: (m) => group('ten',
    front(m, 'ten', { w: mm(250), h: mm(164), d: mm(10), r: mm(16), e: mm(0.8), back: mm(7), body: 'chalk', bezel: 'chalk_glass', glass: [mm(217), mm(136)], lean: 14, y: mm(22), z: mm(42) }),
    body(m, 'ten', 'fabric', { wide: mm(168), top: mm(120), tall: mm(120), near: mm(40), far: mm(-52), lean: 14, size: [20, 6] })),
  tablet: (m) => group('tablet',
    front(m, 'tablet', { w: mm(248), h: mm(179), d: mm(6.1), r: mm(14), e: mm(1.4), back: mm(1.4), body: 'aluminium', glass: [mm(232), mm(162)], lean: 21, y: mm(6), z: mm(44), inset: mm(1.5) }),
    mesh('tablet_leg', slab({ w: mm(160), h: mm(132), d: mm(2.5), r: mm(8), e: mm(0.8), corner: 5, edge: 2 }), m.graphite_soft, [0, mm(60), mm(-48)], [rad(24), 0, 0]),
    mesh('tablet_foot', slab({ w: mm(244), h: mm(112), d: mm(3), r: mm(8), e: mm(0.8), corner: 5, edge: 2 }), m.graphite_soft, [0, mm(2), mm(-10)], [-Math.PI / 2, 0, 0])),
  browser: (m) => {
    const [w, deep, lid] = [mm(312), mm(218), mm(212)];
    const keys = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 14; i++) keys.push(slab({ w: mm(16.6), h: mm(15.6), d: mm(1.4), r: mm(2), e: mm(0.3), back: 0, corner: 2, edge: 1 }).rotateX(-Math.PI / 2).translate((i - 6.5) * mm(19), mm(12.6), mm(-16) + (j - 2) * mm(18.4)));
    const screen = front(m, 'browser', { w, h: lid, d: mm(5), r: mm(9), e: mm(1), back: mm(2), body: 'aluminium', glass: [mm(302), mm(189)], shape: 1.6, lean: 17, y: mm(9), z: mm(-62), inset: mm(1.4) });
    return group('browser', screen,
      mesh('browser_base', slab({ w, h: deep, d: mm(11), r: mm(9), e: mm(1.4), back: mm(4), corner: 8, edge: 4 }), m.aluminium, [0, mm(6.4), mm(46)], [-Math.PI / 2, 0, 0]),
      mesh('browser_well', slab({ w: mm(270), h: mm(96), d: mm(0.3), r: mm(4), corner: 4 }), m.black, [0, mm(12), mm(-16)], [-Math.PI / 2, 0, 0]),
      mesh('browser_keys', mergeGeometries(keys), m.black),
      mesh('browser_pad', slab({ w: mm(118), h: mm(72), d: mm(0.4), r: mm(5), e: mm(0.2), corner: 5, edge: 1 }), m.dark_metal, [0, mm(12), mm(94)], [-Math.PI / 2, 0, 0]));
  },
  wall: (m) => group('wall_display',
    front(m, 'wall', { w: mm(402), h: mm(252), d: mm(20), r: mm(8), e: mm(1.2), back: mm(3), body: 'black', glass: [mm(346), mm(196)], lean: 9, y: mm(16), z: mm(24) }),
    mesh('wall_stand', slab({ w: mm(120), h: mm(150), d: mm(4), r: mm(8), e: mm(1), corner: 5, edge: 2 }), m.graphite_soft, [0, mm(74), mm(-46)], [rad(20), 0, 0]),
    mesh('wall_foot', slab({ w: mm(210), h: mm(120), d: mm(5), r: mm(14), e: mm(1), corner: 7, edge: 2 }), m.graphite_soft, [0, mm(2.6), mm(-12)], [-Math.PI / 2, 0, 0]),
    ...[-1, 1].map((k) => mesh('wall_hook', slab({ w: mm(16), h: mm(20), d: mm(34), r: mm(3), e: mm(1), corner: 3, edge: 2 }), m.graphite_soft, [k * mm(70), mm(12), mm(10)]))),
};

/** Each one turned a little towards the middle of the room, as people put them. */
export const devices = (m) => group('devices', ROW.map(({ id, x }, i) => {
  const made = make[id](m);
  made.position.set(x, 0, SIDE.z + { browser: 0.0, wall: -0.03, phone: 0.05, small: 0.045, hub: 0.035 }[id] || SIDE.z + 0.01);
  made.rotation.y = [-0.1, 0.05, -0.04, 0.03, 0, 0.05, 0.06, 0.1][i];
  return made;
}));

/** The sideboard: a wooden top on a body with slatted doors, on thin legs. */
export function sideboard(m) {
  const { x, z, wide, deep, thick, high } = SIDE;
  const [w, y] = [wide - mm(60), -thick - high / 2];
  const slats = [];
  const count = Math.floor((w - mm(40)) / mm(26));
  for (let i = 0; i < count; i++) slats.push(slab({ w: mm(17), h: high - mm(36), d: mm(12), r: mm(1.5), e: mm(1), back: 0, corner: 1, edge: 1, grid: 0.07, columns: 1 }).translate((i - (count - 1) / 2) * mm(26), 0, 0));
  return group('side',
    mesh('side_top', slab({ w: wide, h: deep, d: thick, r: mm(8), e: mm(2.5), corner: 8, edge: 4, wrap: true, grid: 9 }), m.oak, [x, -thick / 2, z], [-Math.PI / 2, 0, 0]),
    mesh('side_box', slab({ w, h: high, d: deep - mm(60), r: mm(2), e: mm(1), corner: 1, edge: 1, grid: 0.06 }), m.black, [x, y, z - mm(14)]),
    mesh('side_slats', mergeGeometries(slats), m.walnut_side, [x, y, z + deep / 2 - mm(38)]),
    ...[-1, 1].flatMap((k) => [-1, 1].map((q) => mesh('side_leg', slab({ w: mm(28), h: 0.735 - thick - high, d: mm(28), r: mm(3), e: mm(1), corner: 2, edge: 1, grid: 0.05 }), m.black, [x + k * (w / 2 - mm(60)), (-0.735 - thick - high) / 2, z - mm(14) + q * (deep / 2 - mm(70))]))));
}
