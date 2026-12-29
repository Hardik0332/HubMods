// How the tiles look: thick glass keys that shine with their picture, and the light they throw on
// the screen below them. All 32 are one mesh, and their shape is made in the shader.
import * as THREE from 'three';

/** The numbers of the panel, laid over its picture. x, y, width and height as parts of the screen. */
export const READINGS_GLSL = `
  uniform sampler2D uReadings; uniform vec4 uReadingsAt, uSongAt; uniform vec2 uSongPart;
  // on: 1 is the panel, 2 the card of the song on DashHub, which has the lower left corner of the same picture.
  vec3 withReadings(vec3 under, vec2 at, float on) {
    vec4 place = on < 1.5 ? uReadingsAt : uSongAt;
    vec2 in_ = (at - place.xy) / place.zw;
    if (on < .5 || in_.x < 0. || in_.y < 0. || in_.x > 1. || in_.y > 1.) return under;
    in_ = on < 1.5 ? vec2(in_.x, mix(uSongPart.y, 1., in_.y)) : in_ * uSongPart;
    vec4 over = texture2D(uReadings, in_);
    return mix(under, over.rgb, over.a);
  }`;

const CORNER = 7; // steps of a round corner
const BEVEL = 3;
function shape() {
  const [corner, profile, face, index] = [[], [], [], []];
  const ring = [];
  for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= CORNER; i++) { const a = ((from + i / CORNER) * Math.PI) / 2; ring.push([sx, sy, Math.cos(a), Math.sin(a)]); }
  // Rows of corners: over the round edge, then down the side. inset, drop, side; and the normal: out, up.
  const rows = [];
  for (let i = 0; i <= BEVEL; i++) { const t = (Math.PI / 2) * (i / BEVEL); rows.push([1 - Math.sin(t), 1 - Math.cos(t), 0, Math.sin(t), Math.cos(t)]); }
  rows.push([0, 1, 1, 1, 0]);
  const add = (r, [inset, drop, down, out, up], whole = 1) => { corner.push(...r); profile.push(inset, drop, down, whole); face.push(out, up); return corner.length / 4 - 1; };
  const at = rows.map((row) => ring.map((r) => add(r, row)));
  for (let j = 0; j + 1 < at.length; j++) for (let i = 0; i < ring.length; i++) { const k = (i + 1) % ring.length; index.push(at[j][i], at[j + 1][i], at[j + 1][k], at[j][i], at[j + 1][k], at[j][k]); }
  const middle = add(ring[0], rows[0], 0);
  for (let i = 0; i < ring.length; i++) index.push(middle, at[0][i], at[0][(i + 1) % ring.length]);
  const back = ring.map((r) => add(r, [0, 1, 1, 0, -1]));
  const behind = add(ring[0], [0, 1, 1, 0, -1], 0);
  for (let i = 0; i < ring.length; i++) index.push(behind, back[(i + 1) % ring.length], back[i]);
  const made = new THREE.InstancedBufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((corner.length / 4) * 3), 3));
  made.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 4));
  made.setAttribute('aProfile', new THREE.Float32BufferAttribute(profile, 4));
  made.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 2));
  made.setIndex(index);
  return made;
}

const INSTANCE = `
  attribute vec4 iRect, iState, iCorners, iEdges, iA, iB;`;
const PICTURES = `
  uniform sampler2D uA, uB; uniform vec2 uPanel; uniform float uDark;
  varying vec2 vAt; varying vec4 vA, vB; varying float vMix;
  // From one picture to the other: straight, or by way of dark glass, which is calmer while the
  // tiles cross each other.
  vec3 between(vec3 one, vec3 two) {
    if (uDark < .5) return mix(one, two, vMix);
    float gone = smoothstep(0., .42, vMix), come = smoothstep(.62, 1., vMix);
    return one * (1. - gone) + two * come + vec3(.0085, .0082, .0082) * gone * (1. - come);
  }
  ${READINGS_GLSL}`;

