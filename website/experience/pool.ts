// What the wood of the desk mirrors. Oiled wood is no mirror, but seen from low down it shows what
// stands on it: sharp where it stands, and softer the farther up it goes.
//
// The things on the desk are drawn once more, by a camera that hangs below the desk as deep as the
// real one stands above it, into a small picture with ever smaller copies. The wood reads that picture
// (inPool in stored-light.js): the farther away what it mirrors, the smaller the copy it takes.
import * as THREE from 'three';
import { light, MIRRORED } from './materials/stored-light';

export function makePool(phone: boolean) {
  // One for each size that is asked for: a slower device takes a smaller one while the picture moves.
  const targets = new Map<number, THREE.WebGLRenderTarget>();
  const targetFor = (less: number) => {
    let target = targets.get(less);
    if (target) return target;
    target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, colorSpace: THREE.SRGBColorSpace });
    // As in blur.ts: so the same programs can draw into it as on the canvas.
    (target as { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
    target.texture.internalFormat = 'RGBA8';
    targets.set(less, target);
    return target;
  };
  const below = new THREE.PerspectiveCamera();
  below.matrixAutoUpdate = below.matrixWorldAutoUpdate = false;
  below.layers.set(MIRRORED);
  const [turn, side] = [new THREE.Matrix4().makeScale(1, -1, 1), new THREE.Matrix4().makeScale(-1, 1, 1)];
  const [plane, corner, size] = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector2()];
  const up = new THREE.Vector3(0, 1, 0);
  const point = new THREE.Vector3();

  return {
    /** less: a slower device gets a smaller one. The wood is rough, so it shows only soft shapes of it. */
    fit(gl: THREE.WebGLRenderer, less = 1) {
      gl.getDrawingBufferSize(size).multiplyScalar((phone ? 0.55 : 0.92) * less);
      size.multiplyScalar(Math.min(1, 2048 / Math.max(size.x, size.y)));
      const [wide, high] = [Math.max(1, Math.round(size.x)), Math.max(1, Math.round(size.y))];
      const target = targetFor(less);
      if (target.width === wide && target.height === high) return target;
      target.setSize(wide, high);
      gl.initRenderTarget(target);
      return target;
    },
    /** near: nothing on the desk is closer to the camera than this. */
    draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, near: number, less = 1) {
      const target = this.fit(gl, less);
      // Mirrored at the desk, and once more from left to right, so that fronts stay fronts.
      below.matrixWorld.copy(turn).multiply(camera.matrixWorld).multiply(side);
      below.matrixWorldInverse.copy(below.matrixWorld).invert();
      below.projectionMatrix.copy(camera.projectionMatrix);
      const p = below.projectionMatrix.elements;
      p[8] = -p[8];
      // What is below the desk does not count: the front of what this camera sees is the desk itself.
      // (Lengyel, Oblique View Frustum Depth Projection and Clipping)
      point.set(0, 0.0004, 0).applyMatrix4(below.matrixWorldInverse);
      const way = up.clone().transformDirection(below.matrixWorldInverse);
      plane.set(way.x, way.y, way.z, -point.dot(way));
      corner.set((Math.sign(plane.x) + p[8]) / p[0], (Math.sign(plane.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      plane.multiplyScalar(2 / plane.dot(corner));
      [p[2], p[6], p[10], p[14]] = [plane.x, plane.y, plane.z + 1, plane.w];
      below.projectionMatrixInverse.copy(below.projectionMatrix).invert();
      const most = 1 / near;
      const lens = light.lens.value.clone();
      light.lens.value.set(2 / most, most / 2); // now the alpha says how far away each point is
      const before = gl.getRenderTarget();
      gl.setRenderTarget(target);
      gl.render(scene, below);
      gl.setRenderTarget(before);
      light.lens.value.copy(lens);
      light.pool.value = target.texture;
      light.poolHow.value.set(most, target.height, camera.projectionMatrix.elements[5] / 2, 1);
    },
    dispose() { targets.forEach((target) => target.dispose()); },
  };
}
