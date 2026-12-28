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
  /** A picture that is drawn into exactly as on the canvas, colours, smooth edges and all. */
  const makeCanvas = (options = {}) => {
    const made = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace, ...options });
    (made as { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
    made.texture.internalFormat = 'RGBA8'; // the colours are stored as they come
    return made;
  };
  // What is behind the hub: in its full size, and in smaller ones for a device that draws fewer points. Each has
  // exactly the size that is needed, because the edges are made smooth over the whole of it, however little is
  // drawn: on a phone that took longer than the drawing.
  type Behind = { by: number; target: THREE.WebGLRenderTarget };
  const behinds: Behind[] = [];
  const makeBehind = (by: number): Behind => ({ by, target: makeCanvas({ depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) }) });
  behinds.push(makeBehind(1));
  // The smaller pictures for the blur, the glow and the light in the air. Phones have a second, smaller set for
  // while the picture moves.
  const makeSet = () => {
    const [small, soft, bright, spread] = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
    const volume = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RGFormat });
    const few = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RedFormat }); // the light on a quarter of the points, for slower devices
    return { small, soft, bright, spread, volume, few };
  };
  const sets = [makeSet(), ...(phone ? [makeSet()] : [])];
  const { small, soft, bright, volume, few } = sets[0];

  const uPoint = { value: new THREE.Vector2() };
  const uPart = { value: 1 }; // how much of its width and height the first picture is drawn on
  const shafts = makeShafts(behinds[0].target.depthTexture, uPart, phone, few.texture);
  const haze = { value: new THREE.Color() };
  const gather = make({ uIn: { value: behinds[0].target.texture }, uPoint, uPart }, `uniform sampler2D uIn; uniform vec2 uPoint; uniform float uPart; varying vec2 vAt;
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
  const laid = { uVolume: { value: volume.texture }, uHaze: haze, uPoint, uSharp: { value: behinds[0].target.texture }, uSoft: { value: small.texture }, uGlow: { value: bright.texture }, uLook: { value: 1 }, uSeed: { value: 0 }, uWide: { value: 1 }, uPart, uTexel: { value: new THREE.Vector2() }, uVeil: { value: new THREE.Color() }, uSides: { value: new THREE.Vector2() } };
  /** The room: sharp and soft put together, with the light in the air, the contacts and the glow. */
  const ROOM = `uniform sampler2D uSharp, uSoft, uGlow, uVolume; uniform vec3 uHaze; uniform vec2 uPoint, uTexel; uniform float uPart, uLook; varying vec2 vAt;
    vec3 room() {
      vec3 pixel = vec3(uTexel, 0.);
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
      return sqrt(1. - (1. - colour * colour) * (1. - glow * glow * .26 * uLook));
    }`;
  /** The lens: darker corners, the veil under the text, and grain. */
  const LENS = `uniform float uSeed, uWide; uniform vec3 uVeil; uniform vec2 uSides;
    vec3 lens(vec3 colour) {
      vec2 away = (vAt - .5) * vec2(uWide, 1.);
      colour *= 1. - uLook * .2 * smoothstep(.12, 1.1, dot(away, away));
      // Behind the text, but not over the hub, which is drawn later.
      float veil = uSides.x * (1. - smoothstep(.31, .57, vAt.x)) + uSides.y * (1. - smoothstep(.31, .57, 1. - vAt.x));
      colour = mix(colour, uVeil, veil * .93);
      // Grain: most of it in what is neither black nor white. It also hides the steps in a blurred wall.
      float grain = fract(sin(dot(floor(gl_FragCoord.xy) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(floor(gl_FragCoord.xy) + uSeed * 1.7, vec2(39.3461, 11.135))) * 24634.6345) - 1.;
      float middle = dot(colour, vec3(.3, .6, .1));
      return colour + grain * (.5 + 3.4 * uLook * middle * (1.15 - middle)) / 255.;
    }`;
  const lay = make(laid, `${ROOM} ${LENS} void main() { gl_FragColor = vec4(lens(room()), 1.); }`, { MOST: `${MOST}.` });

  // Gliding, for slower phones while the picture moves, as headsets for virtual reality do it. What is behind the
  // hub is drawn in every second picture only, by a camera that sees a little more than the real one. The room is
  // kept (`kept`) together with how far away each point is (one divided by the distance). In every picture it is
  // moved to where the camera is by then (`glide`), and the hub is drawn over it anew, with every point of the
  // screen. So the hub is never late or coarse, and the room has more points than the phone could draw each time.
  const kept = phone ? new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType }) : null;
  const keep = make({ ...laid, uDepth: { value: null }, uFar: { value: new THREE.Vector2() } }, `${ROOM} uniform sampler2D uDepth; uniform vec2 uFar;
    float near(vec2 by) { return texture2D(uDepth, min(vAt * uPart + by * uTexel, vec2(uPart) - .5 * uTexel)).r; }
    void main() {
      // The closest of the points around it: so the edge of a thing moves with the thing, and does not tear.
      float d = min(near(vec2(0.)), min(min(near(vec2(2., 0.)), near(vec2(-2., 0.))), min(near(vec2(0., 2.)), near(vec2(0., -2.)))));
      d = min(d, min(min(near(vec2(1.5)), near(vec2(-1.5))), min(near(vec2(1.5, -1.5)), near(vec2(-1.5, 1.5)))));
      gl_FragColor = vec4(room(), (d * 2. - 1. + uFar.x) * uFar.y);
    }`, { MOST: `${MOST}.` });
  // It comes after the hub, at the far end of the picture, so that nothing is worked out behind the hub.
  const glide = make({ ...laid, uKept: { value: kept?.texture ?? null }, uFrom: { value: new THREE.Matrix4() }, uRay: { value: new THREE.Vector4() }, uFine: { value: new THREE.Vector2() } }, `uniform float uLook; varying vec2 vAt; ${LENS}
    uniform sampler2D uKept; uniform mat4 uFrom; uniform vec4 uRay; uniform vec2 uFine;
    void main() {
      // Where was the point that is here now? Look somewhere, see where that would be now, and correct by the difference.
      vec2 at = vAt;
      for (int i = 0; i < 2; i++) {
        vec4 now = uFrom * vec4((at * 2. - 1.) * uRay.xy + uRay.zw, -1., texture2D(uKept, at).a);
        at += vAt - (now.xy / now.w * .5 + .5);
      }
      vec3 c = texture2D(uKept, at).rgb;
      vec3 a = texture2D(uKept, at + vec2(uFine.x, 0.)).rgb, b = texture2D(uKept, at - vec2(uFine.x, 0.)).rgb;
      vec3 d = texture2D(uKept, at + vec2(0., uFine.y)).rgb, e = texture2D(uKept, at - vec2(0., uFine.y)).rgb;
      c = clamp(c + (c - (a + b + d + e) * .25) * .8, min(c, min(min(a, b), min(d, e))), max(c, max(max(a, b), max(d, e))));
      gl_FragColor = vec4(lens(c), 1.);
    }`);
  glide.vertexShader = VERTEX.replace('0., 1.)', '1., 1.)');
  glide.depthTest = true;

  const sheet = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  sheet.frustumCulled = false;
  const paper = new THREE.Scene().add(sheet);
  const eye = new THREE.Camera();

  // On phones the finished picture is not drawn on the canvas, but on one of these, and then laid on the canvas,
  // which always has every point of the screen: the first has them too, the second is for a slower phone while the
  // picture moves. It is made sharper while it is enlarged.
  const fronts = phone ? [makeCanvas(), makeCanvas()] : [];
  let ground: THREE.Mesh | null = null; // what lies behind the hub, drawn in one go with it
  if (phone) {
    ground = new THREE.Mesh(sheet.geometry, lay);
    ground.frustumCulled = false;
    ground.renderOrder = -100;
    ground.layers.set(SHARP);
    ground.matrixAutoUpdate = false;
  }
  const enlarge = make({ uIn: { value: null }, uPoint: { value: new THREE.Vector2() }, uSharper: { value: 0 } }, `uniform sampler2D uIn; uniform vec2 uPoint; uniform float uSharper; varying vec2 vAt;
    void main() {
      vec3 c = texture2D(uIn, vAt).rgb;
      if (uSharper > 0.) {
        // Never brighter or darker than what is beside it: no seams of light around things.
        vec3 a = texture2D(uIn, vAt + vec2(uPoint.x, 0.)).rgb, b = texture2D(uIn, vAt - vec2(uPoint.x, 0.)).rgb;
        vec3 d = texture2D(uIn, vAt + vec2(0., uPoint.y)).rgb, e = texture2D(uIn, vAt - vec2(0., uPoint.y)).rgb;
        vec3 low = min(min(a, b), min(d, e)), high = max(max(a, b), max(d, e));
        c = clamp(c + (c - (a + b + d + e) * .25) * uSharper, min(low, c), max(high, c));
      }
      gl_FragColor = vec4(c, 1.);
    }`);
  const size = new THREE.Vector2();
  const pass = (gl: THREE.WebGLRenderer, material: THREE.Material, to: THREE.WebGLRenderTarget | null) => { sheet.material = material; gl.setRenderTarget(to); gl.render(paper, eye); };

  /** Makes the pictures as large as this canvas needs them. points: how many for each point of the page.
   *  Sharper screens draw what is behind the hub with fewer: more would be lost in the blur.
   *  parts: the smaller sizes that will be asked for. whole: the size of the finished picture while it moves. */
  let [points, parts, moving] = [1, [] as number[], 1];

  const resize = (gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, wide: number, high: number) => {
    [wide, high] = [Math.max(1, Math.ceil(wide)), Math.max(1, Math.ceil(high))];
    if (target.width === wide && target.height === high) return;
    target.setSize(wide, high);
    state.gliding = state.rested = false; // it is empty now
    gl.initRenderTarget(target); // now, not in the middle of a scroll
  };
  const fit = (gl: THREE.WebGLRenderer, wanted = points, smaller = parts, whole = moving) => {
    [points, parts, moving] = [wanted, smaller, whole];
    gl.getDrawingBufferSize(size);
    if (phone) {
      resize(gl, fronts[0], size.x, size.y);
      if (whole < 1) resize(gl, fronts[1], size.x * whole, size.y * whole); else resize(gl, fronts[1], 1, 1);
    }
    const share = Math.min(1, points / gl.getPixelRatio());
    const [wide, high] = [Math.round(size.x * share), Math.round(size.y * share)];
    const all = [1, ...smaller].sort((a, b) => a - b);
    while (behinds.length > all.length) { const { target } = behinds.pop()!; target.depthTexture?.dispose(); target.dispose(); }
    if (kept) resize(gl, kept, wide * all[0], high * all[0]);
    all.forEach((by, i) => { behinds[i] ??= makeBehind(by); behinds[i].by = by; resize(gl, behinds[i].target, by === 1 ? wide : wide * by, by === 1 ? high : high * by); });
    sets.forEach((set, i) => {
      const by = HALF * (i + 1);
      for (const each of [set.small, set.soft, set.volume]) resize(gl, each, wide / by, high / by);
      resize(gl, set.few, wide / by / 2, high / by / 2);
      for (const each of [set.bright, set.spread]) resize(gl, each, wide / by / 4, high / by / 4);
    });
  };

  const eyeOf = () => { const made = new THREE.PerspectiveCamera(); made.matrixAutoUpdate = made.matrixWorldAutoUpdate = false; return made; };
  /** wide: the camera of the room that is being made. seen: that of the room that is shown. rest: that of the last picture that stood still. before: the real one, a picture ago. */
  const wide = eyeOf();
  const state = { gliding: false, rested: false, next: 'mirror' as 'mirror' | 'room' | 'soften', seen: eyeOf(), rest: eyeOf(), before: eyeOf() };
  const copyCamera = (to: THREE.PerspectiveCamera, from: THREE.PerspectiveCamera) => {
    for (const name of ['matrixWorld', 'matrixWorldInverse', 'projectionMatrix', 'projectionMatrixInverse'] as const) to[name].copy(from[name]);
    [to.fov, to.near, to.far, to.aspect] = [from.fov, from.near, from.far, from.aspect];
  };
  /** The camera of the next room: it sees a little more, most of it on the side to which the view is moving, because
   *  the room will be shown for some more pictures. focus: how far away the middle of the picture is. */
  const widen = (camera: THREE.PerspectiveCamera, focus: number) => {
    copyCamera(wide, camera);
    const { elements: p } = wide.projectionMatrix;
    // What is in the middle now was here in the last picture. So the view moves by this much, each time.
    here.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-focus).add(there.setFromMatrixPosition(camera.matrixWorld));
    here.applyMatrix4(state.before.matrixWorldInverse).applyMatrix4(state.before.projectionMatrix);
    there.set(0, 0, focus > 0 ? -focus : -1).applyMatrix4(camera.projectionMatrix); // the lens is not always centred
    for (const [size, shift, by] of [[0, 8, here.x - there.x], [5, 9, here.y - there.y]]) {
      const far = THREE.MathUtils.clamp(3.5 * by, -0.6, 0.6);
      const [low, high] = [Math.min(-1, -1 + far) - 0.04, Math.max(1, 1 + far) + 0.04];
      const scale = 2 / (high - low);
      p[shift] = (p[shift] + (low + high) / 2) * scale;
      p[size] *= scale;
    }
    wide.projectionMatrixInverse.copy(wide.projectionMatrix).invert();
  };
  /** Whether two cameras are so close to each other that the room of one can be moved to the other. */
  const [here, there] = [new THREE.Vector3(), new THREE.Vector3()];
  const close = (a: THREE.PerspectiveCamera, b: THREE.PerspectiveCamera) => {
    if (here.setFromMatrixPosition(a.matrixWorld).distanceTo(there.setFromMatrixPosition(b.matrixWorld)) > 0.2) return false;
    return here.setFromMatrixColumn(a.matrixWorld, 2).dot(there.setFromMatrixColumn(b.matrixWorld, 2)) > 0.975;
  };
  /** Takes the smallest picture of the room that has enough points, and the smaller ones for its blur. */
  const choose = (wanted: number, { small, soft, bright, volume, few }: (typeof sets)[number]) => {
    const { by, target } = behinds.find((each) => each.by >= wanted - 0.001)!;
    uPart.value = Math.min(1, wanted / by);
    uPoint.value.set(1 / small.width, 1 / small.height);
    laid.uTexel.value.set(1 / target.width, 1 / target.height);
    first.uniforms.uIn.value = pick.uniforms.uIn.value = laid.uSoft.value = small.texture;
    second.uniforms.uIn.value = soft.texture;
    laid.uGlow.value = bright.texture;
    laid.uVolume.value = volume.texture;
    gather.uniforms.uIn.value = laid.uSharp.value = target.texture;
    shafts.material.uniforms.uFew.value = few.texture;
    shafts.material.uniforms.uDepth.value = target.depthTexture;
    return target;
  };
  const lensAt = (camera: THREE.PerspectiveCamera, open: number, grain: number) => {
    laid.uLook.value = Math.min(1, open / 0.004);
    laid.uWide.value = camera.aspect;
    laid.uSeed.value = grain;
  };
  const drawRoom = (gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, focus: number, open: number, wanted: number, set: (typeof sets)[number], from: number, to: number) => {
    const behind = choose(wanted, set);
    behind.viewport.set(0, 0, Math.ceil(behind.width * uPart.value), Math.ceil(behind.height * uPart.value));
    // The formula of a thin lens, as a radius in points of the smaller picture.
    // At the centre of the comparison the aperture reaches zero. Keep the
    // focus encoding active there too (zero disables it and writes opaque alpha).
    const radius = (open / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / 2) * set.small.height / MOST;
    light.lens.value.set(Math.max(radius, 1e-6), 1 / focus);
    camera.layers.set(0);
    light.poolAt.value.set(1 / behind.viewport.z, 1 / behind.viewport.w);
    // What is not seen is not drawn, but for a margin: the blur, the glow and the contacts look beside themselves.
    const beside = Math.max(0.07, 128 / behind.viewport.z);
    const [left, right] = [Math.max(0, from - beside), Math.min(1, to + beside)];
    for (const each of [behind, set.volume, set.few]) {
      const wide = each === behind ? behind.viewport.z : each.width;
      each.scissorTest = right - left < 1;
      each.scissor.set(Math.floor(left * wide), 0, Math.ceil((right - left) * wide) + 1, each.height);
    }
    gl.setRenderTarget(behind);
    gl.render(scene, camera);
    light.lens.value.set(0, 0);
    return [left, right];
  };
  /** The light in the air, the contacts, the blur and the glow for the room that was drawn last. */
  const soften = (gl: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, { small, soft, bright, spread, volume, few }: (typeof sets)[number], slow: boolean, same: boolean, dim: boolean, brief: boolean) => {
    shafts.aim(camera);
    if (same) { /* as it is */ }
    else if (dim) pass(gl, shafts.contacts, volume);
    else if (slow) { pass(gl, shafts.rays, few); pass(gl, shafts.join, volume); }
    else pass(gl, shafts.material, volume);
    pass(gl, gather, small);
    pass(gl, first, soft);
    pass(gl, second, small);
    pass(gl, pick, bright);
    for (const wide of brief ? [1.6] : [1, 2.2]) {
      wash.uniforms.uIn.value = bright.texture;
      uStep.value.set(wide / bright.width, 0);
      pass(gl, wash, spread);
      wash.uniforms.uIn.value = spread.texture;
      uStep.value.set(0, wide / bright.height);
      pass(gl, wash, bright);
    }
  };

  return {
    fit,
    /** A soft veil in the colour of the room under the text beside the hub: its colour, and how strong it is on the left and on the right. */
    haze: haze.value,
    veil: { colour: lay.uniforms.uVeil.value as THREE.Color, sides: lay.uniforms.uSides.value as THREE.Vector2 },
    /** Draws the scene. focus: how far away the hub is. open: how wide the lens is, both in metres.
     *  coarse: this computer is slow, so from close by, where everything behind the hub is soft anyway,
     *  it gets fewer points. part: how much of its width and height it is drawn on. grain: a number that belongs to the place in the film, so that the same place always looks the same.
     *  same: nothing but small things moved since the last picture, so the light in the air is still right.
     *  whole: on phones, the part of the width and height that the finished picture is drawn on.
     *  dim: no sun shines in, so there is no light in the air to work out, only the contacts.
     *  slow: works out the light in the air for fewer points. from, to: the part of the width that will be seen. */
    draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, focus: number, open: number, coarse = false, grain = 0, part = 1, slow = false, from = 0, to = 1, same = false, dim = false, whole = 1) {
      fit(gl);
      const set = sets[whole < 1 && sets.length > 1 ? 1 : 0];
      const [left, right] = drawRoom(gl, scene, camera, focus, open, Math.max(0.3, (coarse ? 0.68 + 0.32 * THREE.MathUtils.smoothstep(focus, 0.6, 1.1) : 1) * part), set, from, to);
      soften(gl, camera, set, slow, same, dim, whole < 0.7);
      lensAt(camera, open, grain);
      state.gliding = false;
      state.rested = whole === 1 && part === 1 && right - left >= 1;
      if (state.rested && phone) copyCamera(state.rest, camera);
      if (ground) {
        if (ground.parent !== scene) scene.add(ground);
        ground.material = lay;
        const front = fronts[whole < 1 ? 1 : 0];
        front.scissorTest = right - left < 1;
        front.scissor.set(Math.round(from * front.width), 0, Math.round(to * front.width) - Math.round(from * front.width), front.height);
        enlarge.uniforms.uIn.value = front.texture;
        enlarge.uniforms.uPoint.value.set(1 / front.width, 1 / front.height);
        enlarge.uniforms.uSharper.value = whole < 1 ? 1.1 : 0;
        camera.layers.set(SHARP);
        gl.setRenderTarget(front);
        gl.render(scene, camera);
        camera.layers.enable(0);
        return;
      }
      pass(gl, lay, null);
      camera.layers.set(SHARP);
      gl.autoClear = false;
      gl.render(scene, camera);
      gl.autoClear = true;
      camera.layers.enable(0);
    },
    /** Draws a picture on the way from one place to the next: see `glide`. mirror: draws what the desk mirrors. */
    glide(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, focus: number, open: number, grain: number, dim: boolean, mirror: (camera: THREE.PerspectiveCamera) => void) {
      fit(gl);
      const set = sets[sets.length - 1];
      const room = () => { mirror(wide); drawRoom(gl, scene, wide, focus, open, parts[0] ?? 1, set, 0, 1); };
      const publish = (from: THREE.PerspectiveCamera) => {
        const p = from.projectionMatrix.elements;
        keep.uniforms.uDepth.value = shafts.material.uniforms.uDepth.value;
        keep.uniforms.uFar.value.set(p[10], 1 / p[14]);
        lensAt(camera, open, grain);
        pass(gl, keep, kept);
        copyCamera(state.seen, from);
      };
      const all = () => { widen(camera, focus); room(); soften(gl, wide, set, true, false, dim, true); publish(wide); state.next = 'mirror'; };
      if (!state.gliding) {
        copyCamera(state.before, camera);
        // The picture that stood still is the first one to be moved.
        if (state.rested && close(state.rest, camera)) { choose(1, sets[0]); publish(state.rest); state.next = 'mirror'; } else all();
        state.gliding = true;
      } else if (!close(state.seen, camera)) all(); // a jump, for example from the menu
      else if (state.next === 'room') { drawRoom(gl, scene, wide, focus, open, parts[0] ?? 1, set, 0, 1); state.next = 'soften'; }
      else {
        if (state.next === 'soften') { soften(gl, wide, set, true, false, dim, true); publish(wide); }
        widen(camera, focus);
        mirror(wide);
        state.next = 'room';
      }
      copyCamera(state.before, camera);
      // To where the camera is now.
      const { elements: p } = state.seen.projectionMatrix;
      glide.uniforms.uRay.value.set(1 / p[0], 1 / p[5], p[8] / p[0], p[9] / p[5]);
      glide.uniforms.uFrom.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(state.seen.matrixWorld);
      glide.uniforms.uFine.value.set(1 / kept!.width, 1 / kept!.height);
      lensAt(camera, open, grain);
      if (ground!.parent !== scene) scene.add(ground!);
      ground!.material = glide;
      ground!.renderOrder = 100;
      camera.layers.set(SHARP);
      gl.setRenderTarget(null);
      gl.render(scene, camera);
      camera.layers.enable(0);
      ground!.material = lay;
      ground!.renderOrder = -100;
    },
    /** Lays the finished picture on the canvas, on phones. */
    show(gl: THREE.WebGLRenderer) { if (phone && !state.gliding) pass(gl, enlarge, null); },
    dispose() {
      ground?.removeFromParent();
      behinds.forEach(({ target }) => target.depthTexture?.dispose());
      for (const each of [enlarge, keep, glide, ...(kept ? [kept] : []), ...fronts, ...behinds.map(({ target }) => target), ...sets.flatMap((set) => Object.values(set)), shafts.material, shafts.rays, shafts.join, shafts.contacts, gather, first, second, pick, wash, lay]) each.dispose();
      sheet.geometry.dispose();
    },
  };
}
