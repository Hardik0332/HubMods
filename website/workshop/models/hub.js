// The smart display: a sheet of glass that leans on a fabric base. Its foot stands at the origin.
import * as THREE from 'three';
import { group, mesh, mm, rod, slab, surface, tube } from '../shape.js';

export const HUB = {
  lean: THREE.MathUtils.degToRad(14),
  width: mm(178), height: mm(112), depth: mm(10),
  screen: [mm(153.4), mm(89.9)], // 7 inches with 1024 x 600
  lift: mm(13), front: mm(34), // the lower front edge of the glass
};

export function hub(m) {
  const { lean, width, height, depth, screen, lift, front } = HUB;
  const glass = depth / 2 + mm(0.7); // the surface of the glass, seen from the middle of the plate

  const display = group('hub_display',
    mesh('hub_shell', slab({ w: width, h: height, d: depth, r: mm(13), e: mm(0.8), back: mm(7), corner: 14, edge: 7, grid: 0.012 }), m.chalk),
    mesh('hub_glass', slab({ w: width - mm(1.1), h: height - mm(1.1), d: mm(1.6), r: mm(12.5), e: mm(0.7), back: 0, corner: 14, edge: 5, grid: 0.012 }), m.chalk_glass, [0, 0, glass - mm(0.8)]),
    mesh('hub_screen_edge', slab({ w: screen[0] + mm(2.4), h: screen[1] + mm(2.4), d: mm(0.04), r: mm(1.6) }), m.black_glass, [0, mm(1.2), glass + mm(0.12)]),
    mesh('hub_screen', new THREE.PlaneGeometry(...screen), m.screen, [0, mm(1.2), glass + mm(0.3)]),
    mesh('hub_light_sensor', new THREE.CircleGeometry(mm(1.2), 24), m.black_glass, [0, height / 2 - mm(5.2), glass + mm(0.12)]),
    ...[-1, 1].map((side) => mesh(`hub_microphone_${side < 0 ? 'left' : 'right'}`, new THREE.CircleGeometry(mm(0.55), 16), m.rubber, [side * mm(28), height / 2 - mm(5.2), glass + mm(0.12)])));
  display.rotation.x = -lean;
  // Turned around the lower front edge.
  const [up, away] = [height / 2, -glass];
  display.position.set(0, lift + up * Math.cos(lean) + away * Math.sin(lean), front - up * Math.sin(lean) + away * Math.cos(lean));

  // The base: from an oval foot to a narrow edge behind the glass.
  const tall = mm(88);
  const section = (t) => {
    const y = t * tall;
    const near = front - (y - lift) * Math.tan(lean) - mm(4);
    const far = mm(-38) + mm(38) * t ** 1.7;
    return { y, wide: mm(67) - mm(12) * t ** 2, middle: (near + far) / 2, deep: Math.max((near - far) / 2, mm(2)) };
  };
  const wall = (u, v) => {
    const round = Math.min(1, v / 0.05); // the lower edge is rounded
    const s = section(v);
    const inset = mm(3) * (1 - Math.sqrt(1 - (1 - round) ** 2));
    const a = u * 2 * Math.PI;
    const power = 2 / 2.5;
    const [c, n] = [Math.cos(a), Math.sin(a)];
    return [
      (s.wide - inset) * Math.sign(c) * Math.abs(c) ** power,
      mm(0.5) + s.y,
      s.middle - (s.deep - inset) * Math.sign(n) * Math.abs(n) ** power,
    ];
  };
  const base = mesh('hub_base', surface(wall, 96, 28, { closed: true, size: [18, 4.4] }), m.fabric);
  const foot = mesh('hub_foot', slab({ w: mm(114), h: mm(50), d: mm(1.6), r: mm(24), corner: 24 }), m.rubber, [0, mm(0.8), mm(-2.4)], [-Math.PI / 2, 0, 0]);
  const cable = mesh('hub_cable', tube([[mm(20), mm(8), mm(-30)], [mm(22), mm(5), mm(-60)], [mm(40), mm(2.2), mm(-120)], [mm(34), mm(2.2), mm(-240)], [mm(70), mm(2.2), mm(-350)], [mm(78), mm(1.5), mm(-398)], [mm(80), mm(-14), mm(-412)], [mm(80), mm(-90), mm(-416)]], mm(1.8), { along: 72 }), m.white);
  const plug = mesh('hub_plug', rod(mm(4), mm(18), 20), m.white, [mm(20.5), mm(8), mm(-42)], [Math.PI / 2, 0, 0]);
  return group('hub', display, base, foot, cable, plug);
}
