// A PC case of dark metal, with wooden slats and glass in front, and glass on its right side. The origin is on the desk, below its middle.
// Each fan has a rotor of its own (case_fan_01 ...), which turns around its z axis.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { group, measured, mesh, mm, slab, surface, tube, turned } from '../shape.js';

const [FLAT, SIDE] = [-Math.PI / 2, Math.PI / 2];
export const PC = { width: mm(285), height: mm(430), depth: mm(430) };
const box = (w, h, d, r = 1, e = 0.6, grid = 0.022) => slab({ w: mm(w), h: mm(h), d: mm(d), r: mm(r), e: mm(e), corner: 3, edge: 2, grid });
const plain = (w, h, d) => new THREE.BoxGeometry(mm(w), mm(h), mm(d));
const many = (shape, places) => mergeGeometries(places.map((place) => shape.clone().translate(...place.map(mm))));

function fanParts() {
  const square = new THREE.Shape();
  const [a, r] = [mm(60), mm(7)];
  square.moveTo(-a + r, -a).lineTo(a - r, -a).quadraticCurveTo(a, -a, a, -a + r).lineTo(a, a - r).quadraticCurveTo(a, a, a - r, a)
    .lineTo(-a + r, a).quadraticCurveTo(-a, a, -a, a - r).lineTo(-a, -a + r).quadraticCurveTo(-a, -a, -a + r, -a);
  square.holes.push(new THREE.Path().absarc(0, 0, mm(56.5), 0, Math.PI * 2, true));
  const frame = new THREE.ExtrudeGeometry(square, { depth: mm(24), bevelEnabled: true, bevelSize: mm(0.5), bevelThickness: mm(0.5), bevelSegments: 1, curveSegments: 28 });
  frame.translate(0, 0, mm(-12));
  const screws = mergeGeometries([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => turned([[0, mm(-0.6)], [mm(1.6), mm(-0.6)], [mm(1.9), mm(0.3)], [mm(3.2), mm(0.5)], [mm(3.4), 0]].reverse(), 14).rotateX(SIDE).translate(x * mm(52.5), y * mm(52.5), mm(12.9))));
  const spokes = mergeGeometries([0, 1, 2, 3].map((i) => box(40, 4, 3).translate(mm(38), 0, mm(-10)).rotateZ((i * Math.PI) / 2 + 0.5)));
  const blade = (i) => surface((u, v) => {
    const out = mm(19 + 36.2 * v);
    const wide = 0.74 - 0.1 * v;
    const turn = (u - 0.5) * wide + 0.34 * v * v + (i * 2 * Math.PI) / 7;
    const lift = (0.5 - u) * mm(15 - 3 * v) + Math.sin(u * Math.PI) * mm(2.2);
    return [Math.cos(turn) * out, Math.sin(turn) * out, lift];
  }, 10, 8);
  const blades = mergeGeometries(Array.from({ length: 7 }, (_, i) => blade(i)));
  const hub = turned([[0, mm(10.5)], [mm(17), mm(10.5)], [mm(19.6), mm(8.5)], [mm(20), mm(6)], [mm(20), mm(-9)], [0, mm(-9)]].reverse(), 40).rotateX(SIDE);
  // A round cap over the middle: it looks the same when it turns, so it need not.
  const cap = turned([[0, mm(11.6)], [mm(16.6), mm(11.6)], [mm(19.9), mm(9.4)], [mm(20.7), mm(5.5)]].reverse(), 44).rotateX(SIDE);
  const line = new THREE.RingGeometry(mm(12.4), mm(13), 48).translate(0, 0, mm(11.75));
  return { cap, line, frame: toCreasedNormals(frame, 0.7), screws, spokes, blades, hub, disc: new THREE.CircleGeometry(mm(12), 40).translate(0, 0, mm(10.6)) };
}

/** One slat of the front. Its grain runs along it, and each one is another piece of wood. */
function slat(i) {
  const made = box(9.6, 330, 9, 1.4, 1, 40);
  const { position, uv } = made.attributes;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, position.getY(k) + i * 0.37, position.getX(k) + position.getZ(k) + i * 0.21);
  return made.translate(mm((i - 2) * 14.4), 0, 0);
}

