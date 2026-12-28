// Material detail in world coordinates, measured against the packed desk.
// The changing view direction drives the glints. The grain stays on the object.
const CASE = `
  vec3 chassis = (vPlace + vec3(.612, 0., .1)) * 1000.;
  chassis.xz = mat2(.9992, .04, -.04, .9992) * chassis.xz;
`;

const GLASS = CASE + `
  vec3 ray = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  ray.xz = mat2(.9992, .04, -.04, .9992) * ray.xz;
  bool sidePane = chassis.x > 137.;
  // The side looks back at the monitor. The front catches the window.
  vec2 windowAt = chassis.xy + ray.xy * ((1420. - chassis.z) / max(.08, ray.z));
  // Intersect the reflected ray with the ultrawide's curved face.
  vec3 r = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  vec2 origin = vPlace.xz - vec2(0.,1.81);
  float a = max(.0001,dot(r.xz,r.xz)), b = dot(r.xz,origin);
  float disc = b*b - a*(dot(origin,origin) - 1.8916*1.8916);
  float t = (-b+sqrt(max(disc,0.)))/a;
  vec3 hit = vPlace + t*r;
  vec2 panelAt = vec2(atan(hit.x,1.81-hit.z)*1.9/.797, (hit.y-.342)/.333);
  vec2 opening = 1. - smoothstep(vec2(375.,555.), vec2(420.,600.), abs(windowAt - vec2(-1090.,540.)));
  vec2 grid = smoothstep(vec2(9.), vec2(42.), abs(windowAt - vec2(-1090.,540.)));
  float reflection = opening.x * opening.y * grid.x * grid.y * step(.1,ray.z);
  float slat = smoothstep(.2,.55,abs(sin(.021*windowAt.y + .002*windowAt.x)));
  vec2 screen = 1. - smoothstep(vec2(.482),vec2(.508),abs(panelAt));
  vec2 uv = clamp(panelAt+.5,.0,1.);
  vec3 feed = mix(textureLod(uFeed,uv,3.45).rgb,textureLod(uTo,uv,3.45).rgb,uBlend);
  float rim = min(chassis.y - 22., 420. - chassis.y);
  rim = min(rim, sidePane ? 213. - abs(chassis.z) : 93.5 - abs(chassis.x - 44.));
  float fade = 1. - smoothstep(.4, 2.8, rim);
  float fresnel = pow(1.-abs(dot(geometryNormal,geometryViewDir)), 3.);
  outgoingLight += uSky * reflection * (.025 + .046 * slat);
  outgoingLight += vec3(.05,.076,.11)*fresnel;
  outgoingLight += (.009 + .165 * feed * uLit) * screen.x * screen.y * step(0.,disc) * step(.0,t) * step(.1,ray.x);
  vec2 glass = sidePane ? chassis.zy : chassis.xy;
  vec2 printAt = glass - (sidePane ? vec2(143.,368.) : vec2(-1.,71.));
  float arc = length(printAt * vec2(1.,.66) + vec2(1.6*sin(printAt.y*.15),0.));
  float prints = (1.-smoothstep(5.,14.,arc))*(.64+.36*sin(arc*11.));
  float hairline = abs(glass.y - 371. - glass.x*.31);
  float scratch = (1.-smoothstep(.015,.19,hairline))*(1.-smoothstep(3.,14.,abs(glass.x-41.)));
  outgoingLight += (.003 + reflection*.014) * (prints + scratch) * uSky;
  outgoingLight += (vec3(.011,.025,.034) + .07*uSky) * fade;
`;

