// Light that can be seen in the air: halos around the lamps, and the rays of the sun. Soft flat
// shapes that are added to the picture, before the blur.
import * as THREE from 'three';
import { ACROSS, PANES, PLACES, UP, WAY } from './sun.js';

const COMMON = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor, /* so that nothing burns out */ blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
function quads(count, fill) {
  const made = new THREE.InstancedBufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(CORNERS.flatMap((v, i) => (i % 2 ? [v, 0] : [v])), 3));
  made.setIndex([0, 1, 2, 0, 2, 3]);
  made.instanceCount = count;
  for (const [name, size, values] of fill) made.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), size));
  return made;
}

/** One halo for each lamp. `lamps` are the meshes, `levels` says how far each is on. */
export function makeHalos(lamps) {
  const box = new THREE.Box3();
  const [middles, sizes, kinds] = [[], [], []];
  for (const each of lamps) {
    box.setFromObject(each, true);
    const [middle, size] = [box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3())];
    const strip = /strip/.test(each.name);
    const flat = /^(desk|side)_strip$/.test(each.name);
    const wide = strip ? (flat ? size.x / 2 + 0.1 : 0.055) : Math.max(size.x, size.y) * (/tiles/.test(each.name) ? 0.72 : /sign/.test(each.name) ? 0.95 : /bulb/.test(each.name) ? 2 : 1.5);
    middles.push(middle.x, middle.y, middle.z + 0.022);
    sizes.push(wide, strip ? (flat ? 0.1 : size.y / 2 + 0.03) : /tiles/.test(each.name) ? size.y * 0.72 : wide);
    kinds.push(flat ? 2 : strip ? 0 : 1, { true: 0.5 }[/tiles/.test(each.name)] ?? 1);
  }
  const levels = new THREE.InstancedBufferAttribute(new Float32Array(lamps.length), 1).setUsage(THREE.DynamicDrawUsage);
  const shape = quads(lamps.length, [['aMiddle', 3, middles], ['aSize', 2, sizes], ['aKind', 2, kinds]]);
  shape.setAttribute('aLevel', levels);
  const uniforms = { uColour: { value: new THREE.Color('#ffa648') }, uStrength: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    ...COMMON, uniforms,
    vertexShader: `attribute vec3 aMiddle; attribute vec2 aSize, aKind; attribute float aLevel; varying vec2 vAt; varying vec3 vHow;
      void main() {
        vAt = position.xy; vHow = vec3(aKind, aLevel);
        vec3 right = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
        gl_Position = projectionMatrix * viewMatrix * vec4(aMiddle + right * position.x * aSize.x + vec3(0., position.y * aSize.y, 0.), 1.);
      }`,
    fragmentShader: `uniform vec3 uColour; uniform float uStrength; varying vec2 vAt; varying vec3 vHow;
      void main() {
        vec2 far = 1. - vAt * vAt;
        float strip = exp(-vAt.x * vAt.x * 7.) * smoothstep(0., .5, 1. - abs(vAt.x)) * smoothstep(0., .08, 1. - abs(vAt.y)) * .42;
        float round = max(0., 1. - length(vAt)); round *= round * .62;
        float low = exp(-max(vAt.y + .15, 0.) * 3.2) * smoothstep(-1., -.1, vAt.y) * smoothstep(0., .4, 1. - abs(vAt.x)) * smoothstep(0., .3, 1. - vAt.y) * .3;
        float light = vHow.x < .5 ? strip : vHow.x < 1.5 ? round : low;
        gl_FragColor = vec4(uColour * light * vHow.y * vHow.z * uStrength, 0.);
      }`,
  });
  const mesh = new THREE.Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return { mesh, levels, uniforms, dispose: () => { shape.dispose(); material.dispose(); } };
}

/** The rays of the sun, one for each pane of the two windows (see sun.js). */
export function makeRays() {
  const middles = PLACES.flatMap((place) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => place.clone().addScaledVector(ACROSS, i * PANES.wide[0]).addScaledVector(UP, j * PANES.wide[1]).toArray())));
  const shape = quads(middles.length / 3, [['aMiddle', 3, middles]]);
  const uniforms = { uStrength: { value: 0 }, uColour: { value: new THREE.Color('#ffe2b4') }, uWay: { value: WAY } };
  const material = new THREE.ShaderMaterial({
    ...COMMON, uniforms, depthTest: false, // or things would cut them off with a hard line
    vertexShader: `attribute vec3 aMiddle; uniform vec3 uWay; varying vec2 vAt; varying vec3 vPlace;
      void main() {
        // From a little inside the room to the wall or the desk, whatever comes first.
        float end = min((aMiddle.z + .47) / uWay.z, aMiddle.y / uWay.y);
        vec3 at = aMiddle + uWay * (1.9 * (.5 - position.y * .5) - end);
        vec3 side = normalize(cross(uWay, cameraPosition - at));
        vAt = position.xy;
        vPlace = at + side * position.x * .27;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.);
      }`,
    fragmentShader: `uniform vec3 uColour; uniform float uStrength; varying vec2 vAt; varying vec3 vPlace;
      void main() {
        // The picture on the monitor stays clear: what lies before it is thinner.
        vec3 way = vPlace - cameraPosition;
        vec3 at = cameraPosition + way * ((-.075 - cameraPosition.z) / way.z);
        float screen = smoothstep(.47, .41, abs(at.x)) * smoothstep(.24, .185, abs(at.y - .342));
        float wide = smoothstep(0., .4, 1. - abs(vAt.x));
        float along = smoothstep(-1., .1, vAt.y) * (1. - smoothstep(.45, 1., vAt.y));
        gl_FragColor = vec4(uColour * wide * along * uStrength * (1. - .85 * screen), 0.);
      }`,
  });
  const mesh = new THREE.Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return { mesh, uniforms, dispose: () => { shape.dispose(); material.dispose(); } };
}
