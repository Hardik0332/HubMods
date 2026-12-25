// Photographs the finished models. Each picture is the mean of 24 with the camera a fraction of a
// pixel further: finer edges, but the same light as in the live page.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { forScreen, light, load, screens as shown } from '/experience/materials/stored-light.js';
import { roomLight } from '/experience/materials/room.js';
import { makeShade } from '/experience/materials/sun.js';

const COUNT = 24;
const vertexShader = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }';
let kept = null;

async function stage(phone) {
  if (kept?.phone === phone) return kept;
  const renderer = kept?.renderer ?? new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.environment = await roomLight(renderer, '/public/textures/room.webp');
  const { all, shining, more } = await load('/public', { phone });
  scene.add(all, await more());
  scene.updateMatrixWorld(true);
  const shade = makeShade(phone);
  shade.draw(renderer, scene, 0);
  shade.draw(renderer, scene, 1);
  return (kept = { phone, renderer, scene, all, shining });
}

window.shoot = async ({ size, camera, target, fov = 28, screens = {}, levels = {}, turn = 0, exposure = 1, phone = false, sharp = 2, blur = 0 }) => {
  const { renderer, scene, all, shining } = await stage(phone);
  const dim = { sky: ['#dfe8f5', 0.74], key: ['#ffe6c4', 2.4], glow: ['#ffb45c', 0], inside: ['#ffd6a6', 0.5], mirror: 1, lift: 0.2, shape: 1, ...levels };
  for (const [name, value] of Object.entries(dim)) if (Array.isArray(value)) light[name].value.set(value[0]).multiplyScalar(value[1]); else if (name === 'mirror') light.mirror.value.setScalar(value); else light[name].value = value;
  shining.evening.forEach(({ material }) => { material.emissiveIntensity = 4 * (dim.glow[1] > 0); }); // the lamps on the wall
  renderer.setPixelRatio(sharp);
  renderer.setSize(...size);
  renderer.toneMappingExposure = exposure;
  document.body.replaceChildren(renderer.domElement);
  all.traverse((each) => { if (/^(case|card)_fan_\d+$/.test(each.name)) each.rotation.z += turn; });
  for (const [name, picture] of Object.entries(screens)) shown[name.replace('_screen', '')].next.value = forScreen(await new THREE.TextureLoader().loadAsync(picture));
  const eye = new THREE.PerspectiveCamera(fov, size[0] / size[1], 0.02, 20);
  eye.position.set(...camera);
  eye.lookAt(...target);
  renderer.compile(scene, eye);

  // How long one picture takes, as on the live page.
  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  renderer.setRenderTarget(null);
  const times = [];
  for (let i = 0; i < 12; i++) {
    const from = performance.now();
    renderer.render(scene, eye);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until it is drawn
    times.push(performance.now() - from);
  }
  const { calls, triangles } = renderer.info.render;

  const [wide, high] = size.map((each) => each * sharp);
  const one = new THREE.WebGLRenderTarget(wide, high, { type: THREE.HalfFloatType, samples: 4 });
  const sum = new THREE.WebGLRenderTarget(wide, high, { type: THREE.FloatType });
  const add = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { one: { value: one.texture } }, vertexShader, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, fragmentShader: `uniform sampler2D one; varying vec2 at; void main() { gl_FragColor = vec4(min(texture2D(one, at).rgb, 6.) / ${COUNT}., 1. / ${COUNT}.); }` }));
  const develop = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { sum: { value: sum.texture } }, vertexShader, depthTest: false, fragmentShader: 'uniform sampler2D sum; varying vec2 at; void main() { gl_FragColor = vec4(texture2D(sum, at).rgb, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
  const halton = (at, base) => { let [f, r] = [1, 0]; for (; at > 0; at = Math.floor(at / base)) { f /= base; r += f * (at % base); } return r; };
  renderer.setRenderTarget(sum);
  renderer.setClearColor('#000000', 0);
  renderer.clear();
  const [from, to] = [new THREE.Vector3(...camera), new THREE.Vector3(...target)];
  const [side, top] = [new THREE.Vector3().setFromMatrixColumn(eye.matrixWorld, 0), new THREE.Vector3().setFromMatrixColumn(eye.matrixWorld, 1)];
  for (let i = 1; i <= COUNT; i++) {
    if (blur) { // like a lens that is open: sharp at the target, soft before and behind it
      const [a, r] = [halton(i, 2) * 2 * Math.PI, Math.sqrt(halton(i, 3)) * blur];
      eye.position.copy(from).addScaledVector(side, Math.cos(a) * r).addScaledVector(top, Math.sin(a) * r);
      eye.lookAt(to);
    }
    eye.setViewOffset(wide, high, halton(i, 5) - 0.5, halton(i, 7) - 0.5, wide, high);
    renderer.setRenderTarget(one);
    renderer.render(scene, eye);
    renderer.setRenderTarget(sum);
    renderer.autoClear = false;
    add.render(renderer);
    renderer.autoClear = true;
  }
  renderer.setRenderTarget(null);
  develop.render(renderer);
  one.dispose(); sum.dispose();
  return { calls, triangles, ms: +times.sort((a, b) => a - b)[6].toFixed(1) };
};
window.ready = true;
