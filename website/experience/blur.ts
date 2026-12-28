// The camera: what lies far behind the hub is out of focus, bright things glow a little into what is
// beside them, the corners are a trace darker, and there is a hint of grain, as in a photograph.
//
// Everything but the hub is drawn first, into a picture that also keeps how far out of focus each
// point is (stored-light.js). That picture is blurred and laid on the canvas. Then the hub is drawn
// over it as always. So the hub keeps every point and every colour, and none of it runs out into the
// blur. Nothing stands between it and the camera while the lens is open: tests/journey.mjs checks it.
import * as THREE from 'three';
import { makeShafts } from './materials/air';
import { light } from './materials/stored-light';

/** What stays sharp is on this layer, everything else on layer 0. */
export const SHARP = 1;
const HALF = 2; // the blur is made with this part of the points in each direction
const MOST = 26; // the widest blur, as a radius in points of the smaller picture

const VERTEX = 'varying vec2 vAt; void main() { vAt = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
const make = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, defines = {}) =>
  new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false });

/** Collects light from a disc around each point. Something sharp in front gives nothing to what is
 *  blurred behind it. Squares stand for real amounts of light, roots for what is stored. */
const COLLECT = `
  uniform sampler2D uIn; uniform vec2 uPoint; uniform float uWide; varying vec2 vAt;
  void main() {
    vec4 here = texture2D(uIn, vAt);
    float mine = (here.a * 2. - 1.) * MOST;
    float wide = min(abs(mine), MOST) * uWide;
    vec3 sum = here.rgb * here.rgb;
    float all = 1.;
    if (wide > .5) for (int i = 0; i < TAPS; i++) {
      float r = sqrt((float(i) + .5) / float(TAPS)) * wide;
      float turn = float(i) * 2.39996323;
      vec4 tap = texture2D(uIn, vAt + vec2(cos(turn), sin(turn)) * r * uPoint);
      float its = (tap.a * 2. - 1.) * MOST;
      float w = its < mine - .5 ? smoothstep(-.75, .75, abs(its) - r) : 1.;
      sum += tap.rgb * tap.rgb * w;
      all += w;
    }
    gl_FragColor = vec4(sqrt(sum / all), here.a);
  }`;

