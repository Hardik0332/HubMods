// What a file holds: node count.mjs <file.glb> [how many of the largest]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const document = await io.read(process.argv[2]);
const rows = document.getRoot().listNodes().filter((node) => node.getMesh()).map((node) => {
  const parts = node.getMesh().listPrimitives();
  return [node.getName(), parts.reduce((n, p) => n + p.getAttribute('POSITION').getCount(), 0), parts.reduce((n, p) => n + p.getIndices().getCount() / 3, 0)];
}).sort((a, b) => b[1] - a[1]);
console.log(process.argv[2], rows.length, 'parts,', rows.reduce((n, r) => n + r[1], 0), 'corners,', rows.reduce((n, r) => n + r[2], 0), 'triangles');
for (const row of rows.slice(0, Number(process.argv[3] ?? 0))) console.log(' ', row.join(' '));
