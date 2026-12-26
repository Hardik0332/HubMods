// Checks the finished files of both sets the way the website will use them. "faults" has to be empty.
import fs from 'node:fs';
import { studio } from './studio.mjs';

const size = (file) => fs.statSync(`../public/${file}`).size;
await Promise.all([false, true].map(async (phone) => {
  const end = phone ? '-phone' : '';
  const { tab, close } = await studio();
  const found = await tab.evaluate(async (phone) => {
    const THREE = await import('three');
    const { load } = await import('/experience/materials/stored-light.js');
    const { all } = await load('/public', { phone });
    all.updateMatrixWorld(true);
    const faults = [];
    const names = new Set();
    let [triangles, meshes] = [0, 0];
    all.traverse((each) => {
      names.add(each.name);
      if (!each.isMesh) return;
      meshes++;
      triangles += each.geometry.index.count / 3;
      const shines = /^(case_light|lamp_light|monitor_light|pc_glow)$|^bulb_glass/.test(each.name);
      const pictured = ['desk_top', 'desk_mat', 'wall', 'floor'].includes(each.name);
      if (!shines && !each.geometry.attributes[pictured ? 'uv1' : '_light']) faults.push(`${each.name} has no light`);
      const m = each.material;
      if (!shines && !m.map && !m.normalMap && !m.roughnessMap && !m.clearcoatRoughnessMap) faults.push(`${each.name} has no texture`);
      if ((m.map || m.normalMap) && !each.geometry.attributes.uv) faults.push(`${each.name} has no place for its texture`);
    });
    const fans = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `case_fan_0${i}`).concat(['card_fan_1', 'card_fan_2', 'card_fan_3']);
    for (const name of ['hub_screen', 'hub_glass', 'hub_base', 'monitor_screen', 'case_light', 'lamp_light', 'case_glass_side', 'case_glass_front', 'desk_strip', 'sign_glow', ...[1, 2, 3, 4, 5].map((i) => `wall_strip_left_${i}`), ...[1, 2, 3].map((i) => `wall_strip_right_${i}`), ...fans]) if (!names.has(name)) faults.push(`no ${name}`);
    const box = (each) => { each.geometry.computeBoundingBox(); return each.geometry.boundingBox; };
    for (const name of fans) {
      const fan = all.getObjectByName(name);
      const back = fan.matrixWorld.clone().invert();
      const sum = new THREE.Box3();
      fan.traverse((each) => { if (each.isMesh) sum.union(box(each).clone().applyMatrix4(back.clone().multiply(each.matrixWorld))); });
      const { x, y } = sum.getCenter(new THREE.Vector3());
      if (Math.hypot(x, y) > 0.004) faults.push(`${name} turns ${(Math.hypot(x, y) * 1000).toFixed(1)} mm beside its middle`);
    }
    for (const name of ['hub_screen', 'monitor_screen']) {
      const uv = all.getObjectByName(name).geometry.attributes.uv;
      const ends = [0, 1].flatMap((k) => { const row = Array.from({ length: uv.count }, (_, i) => uv.getComponent(i, k)); return [Math.min(...row), Math.max(...row)]; });
      if (ends.some((each, i) => Math.abs(each - (i % 2)) > 0.002)) faults.push(`${name} cannot show a whole picture: ${ends}`);
    }
    // Its four corners, which the website projects to place the clickable page on them.
    const screen = all.getObjectByName('hub_screen');
    const { position, uv } = screen.geometry.attributes;
    const corner = (u, v) => { for (let i = 0; i < uv.count; i++) if (Math.abs(uv.getX(i) - u) + Math.abs(uv.getY(i) - v) < 0.01) return new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(screen.matrixWorld); };
    const [w, h] = [corner(0, 0).distanceTo(corner(1, 0)), corner(0, 0).distanceTo(corner(0, 1))].map((v) => v * 1000);
    if (Math.abs(w / h - 1024 / 600) > 0.005) faults.push(`hub_screen is ${w} x ${h}`);
    return { faults, meshes, triangles, screen: [w, h].map((v) => +v.toFixed(1)) };
  }, phone);
  await close();
  const models = size(`models/setup${end}.glb`);
  const lights = ['desk_top', 'desk_mat', 'wall', 'floor', 'monitor'].reduce((sum, name) => sum + size(`textures/light-${name}${end}.webp`), 0);
  const first = size(`textures/hub-deck-browser${end}.webp`) + size(`textures/monitor-browser${end}.webp`) + size('textures/room.webp');
  const mb = (models + lights + first) / 1e6;
  if (mb > (phone ? 2.5 : 5)) found.faults.push(`${mb.toFixed(2)} MB is too much`);
  if (found.meshes > 150) found.faults.push('too many parts to draw');
  console.log(phone ? 'phone  ' : 'desktop', `${mb.toFixed(2)} MB for the first scene (models ${(models / 1e6).toFixed(2)}, light ${(lights / 1e6).toFixed(2)}, screens ${(first / 1e6).toFixed(2)})`, JSON.stringify(found));
}));