export function makeBlur(phone: boolean) {
  const behind = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
  // Makes three draw into it exactly what it would draw on the canvas, colours and all.
  (behind as { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
  behind.texture.internalFormat = 'RGBA8'; // the colours are stored as they come
  const [small, soft] = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));

  const uPoint = { value: new THREE.Vector2() };
  const uPart = { value: 1 }; // how much of its width and height the first picture is drawn on
  const volume = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RGFormat });
  const few = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RedFormat }); // the same on a quarter of the points, for slower devices
  const shafts = makeShafts(behind.depthTexture, uPart, phone, few.texture);
  const haze = { value: new THREE.Color() };
  const gather = make({ uIn: { value: behind.texture }, uPoint, uPart }, `uniform sampler2D uIn; uniform vec2 uPoint; uniform float uPart; varying vec2 vAt;
    void main() {
      vec4 sum = vec4(0.);
      for (int i = 0; i < 4; i++) {
        vec4 each = texture2D(uIn, min(vAt + (vec2(float(i & 1), float(i >> 1)) - .5) * uPoint * .5, 1. - uPoint * .5) * uPart);
        sum += vec4(each.rgb * each.rgb, each.a);
      }
      gl_FragColor = vec4(sqrt(sum.rgb / 4.), sum.a / 4.);
    }`);
  const [first, second] = [[small, 16, 1], [soft, 7, 0.36]].map(([from, taps, wide]) =>
    make({ uIn: { value: (from as THREE.WebGLRenderTarget).texture }, uPoint, uWide: { value: wide } }, COLLECT, { TAPS: taps, MOST: `${MOST}.` }));
  // The glow of bright things, in a picture of an eighth of the size: what is bright, then spread out twice.
  const [bright, spread] = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
  const uStep = { value: new THREE.Vector2() };
  const pick = make({ uIn: { value: small.texture }, uPoint }, `uniform sampler2D uIn; uniform vec2 uPoint; varying vec2 vAt;
    void main() {
      vec3 sum = vec3(0.);
      for (int i = 0; i < 4; i++) { vec3 c = texture2D(uIn, vAt + (vec2(float(i & 1), float(i >> 1)) - .5) * uPoint * 2.).rgb; c *= c; sum += c * smoothstep(.5, 1., max(c.r, max(c.g, c.b))); }
      gl_FragColor = vec4(sqrt(sum / 4.), 1.);
    }`);
  const wash = make({ uIn: { value: null }, uStep }, `uniform sampler2D uIn; uniform vec2 uStep; varying vec2 vAt;
    void main() {
      vec3 sum = vec3(0.); float all = 0.;
      for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.); vec3 c = texture2D(uIn, vAt + uStep * float(i)).rgb; sum += c * c * w; all += w; }
      gl_FragColor = vec4(sqrt(sum / all), 1.);
    }`);
  const lay = make({ uVolume: { value: volume.texture }, uHaze: haze, uPoint, uSharp: { value: behind.texture }, uSoft: { value: small.texture }, uGlow: { value: bright.texture }, uLook: { value: 1 }, uSeed: { value: 0 }, uWide: { value: 1 }, uPart, uVeil: { value: new THREE.Color() }, uSides: { value: new THREE.Vector2() } }, `uniform sampler2D uSharp, uSoft, uGlow, uVolume; uniform vec3 uHaze; uniform vec2 uPoint; uniform float uLook, uSeed, uWide, uPart; uniform vec3 uVeil; uniform vec2 uSides; varying vec2 vAt;
    void main() {
      vec3 pixel = vec3(uPoint * .5, 0.);
      vec2 bound = vec2(uPart) - .5 * pixel.xy;
      vec2 at = min(vAt * uPart, bound);
      vec4 sharp = texture2D(uSharp, at);
      // Recover fine texture in the focal plane. Limit the lift on hard
      // silhouettes so chrome and lettering keep a clean edge.
      vec3 nearColour = (texture2D(uSharp, min(at + pixel.xz, bound)).rgb
                       + texture2D(uSharp, at - pixel.xz).rgb
                       + texture2D(uSharp, min(at + pixel.zy, bound)).rgb
                       + texture2D(uSharp, at - pixel.zy).rgb) * .25;
      vec3 detail = sharp.rgb - nearColour;
      vec3 crisp = clamp(sharp.rgb + clamp(detail * .35, -.024, .024), 0., 1.);
      vec3 colour = mix(crisp, texture2D(uSoft, vAt).rgb, smoothstep(.35, 1.1, abs(sharp.a * 2. - 1.) * MOST));
      // Average neighbouring paths rather than temporal smoothing. Stopping on a
      // chapter must give the same picture from both directions of travel.
      vec2 d = uPoint * .52;
      vec2 air = (texture2D(uVolume, vAt + d).rg + texture2D(uVolume, vAt - d).rg
                + texture2D(uVolume, vAt + vec2(d.x, -d.y)).rg + texture2D(uVolume, vAt - vec2(d.x, -d.y)).rg) * .25;
      colour *= 1. - .53 * air.g;
      colour += (1. - colour) * uHaze * air.r;
      vec3 glow = texture2D(uGlow, vAt).rgb;
      colour = sqrt(1. - (1. - colour * colour) * (1. - glow * glow * .26 * uLook));
      vec2 away = (vAt - .5) * vec2(uWide, 1.);
      colour *= 1. - uLook * .2 * smoothstep(.12, 1.1, dot(away, away));
      // Behind the text, but not over the hub, which is drawn later.
      float veil = uSides.x * (1. - smoothstep(.31, .57, vAt.x)) + uSides.y * (1. - smoothstep(.31, .57, 1. - vAt.x));
      colour = mix(colour, uVeil, veil * .93);
      // Grain: most of it in what is neither black nor white. It also hides the steps in a blurred wall.
      float grain = fract(sin(dot(floor(gl_FragCoord.xy) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(floor(gl_FragCoord.xy) + uSeed * 1.7, vec2(39.3461, 11.135))) * 24634.6345) - 1.;
      float middle = dot(colour, vec3(.3, .6, .1));
      colour += grain * (.5 + 3.4 * uLook * middle * (1.15 - middle)) / 255.;
      gl_FragColor = vec4(colour, 1.);
    }`, { MOST: `${MOST}.` });

  const sheet = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  sheet.frustumCulled = false;
  const paper = new THREE.Scene().add(sheet);
  const eye = new THREE.Camera();
  const size = new THREE.Vector2();
  const pass = (gl: THREE.WebGLRenderer, material: THREE.Material, to: THREE.WebGLRenderTarget | null) => { sheet.material = material; gl.setRenderTarget(to); gl.render(paper, eye); };

  /** Makes the pictures as large as this canvas needs them. points: how many for each point of the page.
   *  Sharper screens draw what is behind the hub with fewer: more would be lost in the blur. */
  let points = 1;
  const fit = (gl: THREE.WebGLRenderer, wanted = points) => {
    points = wanted;
    gl.getDrawingBufferSize(size);
    const share = Math.min(1, points / gl.getPixelRatio());
    const [wide, high] = [Math.round(size.x * share), Math.round(size.y * share)];
    if (behind.width === wide && behind.height === high) return;
    behind.setSize(wide, high);
    for (const each of [small, soft, volume]) each.setSize(Math.ceil(wide / HALF), Math.ceil(high / HALF));
    few.setSize(Math.ceil(wide / HALF / 2), Math.ceil(high / HALF / 2));
    for (const each of [bright, spread]) each.setSize(Math.ceil(wide / HALF / 4), Math.ceil(high / HALF / 4));
    uPoint.value.set(1 / small.width, 1 / small.height);
    for (const each of [behind, small, soft, volume, few, bright, spread]) gl.initRenderTarget(each); // now, not in the middle of a scroll
  };

  return {
    fit,
    /** A soft veil in the colour of the room under the text beside the hub: its colour, and how strong it is on the left and on the right. */
    haze: haze.value,
    veil: { colour: lay.uniforms.uVeil.value as THREE.Color, sides: lay.uniforms.uSides.value as THREE.Vector2 },
    /** Draws the scene. focus: how far away the hub is. open: how wide the lens is, both in metres.
     *  coarse: this computer is slow, so from close by, where everything behind the hub is soft anyway,
     *  it gets fewer points. part: how much of its width and height it is drawn on, without making it anew. grain: a number that belongs to the place in the film, so that the same place always looks the same.
     *  kept: nothing but small things moved since the last picture, so the light in the air is still right.
     *  dim: no sun shines in, so there is no light in the air to work out, only the contacts.
     *  slow: works out the light in the air for fewer points. from, to: the part of the width that will be seen. */
    draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, focus: number, open: number, coarse = false, grain = 0, part = 1, slow = false, from = 0, to = 1, kept = false, dim = false) {
      fit(gl);
      uPart.value = Math.max(0.42, (coarse ? 0.68 + 0.32 * THREE.MathUtils.smoothstep(focus, 0.6, 1.1) : 1) * part);
      behind.viewport.set(0, 0, Math.ceil(behind.width * uPart.value), Math.ceil(behind.height * uPart.value));
      // The formula of a thin lens, as a radius in points of the smaller picture.
      // At the centre of the comparison the aperture reaches zero. Keep the
      // focus encoding active there too (zero disables it and writes opaque alpha).
      const radius = (open / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / 2) * small.height / MOST;
      light.lens.value.set(Math.max(radius, 1e-6), 1 / focus);
      camera.layers.set(0);
      light.poolAt.value.set(1 / behind.viewport.z, 1 / behind.viewport.w);
      // What is not seen is not drawn, but for a margin: the blur, the glow and the contacts look beside themselves.
      const beside = Math.max(0.07, 128 / behind.viewport.z);
      const [left, right] = [Math.max(0, from - beside), Math.min(1, to + beside)];
      for (const each of [behind, volume, few]) {
        const wide = each === behind ? behind.viewport.z : each.width;
        each.scissorTest = right - left < 1;
        each.scissor.set(Math.floor(left * wide), 0, Math.ceil((right - left) * wide) + 1, each.height);
      }
      gl.setRenderTarget(behind);
      gl.render(scene, camera);
      light.lens.value.set(0, 0);
      shafts.aim(camera);
      if (kept) { /* as it is */ }
      else if (dim) pass(gl, shafts.contacts, volume);
      else if (slow) { pass(gl, shafts.rays, few); pass(gl, shafts.join, volume); }
      else pass(gl, shafts.material, volume);
      pass(gl, gather, small);
      pass(gl, first, soft);
      pass(gl, second, small);
      pass(gl, pick, bright);
      for (const wide of [1, 2.2]) {
        wash.uniforms.uIn.value = bright.texture;
        uStep.value.set(wide / bright.width, 0);
        pass(gl, wash, spread);
        wash.uniforms.uIn.value = spread.texture;
        uStep.value.set(0, wide / bright.height);
        pass(gl, wash, bright);
      }
      lay.uniforms.uLook.value = Math.min(1, open / 0.004);
      lay.uniforms.uWide.value = camera.aspect;
      lay.uniforms.uSeed.value = grain;
      pass(gl, lay, null);
      camera.layers.set(SHARP);
      gl.autoClear = false;
      gl.render(scene, camera);
      gl.autoClear = true;
      camera.layers.enable(0);
    },
    dispose() {
      for (const each of [behind, small, soft, volume, few, shafts.material, shafts.rays, shafts.join, shafts.contacts, bright, spread, gather, first, second, pick, wash, lay]) each.dispose();
      sheet.geometry.dispose();
    },
  };
}
