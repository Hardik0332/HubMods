// Draws the finished models with their stored light (see workshop/bake.mjs) in place of lamps and
// shadow maps: one pass, nothing to calculate but textures. Also used by the workshop's camera.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ROW } from '../row.js';
import { airTime, CASTS, shade, sunlight, WAY } from './sun.js';
import { surfaceFor } from './surfaces.js';
import { shutter } from './motion.js';
import { hardware } from './hardware.js';
import { BEZEL, GLASS, finish, trim } from './finishes.js';
import { READINGS_GLSL } from './tiles.js';

const RANGE = 'vec4(1.25, .6, 2.5, 1.25)'; // as in bake.mjs
const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLACK.needsUpdate = true;
const PICTURES = ['desk_top', 'desk_mat', 'wall', 'floor', 'side_top'];
/** These come with the devices, after everything else. */
const LATER = ['side_top'];
/** Which colour of light-monitor.webp is whose. The desk hides the floor from the monitor. */
const PART = { desk_top: 'r', desk_mat: 'g', wall: 'b', floor: '', side_top: '' };
const WOOD = /^(desk|side)_top$/;

/** What can be changed. sky: the room, key: the sun (its own light comes from sun.js, stored is only
 *  what other things throw back of it), glow: all lamps of the evening, inside: the light in the PC,
 *  monitor and hub: what the screens send out, mirror: how strongly things mirror the room. `shape`
 *  is how much the sun shines through a window. */
export const light = {
  sky: { value: new THREE.Color('#e6eaef').multiplyScalar(0.50) },
  key: { value: new THREE.Color('#fff2e2').multiplyScalar(0.80) },
  glow: { value: new THREE.Color('#ffd9ac').multiplyScalar(0.0) },
  inside: { value: new THREE.Color('#ffd6a6').multiplyScalar(0.5) },
  monitor: { value: new THREE.Color(0, 0, 0) },
  hub: { value: new THREE.Color(0, 0, 0) },
  mirror: { value: new THREE.Color(1, 1, 1) },
  /** What the desk mirrors (pool.ts): the picture, how to read it, and one divided by the size of what is drawn on. */
  pool: { value: /** @type {THREE.Texture} */ (BLACK) },
  poolHow: { value: new THREE.Vector4() },
  poolAt: { value: new THREE.Vector2(1, 1) },
  /** For blur.ts: how strong the blur is, and one divided by the distance of the focus. 0: no blur. */
  lens: { value: new THREE.Vector2() },
  /** The paint of the wall: light by day, darker in the evening. */
  wall: { value: new THREE.Color(1, 1, 1) },
  /** How much a bright room throws back into its dark corners. */
  lift: { value: 0 },
  shape: { value: 0 },
  sweep: { value: .17 },
  /** Lamps that were switched by hand: where each is, and how much light it gives more (or less) than usual. */
  own: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  ownOn: { value: 0 },
};
const picture = () => ({ value: /** @type {THREE.Texture} */ (BLACK) });
/** What the numbers of the panel are drawn on, and where they belong. The tiles use the same. */
export const readings = { picture: picture(), at: { value: new THREE.Vector4(0, 0, 1, 1) }, songAt: { value: new THREE.Vector4(0, 0, 1, 1) }, songPart: { value: new THREE.Vector2(1, 1) } };
/** What a screen shows: two pictures, how far the second has replaced the first (mix), and power.
 *  bare: the tiles have taken the picture away (x), also the buttons at its top (y). gloss: how much the glass mirrors.
 *  window: a window that moves over the picture, its place (at), and a second state of it (held). */
