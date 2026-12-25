// Shapes that all models share. Everything is in metres; `mm` turns millimetres into them.
import * as THREE from 'three';

export const mm = (value) => value / 1000;

export function geometry(positions, normals, uvs, index) {
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  made.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  made.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  made.setIndex(index);
  return made;
}

/** A plate with round corners (r) and round edges in front (e) and behind (back). It faces +z.
 *  `bend` is the radius of a screen curved towards the viewer. `taper` makes the front smaller.
 *  Large ones get a corner every `grid` metres, because light is stored at the corners. */
export function slab({ w, h, d, r = 0, e = 0, back = e, corner = 8, edge = 4, columns, bend = 0, taper = 0, wrap = false, grid = 0.022 }) {
  columns ??= Math.max(1, Math.round((w - 2 * r) / grid));
  const rows = Math.max(1, Math.round(h / grid));
  r = Math.min(Math.max(r, e, back, 1e-6), w / 2, h / 2);
  const top = []; // from left to right: middle of the corner, and the way out of it
  for (let i = 0; i <= corner; i++) {
    const a = Math.PI - (Math.PI / 2) * (i / corner);
    top.push([-w / 2 + r, h / 2 - r, Math.cos(a), Math.sin(a)]);
  }
  for (let i = 1; i < columns; i++) top.push([-w / 2 + r + (w - 2 * r) * (i / columns), h / 2 - r, 0, 1]);
  for (let i = 0; i <= corner; i++) {
    const a = Math.PI / 2 - (Math.PI / 2) * (i / corner);
    top.push([w / 2 - r, h / 2 - r, Math.cos(a), Math.sin(a)]);
  }
  const ring = [...top, ...top.map(([x, y, nx, ny]) => [x, -y, nx, -ny]).reverse()];
  const profile = []; // inset, z, part of the normal that points outwards, part along z
  const arc = back > 0 ? edge : 0;
  for (let i = 0; i <= arc; i++) {
    const t = arc ? (Math.PI / 2) * (i / arc) : Math.PI / 2;
    profile.push([back * (1 - Math.sin(t)), -d / 2 + back * (1 - Math.cos(t)), Math.sin(t), -Math.cos(t)]);
  }
  const front = e > 0 ? edge : 0;
  for (let i = 0; i <= front; i++) {
    const t = front ? (Math.PI / 2) * (i / front) : 0;
    profile.push([e * (1 - Math.cos(t)), d / 2 - e * (1 - Math.sin(t)), Math.cos(t), Math.sin(t)]);
  }
  const [positions, normals, uvs, index] = [[], [], [], []];
  const add = (x, y, z, nx, ny, nz) => {
    uvs.push(x / w + 0.5, y / h + 0.5 + (wrap ? z / h : 0)); // wrap: the grain goes on around the edge
    const small = 1 - taper * (z / d + 0.5);
    [x, y] = [x * small, y * small];
    if (bend) {
      const a = x / bend;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      [x, z] = [s * (bend - z), bend - c * (bend - z)];
      [nx, nz] = [nx * c - nz * s, nx * s + nz * c];
    }
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    return positions.length / 3 - 1;
  };
  const at = profile.map(([inset, z, out, along]) =>
    ring.map(([x, y, nx, ny]) => add(x + nx * (r - inset), y + ny * (r - inset), z, nx * out, ny * out, along)));
  for (let p = 0; p + 1 < at.length; p++) {
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const [a, b, c, f] = [at[p][i], at[p][j], at[p + 1][j], at[p + 1][i]];
      index.push(a, c, b, a, f, c);
    }
  }
  for (const [side, [inset, z]] of [[-1, profile[0]], [1, profile.at(-1)]]) {
    const cap = top.map(([x, y, nx, ny]) => {
      const [px, py] = [x + nx * (r - inset), y + ny * (r - inset)];
      return Array.from({ length: rows + 1 }, (_, j) => add(px, py * (1 - (2 * j) / rows), z, 0, 0, side));
    });
    for (let i = 0; i + 1 < cap.length; i++) {
      for (let j = 0; j < rows; j++) {
        const [a, b, c, f] = [cap[i][j], cap[i + 1][j], cap[i + 1][j + 1], cap[i][j + 1]];
        if (side > 0) index.push(a, c, b, a, f, c);
        else index.push(a, b, c, a, c, f);
      }
    }
  }
  return geometry(positions, normals, uvs, index);
}

