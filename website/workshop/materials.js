// All surfaces by name. Textures are laid on in their real size: pack.js gives most shapes texture
// coordinates in metres, and `size` says how many metres one tile covers. Shapes of materials
// marked `own` keep the coordinates they were made with.
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const files = new Map();
async function picture(name, size, colour = false) {
  if (!files.has(name)) files.set(name, loader.loadAsync(`/workshop/out/tex/${name}.png`));
  const made = (await files.get(name)).clone();
  made.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  const [across, up] = Array.isArray(size) ? size : [size, size];
  made.repeat.set(1 / across, 1 / up);
  made.anisotropy = 16;
  return made;
}

/** colour: [name, size], bumps: [name, size, strength], rough: [name, size], prints: size */
async function make(name, { colour, bumps, rough, prints, own = false, ...options }) {
  const made = new THREE.MeshPhysicalMaterial({ name, ...options });
  if (colour) made.map = await picture(...colour, true);
  if (bumps) {
    made.normalMap = await picture(bumps[0], bumps[1]);
    made.normalScale.setScalar(bumps[2]);
  }
  if (rough) made.roughnessMap = made.metalnessMap = await picture(...rough);
  if (prints) made.clearcoatRoughnessMap = await picture('glass_rough', prints);
  made.userData.own = own;
  return made;
}

