// The devices on the sideboard, from right to left: smallest first. Their sizes are those of the
// real ones, in metres. The workshop builds them from this, and the website finds them by it.
// What is said about each of them is in content/site.ts, under the same id.

/** wide, high: the whole front. picture: how wide the picture of the hub is on it, and where its middle is. */
const FRONTS = [
  { id: 'phone', wide: 0.147, shows: 'hub-deck-code' },
  { id: 'small', wide: 0.148, shows: 'hub-panel' },
  { id: 'hub', wide: 0.178, shows: 'hub-deck-browser' },
  { id: 'eight', wide: 0.263, shows: 'hub-display' },
  { id: 'ten', wide: 0.25, shows: 'hub-deck-document' },
  { id: 'tablet', wide: 0.248, shows: 'hub-panel' },
  { id: 'browser', wide: 0.312, shows: 'hub-browser' },
  { id: 'wall', wide: 0.402, shows: 'hub-deck-code' },
];
const GAP = 0.062;
/** The sideboard: its middle, and its size. Its top is as high as the desk. */
export const SIDE = { x: -3.3, z: -0.215, wide: 2.72, deep: 0.43, thick: 0.03, high: 0.56 };

const long = FRONTS.reduce((sum, { wide }) => sum + wide, 0) + GAP * (FRONTS.length - 1);
let right = SIDE.x + long / 2;
/** With the place of each one: x is its middle. */
export const ROW = FRONTS.map((each) => { const x = right - each.wide / 2; right -= each.wide + GAP; return { ...each, x }; });
/** From where to where the row goes, with some room at both ends. */
export const ENDS = [SIDE.x - long / 2 - 0.12, SIDE.x + long / 2 + 0.13];
/** Where the words about them stand: this high, and this far to the front. */
export const WORDS = { y: -0.022, z: SIDE.z + SIDE.deep / 2 };
