// A 34-inch curved ultrawide on an arm. The origin is on the desk, below the middle of the screen.
import * as THREE from 'three';
import { group, mesh, mm, rod, slab, surface, tube, turned } from '../shape.js';

export const MONITOR = { width: mm(817), height: mm(358), bottom: mm(160), screen: [mm(797), mm(333)], bend: 1.9, z: mm(-90) };

export function monitor(m) {
  const { width, height, bottom, screen, bend, z } = MONITOR;
  const curved = (shape, moved = 0) => slab({ columns: 36, bend: bend - moved, ...shape });
  // The picture: a curved sheet whose texture fills it exactly.
  const picture = surface((u, v) => {
    const a = ((u - 0.5) * screen[0]) / bend;
    return [Math.sin(a) * (bend - mm(8.4)), (v - 0.5) * screen[1], bend - Math.cos(a) * (bend - mm(8.4))];
  }, 36, 1);
  const head = group('monitor_head',
    mesh('monitor_shell', curved({ w: width, h: height, d: mm(16), r: mm(5), e: mm(1), back: mm(5), corner: 8, edge: 6 }), m.dark_metal),
    mesh('monitor_glass', curved({ w: width - mm(3), h: height - mm(3), d: mm(0.6), r: mm(4), e: mm(0.3), back: 0, corner: 8 }, mm(8)), m.black_glass, [0, 0, mm(8)]),
    mesh('monitor_screen', picture, m.screen, [0, mm(3), 0]),
    mesh('monitor_back', slab({ w: mm(430), h: mm(230), d: mm(46), r: mm(40), e: mm(2), back: mm(20), corner: 14, edge: 8 }), m.graphite, [0, 0, mm(-22)]),
    mesh('monitor_mount', slab({ w: mm(116), h: mm(116), d: mm(12), r: mm(10), e: mm(1), back: mm(1) }), m.black, [0, 0, mm(-51)]),
    mesh('monitor_light', slab({ w: mm(9), h: mm(1.2), d: mm(0.6), r: mm(0.6) }), m.glow, [mm(0), -height / 2 + mm(5.5), mm(8.6)]));
  head.position.set(0, bottom + height / 2, z);

  // The pole stands behind the hub, so that it cannot be seen from the front.
  const [neck, pole] = [bottom + height / 2, mm(-300)];
  const arm = group('monitor_arm',
    mesh('arm_clamp', slab({ w: mm(100), h: mm(96), d: mm(12), r: mm(12), e: mm(2) }), m.graphite, [0, mm(6), pole], [-Math.PI / 2, 0, 0]),
    mesh('arm_foot', turned([[0, 0], [mm(33), 0], [mm(33), mm(8)], [mm(24), mm(12)], [mm(19), mm(14)], [0, mm(14)]]), m.graphite, [0, mm(12), pole]),
    mesh('arm_pole', rod(mm(16), neck + mm(40)), m.aluminium, [0, (neck + mm(40)) / 2, pole]),
    mesh('arm_end', turned([[0, 0], [mm(17), 0], [mm(17), mm(3)], [mm(15.5), mm(5)], [0, mm(5)]]), m.graphite, [0, neck + mm(39), pole]),
    mesh('arm_collar', turned([[0, mm(-26)], [mm(24), mm(-26)], [mm(26), mm(-24)], [mm(26), mm(24)], [mm(24), mm(26)], [0, mm(26)]]), m.graphite, [0, neck, pole]),
    mesh('arm_reach', slab({ w: mm(140), h: mm(40), d: mm(28), r: mm(12), e: mm(6), corner: 12, edge: 6 }), m.graphite, [0, neck, mm(-232)], [0, Math.PI / 2, 0]),
    mesh('arm_tilt', rod(mm(17), mm(56)), m.aluminium, [0, neck, mm(-166)], [0, 0, Math.PI / 2]),
    mesh('arm_plate', slab({ w: mm(64), h: mm(64), d: mm(24), r: mm(12), e: mm(3) }), m.graphite, [0, neck, z - mm(64)]),
    mesh('arm_cable', tube([[mm(60), neck - mm(70), z - mm(44)], [mm(52), neck - mm(120), z - mm(90)], [mm(26), neck - mm(150), pole + mm(40)], [mm(18), mm(120), pole + mm(14)], [mm(19), mm(24), pole + mm(6)], [mm(48), mm(3), pole + mm(8)], [mm(110), mm(3), pole - mm(50)], [mm(124), mm(2.4), mm(-398)], [mm(126), mm(-14), mm(-412)], [mm(126), mm(-90), mm(-416)]], mm(2.8), { along: 72 }), m.black));
  return group('monitor', head, arm);
}
