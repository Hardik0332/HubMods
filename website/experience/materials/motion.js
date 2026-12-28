// A short angular shutter on the existing seven curved blades. Unwrap each
// blade across its width, extend its silhouette over the shutter interval,
// then integrate the coverage near both edges. The spindle stays solid.
export function shutter(shader, speed) {
  shader.uniforms.uSweep = speed;
  shader.vertexShader = 'uniform float uSweep; varying vec3 vSweep;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      float radius = length(position.xy) * 55.195;
      float reach = clamp((radius - 19.) / 36.2, 0., 1.);
      float width = .74 - .1 * reach;
      float theta = atan(position.y, position.x + .000001) - .34 * reach * reach;
      float angle = mod(theta + PI / 7., PI2 / 7.) - PI / 7.;
      float across = clamp(angle / width, -.5, .5);
      float span = uSweep * smoothstep(19.99, 23., radius);
      float extra = across * span;
      float c = cos(extra), s = sin(extra);
      transformed.xy = mat2(c,s,-s,c) * transformed.xy;
      vSweep = vec3(across * (width + span), span, width);
    `);
  shader.fragmentShader = 'varying vec3 vSweep;\n' + shader.fragmentShader
    .replace('#include <opaque_fragment>', `
      if (vSweep.y > .0001) {
        float edge = (.5 * (vSweep.z + vSweep.y) - abs(vSweep.x)) / vSweep.y;
        diffuseColor.a *= smoothstep(.0,1.,edge);
      }
      #include <opaque_fragment>`);
}
