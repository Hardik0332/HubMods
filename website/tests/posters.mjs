// Takes the first view of the finished site, without its texts, for the time before the 3D is there,
// and as the picture for links to the site.
import sharp from 'sharp';
import { chapters, open, place, serve, settled, spans } from './site.mjs';
const site = await serve();
const VIEWS = [['start', 2560, 1080, 1], ['start-middle', 1440, 900, 1.5], ['start-tall', 430, 932, 3], ['start-flat', 844, 390, 3], ['start-low', 1480, 760, 1.4]];
// By day and in the evening. The picture for links shows the evening, which is seen best when it is small.
const all = [...VIEWS, ...VIEWS.map(([name, ...how]) => [`${name}-evening`, ...how, true]), ['share', 1604, 842, 1.5, true], ['row', 3000, 864, 1], ['row-evening', 3000, 864, 1, true]];
const take = async ([name, width, height, scale, dark]) => {
  const { browser, tab } = await open(site.address, { width, height, scale, touch: /tall|flat/.test(name), dark });
  await settled(tab);
  await tab.addStyleTag({ content: 'header, #film > :not(:first-child), #film [role=status], #film picture, #hub-page { visibility: hidden !important; } .z-10, .z-20, #words { display: none !important; }' });
  // Without the veil behind the text: until the 3D is there, the page draws it itself.
  await tab.evaluate(() => { document.documentElement.dataset.bare = 'yes'; });
  if (name.startsWith('row')) { // all devices on the sideboard, for the details below the film
    const { from, size } = spans[chapters.findIndex(({ id }) => id === 'anywhere')];
    await place(tab, from + size * 0.82);
    await tab.waitForTimeout(900);
    const { size: bytes } = await sharp(await tab.screenshot()).extract({ left: 0, top: 320, width: 3000, height: 540 }).resize(1960).webp({ quality: 80, smartSubsample: true }).toFile(`public/posters/${name}.webp`);
    console.log(name, Math.round(bytes / 1024), 'KB');
    return browser.close();
  }
  await place(tab, spans[1].from); // away and back, so that it is drawn again without the veil
  await tab.waitForTimeout(300);
  await place(tab, 0);
  await tab.waitForTimeout(700);
  const picture = sharp(await tab.screenshot());
  // The one that others show when they link to the site has a fixed size, and not all of them read webp.
  const { size } = name === 'share' ? await picture.resize(1200).jpeg({ quality: 88 }).toFile('public/posters/share.jpg') : await picture.webp({ quality: 82, smartSubsample: true }).toFile(`public/posters/${name}.webp`);
  console.log(name, Math.round(size / 1024), 'KB');
  await browser.close();
};
// Four at a time: more browsers at once would wait for each other.
await Promise.all([1, 2, 3, 4].map(async () => { for (let each = all.shift(); each; each = all.shift()) await take(each); }));
site.close();
