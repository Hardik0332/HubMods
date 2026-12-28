// The packed scene keeps each part's millimetre frame, but groups shapes by
// paint. Add the fine hardware after loading, once, in a single indexed mesh.
import * as THREE from 'three';
import { CASTS } from './sun.js';

const half = Math.PI / 2;
const flat = [-half, 0, 0], right = [0, half, 0];
const steel = [0xb5b4ae, .84, .29], gunmetal = [0x575d64, .76, .34];
const brass = [0xd59757, .83, .29], rubber = [0x171920, .08, .66];
const ivory = [0xf5ebd6, .07, .4], copper = [0xb66e3d, .79, .27];
const ceramic = [0x342d29, .12, .23], graphite = [0x30353e, .45, .36];
const warm = [0xffb464, .12, .32, 1.5], ice = [0xc4e5ff, .12, .26, 1.1];
const soft = [0xcbddf3, .12, .28, .46];

function geometry(root, phone) {
  const positions = [], normals = [], colours = [], properties = [], indices = [], mapping = [];
  const frame = new THREE.Matrix4(), part = new THREE.Matrix4(), local = new THREE.Matrix4();
  const euler = new THREE.Euler(), c = new THREE.Color(), v = new THREE.Vector3();
  const circle = phone ? 48 : 72;
  const place = (name) => {
    const object = root.getObjectByName(name);
    object.updateWorldMatrix(true, false);
    frame.copy(object.matrixWorld).scale(new THREE.Vector3(.001, .001, .001));
  };
  const at = (x, y, z, turn = [0, 0, 0]) => local.makeRotationFromEuler(euler.set(...turn)).setPosition(x, y, z);
  const add = (shape, paint, x = 0, y = 0, z = 0, turn) => {
    const start = positions.length / 3;
    const [colour, metal, rough, power = 0] = paint;
    c.setHex(colour);
    part.multiplyMatrices(frame, at(x, y, z, turn));
    const { position, normal } = shape.attributes;
    for (let i = 0; i < position.count; ++i) {
      v.fromBufferAttribute(position, i).applyMatrix4(part);
      positions.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal, i).transformDirection(part);
      normals.push(v.x, v.y, v.z);
      colours.push(c.r, c.g, c.b);
      properties.push(metal, rough, power);
      mapping.push(shape.attributes.uv.getX(i), shape.attributes.uv.getY(i));
    }
    const index = shape.index;
    for (let i = 0; i < (index ? index.count : position.count); ++i) indices.push(start + (index ? index.getX(i) : i));
  };
  const box = (w, h, d, ...args) => add(new THREE.BoxGeometry(w, h, d), ...args);
  const ring = (r, width, paint, x, y, z, turn) =>
    add(new THREE.TorusGeometry(r, width, 5, r > 20 ? circle : r > 8 ? 32 : 16), paint, x, y, z, turn);
  const disk = (r, paint, x, y, z, turn) => add(new THREE.CircleGeometry(r, r > 10 ? circle : 16), paint, x, y, z, turn);
  const cord = (path, r, paint, steps = 16) => add(new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p))), steps, r, phone ? 5 : 7, false), paint);

  // The diffusers are clipped into the frames. Only the original rotors spin.
  for (let i = 1; i <= 8; i++) {
    place('case_fan_0' + i);
    const shelf = i >= 4 && i <= 6;
    ring(56.6, 1.7, gunmetal, 0, 0, 12.6);
    ring(54.8, shelf ? .98 : 1.28, shelf ? soft : ice, 0, 0, 13);
    disk(16.4, graphite, 0, 0, 11.95);
    ring(15.3, .75, steel, 0, 0, 12.12);
    disk(8.8, gunmetal, 0, 0, 12.24);
    if (!phone) {
      for (const [index, size] of [3,6,8,5,3].entries()) {
        box(1.3, size, .45, steel, (index-2)*2.2, 0, 12.45);
      }
    }
    ring(8.8, .62, brass, 0, 0, 12.36);
    if (!phone) for (const x of [-52.5, 52.5]) for (const y of [-52.5, 52.5]) {
      disk(2.85, steel, x, y, 13.6);
      disk(1.6, rubber, x, y, 13.75);
    }
  }
  place('pc');
  // A sealed corner and the painted return edges of the two glass panels.
  for (const y of [27, 414]) {
    box(5, 9, 422, graphite, 138, y, 0);
    box(186, 9, 4, graphite, 44, y, 209);
    box(1, 1.2, 411, gunmetal, 142.5, y + 3, 0);
  }
  box(3.6, 388, 3.6, gunmetal, 138, 220, 211);
  box(.8, 387, .8, steel, 140, 220, 212.6);
  for (const x of [-44, 132]) for (const y of [33, 407]) {
    disk(3.4, gunmetal, x, y, 214.3);
    disk(1.7, rubber, x, y, 214.45);
  }
  ring(5.65, .76, warm, -120.5, 392, 214);
  for (const x of [-90.5, -74.5]) {
    box(11, 5, .7, gunmetal, x, 392, 214);
    box(9, 3.5, .8, rubber, x, 392, 214.18);
  }
  // Ports and exposed metal at the bottom of the motherboard tray.
  for (let i = 0; i < 7; i++) {
    box(118, 8.5, 3, graphite, 32, 77 + i * 12, -208);
    box(104, 4, 3.4, rubber, 32, 77 + i * 12, -207);
  }
  for (const y of [82, 119]) box(2.5, 1.3, 178, gunmetal, -50, y, -77);
  for (let i = 0; i < 4; i++) {
    box(5, 114, 4.1, i % 2 ? soft : gunmetal, -3.8, 306, -42 + i * 10);
    box(5, 4, 4.1, brass, -3.6, 362, -42 + i * 10);
  }
  // Graphics card edge, heat pipes, and individually sleeved power leads.
  for (const y of [201, 207, 213]) {
    cord([[92,y,39],[97,y,31],[97,y,-126],[92,y,-153]], 2, copper);
  }
  box(3.4, 16, 242, graphite, 99, 181.5, -72);
  box(1.1, 2.4, 154, soft, 101, 182, -112);
  box(1.4, 2.4, 32, warm, 101, 182, -11);
  // Front nameplate, vent mesh, and the ribs behind the card's copper tubes.
  box(105, 14, 1.6, gunmetal, 30, 183, 61.75);
  add(new THREE.PlaneGeometry(102, 12), [0x232931,.43,.34,-2], 30,183,62.65);
  for (const x of [-18, 78]) disk(1.15, steel, x, 183, 62.8);
  for (let i=0; i<47; i++) box(1.4, 30, 1.03, i%3 ? gunmetal : graphite, 95.4,209,42-5*i);
  for (const y of [39,405]) for (const z of [-199,199]) {
    disk(4.1, graphite, 142.5,y,z,right);
    disk(2.4, steel, 142.65,y,z,right);
    box(.55, .75, 3.65, rubber, 143.,y,z,[.49,0,0]);
  }
  // A crimp connector and combs keep the wires parallel around the bend.
  // Match their placement to the curve so no clips float above the braid.
  box(12, 15, 36, rubber, 100, 222, -6);
  box(11, 3, 19, gunmetal, 101, 230, -6);
  const loom = new THREE.CatmullRomCurve3([
    [104,222,-6], [121,221,-6], [127,195,-5], [120,150,-9],
    [77,109,-20], [5,94,-41], [-51,91,-48],
  ].map(v => new THREE.Vector3(...v)));
  for (let i = 0; i < 8; i++) {
    const core = loom.clone();
    for (const p of core.points) p.z += (i - 3.5) * 4.1;
    add(new THREE.TubeGeometry(core, 32, 1.94, phone ? 5 : 8, false), i === 2 || i === 5 ? copper : graphite);
  }
  for (const t of [.15, .37, .64]) {
    const p = loom.getPointAt(t), tangent = loom.getTangentAt(t);
    box(6.3, 6, 36, gunmetal, p.x, p.y, p.z, [0, 0, Math.atan2(tangent.y, tangent.x) + half]);
  }
  // Slotted backplate, anodised ribs and countersunk screws.
  for (const z of [-186, -82, 37]) for (const x of [-22,82]) {
    disk(3.2, steel, x, 231.35, z, flat);
    disk(1.6, rubber, x, 231.5, z, flat);
  }
  for (let i = 0; i < 13; i++) {
    box(2.5, 14, 1.35, gunmetal, 100.9, 181.5, 11 + i*3.6, [.36, 0, 0]);
  }
  for (const y of [195,218]) box(1.6, 1.8, 243, steel, 96.4, y, -74);
  // Memory heat spreaders. The exposed metal sits just above the diffuser.
  for (const z of [-32, -12]) for (const y of [262, 336]) {
    box(28, 5, 2.2, gunmetal, -19, y, z + 3.55, [0,0,.24]);
  }
  for (const y of [35,409]) {
    box(6, 4, 399, rubber, 132, y, 0);
    box(151, 3, 4, rubber, 46, y, 207);
  }

  // The ceramic lip, crema just below the rim, and trim around the coaster.
  place('used');
  ring(40.6, .86, ivory, 335, 95.5, -10, flat);
  ring(40, 1.25, ceramic, 335, 17, -10, flat);
  ring(49, .82, copper, 335, 3.5, -10, flat);
  // Negative power marks the coffee surface for a separate finish.
  disk(39.7, [0xa46238, .02, .24, -1], 335, 89, -10, flat);
  ring(39, .6, ceramic, 335, 89.3, -10, flat);
  // Page block, binding, a cloth page marker and a brass pen clip.
  frame.multiply(at(-550, 0, 272, [0,.2,0]));
  box(4, 13.7, 196, [0x753721,.03,.67], -69, 7, 0);
  box(8, .52, 28, [0x545e56,.02,.76], 33, 4, 110, [0,-.09,0]);
  box(5.5, .42, 201, graphite, 56, 16.12, 0);
  // A thumbnail sketch of the deck layout tucked under the elastic.
  const note = new THREE.PlaneGeometry(89, 52, 12, 8);
  const paper = note.attributes.position;
  for (let i=0; i<paper.count; i++) {
    const x = paper.getX(i), y = paper.getY(i);
    paper.setZ(i, .42*Math.exp(-.006*(x+44)**2) + 1.4*Math.max(0.,(y-x-49)/22)**2);
  }
  note.computeVertexNormals();
  add(note,[0xf2e4bd,0,.89,-3],18.5,15.53,-61,[-half,-.064,0,'YXZ']);
  for (let j = -92; j < 94; j += 5) box(.66, .26, 2.8, brass, -65.2, 15.18, j);
  const pen = (distance) => [-62 + distance * Math.cos(.5), 20 + distance * .02, 38 - distance * Math.sin(.5)];
  const nib = new THREE.CylinderGeometry(4.65, 1.04, 14.5, 24).rotateZ(-half + .02).rotateY(.5);
  add(nib, brass, ...pen(6.65));
  add(new THREE.SphereGeometry(.98, 10, 8), steel, ...pen(-.7));
  cord([pen(91),pen(111),pen(129)].map(([x,y,z])=>[x,y+5.35,z]), 1.35, brass, 5);
  for (const distance of [14, 17, 87, 127]) ring(4.85, .7, brass, ...pen(distance), [0, half+.5, 0]);

  place('keyboard');
  frame.multiply(at(0,3.4,0,[.05585,0,0]));
  ring(6.95, .56, brass, 142.5, 23.68, -47.5, flat);
  box(.85,.28,4,ivory,142.5,23.91,-51);
  if (!phone) for (let i=0; i<32; ++i) {
    const a = i * Math.PI / 16;
    box(.58, 7.4, .48, gunmetal, 142.5+7.4*Math.sin(a),18.9,-47.5+7.4*Math.cos(a),[0,a,0]);
  }
  for (let i = 0; i < 3; i++) box(2.4, .28, .9, i === 0 ? warm : steel, 126 + i*5.5, 10.3, 59);
  place('mouse');
  // The scroll wheel sits proud of the two buttons.
  add(new THREE.CylinderGeometry(11,11,6.6,32), rubber, 0, 27, -31, [0,0,half]);
  for (const x of [-3.3,3.3]) ring(10.7, .55, steel, x,27,-31,right);
  for (let i = 0; i < 11; i++) {
    const a = (i - 5) * .16;
    box(6.4,.7,1,gunmetal,0,27+11*Math.cos(a),-31+11*Math.sin(a),[a,0,0]);
  }
  // Tactile buttons on the thumb side.
  for (const z of [-18,-2.5]) {
    add(new THREE.CapsuleGeometry(2.5,9,3,8).rotateX(half), graphite, -24.6,20,z);
  }
  place('headphones');
  for (const side of [-1,1]) {
    // A seam at the fold where the ear pads meet each shell.
    const thread = [0x846951,.05,.85];
    const rim = (a) => [side*(58.5-1.72*Math.sin(a)),152+33.1*Math.sin(a),26.3*Math.cos(a)];
    if (!phone) for (let k=0; k<47; ++k) {
      const a = k*2*Math.PI/47;
      cord([rim(a),rim(a+.05),rim(a+.089)],.33,thread,2);
    }
    for(const y of [129,137,145]) {
      box(5,4.5,1.8,gunmetal,side*83,y,34.2);
    }
    ring(6, .92, brass, side*101.6, 153, 0, right);
    disk(4.1, graphite, side*102, 153, 0, right);
    for (const y of [208, 212, 216]) box(7,1.2,5,gunmetal,side*78,y,0);
  }
  // A padded saddle bridges the gap between the stand and the headband.
  const saddle = new THREE.CapsuleGeometry(5.35, 56, 4, 16, 18).rotateZ(half).scale(1, 1, 3.55);
  const surface = saddle.attributes.position;
  for (let i = 0; i < surface.count; i++) {
    const a = surface.getX(i) / 62, radius = 62 + surface.getY(i);
    surface.setXY(i, radius * Math.sin(a), 210 + radius * Math.cos(a));
  }
  saddle.computeVertexNormals();
  add(saddle, rubber);
  ring(57.2, .66, brass, 0, 9.6, 0, flat);
  add(new THREE.CylinderGeometry(8.5, 12, 5.1, 32), gunmetal, 0, 11.9, 0);
  ring(8.35, .6, steel, 0, 14.4, 0, flat);

  const result = new THREE.BufferGeometry();
  for (const [name, data] of Object.entries({position: positions, normal: normals, color: colours, finish: properties})) {
    result.setAttribute(name, new THREE.Float32BufferAttribute(data, 3));
  }
  result.setAttribute('uv', new THREE.Float32BufferAttribute(mapping, 2));
  return result.setIndex(indices);
}