const newScreen = () => ({
  now: picture(), next: picture(), mix: { value: 1 }, power: { value: 1 }, bare: { value: new THREE.Vector2() }, gloss: { value: 1 }, panel: { value: new THREE.Vector2() },
  /** A small message that lies over everything: its picture, where, and how clearly it is seen. */
  note: { picture: picture(), at: { value: new THREE.Vector4(0, 0, 1, 1) }, on: { value: 0 } },
  window: { free: picture(), held: picture(), mix: { value: 0 }, on: { value: 0 }, at: { value: new THREE.Vector4(0, 0, 1, 1) }, above: { value: 0 } },
});
export const screens = { hub: newScreen(), monitor: newScreen(), /** the devices on the sideboard, by the id they have in row.js */ row: /** @type {Record<string, ReturnType<typeof newScreen>>} */ (Object.fromEntries(ROW.map(({ id }) => [id, newScreen()]))) };
/** The lamps on the wall and the desk (workshop/models/backdrop.js). */
const EVENING = /^wall_strip_|_glow(_|$)|^(desk|side)_strip$/;
/** The light of the hub's screen, which falls on what lies before it. */
const HUB_GLSL = `
  float fromHub(vec3 place, vec3 up) {
    float sum = 0.;
    for (int i = 0; i < 2; i++) {
      vec3 way = vec3(i == 0 ? -.035 : .035, .0685, .034) - place;
      float far = max(dot(way, way), .0009);
      way /= sqrt(far);
      sum += max(dot(up, way), 0.) * max(-dot(way, vec3(0., .242, .970)), 0.) / far;
    }
    return sum * .004;
  }`;

/** What the wood mirrors of the things that stand on it: see pool.ts. */
const POOL_GLSL = `
  uniform sampler2D uPool; uniform vec4 uPoolHow; uniform vec2 uPoolAt;
  vec3 inPool(vec2 bumps, float rough) {
    vec2 at = gl_FragCoord.xy * uPoolAt;
    at.x = 1. - at.x;
    at += bumps * vec2(-.005, .009);
    // How far away is it? First roughly, then where it is that far away.
    float hit = 1. / max((1. - textureLod(uPool, at, 3.).a) * uPoolHow.x, .08);
    float wide = clamp(hit - vViewPosition.z, 0., 1.6) * rough * rough * .25 * uPoolHow.z / hit;
    float size = log2(max(wide * uPoolHow.y * .9, 1.));
    vec3 sum = vec3(0.);
    for (int i = 0; i < 4; i++) {
      vec3 c = textureLod(uPool, at + vec2(0., (float(i) - 1.5) * wide * 1.1), size).rgb;
      c *= c * (.7 + .3 * c);
      sum += c * (1. + 1.4 * max(c.r, max(c.g, c.b)));
    }
    return sum * .25;
  }`;

/** What the wood can mirror is on this layer: only large things, and of the wall only what is low, because
 *  the camera looks from low down. Each of them costs one more drawing. */
export const MIRRORED = 2;
const LOW = /^(wall$|wall_strip|(desk|side)_strip|backdrop_walnut|hub_(glass|base|screen)$|monitor_screen$|pc_case_black$|keyboard_aluminium$|mouse_graphite_soft$|used_glaze$|potted_plant_04_pot$|device)/;

