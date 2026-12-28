// Local product details. Dimensions are in metres, in the same frame as the packed hub.
import * as THREE from 'three';

/** Sweep the cut edge around the cover glass. Separate bevels pick up narrow
 *  highlights as the camera moves. The two inner rings surround the light sensor. */
export function trim(hub, light) {
  const positions = [], colours = [], indices = [];
  function band(x, y, w, h, r, steps, profile) {
    const circle = w === 2 * r && h === w;
    const stride = circle ? steps : steps + 1;
    const n = 4 * stride;
    const start = positions.length / 3;
    for (const [k, [inset, z, tint]] of profile.entries()) {
      for (let i = 0; i < n; i++) {
        const corner = Math.floor(i / stride);
        const a = (corner + (i % stride) / steps) * Math.PI / 2;
        const dx = (corner === 0 || corner === 3 ? 1 : -1) * (w * .5 - r);
        const dy = (corner < 2 ? 1 : -1) * (h * .5 - r);
        positions.push((x + dx + Math.cos(a) * (r - inset)) / 1000,
                       (y + dy + Math.sin(a) * (r - inset)) / 1000, z / 1000);
        colours.push(tint, tint, tint);
        if (k) {
          const v = start + k * n + i, next = v + (i === n - 1 ? 1 - n : 1);
          indices.push(v - n, next - n, v, v, next - n, next);
        }
      }
    }
  }
  band(0, 0, 178.24, 112.24, 13.04, 24, [
    [0, -2.25, .17], [0, -.84, .38], [.12, -.48, 1], [.36, -.16, .98], [.63, -.09, .52], [.8, -.11, .04], [1.01, -.22, .02],
  ]);
  band(0, 1.2, 156.8, 93.3, 2.25, 14, [[0, .02, .04], [.23, .16, .42], [.47, .17, .055], [.6, .1, .015]]);
  band(0, 50.8, 3.28, 3.28, 1.64, 14, [[0, .025, .26], [.18, .19, .84], [.32, .21, .09], [.49, .13, .02]]);
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  shape.setIndex(indices);
  shape.computeVertexNormals();
  const metal = new THREE.MeshStandardMaterial({
    color: 0xeddcc9, vertexColors: true, metalness: .87, roughness: .2, side: THREE.DoubleSide,
  });
  metal.onBeforeCompile = (shader) => {
    shader.uniforms.uTrimKey = light.key;
    shader.uniforms.uTrimSky = light.sky;
    shader.uniforms.uTrimGlow = light.glow;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTrimKey, uTrimSky, uTrimGlow;')
      .replace('#include <opaque_fragment>', `
        vec3 r = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
        vec3 strip = uTrimKey * 4. * pow(max(0., dot(r, normalize(vec3(1., .52, .32)))), 16.);
        strip += uTrimGlow * 3. * pow(max(0., dot(r, normalize(vec3(-.45, .08, -.9)))), 12.);
        outgoingLight = diffuseColor.rgb * strip + outgoingLight * (.27 + 1.55 * uTrimSky);
        #include <opaque_fragment>`);
  };
  const bezel = new THREE.Mesh(shape, metal);
  bezel.name = 'polished_rim';
  bezel.rotation.x = -14 * Math.PI / 180;
  bezel.position.set(0, .013 + .056 * Math.cos(bezel.rotation.x), .034 + .056 * Math.sin(bezel.rotation.x));
  hub.add(bezel);
  return () => { hub.remove(bezel); shape.dispose(); metal.dispose(); };
}

