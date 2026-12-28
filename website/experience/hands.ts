// What lies under a finger: the thing on the desk, the key on the hub, the lamp on the wall.
import * as THREE from 'three';
import { keyAt, KEY } from '@/interface/data';
import { MONITOR } from './journey';

export type Thing = 'hub' | 'monitor' | 'window' | 'pc' | 'lamp' | 'device' | 'mug' | 'headphones' | 'keyboard';
/** name: which lamp or device. x, y: where on the hub, in its points. key: which key, or -1. */
export type Hit = { thing: Thing; name: string; x: number; y: number; key: number };
export type Hands = {
  /** x, y in points of the window. */
  at: (x: number, y: number) => Hit | null;
  /** The place on both screens as one desktop, in points of the monitor. The hub lies below its lower edge. */
  desktop: (x: number, y: number) => [number, number] | null;
};

/** The strips on the wall and the desk are one lamp, all others are switched alone. */
export const lampOf = (mesh: string) => (/strip/.test(mesh) ? 'strips' : mesh);
export const LAMPS = ['strips', 'bulb_glow_1', 'bulb_glow_2', 'tiles_glow_left', 'sign_glow', 'globe_glow', 'lamp_light'];
/** How much of the light in the room comes from each. */
export const SHARE: Record<string, number> = { strips: 0.52, bulb_glow_1: 0.1, bulb_glow_2: 0.1, tiles_glow_left: 0.12, sign_glow: 0.05, globe_glow: 0.06, lamp_light: 0.05 };

export function makeHands(all: THREE.Object3D) {
  all.updateMatrixWorld(true);
  const boxes: { thing: Thing; name: string; box: THREE.Box3 }[] = [];
  const add = (thing: Thing, node: string, grow = 0, name = node) => {
    all.traverse((each) => { if (each.name === node) boxes.push({ thing, name, box: new THREE.Box3().setFromObject(each).expandByScalar(grow) }); });
  };
  add('monitor', 'monitor_screen', 0.004);
  add('pc', 'pc');
  add('keyboard', 'keyboard');
  add('headphones', 'headphones');
  boxes.push({ thing: 'mug', name: 'mug', box: new THREE.Box3(new THREE.Vector3(0.285, 0, -0.06), new THREE.Vector3(0.385, 0.1, 0.04)) });
  all.traverse((each) => {
    if (!LAMPS.includes(lampOf(each.name))) return;
    const box = new THREE.Box3().setFromObject(each).expandByScalar(/bulb/.test(each.name) ? 0.045 : /strip/.test(each.name) ? 0.016 : 0.02);
    boxes.push({ thing: 'lamp', name: lampOf(each.name), box });
  });
  const [monitor, hub] = ['monitor_screen', 'hub_screen'].map((name) => all.getObjectByName(name) as THREE.Mesh);
  // The whole desk lamp switches it, not only its light.
  const stand: THREE.Mesh[] = [];
  all.traverse((each) => { if (/^lamp_(white|aluminium)$/.test(each.name)) stand.push(each as THREE.Mesh); });
  const ray = new THREE.Raycaster();
  const [point, onto] = [new THREE.Vector2(), new THREE.Vector3()];
  // The hub is on a layer of its own, so each screen is asked by itself.
  const touches = (mesh: THREE.Mesh) => { const hits: THREE.Intersection[] = []; mesh.raycast(ray, hits); return hits.sort((a, b) => a.distance - b.distance)[0] ?? null; };
  const aim = (camera: THREE.Camera, x: number, y: number, width: number, height: number) => ray.setFromCamera(point.set((x / width) * 2 - 1, 1 - (y / height) * 2), camera);

  return {
    middle(name: string, out: THREE.Vector3) { const found = boxes.find((each) => each.name === name || each.thing === name); return found ? found.box.getCenter(out) : null; },
    /** row: the devices on the sideboard, if they are there. window: where the window is now, in points of the monitor: left, top, width, height. */
    at(camera: THREE.Camera, x: number, y: number, width: number, height: number, row: THREE.Object3D | null, window: [number, number, number, number] | null): Hit | null {
      aim(camera, x, y, width, height);
      let [best, far]: [Hit | null, number] = [null, Infinity];
      const found = (hit: Partial<Hit> & { thing: Thing }, distance: number) => { if (distance < far) { far = distance; best = { name: '', x: 0, y: 0, key: -1, ...hit }; } };
      for (const { thing, name, box } of boxes) { const at = ray.ray.intersectBox(box, onto); if (at) found({ thing, name }, at.distanceTo(ray.ray.origin)); }
      for (const mesh of stand) { const hit = touches(mesh); if (hit) found({ thing: 'lamp', name: 'lamp_light' }, hit.distance - 0.02); }
      const glass = touches(hub);
      if (glass?.uv) {
        const [u, v] = [glass.uv.x * 1024, (1 - glass.uv.y) * 600];
        const key = Array.from({ length: 32 }, (_, i) => keyAt(i)).findIndex((at) => u >= at.x - 6 && u <= at.x + KEY + 6 && v >= at.y - 6 && v <= at.y + KEY + 6);
        found({ thing: 'hub', x: u, y: v, key }, glass.distance - 0.01);
      }
      if (window) {
        const place = this.desktop(camera, x, y, width, height);
        const [left, top, wide, high] = window;
        if (place && place[0] > left && place[0] < left + wide && place[1] > top && place[1] < top + high && place[1] < MONITOR.high) best = { thing: 'window', name: '', x: 0, y: 0, key: -1 };
      }
      row?.traverse((each) => { if (each.name.startsWith('device_screen_')) { const hit = touches(each as THREE.Mesh); if (hit) found({ thing: 'device', name: each.name.slice(14) }, hit.distance - 0.02); } });
      return best;
    },
    desktop(camera: THREE.Camera, x: number, y: number, width: number, height: number): [number, number] | null {
      aim(camera, x, y, width, height);
      const [glass, wide] = [touches(hub), touches(monitor)];
      if (glass?.uv && !(wide && wide.distance < glass.distance)) return [glass.uv.x * 1024 + MONITOR.wide / 2 - 512, (1 - glass.uv.y) * 600 + MONITOR.high];
      return wide?.uv ? [wide.uv.x * MONITOR.wide, (1 - wide.uv.y) * MONITOR.high] : null;
    },
  };
}