/** While the lens is open, the picture keeps in its alpha how far out of focus each point is. */
function focus(shader) {
  shader.uniforms.uLens = light.lens;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec2 uLens;')
    .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      gl_FragColor.a = uLens.x > 0. ? clamp(uLens.x * (uLens.y - 1. / vViewPosition.z), -1., 1.) * .5 + .5 : 1.;`);
}
/** What can be seen through leaves that value as it is. */
function clear(material, source) {
  Object.assign(material, { blending: THREE.CustomBlending, blendSrc: source, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
}

function lay(material, { picture, monitor, part, inside, screen, taps, slats, coated, wood, bezel, cover, tower, surface, rotor, keycap }) {
  const spill = !inside && !screen && (part === 'r' || part === 'g' || surface.length > 0);
  // The light of the hub on what lies before it: for each corner, or for each point of the desk.
  const [corners, points, leaf] = [!picture && !inside, part === 'r' || part === 'g', /^(leaf|potted_plant_04_leaves)/.test(material.name)];
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uAirTime: airTime, uOwn: light.own, uOwnOn: light.ownOn, uSky: light.sky, uKey: light.key, uGlow: inside ? light.inside : light.glow, uMonitor: light.monitor, uHub: light.hub, uShape: light.shape, uShade: shade.map, uNear: shade.near, uLeaves: shade.leaves, uShadeOn: shade.on, uMirror: light.mirror, uPool: light.pool, uPoolHow: light.poolHow, uPoolAt: light.poolAt, uWall: light.wall, uLift: light.lift, uKeyWay: { value: WAY }, uLight: { value: picture }, uFromMonitor: { value: monitor } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${picture ? 'attribute vec2 uv1; varying vec2 vLightAt;' : 'attribute vec4 _light; varying vec4 vLight;'} varying vec3 vPlace; ${corners ? `varying float vHub; ${HUB_GLSL}` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vPlace = (modelMatrix * vec4(transformed, 1.)).xyz;
        ${corners ? 'vHub = fromHub(vPlace, normalize(mat3(modelMatrix) * objectNormal));' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${picture ? 'vLightAt = uv1;' : 'vLight = _light;'}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSky, uKey, uGlow, uMonitor, uKeyWay, uMirror; uniform vec4 uOwn[6]; uniform float uOwnOn, uLift; uniform sampler2D uLight, uFromMonitor; varying vec3 vPlace;
        varying ${picture ? 'vec2 vLightAt' : 'vec4 vLight'};
        ${corners ? 'uniform vec3 uHub; varying float vHub;' : points ? `uniform vec3 uHub; ${HUB_GLSL}` : ''}
        ${wood || part === 'g' ? POOL_GLSL : ''}
        ${bezel || cover || tower ? GLASS : ''}
        ${inside ? '' : sunlight(taps)}`)
      .replace('#include <lights_fragment_end>', `{
        vec4 stored = ${picture ? `vec4(texture2D(uLight, vLightAt).rgb, ${part ? `texture2D(uFromMonitor, vLightAt).${part}` : '0.'})` : 'vLight'};
        stored = stored * stored * ${RANGE};
        stored.r += uLift * max(0., .85 - stored.r);
        // The stored light is that of the smooth shape. The texture's bumps turn towards it or away.
        vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        vec3 way = normalize((viewMatrix * vec4(uKeyWay, 0.)).xyz);
        float raised = clamp((dot(normal, up) + 1.5) / (dot(nonPerturbedNormal, up) + 1.5), .5, 1.5);
        irradiance = PI * (uSky * stored.r * raised + uKey * stored.g + uGlow * stored.b + uMonitor * stored.a${corners ? ' + uHub * vHub' : points ? ' + uHub * fromHub(vPlace, vec3(0., 1., 0.))' : ''});
        ${spill ? `// Diffuse spill from the nearest section of the curved display.
        vec2 uv = clamp(vec2(.5 + vPlace.x/.797,.5+(vPlace.y-.342)/.333),.12,.88);
        vec3 emission = mix(textureLod(uFeed,uv,6.8).rgb,textureLod(uTo,uv,6.8).rgb,uBlend);
        vec3 delta = vec3((uv.x-.5)*.797,(uv.y-.5)*.333+.342,-.067)-vPlace;
        vec3 front = inverseTransformDirection(normal,viewMatrix);
        float attenuation = max(0.,dot(front,normalize(delta))) * smoothstep(0.,.105,-delta.z);
        irradiance += PI * uLit * emission * .118 * attenuation / (.078+dot(delta,delta));
        // Warm reflected light from the walnut on downward facing surfaces.
        irradiance += uKey * vec3(.075,.039,.016) * max(.0,-front.y) * exp(-6.5*abs(vPlace.y));` : ''}
        if (uOwnOn > 0.) {
          vec3 faces = inverseTransformDirection(normal, viewMatrix), before = irradiance;
          for (int i = 0; i < 6; i++) {
            vec3 to = uOwn[i].xyz - vPlace;
            float far = dot(to, to);
            to /= sqrt(far);
            float falls = (.25 + .75 * max(dot(faces, to), 0.)) * .06 / (.014 + far) * exp(-far * (i == 5 ? 3. : 7.)); // only what is close to it
            if (i == 5) falls *= smoothstep(.2, .8, to.y); // the lamp on the desk only shines down
            irradiance += PI * vec3(1., .64, .32) * uOwn[i].w * falls;
          }
          // Off, it takes away its own light, but not that of the others, and the colours stay as they are.
          irradiance = max(irradiance, before * .45);
        }
        iblIrradiance = vec3(0.);
        ${inside ? '' : `{
          vec3 face = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
          float facing = dot(nonPerturbedNormal, way);
          float sunny = ${leaf ? 'facing' : 'max(facing, dot(normal, way))'} > 0. ${leaf ? '|| true' : ''} ? sunlight(vPlace, facing < 0. ? -face : face) : 0.;
          if (sunny > 0.) {
            IncidentLight sun;
            sun.direction = way;
            sun.visible = true;
            sun.color = uKey * ${(Math.PI / WAY.y).toFixed(4)} * sunny${screen ? ' * .1' : ''};
            RE_Direct(sun, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
            ${leaf ? '// The sun shines through the leaves, and comes out yellower.\n            reflectedLight.directDiffuse += max(-dot(normal, way), 0.) * sun.color * BRDF_Lambert(material.diffuseColor) * vec3(1.05, .95, .25);' : ''}
          }
        }`}
        // Corners mirror less of the room.
        float open = clamp(stored.r, 0., 1.);
        float seen = clamp(pow(max(dot(geometryNormal, geometryViewDir), 0.) + open, exp2(-16. * material.roughness - 1.)) - 1. + open, 0., 1.);
        radiance *= seen * uMirror;
        ${wood || part === 'g' ? `if (uPoolHow.w > 0. && dot(up, nonPerturbedNormal) > .9) {
          vec3 local = inPool((normal - nonPerturbedNormal).xy, material.roughness);
          radiance = mix(radiance * .18, local * ${wood ? '1.32' : '.86'}, .96);
        }` : ''}
        #ifdef USE_CLEARCOAT
          clearcoatRadiance *= mix(open, 1., .35) * uMirror;
        #endif
      }
      #include <lights_fragment_end>`);
    if (bezel || cover || tower) {
      const highlights = bezel ? BEZEL : tower
        ? 'outgoingLight += .076 * reflectRoom(geometryNormal, geometryViewDir, .45);'
        : 'outgoingLight += .045 * uGloss * reflectRoom(geometryNormal, geometryViewDir, .52);';
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', highlights + '\n#include <opaque_fragment>');
    }
    if (surface) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `{ ${surface} }\n#include <opaque_fragment>`);
    if (part === 'b') shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uWall;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= uWall;');
    // Every slat is another piece of wood.
    if (slats) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      if (vPlace.y < .733 && vPlace.z < -.435) { float which = floor((abs(vPlace.x) - .55 + .0065) / .04) + step(0., vPlace.x) * 31.; diffuseColor.rgb *= mix(vec3(.62, .60, .60), vec3(1.16, 1.12, 1.06), fract(sin(which * 12.9898) * 43758.5453)); }`);
    if (coated) { // the black edge around a picture mirrors as little as the picture itself
      shader.uniforms.uGloss = screens.hub.gloss;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGloss;').replace('#include <lights_fragment_end>', 'irradiance *= uGloss; radiance *= uGloss * .24; clearcoatRadiance *= uGloss * .24; clearcoatSpecularDirect *= .1; reflectedLight.directSpecular *= .1;\n#include <lights_fragment_end>');
    }
    if (keycap) {
      // Concave key tops run across the whole row, including the wide modifiers.
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 row = mat2(.99939,.03499,-.03499,.99939) * (vPlace.xz - vec2(-.03,.225));
        float lip = fract(row.y/.019 + .055)*2.-1.;
        float top = smoothstep(.80,.96,inverseTransformDirection(normal,viewMatrix).y);
        normal = normalize(normal - mat3(viewMatrix)*vec3(.035,0.,.146)*lip*top);
        roughnessFactor *= 1.-.18*top*(1.-lip*lip);`);
    }
    if (rotor) shutter(shader, light.sweep);
    if (tower || spill) {
      const panel = screens.monitor;
      Object.assign(shader.uniforms, { uFeed: panel.now, uTo: panel.next, uBlend: panel.mix, uLit: panel.power });
      shader.fragmentShader = 'uniform sampler2D uFeed, uTo; uniform float uBlend, uLit;\n' + shader.fragmentShader;
    }
    if (!material.transparent) focus(shader);
    if (screen) {
      const { now, next, mix, power, bare, gloss, panel, note, window: w } = screen;
      Object.assign(shader.uniforms, { uNow: now, uNext: next, uMix: mix, uPower: power, uBare: bare, uGloss: gloss, uPanel: panel, uReadings: readings.picture, uReadingsAt: readings.at, uSongAt: readings.songAt, uSongPart: readings.songPart, uFree: w.free, uHeld: w.held, uHold: w.mix, uWindowOn: w.on, uWindowAt: w.at, uAbove: w.above, uNote: note.picture, uNoteAt: note.at, uNoteOn: note.on });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vShownAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvShownAt = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uNow, uNext, uFree, uHeld, uNote; uniform vec4 uNoteAt; uniform float uNoteOn, uMix, uPower, uGloss, uHold, uWindowOn, uAbove; uniform vec2 uPanel, uBare; uniform vec4 uWindowAt; varying vec2 vShownAt;
          ${READINGS_GLSL}
          vec3 shown() {
            vec2 at = vShownAt;
            vec3 colour = mix(withReadings(texture2D(uNow, at, -.4).rgb, at, uPanel.x), withReadings(texture2D(uNext, at, -.4).rgb, at, uPanel.y), uMix);
            vec2 w = (at - uWindowAt.xy) / uWindowAt.zw;
            if (uWindowOn > 0. && at.y > uAbove && w.x > 0. && w.y > 0. && w.x < 1. && w.y < 1.) {
              vec4 over = mix(texture2D(uFree, w), texture2D(uHeld, w), uHold);
              colour = mix(colour, over.rgb, over.a * uWindowOn);
            }
            vec2 n = (at - uNoteAt.xy) / uNoteAt.zw;
            if (uNoteOn > 0. && n.x > 0. && n.y > 0. && n.x < 1. && n.y < 1.) {
              vec4 over = texture2D(uNote, n);
              colour = mix(colour, over.rgb, over.a * uNoteOn);
            }
            return colour * (1. - (at.y < .925 ? uBare.x : uBare.y)) * uPower;
          }`)
        // A picture keeps its own colours. It is added after the tone mapping, or, where that comes
        // later (in the workshop), changed so that the mapping gives the right ones.
        .replace('#include <emissivemap_fragment>', `
          #ifdef TONE_MAPPING
            totalEmissiveRadiance = vec3(0.);
          #else
            totalEmissiveRadiance = shown();
            float least = min(totalEmissiveRadiance.r, min(totalEmissiveRadiance.g, totalEmissiveRadiance.b));
            totalEmissiveRadiance += least < .04 ? sqrt(least / 6.25) - least : .04;
          #endif`)
        .replace('#include <lights_fragment_end>', `irradiance *= uGloss; radiance *= uGloss * .24; // screens are coated against reflections
          #ifdef USE_CLEARCOAT
            clearcoatRadiance *= uGloss * .24;
          #endif
          #include <lights_fragment_end>`)
        .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>
          #ifdef TONE_MAPPING
            gl_FragColor.rgb += shown();
          #endif`);
    }
  };
  material.customProgramCacheKey = () => [Boolean(picture), part, inside, Boolean(screen), material.transparent, leaf, Boolean(slats), Boolean(coated), Boolean(wood), bezel, cover, tower, surface, rotor, spill, keycap].join();
}

