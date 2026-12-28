// Quiet sounds for what is touched, made by the browser itself: no files, and nothing before the visitor asks
// for it. The choice is not kept, so every visit begins silent.
import { useStore } from './store';

let room: AudioContext | null = null;
let out: GainNode;
let hiss: AudioBuffer;
let air: { gain: GainNode; tone: BiquadFilterNode } | null = null;

/** A short burst of noise around one pitch: the click of something hard. */
function tick(pitch: number, loud: number, long: number, later = 0, narrow = 1.4) {
  if (!room) return;
  const at = room.currentTime + later;
  const [from, tone, gain] = [room.createBufferSource(), room.createBiquadFilter(), room.createGain()];
  from.buffer = hiss;
  Object.assign(tone, { type: 'bandpass' });
  tone.frequency.value = pitch * (0.96 + Math.random() * 0.08); // no two clicks are the same
  tone.Q.value = narrow;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(loud, at + 0.0015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
  from.connect(tone).connect(gain).connect(out);
  from.start(at, Math.random() * 0.8, long + 0.02);
}
/** A soft tone that falls a little: the body of something that is pressed or put down. */
function tone(pitch: number, loud: number, long: number, later = 0, to = pitch * 0.72) {
  if (!room) return;
  const at = room.currentTime + later;
  const [from, gain] = [room.createOscillator(), room.createGain()];
  from.frequency.setValueAtTime(pitch, at);
  from.frequency.exponentialRampToValueAtTime(to, at + long);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(loud, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
  from.connect(gain).connect(out);
  from.start(at);
  from.stop(at + long + 0.02);
}

const SOUNDS = {
  /** A key goes down, and comes up again. */
  key: () => { tick(2600, 0.3, 0.022); tone(190, 0.16, 0.05); tick(3400, 0.13, 0.016, 0.085); },
  /** A finger on glass. */
  tap: () => { tick(1900, 0.16, 0.014); tone(520, 0.05, 0.035); },
  /** The switch of a lamp: it snaps, and a little lower when it goes off. */
  on: () => { tick(3100, 0.34, 0.012); tick(1700, 0.2, 0.03, 0.028); tone(260, 0.07, 0.04, 0.028); },
  off: () => { tick(2300, 0.3, 0.012); tick(1200, 0.18, 0.03, 0.026); tone(180, 0.07, 0.045, 0.026); },
  /** The keys turn over, one after the other. */
  turn: () => { for (let i = 0; i < 9; i++) tick(1500 + i * 130, 0.16, 0.018, 0.03 + i * 0.045); },
  pick: () => { tick(1400, 0.12, 0.02); tone(300, 0.06, 0.06, 0, 380); },
  land: () => { tone(150, 0.2, 0.11); tick(900, 0.13, 0.03); },
  notch: () => tick(2900, 0.26, 0.009),
  /** The display was found. */
  found: () => { tone(523, 0.1, 0.28, 0.45, 523); tone(784, 0.1, 0.4, 0.58, 784); },
};
export type Sound = keyof typeof SOUNDS;
const heard = () => room !== null && useStore.getState().sound;
export function hear(sound: Sound) { if (heard()) SOUNDS[sound](); }
/** The small tone of Windows after the volume was changed, as loud as that. */
export function hearVolume(share: number) { if (heard()) tone(620, 0.02 + 0.13 * share, 0.12, 0.05, 600); }

/** The fans of the PC: only heard while it works. work: 0 to 1. */
let blown = 0;
export function hearFans(work: number) {
  const to = useStore.getState().sound ? work : 0;
  if (!room || Math.abs(to - blown) < 0.004) return;
  blown = to;
  if (!air) {
    const from = room.createBufferSource();
    Object.assign(from, { buffer: hiss, loop: true });
    air = { gain: room.createGain(), tone: room.createBiquadFilter() };
    air.tone.type = 'lowpass';
    air.gain.gain.value = 0;
    from.connect(air.tone).connect(air.gain).connect(out);
    from.start();
  }
  air.gain.gain.setTargetAtTime(to * to * 0.12, room.currentTime, 0.12);
  air.tone.frequency.setTargetAtTime(260 + 620 * to, room.currentTime, 0.12);
}

/** What else wants to begin with the first press on the switch. */
const others: (() => void)[] = [];
export const atSwitch = (what: () => void) => { others.push(what); };
export const soundRoom = () => room;

/** Has to be called by a press of the visitor: browsers allow sound only then. */
export function switchSound(on: boolean) {
  if (on && !room) {
    room = new AudioContext({ latencyHint: 'interactive' });
    hiss = room.createBuffer(1, room.sampleRate * 2, room.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    out = room.createGain();
    out.gain.value = 0.55;
    out.connect(room.destination);
    // Nobody wants to hear a page that is not in front.
    document.addEventListener('visibilitychange', () => { if (document.hidden) room?.suspend(); else if (useStore.getState().sound) room?.resume(); });
  }
  if (!room) return;
  if (on) others.forEach((each) => each());
  useStore.setState({ sound: on });
  if (on) room.resume().then(() => hear('on')); else { hearFans(0); const now = room; setTimeout(() => { if (!useStore.getState().sound) now.suspend(); }, 450); } // the music fades out first
}