export function hardware(root, phone, light, mirror, focus) {
  const plate = document.createElement('canvas');
  plate.width = 1024;
  plate.height = 128;
  const ink = plate.getContext('2d');
  ink.fillStyle = '#fff';
  ink.font = 'bold 77px Arial';
  ink.textAlign = 'center';
  ink.letterSpacing = '11px';
  ink.fillText('HUBMODS', 558, 94);
  for (let n=0; n<6; n++) ink.fillRect(170+n%3*27,39+Math.floor(n/3)*27,21,21);
  const label = new THREE.CanvasTexture(plate);
  label.anisotropy = 4;
  const sketch = document.createElement('canvas');
  sketch.width = 768;
  sketch.height = 448;
  const pen = sketch.getContext('2d');
  pen.strokeStyle = '#35393b';
  pen.fillStyle = '#35393b';
  pen.lineWidth = 3;
  pen.lineCap = 'round';
  for (let x=22; x<765; x+=31) for (let y=18; y<447; y+=31) pen.fillRect(x,y,2.5,2.5);
  pen.translate(48,83);
  pen.rotate(-.035);
  pen.font = 'italic 52px "Segoe Print", cursive';
  pen.fillText('Deck',12,0);
  pen.font = 'italic 33px "Segoe Print", cursive';
  for (let i=0; i<6; ++i) {
    const x = 20+(i%3)*125, y=51+Math.floor(i/3)*127;
    pen.save();
    pen.translate(x,y);
    pen.rotate(.03*Math.sin(i+2));
    pen.beginPath();
    pen.roundRect(0,0,109,108,15);
    pen.stroke();
    pen.fillText(['mic','cam','play','vol -','vol +','end'][i],16,64);
    pen.restore();
  }
  pen.stroke(new Path2D('M470 52 Q 451 118 370 94 M391 84 L369 94 L385 111'));
  pen.fillText('call',468,50);
  const drawing = new THREE.CanvasTexture(sketch);
  drawing.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness: 1, roughness: 1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uRoom: light.sky, uLamp: light.glow, uCase: light.inside, uSun: light.key });
    shader.uniforms.uPlate = { value: label };
    shader.uniforms.uNote = { value: drawing };
    shader.vertexShader = 'attribute vec3 finish; varying vec2 vPart; varying vec3 vFinish, vHere;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish; vHere = position; vPart = uv;');
    shader.fragmentShader = 'uniform sampler2D uPlate, uNote; varying vec2 vPart; varying vec3 vFinish, vHere; uniform vec3 uRoom, uLamp, uCase, uSun;\n' + shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.y;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vFinish.z < -2.5) {
          float ink = texture2D(uNote,vPart).a;
          float shade = 1.-.33*exp(-abs(vPart.x-.925)*48.);
          diffuseColor.rgb *= (1.-.92*ink) * shade;
        } else if (vFinish.z < -1.5) {
          float print = texture2D(uPlate, vPart).a;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.85,.84,.76), print);
          totalEmissiveRadiance += print * vec3(.36,.38,.4) * uCase.r;
        } else if (vFinish.z < -.5) {
          vec2 p = (vHere.xz - vec2(.335,-.01)) / .039;
          p = mat2(.86,.51,-.51,.86) * p;
          float d = length(p);
          float swirls = sin(42.*d + 2.8*sin(7.*p.x) + 2.*cos(4.*p.y));
          // A rosetta poured in small arcs, with a thin line down the middle.
          p.y += .016*swirls;
          p.x += .018*sin(p.y*7.);
          float u = abs(p.x);
          float stem = length(vec2(p.x, max(abs(p.y)-.61,0.)));
          float milk = 1.-smoothstep(.016,.033,stem);
          for (int i=0; i<6; i++) {
            float row = float(i);
            float width = .58 - .049*row;
            float x = u / width;
            float arc = p.y - (.54 - .182*row - .43*x + .038*sin(x*4.));
            float shape = length(vec2((x-.48)*1.82,arc*12.));
            milk = max(milk,1.-smoothstep(.82,1.12,shape));
          }
          float crown = length(vec2(p.x*.95, p.y+.54+.14*sqrt(u)));
          milk = max(milk,1.-smoothstep(.129,.163,crown));
          vec3 brew = mix(vec3(.29,.09,.022),vec3(.62,.29,.08),smoothstep(.46,.96,d+.04*swirls));
          float foam = fract(51.87*fract(dot(floor(p*140.),vec2(.067,.0059))));
          float shade = (1. - .65*smoothstep(.77,1.,d)) * (.86 + .16*foam);
          float bubble = smoothstep(.875,.991,foam) * smoothstep(.52,.89,d);
          diffuseColor.rgb = mix(brew * (.74+.12*swirls),vec3(1.,.87,.66),milk) * shade;
          diffuseColor.rgb *= 1.-.67*bubble;
          float meniscus = exp(-abs(d-.956)*92.);
          totalEmissiveRadiance += (uRoom+.1*uSun)*(.24*meniscus+.085*bubble);
        }`)
      .replace('#include <lights_fragment_end>', `
        vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
        bool inside = vHere.x < -.44 && vHere.z < .14;
        vec3 ambient = uRoom + .10*uLamp + .12*uSun*max(n.y,0.);
        vec3 local = .46*uRoom + .20*uCase + vec3(.045,.068,.10);
        irradiance = PI * (inside ? local : ambient) * (.65 + .35*n.y);
        iblIrradiance = vec3(0.);
        radiance *= inside ? vec3(.32) + uRoom : vec3(.36) + uRoom;
        totalEmissiveRadiance += diffuseColor.rgb * max(0.,vFinish.z) * (.16 + 1.65 * min(1.,uCase.r));
        #include <lights_fragment_end>`);
    focus(shader);
  };
  const mesh = new THREE.Mesh(geometry(root, phone), material);
  mesh.name = 'hardware';
  mesh.layers.enable(mirror);
  mesh.layers.enable(CASTS);
  root.add(mesh);
  return () => { root.remove(mesh); mesh.geometry.dispose(); material.dispose(); label.dispose(); drawing.dispose(); };
}
