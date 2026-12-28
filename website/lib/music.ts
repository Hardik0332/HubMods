// The song on the panel. It is heard while the panel shows it and the sound is on, and everything that shows it (the
// page on the hub, and the panel of the 3D) follows what is really played. A song is only loaded when it is needed.
import { create } from 'zustand';
import { chapters } from '@/experience/chapters';
import { SONGS } from '@/interface/data';
import { atSwitch, soundRoom, switchSound } from './sound';
import { useStore } from './store';

/** plays: it is heard right now. second: of the song, without the silence before its first note. */
type Music = { which: number; second: number; volume: number; plays: boolean };
export const useMusic = create<Music>(() => ({ which: 0, second: 0, volume: 42, plays: false }));

/** wanted: nobody has pressed Pause. shown: the panel is on a screen now. */
const now = { wanted: true, shown: false, loaded: -1, from: 0 };
let player: HTMLAudioElement | null = null;
let level: GainNode | null = null;
let fades = 0;
const files = new Map<number, Promise<string>>();
/** The whole file: the host only sends whole ones, and without that nobody could jump to another place. */
const fileOf = (which: number) => {
  if (!files.has(which)) {
    const file = fetch(SONGS[which].file).then(async (answer) => { if (!answer.ok) throw new Error(String(answer.status)); return URL.createObjectURL(await answer.blob()); });
    file.catch(() => files.delete(which)); // the next press tries again
    files.set(which, file);
  }
  return files.get(which)!;
};
const loudness = () => 1.6 * (useMusic.getState().volume / 100) * SONGS[useMusic.getState().which].gain;

// Browsers allow a sound only to what was started by a press. So the player starts with the switch, with a silent moment.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
atSwitch(() => {
  const room = soundRoom();
  if (player || !room) return;
  player = new Audio(SILENCE);
  level = room.createGain();
  level.gain.value = 0;
  const limit = room.createDynamicsCompressor(); // so that nothing crackles at full volume
  limit.threshold.value = -8;
  room.createMediaElementSource(player).connect(level).connect(limit).connect(room.destination);
  player.play().catch(() => {});
  player.addEventListener('timeupdate', () => {
    if (now.loaded < 0 || !useMusic.getState().plays) return;
    const { which, second } = useMusic.getState();
    const at = player!.currentTime - SONGS[which].from;
    if (at >= SONGS[which].long) return skip(1);
    if (Math.floor(at) !== second) useMusic.setState({ second: Math.max(0, Math.floor(at)) });
  });
  player.addEventListener('ended', () => { if (now.loaded >= 0 && useMusic.getState().plays) skip(1); });
  document.addEventListener('visibilitychange', follow);
});

/** Starts or stops, as everything is now. */
async function follow() {
  const { which } = useMusic.getState();
  const should = () => now.wanted && now.shown && useStore.getState().sound && !document.hidden;
  const turn = ++fades;
  if (!should()) {
    if (!useMusic.getState().plays) return;
    useMusic.setState({ plays: false });
    level?.gain.setTargetAtTime(0, soundRoom()!.currentTime, 0.12);
    setTimeout(() => { if (turn === fades) player?.pause(); }, 500);
    return;
  }
  if (!player) return;
  try {
    const file = await fileOf(which);
    if (turn !== fades || !should()) return;
    if (now.loaded !== which) {
      const known = new Promise((done) => player!.addEventListener('loadedmetadata', done, { once: true }));
      player.src = file;
      await known;
      if (turn !== fades || !should()) return;
      now.loaded = which;
      player.currentTime = SONGS[which].from + useMusic.getState().second;
    }
    await player.play();
    if (turn !== fades) return;
    level!.gain.setTargetAtTime(loudness(), soundRoom()!.currentTime, 0.18);
    useMusic.setState({ plays: true });
  } catch { if (turn === fades) useMusic.setState({ plays: false }); }
}
const PANEL = chapters.findIndex(({ id }) => id === 'panel');
useStore.subscribe((state, before) => {
  if (state.sound !== before.sound) follow();
  // Close to the panel, its song is loaded, so that it starts at once.
  if (state.sound && (state.chapter !== before.chapter || !before.sound) && Math.abs(state.chapter - PANEL) < 3) fileOf(useMusic.getState().which).catch(() => {});
});

/** The panel came on a screen, or is gone. */
export function showSong(shown: boolean) { if (now.shown === shown) return; now.shown = shown; follow(); }
/** Play and Pause. Who presses Play wants to hear it, so it turns the sound on. */
export function playSong(yes: boolean) {
  now.wanted = yes;
  if (yes && !useStore.getState().sound) switchSound(true); else follow();
}
function change(which: number, second = 0) {
  useMusic.setState({ which, second });
  now.loaded = -1;
  player?.pause();
  follow();
}
export function chooseSong(which: number) { now.wanted = true; change(which); if (!useStore.getState().sound) switchSound(true); }
export function skip(by: number) { change((useMusic.getState().which + by + SONGS.length) % SONGS.length); }
export function seek(share: number) {
  const { which } = useMusic.getState();
  const second = Math.round(share * (SONGS[which].long - 1));
  useMusic.setState({ second });
  if (player && now.loaded === which) player.currentTime = SONGS[which].from + second;
}
export function songVolume(share: number) {
  useMusic.setState({ volume: Math.round(share * 100) });
  if (useMusic.getState().plays) level!.gain.setTargetAtTime(loudness(), soundRoom()!.currentTime, 0.04);
}
