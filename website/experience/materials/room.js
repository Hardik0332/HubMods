// The room behind the camera, for whatever mirrors: a photograph all around with all its light
// (workshop/room.py). Small, because even the glass here is not a perfect mirror.
import * as THREE from 'three';

export async function roomLight(renderer, file, manager) {
  const photo = await new THREE.TextureLoader(manager).loadAsync(file);
  photo.minFilter = THREE.LinearFilter;
  photo.generateMipmaps = false;
  const { width, height } = photo.image;
  const all = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, uniforms: { uIn: { value: photo } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D uIn; varying vec2 vAt; void main() { vec3 c = texture2D(uIn, vAt).rgb; c *= c; gl_FragColor = vec4(c * c * 40., 1.); }',
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(all);
  renderer.render(new THREE.Scene().add(sheet), new THREE.Camera());
  renderer.setRenderTarget(before);
  all.texture.mapping = THREE.EquirectangularReflectionMapping;
  const maker = new THREE.PMREMGenerator(renderer);
  const made = maker.fromEquirectangular(all.texture).texture;
  maker.dispose();
  for (const each of [photo, all, sheet.geometry, sheet.material]) each.dispose();
  return made;
}
