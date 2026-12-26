// The whole desk. The website uses the same places.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { group, mm } from '../shape.js';
import { backdrop } from './backdrop.js';
import { devices, sideboard } from './devices.js';
import { headphones, keyboard, lamp, mat, mouse, room, table, used } from './desk.js';
import { hub } from './hub.js';
import { monitor } from './monitor.js';
import { pc } from './pc.js';

export const PLACES = {
  hub: [0, 0, 0], monitor: [0, 0, 0], pc: [-0.612, 0, -0.1], keyboard: [-0.03, mm(3), 0.225], mouse: [0.245, mm(3), 0.225],
  mat: [0.02, 0, 0.215], headphones: [0.535, 0, 0.0], lamp: [0.76, 0, -0.17], plant: [0.565, 0, -0.27],
};
export const TURNS = { headphones: -0.5, mouse: -0.06, pc: 0.04, lamp: 0.35, keyboard: 0.035 };
export const SCALES = { plant: 0.72 };

const found = (name) => new GLTFLoader().loadAsync(`/workshop/downloads/${name}/${name}.gltf`).then(({ scene }) => {
  scene.traverse((each) => { each.castShadow = each.receiveShadow = true; });
  return scene;
});

export async function parts(m) {
  const all = {
    room: room(m), backdrop: backdrop(m), desk: group('desk', table(m), mat(m)), hub: hub(m), monitor: monitor(m), pc: pc(m),
    keyboard: keyboard(m), mouse: mouse(m), headphones: headphones(m), lamp: lamp(m), used: used(m), plant: await plant(),
    side: sideboard(m), devices: devices(m),
  };
  all.desk.getObjectByName('mat').position.set(...PLACES.mat);
  return all;
}
export const plant = async () => group('plant', await found('potted_plant_04'));