export function pc(m) {
  const [W, H, D] = [285, 430, 430];
  const parts = fanParts();
  const fan = (number, place, turn = [0, 0, 0]) => {
    const name = `case_fan_${String(number).padStart(2, '0')}`;
    const made = group(`${name}_housing`,
      mesh(`${name}_frame`, parts.frame, m.black),
      mesh(`${name}_screws`, parts.screws, m.dark_metal),
      mesh(`${name}_middle`, parts.cap, m.black), mesh(`${name}_line`, parts.line, m.dark_metal),
      mesh(`${name}_spokes`, parts.spokes, m.black),
      group(name, mesh(`${name}_blades`, parts.blades, m.fan), mesh(`${name}_hub`, parts.hub, m.fan), mesh(`${name}_cap`, parts.disc, m.fan)));
    made.position.set(...place.map(mm));
    made.rotation.set(...turn);
    return made;
  };

  const shell = group('case_shell',
    mesh('case_bottom', box(W, D, 16, 14, 2), m.case_black, [0, mm(18), 0], [FLAT, 0, 0]),
    mesh('case_top', box(W, D, 14, 14, 2), m.case_black, [0, mm(H - 7), 0], [FLAT, 0, 0]),
    mesh('case_top_slots', many(box(150, 5, 0.6, 2.4, 0, 9), Array.from({ length: 27 }, (_, i) => [40, (i - 13) * 13, 0])), m.black, [0, mm(H + 0.1), 0], [FLAT, 0, 0]),
    mesh('case_left', box(D - 6, H - 38, 3, 3), m.case_black, [mm(-W / 2 + 2), mm(H / 2 + 6), 0], [0, -SIDE, 0]),
    mesh('case_tray', box(D - 10, H - 38, 2, 1, 0.6, 0.011), m.case_inner, [mm(-52), mm(H / 2 + 6), 0], [0, SIDE, 0]),
    mesh('case_rear', box(W - 6, H - 38, 2, 1, 0.6, 0.013), m.case_inner, [0, mm(H / 2 + 6), mm(-D / 2 + 3)]),
    mesh('case_front', box(W / 2 - 54, H - 36, 4, 3, 1), m.case_black, [mm(-W / 2 + 46), mm(H / 2 + 6), mm(D / 2 - 4)]),
    // Upright slats of wood before a dark opening, through which the air comes in.
    mesh('case_front_dark', box(74, 330, 0.6, 3, 0, 40), m.black, [mm(-W / 2 + 46), mm(H / 2 - 14), mm(D / 2 - 1.9)]),
    mesh('case_front_wood', mergeGeometries([0, 1, 2, 3, 4].map(slat)), m.walnut, [mm(-W / 2 + 46), mm(H / 2 - 14), mm(D / 2 + 2.4)]),
    mesh('case_button', turned([[0, mm(0.8)], [mm(5), mm(0.8)], [mm(5.4), mm(0.4)], [mm(5.6), mm(-0.6)]].reverse(), 36).rotateX(SIDE), m.case_black, [mm(-W / 2 + 22), mm(H - 38), mm(D / 2 - 1.2)]),
    mesh('case_button_edge', new THREE.RingGeometry(mm(5.7), mm(6.7), 48), m.dark_metal, [mm(-W / 2 + 22), mm(H - 38), mm(D / 2 - 1.8)]),
    mesh('case_ports', many(box(9, 3.4, 0.6, 1.6, 0), [[-4, 0, 0], [12, 0, 0]]), m.black, [mm(-W / 2 + 56), mm(H - 38), mm(D / 2 - 1.8)]),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z], i) => mesh(`case_foot_${i + 1}`, turned([[0, 0], [mm(15), 0], [mm(16), mm(2)], [mm(16), mm(11)], [0, mm(11)]], 28), m.rubber, [x * mm(W / 2 - 34), 0, z * mm(D / 2 - 40)])));
  const glass = group('case_glass',
    mesh('case_glass_side', box(D - 4, H - 32, 4, 3, 0.8), m.side_glass, [mm(W / 2 - 2.2), mm(H / 2 + 6), 0], [0, SIDE, 0]),
    mesh('case_glass_front', box(W - 98, H - 32, 4, 3, 0.8), m.side_glass, [mm(44), mm(H / 2 + 6), mm(D / 2 - 3)]));
  glass.children.forEach((each) => { each.castShadow = false; each.renderOrder = 2; });

  // The board is drawn lying in front of us and then turned to face the glass: right is the rear.
  const fins = (w, h, count, step) => many(plain(w, h, 0.6), Array.from({ length: count }, (_, i) => [0, 0, i * step]));
  const board = group('mainboard',
    mesh('board_plate', box(244, 305, 2, 3, 0.2), m.board),
    mesh('board_ports', box(56, 150, 40, 5, 2), m.graphite_soft, [mm(92), mm(70), mm(21)]),
    mesh('board_heatsink_top', many(box(118, 4.4, 26, 1, 0.5, 9), Array.from({ length: 6 }, (_, i) => [0, i * 6.4, 0])), m.dark_metal, [mm(0), mm(112), mm(14)]),
    mesh('board_heatsink_side', many(box(4.4, 96, 26, 1, 0.5, 9), Array.from({ length: 4 }, (_, i) => [i * 6.4, 0, 0])), m.dark_metal, [mm(40), mm(62), mm(14)]),
    mesh('board_cover_1', box(112, 26, 9, 3, 1), m.dark_metal, [mm(20), mm(-30), mm(6)]),
    mesh('board_cover_2', box(150, 62, 11, 5, 1.4), m.graphite_soft, [mm(-34), mm(-112), mm(7)]),
    mesh('board_line', box(120, 1.4, 0.5, 0.6, 0), m.aluminium, [mm(-34), mm(-94), mm(12.8)]),
    mesh('board_slots', many(box(90, 7, 10, 1, 0.4), [[40, -24, 0], [40, -76, 0]]), m.black, [0, 0, mm(6)]),
    mesh('board_small', many(box(5, 5, 6, 1, 0.3, 9), Array.from({ length: 26 }, (_, i) => [-112 + ((i * 53) % 170), -58 + ((i * 37) % 26) - (i % 3) * 8, 0])), m.graphite, [0, 0, mm(3)]),
    mesh('board_battery', turned([[0, 0], [mm(10), 0], [mm(10), mm(3)], [0, mm(3)]], 28).rotateX(SIDE), m.aluminium, [mm(70), mm(-52), mm(1.2)]),
    mesh('board_plug', box(10, 52, 14, 1, 0.5), m.black, [mm(-114), mm(56), mm(8)]),
    ...[0, 1, 2, 3].map((i) => group(`memory_${i + 1}`,
      mesh(`memory_${i + 1}_body`, box(6.4, 133, 36, 1.4, 0.7), m.graphite_soft, [mm(-46 - i * 10), mm(58), mm(21)]),
      mesh(`memory_${i + 1}_edge`, box(4.4, 126, 5, 1.6, 1.2), m.dark_metal, [mm(-46 - i * 10), mm(58), mm(41)]))));

  const cooler = group('cooler',
    mesh('cooler_foot', box(48, 48, 14, 4, 1), m.aluminium, [0, 0, mm(12)]),
    mesh('cooler_fins', fins(52, 122, 36, 2.9), m.aluminium, [mm(6), 0, mm(38)]),
    mesh('cooler_lid', box(54, 124, 5, 4, 1.2), m.dark_metal, [mm(6), 0, mm(144)]),
    mesh('cooler_pipes', mergeGeometries([-45, -27, -9, 9, 27, 45].map((y) => tube([[0, mm(y * 0.4), mm(14)], [mm(6), mm(y * 0.7), mm(24)], [mm(6), mm(y), mm(40)], [mm(6), mm(y), mm(150)]], mm(3.1), { along: 24 }))), m.copper),
    fan(8, [-33, 0, 88], [0, -SIDE, 0]));
  cooler.position.set(mm(14), mm(56), 0);

  // The graphics card stands out from the board, its fans look down. It ends 10 mm before the fans in the
  // front of the case, and 12 mm below the fan of the cooler.
  const long = 268;
  const card = group('graphics_card',
    mesh('card_plate', box(long, 134, 3, 4, 0.6), m.dark_metal, [0, mm(1.5), 0], [FLAT, 0, 0]),
    mesh('card_plate_slots', many(box(4, 42, 0.5, 1.8, 0, 9), Array.from({ length: 9 }, (_, i) => [27 - long / 2 + i * 9, 8, 0])), m.black, [0, mm(3.2), 0], [FLAT, 0, 0]),
    mesh('card_fins', many(plain(0.7, 112, 32), Array.from({ length: 65 }, (_, i) => [9 - long / 2 + i * 3.9, 0, 0])), m.aluminium, [0, mm(-19), 0], [FLAT, 0, 0]),
    mesh('card_shroud', box(long, 20, 132, 6, 2.4), m.graphite_soft, [0, mm(-46), 0]),
    mesh('card_end', box(120, 40, 3, 4, 1), m.graphite_soft, [mm(3.5 - long / 2), mm(-19), 0], [0, SIDE, 0]),
    mesh('card_end_slots', many(box(3.4, 24, 0.6, 1.6, 0, 9), Array.from({ length: 11 }, (_, i) => [(i - 5) * 9, 0, 0])), m.black, [mm(1.8 - long / 2), mm(-18), 0], [0, SIDE, 0]),
    mesh('card_edge', box(long, 9, 5, 3, 1.4), m.graphite_soft, [0, mm(-6), mm(65)]),
    mesh('card_trim', box(long - 18, 2, 1, 0.8, 0.2), m.aluminium, [0, mm(-46), mm(66.3)]),
    mesh('card_light', box(64, 3.2, 1, 1.4, 0.3), m.glow, [mm(61 - long / 2), mm(-6), mm(67.4)]),
    mesh('card_socket', box(26, 9, 12, 1, 0.4), m.black, [mm(-15), mm(-1), mm(62)]),
    mesh('card_bracket', box(2, 60, 118, 0.6, 0.3), m.aluminium, [mm(long / 2 + 1), mm(-26), 0]),
    ...[0, 1, 2].map((i) => {
      const made = group(`card_fan_${i + 1}`, mesh(`card_fan_${i + 1}_blades`, parts.blades, m.fan), mesh(`card_fan_${i + 1}_hub`, parts.hub, m.fan));
      made.scale.setScalar(0.73);
      const holder = group(`card_fan_${i + 1}_housing`, made, mesh(`card_fan_${i + 1}_well`, new THREE.CircleGeometry(mm(41.5), 48), m.black, [0, 0, mm(-3)]));
      holder.position.set(mm((i - 1) * 87), mm(-58), 0);
      holder.rotation.x = SIDE;
      return holder;
    }));
  card.position.set(mm(118 - long / 2), mm(-20), mm(78));

  const wires = (from, to, count, step, bow) => mergeGeometries(Array.from({ length: count }, (_, i) => tube([
    from.map((v, k) => mm(v + step[k] * i)),
    from.map((v, k) => mm(v * 0.6 + to[k] * 0.4 + step[k] * i + bow[k])),
    from.map((v, k) => mm(v * 0.25 + to[k] * 0.75 + step[k] * i + bow[k] * 0.7)),
    to.map((v, k) => mm(v + step[k] * i)),
  ], mm(1.9), { along: 28, round: 7 })).map((each) => measured(each, 0.18, 0.012)));
  const cables = group('cables',
    mesh('cable_board', wires([-118, 34, 14], [-150, 30, -4], 10, [0, 4.6, 0], [-6, 0, 16]), m.braid),
    mesh('cable_card', wires([-41, -18, 144], [-150, -50, -4], 6, [4.2, 0, 0], [-40, 26, 18]), m.braid));

  const inside = group('case_inside', board, cooler, card, cables);
  inside.rotation.y = SIDE;
  inside.position.set(mm(-48), mm(248), mm(-88));

  const fans = group('case_fans',
    ...[100, 222, 344].map((y, i) => fan(i + 1, [-37, y, 134], [0, SIDE, 0])),
    ...[134, 12, -110].map((z, i) => fan(i + 4, [50, 40, z], [FLAT, 0, 0])),
    fan(7, [62, 338, -198], [0, 0, 0]));
  const strip = mesh('case_light', box(150, 3, 2, 1, 0.3), m.glow, [mm(50), mm(H - 16), mm(150)], [SIDE, 0, 0]);
  strip.castShadow = false;
  return group('pc', shell, inside, fans, strip, glass);
}