// Rings illuminate the edges of the nearby blades. The two banks of fans
// are perpendicular, so each needs its own distance to the diffuser.
const BANKS = CASE + `
  vec3 intake = chassis - vec3(-24.,222.,134.);
  intake.y -= 122. * clamp(floor(intake.y/122. + .5), -1., 1.);
  vec3 floorFan = chassis - vec3(50.,53.,12.);
  floorFan.z -= 122. * clamp(floor(floorFan.z/122. + .5), -1., 1.);
  vec3 rear = chassis - vec3(62.,338.,-185.);
  vec3 cooler = chassis - vec3(40.,304.,-56.);
  float ringDist = min(
    min(length(vec2(intake.x, length(intake.yz)-54.8)), length(vec2(floorFan.y,length(floorFan.xz)-54.8))),
    min(length(vec2(rear.z,length(rear.xy)-54.8)),length(vec2(cooler.z,length(cooler.xy)-54.8))));
  vec3 frost = vec3(.44,.69,1.) * (.42 + .58*min(1.,uGlow.r));
  float spill = 1. / (1. + ringDist * ringDist * .006);
  vec3 worldN = inverseTransformDirection(geometryNormal, viewMatrix);
`;
const BLADES = BANKS + `
  float facing = dot(geometryViewDir, geometryNormal);
  float sheen = .21 + .79 * abs(dot(worldN,normalize(vec3(.82,.41,.25))));
  vec3 highlight = inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix);
  outgoingLight *= .92 + .08 * cos(1100.*dot(worldN,vec3(.19,.8,.07)));
  float bladeLight = pow(max(0.,dot(highlight,normalize(vec3(.52,.56,.82)))),12.);
  outgoingLight *= .6;
  outgoingLight += frost * ((.009 + .43*spill) * sheen + .065*bladeLight);
  outgoingLight += vec3(.05,.075,.095) * pow(1.-max(0.,facing),3.);
`;
const FRAME = BANKS + `
  outgoingLight += frost * (.134 * spill + .002) * (.6 + .4 * abs(worldN.y));
  vec3 fromRam = chassis - vec3(-3.8, clamp(chassis.y,249.,363.), -22.);
  outgoingLight += frost * .058 / (1. + .0022*dot(fromRam, fromRam));
  // Soft grazing strip light on the brushed metal edges.
  vec3 viewRay = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  outgoingLight += vec3(.16,.19,.21) * pow(max(0., dot(viewRay,normalize(vec3(.74,.48,.32)))),24.)
                 * (.14 + .86*metalnessFactor);
`;
const WALNUT = CASE + `
  float board = floor((chassis.x+96.5)/14.4+.5);
  float fibres = chassis.x + .18*sin(chassis.y*.053 + board) + .12*sin(chassis.y*.12);
  float vein = .76 + .21*sin(fibres*3.6) + .16*sin(fibres*8.85 + .1*chassis.y);
  float grain = smoothstep(.1,.97,abs(sin(board*91.8)));
  outgoingLight += vec3(.105,.047,.017) * (uSky + .22*uGlow) * vein * (.52+.43*grain);
`;
const TRAY = CASE + `
  // Ventilation holes in the metal below the card.
  vec2 p = chassis.zy;
  float mask = (1. - smoothstep(96.,101.,abs(p.x + 68.))) * (1. - smoothstep(29.,32.,abs(p.y-114.)));
  vec2 holes = p / vec2(5.6,4.9);
  holes.x += .5 * mod(floor(holes.y), 2.);
  float aa = clamp(fwidth(holes.x)*.48, .025, .31);
  float solid = smoothstep(.32-aa,.32+aa,length(fract(holes)-.5));
  outgoingLight *= mix(1.,.15+.65*solid, mask);
`;

