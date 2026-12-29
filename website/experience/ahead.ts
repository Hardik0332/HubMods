// What the 3D still has to load, and when. The start needs two pictures. All others, and the sideboard with
// its devices, come while the visitor moves towards them. Who only reads the start does not load them.
import { ROW } from './row.js';
import { chapters, type MonitorPicture } from './chapters.ts';
import { sceneAt, spans } from './journey.ts';

/** Loaded before anything is seen. */
export const FIRST = ['hub-deck-browser', 'monitor-app'];
/** Not a picture: the sideboard with its devices. It stands at the edge of the picture from the end of the
 *  start on. In an upright window it is only seen in its own chapter, and right after it. */
export const SIDEBOARD = 'sideboard';
/** So many chapters ahead, and one back. */
const [AHEAD, BACK] = [2, 1];

/** What the devices on it show. */
export const ROW_PICTURES = [...new Set(ROW.map(({ shows }: { shows: string }) => shows))] as string[];

/** Which pictures each chapter shows, in the order in which they are seen: read from the story itself. */
const needs = chapters.map(({ id }, i) => {
  const names = new Set<string>();
  for (let k = 0; k <= 100; k++) {
    const { hub, monitor, tiles, before, window } = sceneAt(spans[i].from + (spans[i].size * k) / 100.01);
    if (hub.mix < 1) names.add(`hub-${hub.now}`);
    if (hub.mix > 0) names.add(`hub-${hub.next}`);
    if (monitor.mix < 1) names.add(`monitor-${monitor.now}`);
    if (monitor.mix > 0) names.add(`monitor-${monitor.next}`);
    if (tiles) names.add(`hub-${tiles.a}`).add(`hub-${tiles.b}`);
    if (before) names.add('hub-idle').add('monitor-before');
    if (window) names.add('window').add('window-held');
  }
  if (id === 'anywhere') [SIDEBOARD, ...ROW_PICTURES].forEach((name) => names.add(name));
  if (id === 'how') names.add(SIDEBOARD);
  return names;
});
/** What has to be there when the visitor comes to this chapter, for the tests. */
export const needsOf = (chapter: number) => [...needs[chapter]].filter((name) => !FIRST.includes(name));
/** What the page on the hub can choose. It lies over the glass, so this has time until the visitor is there. */
const chosen = ['deck-browser', 'deck-code', 'deck-document', 'display-empty', 'display', 'panel', 'panel-ways', 'dashhub'].map((name) => `hub-${name}`)
  .concat((['browser', 'code', 'document', 'desktop'] satisfies MonitorPicture[]).map((name) => `monitor-${name}`));
/** Everything there is to load after the start. */
export const LATER = [...new Set([...needs.flatMap((names) => [...names]), ...chosen])].filter((name) => !FIRST.includes(name));

/** What to load now, the most urgent first. goal: the chapter a click leads to, or -1. upright: the window is. */
export function wantedAt(chapter: number, goal: number, upright: boolean): string[] {
  const near = [chapter];
  if (goal >= 0) near.unshift(goal);
  for (let i = 1; i <= AHEAD; i++) near.push(chapter + i);
  for (let i = 1; i <= BACK; i++) near.push(chapter - i);
  return [...new Set([...(upright ? [] : [SIDEBOARD]), ...near.flatMap((i) => [...(needs[i] ?? []), ...(i === chapter && ['tabs', 'try'].includes(chapters[i].id) ? chosen : [])])])].filter((name) => !FIRST.includes(name));
}
/** What a device with little memory keeps: only what is close. */
export const keptAt = (chapter: number, goal: number) => new Set([...FIRST, ...ROW_PICTURES, ...wantedAt(chapter, goal, false)]);