const USED = ['used_rough', 0.25]; // its mean is 0.7, so roughness below is a little higher than it looks
const GLASS = { clearcoat: 1, clearcoatRoughness: 0.45, prints: 0.18 };
const SURFACES = {
  // Hub
  chalk: { color: '#dfdbd4', roughness: 0.80, bumps: ['grain_normal', 0.03, 0.55], rough: USED },
  chalk_glass: { color: '#d6d2cb', roughness: 0.5, ...GLASS },
  fabric: { colour: ['fabric_colour', 1], bumps: ['fabric_normal', 1, 1.1], roughness: 0.95, sheen: 0.4, sheenRoughness: 0.55, sheenColor: new THREE.Color('#fff6e8'), own: true },
  fabric_dark: { color: '#5a5c60', colour: ['fabric_colour', 1], bumps: ['fabric_normal', 1, 1.1], roughness: 0.95, sheen: 0.3, sheenRoughness: 0.55, own: true },
  screen: { color: '#050506', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.45, prints: [1.17, 2.0], emissive: '#ffffff', emissiveIntensity: 1, own: true },
  black_glass: { color: '#070708', roughness: 0.3, ...GLASS },
  rubber: { color: '#232324', roughness: 0.92, bumps: ['grain_normal', 0.018, 1] },
  // Setup
  black: { color: '#232426', roughness: 0.80, bumps: ['grain_normal', 0.03, 0.9], rough: USED },
  graphite: { color: '#54565b', roughness: 0.72, metalness: 0.35, bumps: ['paint_normal', 0.05, 0.8], rough: USED },
  graphite_soft: { color: '#45474b', roughness: 0.80, metalness: 0.05, bumps: ['grain_normal', 0.03, 0.85], rough: USED },
  aluminium: { color: '#cfd0d1', roughness: 0.52, metalness: 0.95, bumps: ['metal_normal', 0.024, 0.55], rough: USED },
  dark_metal: { color: '#7a7c81', roughness: 0.56, metalness: 0.85, bumps: ['metal_normal', 0.024, 0.6], rough: USED },
  dark_metal_thin: { color: '#7a7c81', roughness: 0.56, metalness: 0.85, bumps: ['metal_normal', 0.024, 0.6], rough: USED, side: THREE.DoubleSide },
  white: { color: '#dedbd5', roughness: 0.74, bumps: ['paint_normal', 0.05, 0.75], rough: USED },
  keycap: { color: '#dbd7ce', roughness: 0.88, bumps: ['grain_normal', 0.022, 0.8], rough: ['used_rough', 0.11] },
  keycap_dark: { color: '#515358', roughness: 0.88, bumps: ['grain_normal', 0.022, 0.8], rough: ['used_rough', 0.11] },
  board: { colour: ['board_colour', 1], rough: ['board_rough', 1], roughness: 1, metalness: 0.1, own: true },
  copper: { color: '#bd8c62', roughness: 0.42, metalness: 1, rough: USED },
  // The PC's case: painted metal, and the same inside, a little lighter.
  case_black: { color: '#36373b', roughness: 0.62, metalness: 0.25, bumps: ['paint_normal', 0.05, 0.75], rough: USED },
  case_inner: { color: '#85878a', roughness: 0.7, metalness: 0.1, bumps: ['paint_normal', 0.05, 0.75], rough: USED },
  // What people leave on a desk and on a shelf: glazed clay, coffee, paper, card, and a photograph.
  glaze: { color: '#3d5a63', roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.3, bumps: ['paint_normal', 0.05, 0.5], rough: USED },
  coffee: { color: '#1d0f08', roughness: 0.12, bumps: ['paint_normal', 0.2, 0.05] },
  paper: { color: '#e9e5da', roughness: 0.92, bumps: ['wall_normal', 0.5, 0.12] },
  note: { color: '#e8c04a', roughness: 0.9, bumps: ['wall_normal', 0.5, 0.12] },
  card: { color: '#8b4a32', roughness: 0.85, bumps: ['leather_normal', 0.05, 0.5] },
  ink: { color: '#2b3040', roughness: 0.8, bumps: ['grain_normal', 0.03, 0.1] },
  print: { colour: ['frame_photo', 1], roughness: 0.6, own: true },
  leather: { color: '#262423', roughness: 1, bumps: ['leather_normal', 0.16, 2.4], rough: ['leather_rough', 0.16], sheen: 0.25, sheenRoughness: 0.5, own: true },
  braid: { color: '#2b2c2f', colour: ['braid_colour', 0.007], bumps: ['braid_normal', 0.007, 1], roughness: 0.75, own: true },
  linen: { colour: ['linen_colour', 0.27], bumps: ['linen_normal', 0.27, 1.5], roughness: 0.96, sheen: 0.35, sheenRoughness: 0.7 },
  oak: { color: '#cbbfb0', colour: ['walnut_colour', 1], bumps: ['walnut_normal', 1, 1.2], rough: ['walnut_rough', 1], roughness: 0.85 },
  walnut: { color: '#b3a595', colour: ['walnut_colour', 1], bumps: ['walnut_normal', 1, 1.2], rough: ['walnut_rough', 1], roughness: 1, own: true },
  // Laid on standing up, so its grain runs up the slats.
  walnut_side: { color: '#b3a595', colour: ['walnut_colour', 1], bumps: ['walnut_normal', 1, 1.2], rough: ['walnut_rough', 1], roughness: 1 },
  wall: { color: '#e2e0dc', colour: ['wall_colour', 2.6], bumps: ['wall_normal', 2.6, 0.45], roughness: 0.93 },
  leaf: { color: '#c4cdb4', colour: ['leaf_colour', 1], roughness: 0.46, bumps: ['leaf_normal', 1, 1], side: THREE.DoubleSide, own: true },
  leaf_light: { color: '#f4f7cf', colour: ['leaf_colour', 1], roughness: 0.46, bumps: ['leaf_normal', 1, 1], side: THREE.DoubleSide, own: true },
  cloth_green: { color: '#4b5d47', roughness: 0.9, bumps: ['linen_normal', 0.09, 0.8] },
  stem: { color: '#5d5a34', roughness: 0.8, bumps: ['grain_normal', 0.03, 0.4] },
  bulb_glass: { color: '#2a1505', roughness: 0.04, transparent: true, opacity: 0.16, depthWrite: false },
  // Lamps: frosted white by day, and what they shine with in the evening.
  light_amber: { color: '#e9e3d8', roughness: 0.55, bumps: ['grain_normal', 0.03, 0.2], emissive: '#ffb552', emissiveIntensity: 1 },
  light_white: { color: '#ece7de', roughness: 0.55, bumps: ['grain_normal', 0.03, 0.2], emissive: '#ffc988', emissiveIntensity: 1 },
  light_bulb: { color: '#8a5a2c', roughness: 0.4, metalness: 0.6, bumps: ['grain_normal', 0.03, 0.2], emissive: '#ff9a34', emissiveIntensity: 1 },
  light_sign: { color: '#efe6da', roughness: 0.4, bumps: ['grain_normal', 0.03, 0.2], emissive: '#ff7a1f', emissiveIntensity: 1 },
  floor: { colour: ['floor_colour', 2.4], roughness: 0.72 },
  side_glass: { color: '#000000', roughness: 0.05, transparent: true, opacity: 0.05, depthWrite: false, ...GLASS, prints: 0.42 },
  glow: { color: '#2a2927', roughness: 0.5, emissive: '#ffd9ae', emissiveIntensity: 0.6 },
  lamp_light: { color: '#fffaf0', roughness: 0.5, emissive: '#ffe9c9', emissiveIntensity: 1.4 },
  fan: { color: '#8d8f93', roughness: 0.75, bumps: ['grain_normal', 0.03, 0.7], rough: USED, side: THREE.DoubleSide },
};
export async function materials() {
  return Object.fromEntries(await Promise.all(Object.entries(SURFACES).map(async ([name, options]) => [name, await make(name, options)])));
}