/** A surface from a function of (u, v) in 0..1. Its normals come from the surface itself. */
export function surface(at, across, along, { closed = false, size = [1, 1], flip = false } = {}) {
  const [positions, normals, uvs, index] = [[], [], [], []];
  const [p, q, s, t] = [0, 0, 0, 0].map(() => new THREE.Vector3());
  const step = 1e-3;
  for (let j = 0; j <= along; j++) {
    for (let i = 0; i <= across; i++) {
      const [u, v] = [i / across, j / along];
      p.set(...at(u, v));
      const round = (value) => (closed ? (value + 1) % 1 : THREE.MathUtils.clamp(value, 0, 1));
      s.set(...at(round(u + step), v)).sub(q.set(...at(round(u - step), v)));
      t.set(...at(u, Math.min(1, v + step))).sub(q.set(...at(u, Math.max(0, v - step))));
      s.cross(t).normalize();
      if (flip) s.negate();
      positions.push(p.x, p.y, p.z);
      normals.push(s.x, s.y, s.z);
      uvs.push(u * size[0], v * size[1]);
      if (i < across && j < along) {
        const a = j * (across + 1) + i;
        const [b, c, d] = [a + 1, a + across + 2, a + across + 1];
        if (flip) index.push(a, c, b, a, d, c);
        else index.push(a, b, c, a, c, d);
      }
    }
  }
  return geometry(positions, normals, uvs, index);
}

export function tube(points, radius, { along = 48, round = 10 } = {}) {
  const line = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)), false, 'centripetal');
  return new THREE.TubeGeometry(line, along, radius, round);
}

/** A turned part: pairs of radius and height. */
export function turned(pairs, round = 48) {
  const line = pairs.flatMap(([x, y], i) => {
    if (!i) return [new THREE.Vector2(x, y)];
    const [px, py] = pairs[i - 1];
    const count = Math.max(1, Math.round(Math.hypot(x - px, y - py) / 0.012));
    return Array.from({ length: count }, (_, k) => new THREE.Vector2(px + ((x - px) * (k + 1)) / count, py + ((y - py) * (k + 1)) / count));
  });
  return new THREE.LatheGeometry(line, round);
}

export const rod = (radius, length, round = 24) => new THREE.CylinderGeometry(radius, radius, length, round, Math.max(1, Math.round(length / 0.016)));

export function mesh(name, shape, material, place = [0, 0, 0], turn = [0, 0, 0]) {
  const made = new THREE.Mesh(shape, material);
  made.name = name;
  made.position.set(...place);
  made.rotation.set(...turn);
  made.castShadow = made.receiveShadow = true;
  return made;
}

export function group(name, ...children) {
  const made = new THREE.Group();
  made.name = name;
  made.add(...children.flat());
  return made;
}

/** Texture coordinates of a tube or ring in metres: its length and the way around it. */
export function measured(shape, long, round) {
  const uv = shape.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * long, uv.getY(i) * round);
  return shape;
}

/** Texture coordinates in metres, laid on from the side that a triangle faces. */
export function boxed(shape) {
  const flat = shape.index ? shape.toNonIndexed() : shape;
  const [p, uv] = [flat.attributes.position, new Float32Array(flat.attributes.position.count * 2)];
  const [a, b, c, n] = [0, 0, 0, 0].map(() => new THREE.Vector3());
  for (let i = 0; i < p.count; i += 3) {
    [a, b, c].forEach((each, k) => each.fromBufferAttribute(p, i + k));
    n.copy(b).sub(a).cross(c.clone().sub(a));
    const [x, y, z] = n.toArray().map(Math.abs);
    [a, b, c].forEach((each, k) => uv.set(z >= x && z >= y ? [each.x, each.y] : y >= x ? [each.x, -each.z] : [each.z, each.y], (i + k) * 2));
  }
  flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return flat;
}