// Short contact shadows on polished surfaces. Limit them to a few mm at
// the feet, leaving the broad shadows to the baked maps and the sun.
const DESK = `
  vec2 p = 1000. * vPlace.xz;
  float cup = length(p - vec2(335., -10.)) - 49.;
  float stand = length(p - vec2(535.,0.)) - 60.;
  vec2 book = abs(mat2(.98007,.19867,-.19867,.98007) * (p-vec2(-550.,272.))) - vec2(71.,103.);
  vec2 pc = abs(mat2(.9992,.04,-.04,.9992) * (p+vec2(612.,100.))) - vec2(138.,208.);
  float edge = min(min(cup,stand),max(book.x,book.y));
  float shade = .52 + .48*smoothstep(-2.,10.,edge);
  shade *= .47 + .53*smoothstep(-11.,22.,max(pc.x,pc.y));
  // Light leaking from the vents onto the desk, occluded under the feet.
  float toCase = max(pc.x,pc.y);
  vec3 pool = vec3(.018,.032,.052) * smoothstep(-15.,23.,toCase) * exp(-max(toCase,0.)*.019);
  // Thin scoring follows the grain. Fade it before it aliases at a distance.
  float scratches = abs(sin(.086*p.x + 4.9*p.y + 1.2*sin(p.y*.59)));
  float lacquer = smoothstep(.978,.998,scratches) * (1.-smoothstep(.7,2.,fwidth(p.y)));
  float scuff = pow(max(0.,sin(dot(p,vec2(.032,.67)))),8.) * lacquer;
  outgoingLight = (outgoingLight + pool) * shade * (.99 + .095*scuff);
`;
const MAT = `
  vec2 p = 1000. * vPlace.xz;
  vec2 key = abs(mat2(.99939,.03499,-.03499,.99939) * (p-vec2(-30.,225.))) - vec2(150.,56.);
  float board = length(max(key,0.)) + min(max(key.x,key.y),0.) - 6.;
  float mouse = length((p-vec2(245.,225.))*vec2(1.,.52)) - 28.;
  outgoingLight *= (.38 + .62*smoothstep(-4.,14.,board)) * (.25 + .75*smoothstep(-3.,8.,mouse));
`;

// A high fired glaze breaks into flecks along the lip. The exposed clay at
// the bottom is much drier and has a warmer colour than the body.
const GLAZE = `
  vec3 p = (vPlace - vec3(.335,0.,-.01))*1000.;
  float angle = atan(p.x,p.z);
  float level = p.y + .73*sin(6.*angle) + 1.4*sin(3.*angle+.4);
  float band = smoothstep(73.,76.,level);
  vec3 q = floor(p*1.6);
  float seed = fract(dot(q, vec3(.1031,.11369,.13787)));
  seed = fract(34.31*seed*(seed + .61));
  float flecks = smoothstep(.952, .996, seed);
  float wheel = .969 + .031*sin(3.7*level);
  vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
  vec3 tint = uSky + .16*uGlow + .12*uKey;
  float facing = .56 + .44*max(0.,dot(n,normalize(vec3(.4,.23,1.))));
  float inner = smoothstep(.0,.5,-dot(p.xz/max(length(p.xz),.001),n.xz));
  vec3 clay = tint * vec3(.60,.40,.22) * facing;
  float foot = (1. - smoothstep(14.,16.,level)) * (1. - smoothstep(41.,43.,length(p.xz)));
  float rim = band * (1. - smoothstep(42.,44.,length(p.xz)));
  vec3 glaze = mix(outgoingLight, clay, foot);
  glaze = mix(glaze, .29*outgoingLight + tint * vec3(.68,.56,.39)*facing, rim);
  glaze *= wheel * (1. - (.26 + .44*rim)*flecks);
  vec3 reflected = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
  float highlight = smoothstep(.92,.99,reflected.z) * smoothstep(.04,.24,abs(reflected.x));
  outgoingLight = glaze * (1.-.53*inner) + tint * .23 * highlight * (1. - foot);
`;

const LEATHER = `
  vec3 p = vPlace * 1000.;
  vec2 paper = mat2(.98007,.19867,-.19867,.98007) * (p.xz-vec2(-550.,272.));
  float edge = min(71.-abs(paper.x),103.-abs(paper.y));
  float seam = 1.-smoothstep(.28,.78,abs(edge-3.4));
  float stitch = smoothstep(.21,.39,abs(sin((paper.x+paper.y)*.78)));
  vec3 cell = floor(p * 1.45);
  float grain = fract(sin(dot(cell,vec3(5.3,17.9,22.7)))*1973.4);
  outgoingLight *= (.78 + .34*grain) * (1. - .28*seam);
  outgoingLight += vec3(.33,.19,.08) * seam * stitch * (uSky + .13*uGlow);
  // Small soft contact shadow from the pen.
  vec2 rel = paper - vec2(-62.,38.);
  vec2 along = vec2(.8776,-.4794);
  float pen = length(rel - along * clamp(dot(rel,along),3.,133.));
  outgoingLight *= .38 + .62 * smoothstep(0.,8.,pen);
`;

