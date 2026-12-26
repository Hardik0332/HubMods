// Loads a picture while the page may be moving: the browser unpacks it beside the page, and the graphics card
// gets one at a time, with some room between them.
import * as THREE from 'three';
import { forScreen } from './materials/stored-light';

/** The textures of the 3D begin at the bottom. Older browsers cannot turn a picture while unpacking it. */
let turns: Promise<boolean> | null = null;
const canTurn = () => (turns ??= (async () => {
  try {
    const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), 1, 2), { imageOrientation: 'flipY' });
    const pen = new OffscreenCanvas(1, 2).getContext('2d')!;
    pen.drawImage(bitmap, 0, 0);
    return pen.getImageData(0, 0, 1, 1).data[2] > 128;
  } catch { return false; }
})());

/** The light a screen sends out with this picture: its mean colour. */
export function meanOf(image: CanvasImageSource) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [24, 12];
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, 0, 0, 24, 12);
  const { data } = pen.getImageData(0, 0, 24, 12);
  const sum = new THREE.Color(0, 0, 0);
  const each = new THREE.Color();
  for (let i = 0; i < data.length; i += 4) sum.add(each.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace));
  return sum.multiplyScalar(4 / data.length);
}

const drawn = (times: number): Promise<void> => new Promise((done) => requestAnimationFrame(() => (times > 1 ? drawn(times - 1).then(done) : done())));
let last: Promise<unknown> = Promise.resolve();

export async function pictureWhileMoving(gl: THREE.WebGLRenderer, url: string) {
  if (!(await canTurn())) {
    const texture = forScreen(await new THREE.TextureLoader().loadAsync(url));
    await texture.image.decode().catch(() => {});
    const mean = meanOf(texture.image);
    gl.initTexture(texture);
    return { texture, mean };
  }
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  const bitmap = await createImageBitmap(await answer.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const small = await createImageBitmap(bitmap, { resizeWidth: 24, resizeHeight: 12, resizeQuality: 'high' });
  const mine = last.then(async () => {
    const texture = forScreen(new THREE.Texture(bitmap));
    texture.flipY = false; // it is turned already
    texture.needsUpdate = true;
    gl.initTexture(texture);
    bitmap.close(); // the graphics card has it now, and it would take up to 20 MB of memory here
    await drawn(3);
    return texture;
  });
  last = mine.catch(() => {});
  const mean = meanOf(small);
  small.close();
  return { texture: await mine, mean };
}
