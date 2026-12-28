// Lamp halos and volumetric light through the windows.
import * as THREE from 'three';
import { ACROSS, airTime, BLIND, DEEP, HALF, PANES, PLACES, SPLIT, UP, WAY, shade } from './sun.js';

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

/** Steam and dust share a depth-tested point cloud. A negative weight marks
 *  a wisp of steam, with its phase and speed held in the initial position. */
export function makeDust() {
  let seed = 117;
  const sample = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const coords = [], weights = [];
  for (let i = 0; i < 1600; i++) {
    coords.push(sample() * 1.7 - .85, sample() * .82 + .025, sample() * .62 - .29);
    weights.push(.15 + .85 * sample() ** 3);
  }
  const dust = weights.length;
  for (let plume = 0; plume < 3; ++plume) for (let i=0; i<52; i++) {
    coords.push(.335 + .014*(plume-1), .09+i/52*.136, -.01 + .009*Math.sin(2.4*plume));
    weights.push(-1-plume);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  shape.setAttribute('weight', new THREE.Float32BufferAttribute(weights, 1));
  const strength = { value: 0 }, height = { value: 1 };
  const material = new THREE.ShaderMaterial({
    ...COMMON,
    uniforms: {
      uStrength: strength, uHeight: height, uAirTime: airTime, uShade: shade.map, uLeaves: shade.leaves, uRight: { value: ACROSS },
      uUp: { value: UP }, uDir: { value: WAY }, uCentre: { value: PLACES[0] },
    },
    vertexShader: `attribute float weight; varying float vLight; varying vec3 vPosition;
      uniform float uStrength, uHeight, uAirTime;
      void main() {
        if (weight < 0.) {
          float lane = -weight;
          float age = fract((position.y-.09)/.136 + uAirTime*(.305+.02*lane));
          float twist = 6.*age + lane*2.15 - 1.8*uAirTime;
          vec2 swirl = vec2(sin(twist),cos(twist*1.15)) * (.003+.012*age);
          swirl.x += .014*age*age + .004*sin(10.*age+.85*uAirTime+lane);
          vPosition = vec3(position.x+swirl.x, .091+.139*age,position.z+swirl.y);
          gl_Position = projectionMatrix*modelViewMatrix*vec4(vPosition,1.);
          vLight = -smoothstep(.0,.16,age)*(1.-smoothstep(.19,1.,age));
          gl_PointSize = clamp((.014+.042*age)*.5*uHeight*projectionMatrix[1][1]/max(gl_Position.w,.01),2.,112.);
          return;
        }
        float phase = dot(position,vec3(16.,23.,8.));
        vPosition = position + vec3(.015*sin(.52*uAirTime + phase),.024*sin(.38*uAirTime + phase*2.3),.01*cos(.33*uAirTime+phase));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPosition, 1.);
        vLight = weight * uStrength * smoothstep(.12, .4, gl_Position.w);
        gl_PointSize = clamp((1.2 + weight * 2.8) / sqrt(max(.08, gl_Position.w)), 1., 7.);
      }`,
    fragmentShader: `varying float vLight; varying vec3 vPosition;
      uniform vec3 uRight, uUp, uDir, uCentre;
      uniform highp sampler2DShadow uShade;
      uniform sampler2D uLeaves;
      ${BLIND}
      void main() {
        if (vLight < 0.) {
          vec2 dist = gl_PointCoord-.5;
          float veil = exp(-dot(dist,dist)*15.);
          gl_FragColor = vec4(vec3(1.,.97,.91)*(-vLight)*.041*veil,0.);
          return;
        }
        vec3 v = vPosition - uCentre;
        vec2 at = vec2(dot(v, uRight), dot(v, uUp));
        vec2 uv = at / ${2 * HALF} + .5;
        float d = .5 - dot(v, uDir) / ${DEEP}.;
        float lit = textureLod(uShade, vec3(uv.x * .5, uv.y, d), 0.);
        lit *= (1. - textureLod(uLeaves, breeze(uv), 0.).r) * throughSlats(at);
        vec2 p = gl_PointCoord - .5;
        gl_FragColor = vec4(vec3(1., .8, .5) * vLight * lit * exp(-dot(p,p) * 14.), 0.);
      }`,
  });
  const mesh = new THREE.Points(shape, material);
  mesh.renderOrder = 7;
  mesh.onBeforeRender = (renderer) => {
    height.value = renderer.getRenderTarget()?.viewport.w ?? renderer.domElement.height;
    const first = strength.value > .01 ? 0 : dust;
    shape.setDrawRange(first, weights.length-first);
  };
  return { mesh, strength, dispose: () => { shape.dispose(); material.dispose(); } };
}

/** Integrate shafts of light between the lens and the first opaque surface.
 *  Each step looks up the same shadow map and leaf silhouettes as the desk.
 *  The short paths in a close-up need finer sampling than a distant wall.
 *  On slower devices the light in the air is worked out for fewer points (`rays`), and `join` lays it back
 *  along the edges of things, together with the contacts, which need every point. */
export function makeShafts(depth, part, phone, few) {
  const uniforms = {
    uAirTime: airTime, uDepth: { value: depth }, uPart: part, uScale: { value: new THREE.Vector2() }, uWorld: { value: new THREE.Matrix4() },
    uEye: { value: new THREE.Vector3() }, uDir: { value: WAY }, uRight: { value: ACROSS }, uUp: { value: UP },
    uShade: shade.map, uLeaves: shade.leaves, uShadeOn: shade.on,
    uCentre: { value: PLACES[0] }, uOther: { value: PLACES[1] },
    uSpacing: { value: new THREE.Vector2(...PANES.wide) }, uOpen: { value: new THREE.Vector2(...PANES.open) },
  };
  uniforms.uFew = { value: few };
  const make = (what) => new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms, defines: { STEPS: phone ? 18 : 36, NEIGHBOURS: phone ? 6 : 12, [what]: 1 },
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 vAt;
      uniform sampler2D uDepth, uLeaves, uFew;
      uniform highp sampler2DShadow uShade;
      uniform vec3 uEye, uDir, uRight, uUp, uCentre, uOther;
      uniform vec2 uSpacing, uOpen, uShadeOn;
      uniform float uPart;
      uniform mat4 uWorld;
      uniform vec2 uScale;
      // Small, depth-tested contacts between neighbouring surfaces. The green
      // channel travels through the same half-size pass as the light shafts.
      float contact(vec3 p, float seed, float distanceToEye) {
        vec3 n = cross(dFdx(p), dFdy(p));
        n *= inversesqrt(max(dot(n,n),1e-18));
        float angle = seed*6.283185;
        vec2 axis = vec2(cos(angle),sin(angle));
        vec2 span = uScale * min(.033/distanceToEye,.062);
        float total = 0.;
        for(int j=0;j<NEIGHBOURS;j++) {
          float f = (float(j)+.65)/float(NEIGHBOURS);
          vec2 point = clamp(vAt+axis*span*(.07+.93*f*f),.001,.999);
          float z = textureLod(uDepth,point*uPart,0.).r;
          vec4 q = uWorld*vec4(vec3(point,z)*2.-1.,1.);
          vec3 delta = q.xyz/q.w-p;
          float r = length(delta);
          total += max(0.,(dot(n,delta)-.00024)/max(.0001,r)-.085)*(1.-smoothstep(.009,.043,r));
          axis = mat2(-.73737,.67549,-.67549,-.73737)*axis;
        }
        return clamp(1.7*total/float(NEIGHBOURS),0.,.8);
      }
      ${BLIND}
      // How far away a point is, for comparing neighbours.
      float away(vec2 at) {
        vec4 q = uWorld * vec4(vec3(at, textureLod(uDepth, at * uPart, 0.).r) * 2. - 1., 1.);
        return distance(q.xyz / q.w, uEye);
      }
      // The light of the nearest few points that lie as far away as this one.
      float laidBack(float far) {
        vec2 many = vec2(textureSize(uFew, 0));
        vec2 at = vAt * many - .5;
        vec2 middle = floor(at + .5);
        float sum = 0., all = 0.;
        for (int i = 0; i < 9; i++) {
          vec2 one = clamp(middle + vec2(float(i % 3), float(i / 3)) - 1., vec2(0.), many - 1.);
          vec2 off = one - at;
          vec2 where = (one + .5) / many;
          float w = exp(-dot(off, off) * .9) / (.0004 + pow(abs(away(where) - far) / far, 2.));
          sum += w * texelFetch(uFew, ivec2(one), 0).r;
          all += w;
        }
        return sum / all;
      }
      void main() {
        float depth = texture2D(uDepth, vAt * uPart).r;
        vec4 pos = uWorld * vec4(vec3(vAt, depth) * 2. - 1., 1.);
        vec3 path = pos.xyz / pos.w - uEye;
        vec3 ray = normalize(path);
        float distanceInRoom = min(4., length(path));
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        #ifdef CONTACTS
        float lit = 0.;
        #elif !defined(JOIN)
        // Skip the empty space on the viewer's side of the desk.
        float start = ray.z < -.01 ? clamp((uEye.z - .6) / -ray.z, 0., distanceInRoom) : 0.;
        float dt = (distanceInRoom - start) / float(STEPS);
        float slope = abs(dot(ray, uUp + .38 * uRight));
        float footprint = dt * slope / .122;
        float volume = 0.;
        for (int i = 0; i < STEPS; ++i) {
          vec3 p = uEye + ray * (start + (float(i) + fract(jitter + float(i) * .618034)) * dt);
          bool side = p.x < ${SPLIT};
          vec3 v = p - (side ? uOther : uCentre);
          vec2 at = vec2(dot(v, uRight), dot(v, uUp));
          vec2 pane = abs(at - clamp(floor(at / uSpacing + .5), -1., 1.) * uSpacing);
          vec2 mask = 1. - smoothstep(uOpen - .017, uOpen + .017, pane);
          vec2 uv = at / ${2 * HALF} + .5;
          float d = .5 - dot(v, uDir) / ${DEEP}.;
          float visible = textureLod(uShade, vec3((uv.x + float(side)) * .5, uv.y, d), 0.);
          float leaf = textureLod(uLeaves, breeze(uv), 0.).r;
          // Keep the air clear near the lens. The denser layer by the
          // window gives the edges of the beams some definition.
          float density = exp(-6.2 * abs(v.z + .126)) * smoothstep(-.035, .055, p.y);
          volume += mask.x * mask.y * density * visible * (1. - leaf) * throughSlats(at, footprint) * (side ? uShadeOn.y : uShadeOn.x);
        }
        float phase = .72 + 1.2 * pow(max(0., dot(ray, uDir)), 3.);
        phase *= 1. + 1.45 * (1. - smoothstep(.015, .19, slope));
        float lit = 1. - exp(-volume * dt * phase * 2.65);
        #else
        float lit = laidBack(length(path));
        #endif
        #ifdef RAYS
        gl_FragColor = vec4(lit, 0., 0., 1.);
        #else
        gl_FragColor = vec4(lit, contact(pos.xyz / pos.w, jitter, max(.04, length(path))), 0., 1.);
        #endif
      }`,
  });
  return { material: make('ALL'), rays: make('RAYS'), join: make('JOIN'), contacts: make('CONTACTS'), aim(camera) {
    uniforms.uScale.value.set(camera.projectionMatrix.elements[0]*.5, camera.projectionMatrix.elements[5]*.5);
    uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    uniforms.uWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
  } };
}