const KEY_WELL = `
  vec2 k = mat2(.99939,.03499,-.03499,.99939) * (1000.*vPlace.xz - vec2(-30.,225.));
  float row = abs(fract(k.y/19. + .045)-.5)*2.;
  float grain = fract(52.983*fract(dot(floor(k*4.),vec2(.0671,.005837))));
  float patina = .5 + .5 * sin(k.x * .117 + k.y*.77);
  outgoingLight *= (.976 + .048*grain) * (.92+.10*row*row);
  outgoingLight += (.006+.008*patina) * (1.-row*row) * (uSky + .24*uGlow);
`;
const KEYS = `
  if ((k.x < -133. && k.y < -37.) || (k.x > 90. && k.x < 133. && k.y > 0. && k.y < 20.)) {
    float exposure = dot(outgoingLight,vec3(.2126,.7152,.0722));
    outgoingLight = vec3(5.7,1.3,.32) * exposure + vec3(.035,.006,0.);
  }
`;

const SHELL = `
  vec2 pos = (1000.*vPlace.xz - vec2(245.,225.));
  vec2 side = mat2(.9982,-.05996,.05996,.9982) * pos;
  float low = 1.-smoothstep(.018,.027,vPlace.y);
  float grip = smoothstep(17.,24.,abs(side.x))*low;
  vec2 pad = vec2(side.y*1.38,1250.*vPlace.y);
  float cells = smoothstep(.36,.45,length(fract(pad*.46)-.5));
  outgoingLight *= mix(1.,.52+.23*cells,grip);
  float slit = smoothstep(0.,2.,abs(side.x)) + smoothstep(-12.,-6.,side.y);
  outgoingLight *= .47+.53*min(slit,1.);
`;
const POT = `
  float height = vPlace.y;
  float clay = fract(52.98292 * fract(dot(floor(vPlace*990.),vec3(.0671,.00583,.143))));
  outgoingLight *= vec3(.96,.91,.82)*(.87+.13*clay) * (.7+.3*smoothstep(.001,.033,height));
`;
const LEAF = `
  vec3 leaf = inverseTransformDirection(geometryNormal, viewMatrix);
  float sunward = abs(dot(leaf,uKeyWay));
  float veins = (.5+.5*cos(1020.*vPlace.y+240.*vPlace.x))*(1.-smoothstep(.0006,.0025,fwidth(vPlace.y)));
  outgoingLight *= .93+.13*veins;
  outgoingLight += diffuseColor.rgb * vec3(.87,.98,.31) * (.07*uKey+.16*uSky) * sunward;
`;

const HIDE = `
  // Worn highlights on the leather ear pads.
  vec3 p = vPlace * 1000.;
  vec2 ear = mat2(.87758,-.47943,.47943,.87758)*(p.xz-vec2(535.,0.));
  float theta = atan((p.y-152.)*.78,ear.y);
  float wrinkles = sin(theta * 61. + .5*sin(33.*theta)+.14*ear.x);
  float shine = pow(1.-clamp(dot(geometryNormal,geometryViewDir),0.,1.),2.);
  outgoingLight = (outgoingLight + vec3(.064,.058,.05)*shine) * (.94 + .09*wrinkles);
`;

const finishes = {
  desk_top: DESK, desk_mat: MAT, used_glaze: GLAZE, used_card: LEATHER,
  used_paper: 'outgoingLight *= .76 + .14*sin(vPlace.y*3680.) + .08*sin(vPlace.y*9110.);',
  headphones_leather: HIDE, keyboard_keycap_dark: KEY_WELL + KEYS, keyboard_keycap: KEY_WELL,
  keyboard_black: 'outgoingLight += vec3(.091,.036,.009) * (.15+uGlow.r);',
  mouse_graphite_soft: SHELL, potted_plant_04_plant: LEAF, potted_plant_04_pot: POT,
  headphones_rubber: 'outgoingLight *= .68 + .24*sin(7800.*vPlace.y)*cos(7800.*vPlace.z);',
  case_glass_side: GLASS, case_glass_front: GLASS, pc_case_inner: TRAY, pc_walnut: WALNUT,
};
export function surfaceFor(name, inside) {
  if (finishes[name]) return finishes[name];
  if (!inside) return '';
  return name.endsWith('_rotor') ? BLADES : FRAME;
}
