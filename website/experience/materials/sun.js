// The sun: which way it shines, the windows it comes through, and its shadows. Nothing it shines on
// moves, so the shadows are drawn once, into a picture that all surfaces read.
import * as THREE from 'three';

/** Towards the sun. Its light is parallel, as it is outside. */
export const WAY = new THREE.Vector3(2.65, 1.76, 1.28).normalize();
export const ACROSS = new THREE.Vector3(0, 1, 0).cross(WAY).normalize();
export const UP = WAY.clone().cross(ACROSS);
/** There are two windows: one lights the desk, the other the sideboard with the devices. Each shines
 *  around one of these points; left of `SPLIT` the second one counts. */
export const PLACES = [new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(-3.3, 0.1, 0)];
export const SPLIT = -1.72;
/** A window has three by three panes. How far apart they are, half of what is open, how soft the edges are. */
export const PANES = { wide: [0.62, 0.8], open: [0.268, 0.345], soft: [0.02, 0.024] };
/** The picture of the shadows reaches this far from the point, and this far along the light. */
export const [HALF, DEEP] = [1.35, 7];
/** What throws shadows is on this layer. */
export const CASTS = 3;

const number = (value) => value.toFixed(5);
const vec = (value) => `vec${value.toArray().length}(${value.toArray().map(number).join()})`;
export const shade = { map: { value: /** @type {THREE.Texture | null} */ (null) }, near: { value: /** @type {THREE.Texture | null} */ (null) }, leaves: { value: /** @type {THREE.Texture | null} */ (null) }, on: { value: new THREE.Vector2() } };

// A partly drawn blind. Both the light in the air and the shadows on the desk
// use this same window in the sun's coordinate system.
export const airTime = { value: 0 };
export const BLIND = `
  uniform float uAirTime;
  vec2 breeze(vec2 uv) {
    // The panes stay fixed while the branches outside sway at different rates.
    float branch = 8.*uv.x + 3.4*uv.y;
    return uv + vec2(.0043*sin(.78*uAirTime+branch) + .0018*sin(1.41*uAirTime+19.*uv.y),
                     .0025*cos(.89*uAirTime+branch) + .0013*sin(1.62*uAirTime+21.*uv.x));
  }
  float throughSlats(vec2 at, float footprint) {
    float h = at.y + .38 * at.x;
    float gap = abs(fract((h + .038) / .122) - .5);
    float band = smoothstep(.215, .37, gap);
    float high = 1. - smoothstep(.026, .043, abs(h - .178));
    // A thin opening needs filtering for long steps through the room.
    float width = max(.035, footprint * .48);
    float slit = .035 / width * (1. - smoothstep(.35 * width, 1.65 * width, gap));
    float light = max(max(band, high), slit);
    return .06 + .94 * mix(light, .49, smoothstep(.22, .75, footprint));
  }
  float throughSlats(vec2 at) {
    return throughSlats(at, 0.);
  }`;

/** How much sun a place gets: 0 to 1. `up` is the way its surface faces. */
export const sunlight = (taps) => `
  ${BLIND}
  uniform float uShape; uniform highp sampler2DShadow uShade; uniform sampler2D uNear, uLeaves; uniform vec2 uShadeOn;
  float pane(float x, float wide, float open, float soft) {
    return 1. - smoothstep(open - soft, open + soft, abs(x - clamp(floor(x / wide + .5), -1., 1.) * wide));
  }
  float sunlight(vec3 place, vec3 up) {
    bool second = place.x < ${number(SPLIT)};
    vec3 from = place - (second ? ${vec(PLACES[1])} : ${vec(PLACES[0])});
    vec2 at = vec2(dot(from, ${vec(ACROSS)}), dot(from, ${vec(UP)}));
    float light = mix(1., pane(at.x, ${number(PANES.wide[0])}, ${number(PANES.open[0])}, ${number(PANES.soft[0])}) * pane(at.y, ${number(PANES.wide[1])}, ${number(PANES.open[1])}, ${number(PANES.soft[1])}), uShape);
    light *= mix(1., throughSlats(at), .88 * uShape);
    if (light < .004 || (second ? uShadeOn.y : uShadeOn.x) < .5 || max(abs(at.x), abs(at.y)) > ${number(HALF - 0.03)}) return light;
    from += up * .0013;
    float depth = .5 - dot(from, ${vec(WAY)}) / ${number(DEEP)};
    vec2 uv = vec2(dot(from, ${vec(ACROSS)}), dot(from, ${vec(UP)})) / ${number(HALF * 2)} + .5;
    light *= 1. - .95 * textureLod(uLeaves, breeze(uv), 0.).r;
    uv.x = (uv.x + (second ? 1. : 0.)) * .5;
    // The farther away what throws the shadow, the softer its edge.
    vec2 near = textureLod(uNear, uv, 0.).rg;
    float wide = clamp((depth - near.r - near.g / 255.) * ${number(DEEP * 0.0095)}, .0008, .0095);
    // A slanted surface must not lie in its own shadow: each point is compared with where the surface is there.
    vec2 slope = vec2(dot(up, ${vec(ACROSS)}), dot(up, ${vec(UP)})) / max(dot(up, ${vec(WAY)}), .2);
    float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float sum = 0.;
    for (int i = 0; i < ${taps}; i++) {
      float a = turn + float(i) * 2.39996323;
      vec2 off = vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / ${taps}.) * wide;
      sum += textureGrad(uShade, vec3(uv + off * vec2(${number(0.5 / (HALF * 2))}, ${number(1 / (HALF * 2))}), depth + (dot(slope, off) - .0007) * ${number(1 / DEEP)}), vec2(0.), vec2(0.));
    }
    return light * sum / ${taps}.;
  }`;