/** @param {number} count @param {Record<string, Float32Array>} buffers */
export function makeTiles(count, buffers) {
  const uniforms = {
    uA: { value: /** @type {THREE.Texture | null} */ (null) }, uB: { value: /** @type {THREE.Texture | null} */ (null) }, uPanel: { value: new THREE.Vector2() }, uDark: { value: 0 }, uShine: { value: 1 },
    uReadings: { value: /** @type {THREE.Texture | null} */ (null) }, uReadingsAt: { value: new THREE.Vector4() }, uSongAt: { value: new THREE.Vector4() }, uSongPart: { value: new THREE.Vector2() },
    uKeyWay: { value: new THREE.Vector3(-0.62, 0.62, 0.48).normalize() }, uMirror: { value: 1 },
  };
  const body = shape();
  const plate = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  const attributes = {};
  for (const [name, from] of Object.entries({ iRect: 'rect', iState: 'state', iCorners: 'corners', iEdges: 'edges', iA: 'a', iB: 'b' })) {
    attributes[name] = new THREE.InstancedBufferAttribute(buffers[from], 4).setUsage(THREE.DynamicDrawUsage);
    body.setAttribute(name, attributes[name]);
    plate.setAttribute(name, attributes[name]);
  }
  body.instanceCount = plate.instanceCount = count;

  const glass = new THREE.ShaderMaterial({
    uniforms, toneMapped: false,
    vertexShader: `${INSTANCE}
      attribute vec4 aCorner, aProfile; attribute vec2 aFace;
      varying vec2 vAt; varying vec4 vA, vB; varying float vMix, vUp; varying vec3 vNormalW, vWorld;
      const float ROUND = .0011, THICK = .0034;
      void main() {
        vec2 half_ = iRect.zw * .5, sign_ = aCorner.xy, way = aCorner.zw;
        float r = sign_.y > 0. ? (sign_.x > 0. ? iCorners.y : iCorners.x) : (sign_.x > 0. ? iCorners.z : iCorners.w);
        r = min(r, min(half_.x, half_.y));
        // Where a tile joins another, its edge is not round.
        vec2 free = vec2(sign_.x < 0. ? iEdges.x : iEdges.y, sign_.y > 0. ? iEdges.z : iEdges.w);
        // Where two tiles make one card, its outer edge goes on straight. Turning towards the neighbour would leave a notch.
        if (r < 1e-5 && min(free.x, free.y) < .999 && max(free.x, free.y) > .001) {
          vec2 out_ = way * free;
          way = normalize(dot(out_, out_) > 1e-4 ? out_ : sign_ * free);
        }
        float soft = abs(way.x) > .999 ? free.x : abs(way.y) > .999 ? free.y : mix(free.y, free.x, way.x * way.x);
        vec2 p = (sign_ * (half_ - r) + way * r - way * free * ROUND * aProfile.x) * aProfile.w;
        float z = -(aProfile.y * ROUND * soft + aProfile.z * THICK);
        vec3 n = normalize(vec3(way * aFace.x * max(free, .02), max(aFace.y, aFace.x > .99 ? 0. : .001)));
        vAt = p / iRect.zw + .5;
        // Turning over: at half the way it carries the other picture, and stands upright again.
        float turn = iState.y > .5 ? iState.y - 1. : iState.y;
        float a = turn * 3.14159265, c = cos(a), s = sin(a);
        vec3 at = vec3(p.x, p.y * c - (z + THICK * .5) * s, p.y * s + (z + THICK * .5) * c - THICK * .5);
        n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
        vec4 world = modelMatrix * vec4(at + vec3(iRect.xy, iState.x), 1.);
        vWorld = world.xyz;
        vNormalW = normalize(mat3(modelMatrix) * n);
        vA = iA; vB = iB; vMix = iState.z; vUp = aFace.y;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `${PICTURES}
      uniform vec3 uKeyWay; uniform float uMirror;
      varying float vUp; varying vec3 vNormalW, vWorld;
      vec3 carried() {
        vec2 a = vA.xy + vAt * vA.zw, b = vB.xy + vAt * vB.zw;
        vec3 one = vMix < .999 ? withReadings(texture2D(uA, a).rgb, a, uPanel.x) : vec3(0.);
        vec3 two = vMix > .001 ? withReadings(texture2D(uB, b).rgb, b, uPanel.y) : vec3(0.);
        return between(one, two);
      }
      void main() {
        vec3 n = normalize(vNormalW), v = normalize(cameraPosition - vWorld), m = reflect(-v, n);
        vec3 picture = carried();
        float front = smoothstep(.55, .98, vUp);
        // The side is the same glass, lit from within, darker towards the bottom.
        vec3 side = picture * .34 + vec3(.012);
        side *= .55 + .75 * max(dot(n, uKeyWay), 0.);
        vec3 colour = mix(side, picture, front);
        // The large lamp in its round edges, and a thin light along its outline.
        float lamp = smoothstep(.72, .97, dot(m, uKeyWay));
        float edge = pow(1. - max(dot(n, v), 0.), 4.);
        colour += vec3(1., .97, .92) * uMirror * (lamp * mix(.34, .02, front) + edge * .22 * (1. - front));
        gl_FragColor = vec4(colour, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const shine = new THREE.ShaderMaterial({
    uniforms, toneMapped: false, transparent: true, depthWrite: false,
    // Where the light of two tiles meets, the brighter one counts. Added up, it would make beads.
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `${INSTANCE}
      varying vec2 vAt, vFrom; varying vec4 vA, vB; varying float vMix, vStrong; varying vec2 vHalf;
      void main() {
        vec2 wide = iRect.zw + .022;
        vFrom = position.xy * wide;
        vHalf = iRect.zw * .5;
        vAt = clamp(vFrom / iRect.zw + .5, 0., 1.);
        vA = iA; vB = iB; vMix = iState.z;
        vStrong = smoothstep(0., .5, iState.w) * abs(cos(iState.y * 3.14159265));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(iRect.xy + vFrom, .0004, 1.);
      }`,
    fragmentShader: `${PICTURES}
      varying vec2 vFrom, vHalf; varying float vStrong; uniform float uShine;
      void main() {
        vec2 out_ = max(abs(vFrom) - vHalf + .003, 0.);
        float far = length(out_) / .011;
        float light = pow(max(1. - far, 0.), 2.2) * vStrong * uShine;
        if (light < .004) discard;
        vec3 one = textureLod(uA, vA.xy + mix(vec2(.5), vAt, .5) * vA.zw, 6.).rgb, two = textureLod(uB, vB.xy + mix(vec2(.5), vAt, .5) * vB.zw, 6.).rgb;
        gl_FragColor = vec4(between(one, two) * light * .42, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const [tiles, light] = [new THREE.Mesh(body, glass), new THREE.Mesh(plate, shine)];
  tiles.frustumCulled = light.frustumCulled = false;
  light.renderOrder = 1;
  return {
    tiles, light, uniforms,
    changed() { for (const each of Object.values(attributes)) each.needsUpdate = true; },
    dispose() { body.dispose(); plate.dispose(); glass.dispose(); shine.dispose(); },
  };
}

/** A finger on the glass: a soft light with a ring, as in the recording of the app. */
export function makeTouch() {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, toneMapped: false, uniforms: { uOn: { value: 0 }, uRing: { value: 0 } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uOn, uRing; varying vec2 vAt; void main() {
      float r = length(vAt), soft = fwidth(r);
      float disc = 1. - smoothstep(.42 - soft, .42 + soft, r), rim = disc * smoothstep(.36, .40, r);
      float far = .42 + .5 * uRing, wave = (1. - smoothstep(.02, .02 + soft * 1.5, abs(r - far))) * (1. - uRing) * step(.001, uRing);
      gl_FragColor = vec4(vec3(1.), (disc * .42 + rim * .4 + wave * .7) * uOn);
      if (gl_FragColor.a < .004) discard; }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.026), material);
  mesh.renderOrder = 5;
  mesh.visible = false;
  return { mesh, uniforms: material.uniforms, dispose() { mesh.geometry.dispose(); material.dispose(); } };
}