// The strong reflections are confined to the polished parts. Leave the screen's
// matte coating intact, particularly when the interactive page lies on top.
export function finish(name, m) {
  switch (name) {
    case 'hub_glass':
      m.color.set('#bcbab6');
      m.roughness = .37;
      m.clearcoatRoughness = .23;
      m.metalness = .29;
      break;
    case 'hub_base':
      m.color.set('#a3a39d');
      m.normalScale.multiplyScalar(1.3);
      break;
    case 'desk_mat':
      // The grain underneath a thin sheet of tinted glass.
      m.normalScale.multiplyScalar(.028);
      m.color.set('#474b50');
      m.roughness = .185;
      m.metalness = .12;
      m.sheen = 0;
      break;
    case 'desk_top':
    case 'side_top':
      m.color.set('#ae9780');
      m.roughness = .56;
      m.normalScale.multiplyScalar(.52);
      break;
    case 'pc_case_inner':
      m.color.set('#454c55');
      m.metalness = .42;
      break;
    case 'pc_case_black':
      m.color.set('#393e43');
      m.metalness = .56;
      m.roughness = .36;
      break;
    case 'pc_walnut':
      m.color.set('#e1aa72');
      m.roughness = .46;
      break;
    case 'pc_dark_metal':
    case 'pc_aluminium':
      m.roughness = .32;
      break;
    case 'pc_graphite_soft':
    case 'mouse_graphite_soft':
      m.roughness = .46;
      m.metalness = .21;
      break;
    case 'headphones_black':
      m.roughness = .42;
      m.metalness = .44;
      break;
    case 'headphones_aluminium':
      m.color.set('#ddc4a6');
      m.roughness = .33;
      break;
    case 'keyboard_keycap':
      m.color.set('#cdcac2');
      m.roughness = .67;
      break;
    case 'keyboard_keycap_dark':
      m.color.set('#3e4650');
      m.roughness = .57;
      break;
    case 'keyboard_aluminium':
      m.color.set('#656a71');
      m.roughness = .33;
      break;
    case 'used_card':
      m.color.set('#7c3c25');
      m.roughness = .62;
      break;
    case 'used_glaze':
      m.roughness = .29;
      m.clearcoatRoughness = .14;
      m.color.set('#244557');
      break;
    case 'case_glass_side':
    case 'case_glass_front':
      m.clearcoatRoughness = .19;
      break;
    case 'hub_screen':
      m.clearcoatRoughness = .26;
      break;
  }
}

/** The reflected ray intersects the window behind the viewer. The light softens
 *  towards the edges of each pane. It moves across both the glass and its bezel. */
export const GLASS = `
  vec3 reflectRoom(vec3 n, vec3 eye, float frost) {
    vec3 ray = inverseTransformDirection(reflect(-eye, n), viewMatrix);
    vec3 wall = vPlace + ray * ((1.32 - vPlace.z) / max(.04, ray.z));
    vec2 p = wall.xy - vec2(1.02, .68);
    float edge = .018 + frost * .065;
    vec2 frame = 1. - smoothstep(vec2(.44, .63) - edge, vec2(.44, .63) + edge, abs(p));
    vec2 grid = smoothstep(vec2(.013) - edge, vec2(.013) + edge, abs(p));
    float spot = frame.x * frame.y * grid.x * grid.y * smoothstep(.05, .28, ray.z);
    float lamp = exp(-55. * abs(ray.x + .32)) * smoothstep(.5, .85, ray.z);
    return spot * (uSky + uKey * .2) + lamp * uGlow * .25;
  }`;

export const BEZEL = `
  // A subtle directional grain in the satin finish, and the darker seal
  // between the diffuser and the front sheet of glass.
  vec2 mm = vec2(vPlace.x, (vPlace.y - .013) / .970296 - .056) * 1000.;
  vec2 box = abs(mm) - vec2(76., 43.);
  float bevel = 12. - length(max(box, 0.)) - min(max(box.x, box.y), 0.);
  float grain = fract(52.9829189 * fract(dot(floor(mm * vec2(3., 14.)), vec2(.06711056, .00583715))));
  float glint = .64 + .36 * smoothstep(-56., 52., mm.y + .32 * mm.x);
  outgoingLight *= glint * (.94 + .12 * grain) * (.55 + .45 * smoothstep(-.2, 1.2, bevel));
  outgoingLight += .26 * reflectRoom(geometryNormal, geometryViewDir, .26);
`;