const camera = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0, DEEP);
camera.layers.set(CASTS);
camera.matrixAutoUpdate = false;
const VERTEX = 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

/** A plant at the window, which only its shadow tells of: twigs with leaves, given as the way of each
 *  twig right and up from the middle of the light. It is far from everything it darkens, so its
 *  shadow is soft everywhere, and a small blurred picture is enough. */
const TWIGS = [
  { way: [[0.7, 0.12], [0.4, 0.05], [0.18, -0.02], [0.02, -0.05]], leaves: 12, size: 0.085 },
  { way: [[0.86, 0.02], [0.64, -0.03], [0.4, -0.1]], leaves: 8, size: 0.095 },
  { way: [[-0.8, -0.02], [-0.45, -0.13], [-0.16, -0.23]], leaves: 11, size: 0.09 },
];
function twigs() {
  const [positions, index] = [[], []];
  const add = (a, u) => positions.push(a / HALF, u / HALF, 0) / 3 - 1;
  for (const { way, leaves, size } of TWIGS) {
    const line = new THREE.CatmullRomCurve3(way.map(([a, u]) => new THREE.Vector3(a, u, 0)));
    for (let i = 0; i < 24; i++) {
      const [p, q] = [line.getPointAt(i / 24), line.getPointAt((i + 1) / 24)];
      const n = [add(p.x, p.y - 0.003), add(p.x, p.y + 0.003), add(q.x, q.y + 0.003), add(q.x, q.y - 0.003)];
      index.push(n[0], n[1], n[2], n[0], n[2], n[3]);
    }
    for (let i = 0; i <= leaves; i++) {
      const [t, side] = [Math.min(1, (i + 0.4) / leaves), i % 2 ? 1 : -1];
      const [from, along] = [line.getPointAt(t), line.getTangentAt(t)];
      const turn = Math.atan2(along.y, along.x) + side * (0.7 + 0.5 * Math.sin(i * 2.7));
      const long = size * (0.75 + 0.35 * Math.sin(i * 1.9 + 1));
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const ring = Array.from({ length: 14 }, (_, k) => {
        const a = (k / 14) * 2 * Math.PI;
        const [x, y] = [long * (0.5 - 0.5 * Math.cos(a)), long * 0.36 * Math.sin(a) * (1 + 0.45 * Math.cos(a))];
        return add(from.x + x * c - y * s, from.y + x * s + y * c);
      });
      for (let k = 1; k < 13; k++) index.push(ring[0], ring[k], ring[k + 1]);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(index);
}

/** Makes the pictures of the shadows: sharp ones, and small ones that say how near things are to the sun. */
export function makeShade(phone) {
  const [size, small] = phone ? [1536, 384] : [3072, 768];
  const sharp = new THREE.WebGLRenderTarget(size * 2, size, { format: THREE.RedFormat, generateMipmaps: false });
  sharp.depthTexture = new THREE.DepthTexture(size * 2, size, THREE.UnsignedShortType);
  sharp.depthTexture.compareFunction = THREE.LessEqualCompare;
  sharp.depthTexture.minFilter = sharp.depthTexture.magFilter = THREE.LinearFilter;
  const how = { format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
  const [rough, near] = [0, 1].map((i) => new THREE.WebGLRenderTarget(small * 2, small, { ...how, depthBuffer: !i }));
  const PACKED = 'float whole = floor(z * 255.) / 255.; gl_FragColor = vec4(whole, (z - whole) * 255., 0., 1.);';
  const depth = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: `void main() { float z = min(gl_FragCoord.z, .9999); ${PACKED} }` });
  const least = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { uIn: { value: rough.texture } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D uIn; void main() {
      float z = 1.;
      ivec2 here = ivec2(gl_FragCoord.xy);
      for (int x = -4; x <= 4; x++) for (int y = -4; y <= 4; y++) { vec2 p = texelFetch(uIn, clamp(here + ivec2(x, y), ivec2(0), textureSize(uIn, 0) - 1), 0).rg; z = min(z, p.r + p.g / 255.); }
      ${PACKED} }`,
  });
  const sheet = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), least);
  sheet.frustumCulled = false;
  const paper = new THREE.Scene().add(sheet);
  const eye = new THREE.Camera();
  // The plant at the window: drawn once, then blurred in both directions.
  const [leaves, half] = [0, 1].map(() => new THREE.WebGLRenderTarget(512, 512, { format: THREE.RedFormat, depthBuffer: false }));
  const drawLeaves = () => {
    const plain = (fragmentShader, uniforms = {}) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader });
    const [black, blur] = [plain('void main() { gl_FragColor = vec4(1.); }'), plain('uniform sampler2D uIn; uniform vec2 uStep; void main() { float sum = 0., all = 0.; for (int i = -5; i <= 5; i++) { float w = exp(-float(i * i) / 4.); sum += w * texture2D(uIn, gl_FragCoord.xy / 512. + uStep * float(i)).r; all += w; } gl_FragColor = vec4(sum / all); }', { uIn: { value: null }, uStep: { value: new THREE.Vector2() } })];
    const plant = new THREE.Mesh(twigs(), black);
    plant.frustumCulled = false;
    const [alone, over] = [new THREE.Scene().add(plant), new THREE.Mesh(sheet.geometry, blur)];
    over.frustumCulled = false;
    return { run(gl) {
      gl.setRenderTarget(leaves); gl.clear(); gl.render(alone, eye);
      const both = new THREE.Scene().add(over);
      for (const [from, to, x, y] of [[leaves, half, 1, 0], [half, leaves, 0, 1]]) { blur.uniforms.uIn.value = from.texture; blur.uniforms.uStep.value.set(x / 512, y / 512); gl.setRenderTarget(to); gl.render(both, eye); }
      plant.geometry.dispose(); black.dispose(); blur.dispose();
    } };
  };
  return {
    /** Draws the shadows around one of the two places. */
    draw(gl, scene, place) {
      camera.matrixWorld.makeBasis(ACROSS, UP, WAY).setPosition(PLACES[place].clone().addScaledVector(WAY, DEEP / 2));
      camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
      camera.matrix.copy(camera.matrixWorld);
      const [before, background] = [gl.getRenderTarget(), scene.background];
      scene.overrideMaterial = depth;
      scene.background = null;
      const into = (target, high) => { target.viewport.set(place * high, 0, high, high); target.scissor.copy(target.viewport); target.scissorTest = true; gl.setRenderTarget(target); };
      const [colour, alpha] = [gl.getClearColor(new THREE.Color()), gl.getClearAlpha()];
      gl.setClearColor('#ffffff', 1);
      for (const [target, high] of [[sharp, size], [rough, small]]) { into(target, high); gl.clear(); gl.render(scene, camera); }
      scene.overrideMaterial = null;
      scene.background = background;
      into(near, small);
      gl.render(paper, eye);
      gl.setClearColor('#000000', 0);
      if (!shade.leaves.value) drawLeaves().run(gl);
      shade.leaves.value = leaves.texture;
      gl.setClearColor(colour, alpha);
      gl.setRenderTarget(before);
      shade.map.value = sharp.depthTexture;
      shade.near.value = near.texture;
      shade.on.value.setComponent(place, 1);
    },
    dispose() {
      shade.on.value.set(0, 0);
      shade.map.value = shade.near.value = shade.leaves.value = null;
      for (const each of [sharp, rough, near, leaves, half, depth, least]) each.dispose();
      sheet.geometry.dispose();
    },
  };
}