/** Loads the models and gives them their light.
 *  @param {string} folder where models/ and textures/ are
 *  @param {{ phone?: boolean, manager?: THREE.LoadingManager }} [options] */
export async function load(folder, { phone = false, manager } = {}) {
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  const end = phone ? '-phone' : '';
  const [desk, monitor, ...pictures] = await Promise.all([
    loader.loadAsync(`${folder}/models/setup${end}.glb`),
    ...['monitor', ...PICTURES.filter((each) => !LATER.includes(each))].map((name) => new THREE.TextureLoader(manager).loadAsync(`${folder}/textures/light-${name}${end}.webp`)),
  ]);
  const all = desk.scene;
  // The materials as they came, for what comes later.
  const bank = new Map();
  all.traverse((each) => { if (each.isMesh) bank.set(each.material.name, each.material); });
  /** What shines in the PC, and its lamp: the website makes them brighter and darker. */
  const shining = { inside: new Set(), lamp: new Set(), evening: [] };
  dress(all, shining);
  const fans = [];
  all.traverse((each) => { if (/^(case|card)_fan_\d+$/.test(each.name)) fans.push(each); });
  const hub = /** @type {THREE.Object3D} */ (all.getObjectByName('hub'));
  const releaseRim = trim(hub, light);
  const releaseHardware = hardware(all, phone, light, MIRRORED, focus);
  return { all, hub, fans, shining, more, disposeDetails() { releaseRim(); releaseHardware(); } };

  /** The sideboard with the devices. They are made of the same materials, so they bring no pictures of their own. */
  async function more() {
    const [{ scene }, ...others] = await Promise.all([loader.loadAsync(`${folder}/models/devices${end}.glb`), ...LATER.map((name) => new THREE.TextureLoader(manager).loadAsync(`${folder}/textures/light-${name}${end}.webp`))]);
    pictures.push(...others);
    scene.traverse((each) => {
      if (!each.isMesh) return;
      const { name } = each.material;
      const like = bank.get(name) ?? bank.get(name.replace(/_(dark|side)$/, ''));
      if (!like) return;
      for (const map of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'clearcoatRoughnessMap']) each.material[map] = like[map];
      each.material.normalScale.copy(like.normalScale);
    });
    dress(scene, { inside: new Set(), lamp: new Set(), evening: [] });
    return /** @type {THREE.Object3D} */ (scene);
  }

  function dress(root, shining) { root.traverse((each) => {
    if (!each.isMesh) return;
    if (!each.material.transparent && !/^(wall$|floor|room_|hub_(glass|screen))/.test(each.name)) each.layers.enable(CASTS);
    if (LOW.test(each.name)) each.layers.enable(MIRRORED);
    let [top, inside] = [each, false];
    for (; top; top = top.parent) inside ||= top.name === 'pc';
    if (!PICTURES.includes(each.name) && !each.geometry.attributes._light) { // shines by itself
      each.material = each.material.clone();
      if (each.material.transparent) { clear(each.material, THREE.OneFactor); each.renderOrder = 4; return; } // the glass of the bulbs
      each.material.onBeforeCompile = focus;
      if (inside) shining.inside.add(each.material);
      if (each.name === 'lamp_light') shining.lamp.add(each.material);
      return;
    }
    each.material = each.material.clone();
    finish(each.name, each.material);
    if (EVENING.test(each.name)) shining.evening.push(each);
    for (const map of ['map', 'normalMap', 'roughnessMap', 'clearcoatRoughnessMap']) if (each.material[map]) each.material[map].anisotropy = phone ? 4 : 8;
    const rotor = inside && each.name.endsWith('_rotor');
    if (rotor) {
      each.material.transparent = true;
      each.material.forceSinglePass = true;
      each.material.depthWrite = false;
      each.renderOrder = 2;
    }
    if (/glass_(side|front)$/.test(each.name)) { // its reflections are added in full, however clear it is
      clear(each.material, THREE.OneFactor);
      each.renderOrder = 4;
    } else if (each.material.transparent) clear(each.material, THREE.SrcAlphaFactor);
    // What fills much of the picture comes last: most of it is hidden, and is not drawn at all.
    each.renderOrder ||= { desk_mat: 1, desk_top: 2, side_top: 2, wall: 3, floor: 3 }[each.name] ?? 0;
    lay(each.material, { picture: pictures[PICTURES.indexOf(each.name)], monitor, part: PART[each.name], inside, screen: { hub_screen: screens.hub, monitor_screen: screens.monitor }[each.name] ?? (each.name.startsWith('device_screen_') ? screens.row[each.name.slice(14)] : undefined), taps: phone ? 5 : 8, slats: each.name === 'backdrop_walnut', coated: /^(hub_screen_edge|devices_black_glass)$/.test(each.name), wood: WOOD.test(each.name), bezel: each.name === 'hub_glass', cover: each.name === 'hub_screen', tower: /^case_glass/.test(each.name), surface: surfaceFor(each.name, inside), rotor, keycap: each.name.startsWith('keyboard_keycap') });
  }); }
}

/** Makes a loaded picture ready for a screen. */
export function forScreen(texture) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}
