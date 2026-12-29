'use client';
// The one canvas behind the page. It draws only when something changed.
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { DASH, READINGS_AREA } from '@/interface/data';
import { drawDashSong, drawReadings, readingsAt } from '@/interface/readings';
import { layOn } from '@/lib/corners';
import { calm } from '@/lib/scroll';
import { hearFans } from '@/lib/sound';
import { showSong, useMusic } from '@/lib/music';
import { letGo, movedOn, play, type Slot } from '@/lib/play';
import { live, useStore } from '@/lib/store';
import { makeBlur, SHARP } from './blur';
import { makeDust, makeHalos } from './materials/air';
import { compare } from './chapters';
import { WINDOW, WINDOW_EDGE } from '@/interface/data';
import { SHEET } from '@/interface/paint';
import { lampOf, makeHands, SHARE } from './hands';
import { ROW, WORDS } from './row';
import { aim, hubCorners, hubFar, lampsAt, middleOf, mixLamps, newLamps, newPose, oldLamps, openAt, sceneAt, shapeOf, slidAt, smooth, stillAt, veilAt, viewAt, wayFor, MONITOR, type Lamps, type Scene } from './journey';
import { forScreen, light, load, MIRRORED, readings, screens } from './materials/stored-light';
import { roomLight } from './materials/room';
import { airTime, makeShade } from './materials/sun';
import { FIRST, keptAt, LATER, SIDEBOARD, wantedAt } from './ahead';
import { meanOf, pictureWhileMoving } from './fetch-picture';
import { makeTiles, makeTouch } from './materials/tiles';
import { makePool } from './pool';
import { COUNT, newBuffers, placeTiles } from './tiles';

type World = Awaited<ReturnType<typeof load>>;
const isPhone = () => Math.min(innerWidth, innerHeight) < 600 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4;
/** Phones, and computers with little memory. */
const isSmall = () => isPhone() || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
/** How brightly the lamps shine by themselves. */
const LEVELS: [RegExp, number][] = [[/^wall_strip/, 6.5], [/^desk_strip/, 4], [/^bulb/, 44], [/^sign/, 3.4], [/^tiles/, 1.7], [/./, 1.9]];
/** The colours of --veil-side in globals.css, by day and in the evening, as they are seen. */
const VEIL = ['rgb(236, 235, 232)', 'rgb(5, 4, 4)'].map((each) => new THREE.Color().setStyle(each, THREE.LinearSRGBColorSpace));
/** What is close is drawn first. What it hides is then left out by the graphics card, and not worked out in vain:
 *  the wall is the largest thing of all, and hardly seen. The picture is the same in any order. */
const CLOSE = [/^hub_screen$/, /^hub_glass/, /^hub_screen_edge/, /^hub/, /^(keyboard|mouse|headphones|lamp_|used|devices?_)/, /^monitor/, /^pc_case_black/, /^(pc|case|card)_/, /^(desk|side)_/, /^potted/, /^backdrop/, /^(room|wall|floor)/];
function closeFirst(all: THREE.Object3D) {
  all.traverse((each) => {
    const { material, name } = each as THREE.Mesh;
    if (!material || [material].flat().some(({ transparent }) => transparent)) return; // those have an order of their own
    const at = CLOSE.findIndex((what) => what.test(name));
    each.renderOrder = (at < 0 ? CLOSE.length : at) - 20;
  });
}
/** The lamps low enough to be mirrored in the desk. */
const LOWEST = /_strip/;
const CUP = new THREE.Vector3(.335, .156, -.01);
/** The lamps that light what is around them, and how much. The last one stands on the desk. */
const OWN: [string, number][] = [['bulb_glow_1', 1], ['bulb_glow_2', 1], ['tiles_glow_left', 1.7], ['sign_glow', 1.2], ['globe_glow', 1.6], ['lamp_light', 4]];
const HUB_MIDDLE = hubCorners().reduce((sum, each) => sum.add(each), new THREE.Vector3()).multiplyScalar(0.25);

function useWorld() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const [world, setWorld] = useState<World | null>(null);
  const [extra, setExtra] = useState<THREE.Object3D | null>(null);
  const pictures = useRef(new Map<string, THREE.Texture>());
  const shine = useRef(new Map<string, THREE.Color>());
  const shadows = useRef<ReturnType<typeof makeShade> | null>(null);
  const loading = useRef(0);
  const ask = useRef(() => {});
  useEffect(() => {
    let gone = false;
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_, done, all) => useStore.setState({ loaded: done / Math.max(all, 8) });
    const loader = new THREE.TextureLoader(manager);
    const address = (name: string) => `/textures/${name}${isPhone() ? '-phone' : ''}.webp`;
    const keep = (name: string, texture: THREE.Texture, mean: THREE.Color) => {
      if (gone) return texture.dispose();
      pictures.current.set(name, texture);
      shine.current.set(name, mean);
      for (const { id, shows } of ROW) if (shows === name) screens.row[id].now.value = screens.row[id].next.value = texture;
      live.draw();
    };
    const first = async (name: string) => {
      const texture = forScreen(await loader.loadAsync(address(name)));
      if (!gone) gl.initTexture(texture);
      keep(name, texture, meanOf(texture.image));
    };
    const later = async (name: string) => { const { texture, mean } = await pictureWhileMoving(gl, address(name)); keep(name, texture, mean); };
    let room: THREE.Texture | null = null;
    let releaseDetails: (() => void) | undefined;
    let all = () => {};
    const moved = () => live.progress > 0.002 || live.goal > 0;
    const shade = shadows.current = makeShade(isPhone());
    (async () => {
      const [made, around] = await Promise.all([load('', { phone: isPhone(), manager }), roomLight(gl, '/textures/room.webp', manager), ...FIRST.map(first)]);
      if (gone) { made.disposeDetails(); return around.dispose(); }
      releaseDetails = made.disposeDetails;
      document.documentElement.dataset.veil = 'drawn'; // no longer by the page
      scene.environment = room = around;
      made.all.updateMatrixWorld(true);
      closeFirst(made.all);
      scene.add(made.all);
      // The programs for the graphics card are made beside the page, which can be scrolled meanwhile.
      await gl.compileAsync(made.all, camera, scene);
      if (gone) return;
      shade.draw(gl, scene, 0);
      setWorld(made);
      const asked = new Map<string, Promise<unknown>>();
      const fetchOnce = (name: string): Promise<unknown> => {
        if (FIRST.includes(name)) return Promise.resolve();
        if (!asked.has(name)) asked.set(name, name === SIDEBOARD ? sideboard() : later(name).catch(() => {}));
        return asked.get(name)!;
      };
      const sideboard = async () => {
        const more = await made.more().catch(() => null);
        if (gone) return;
        if (!more) { document.documentElement.dataset.row = 'none'; return; }
        for (const { id, shows } of ROW) {
          screens.row[id].panel.value.setScalar(+(shows === 'hub-panel'));
          screens.row[id].power.value = 0;
        }
        more.updateMatrixWorld(true);
        closeFirst(more);
        await gl.compileAsync(more, camera, scene);
        if (gone) return;
        setExtra(more);
      };
      // Three at a time, always what is needed next from where the visitor is now.
      let everything = false;
      // The graphics card of a small device does not keep all pictures: those of far chapters go, and come again
      // from the memory of the browser when the visitor comes closer. Nothing that is on a screen now is let go.
      let tidied = -1;
      const tidy = () => {
        const { chapter } = useStore.getState();
        if (!isSmall() || everything || tidied === chapter || loading.current) return;
        tidied = chapter;
        const keepThem = keptAt(chapter, live.goal);
        play.wants.forEach((name) => keepThem.add(name));
        const shown = new Set<unknown>();
        const look = (each: unknown) => { if (each && typeof each === 'object') { if ('value' in each) shown.add(each.value); else if (!(each instanceof THREE.Texture)) Object.values(each).forEach(look); } };
        look(screens);
        for (const [name, texture] of pictures.current) if (!keepThem.has(name) && !shown.has(texture)) { texture.dispose(); pictures.current.delete(name); asked.delete(name); }
      };
      ask.current = () => {
        tidy();
        while (!gone && loading.current < 3) {
          const name = [...play.wants, ...(everything ? LATER : moved() ? wantedAt(useStore.getState().chapter, live.goal, innerWidth / innerHeight < 0.8) : [])].find((each) => !FIRST.includes(each) && !asked.has(each));
          if (!name) break;
          loading.current++;
          fetchOnce(name).finally(() => {
            if (gone) return;
            loading.current--;
            if (LATER.every((each) => asked.has(each)) && !loading.current) document.documentElement.dataset.pictures = 'all';
            ask.current();
          });
        }
      };
      document.documentElement.dataset.asks = 'yes';
      all = () => { everything = true; ask.current(); };
      addEventListener('hubmods-load-all', all); // for the tests, which photograph every chapter
      ask.current();
    })().catch(() => useStore.setState({ failed: true }));
    const [own] = [pictures.current];
    return () => {
      gone = true;
      removeEventListener('hubmods-load-all', all);
      ask.current = () => {};
      loading.current = 0;
      delete document.documentElement.dataset.asks;
      delete document.documentElement.dataset.veil;
      own.forEach((texture) => texture.dispose());
      own.clear();
      releaseDetails?.();
      room?.dispose();
      shade.dispose();
      scene.environment = null;
    };
  }, [gl, scene, camera]);
  return { world, extra, shadows, pictures, shine, loading, ask };
}

/** What is drawn live over a picture of the hub: 1 is the panel with its numbers, 2 the song on DashHub. */
const liveOn = (picture: string) => (picture.startsWith('panel') ? 1 : picture === 'dashhub' ? 2 : 0);
const songOn = (picture: string) => liveOn(picture) > 0;

/** The numbers of the panel, on a canvas of their own that is drawn anew only when they change. */
function useReadings() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const scale = isPhone() ? 1 : 2;
    [canvas.width, canvas.height] = [READINGS_AREA.w * scale, (READINGS_AREA.h + DASH.music.h) * scale];
    const pen = canvas.getContext('2d')!;
    const texture = forScreen(new THREE.CanvasTexture(canvas));
    const { x, y, w, h } = READINGS_AREA;
    readings.picture.value = texture;
    readings.at.value.set(x / 1024, 1 - (y + h) / 600, w / 1024, h / 600);
    const card = DASH.music;
    readings.songAt.value.set(card.x / 1024, 1 - (card.y + card.h) / 600, card.w / 1024, card.h / 600);
    readings.songPart.value.set(card.w / w, card.h / (h + card.h));
    let shown = '';
    const draw = (load: number, again = false) => {
      const now = Math.round(load * 90) / 90;
      const { which, second, plays } = useMusic.getState();
      const key = [now, which, second, plays].join();
      if (key === shown && !again) return;
      shown = key;
      drawReadings(pen, readingsAt(now), { which, second, plays });
      drawDashSong(pen, { which, second, plays }, 0, READINGS_AREA.h * scale, scale);
      texture.needsUpdate = true;
    };
    draw(0);
    return { draw, texture };
  }, []);
}

/** The small message on the monitor, as Windows shows one when the volume changes. */
const NOTE = { w: 1180, h: 250 };
function useNote() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [NOTE.w, NOTE.h];
    const pen = canvas.getContext('2d')!;
    const texture = forScreen(new THREE.CanvasTexture(canvas));
    screens.monitor.note.picture.value = texture;
    screens.monitor.note.at.value.set(0.5 - NOTE.w / 6880, 108 / 1440, NOTE.w / 3440, NOTE.h / 1440);
    const draw = ({ title, keys, level }: typeof play.note) => {
      const font = (weight: number, size: number) => { pen.font = `${weight} ${size}px "Inter Variable", sans-serif`; };
      pen.clearRect(0, 0, NOTE.w, NOTE.h);
      pen.textBaseline = 'middle';
      font(600, 62);
      const caps = keys.map((key) => { font(550, 46); return pen.measureText(key).width + 56; });
      font(600, 62);
      const own = pen.measureText(title).width;
      const wide = Math.min(NOTE.w - 20, own + 130 + (caps.length ? 50 + caps.reduce((a, b) => a + b + 16, 0) : 0));
      const left = (NOTE.w - wide) / 2;
      pen.fillStyle = 'rgba(20, 21, 24, .94)';
      pen.beginPath(); pen.roundRect(left, 10, wide, NOTE.h - 20, 44); pen.fill();
      pen.strokeStyle = 'rgba(255, 255, 255, .16)'; pen.lineWidth = 3; pen.stroke();
      const middle = level >= 0 ? 98 : NOTE.h / 2;
      pen.fillStyle = '#fff';
      pen.fillText(title, left + 64, middle, wide - 128);
      let x = left + 64 + own + 50;
      keys.forEach((key, i) => {
        pen.fillStyle = 'rgba(255, 255, 255, .15)';
        pen.beginPath(); pen.roundRect(x, middle - 44, caps[i], 88, 18); pen.fill();
        pen.fillStyle = '#fff'; font(550, 46);
        pen.fillText(key, x + 28, middle + 2);
        x += caps[i] + 16;
      });
      if (level >= 0) {
        pen.fillStyle = 'rgba(255, 255, 255, .2)'; pen.beginPath(); pen.roundRect(left + 64, 178, wide - 128, 14, 7); pen.fill();
        pen.fillStyle = '#ffb454'; pen.beginPath(); pen.roundRect(left + 64, 178, Math.max(14, (wide - 128) * level), 14, 7); pen.fill();
      }
      texture.needsUpdate = true;
    };
    return { draw, texture };
  }, []);
}

/** The 32 tiles and the finger, on the glass of the hub. */
function useTiles(world: World | null) {
  const made = useMemo(() => {
    const buffers = newBuffers();
    return { buffers, ...makeTiles(COUNT, buffers), touch: makeTouch(), glass: new THREE.Group(), corners: [] as THREE.Vector3[], metre: 0 };
  }, []);
  useEffect(() => {
    if (!world) return;
    // Exactly where the picture of the hub is: its corners, from top left, clockwise.
    const screen = world.all.getObjectByName('hub_screen') as THREE.Mesh;
    screen.updateWorldMatrix(true, false);
    const { position, uv } = screen.geometry.attributes;
    made.corners = [[0, 1], [1, 1], [1, 0], [0, 0]].map(([u, v]) => {
      for (let i = 0; i < uv.count; i++) if (Math.abs(uv.getX(i) - u) + Math.abs(uv.getY(i) - v) < 0.01) return new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(screen.matrixWorld);
      return new THREE.Vector3();
    });
    const [a, b, c, d] = made.corners;
    const [x, y] = [b.clone().sub(a), a.clone().sub(d)];
    made.metre = x.length() / 1024;
    made.glass.matrixAutoUpdate = false;
    made.glass.matrix.makeBasis(x.normalize(), y.normalize(), x.clone().cross(y)).setPosition(a.clone().add(b).add(c).add(d).multiplyScalar(0.25));
    made.glass.add(made.light, made.tiles, made.touch.mesh);
    for (const each of [world.hub, made.glass]) each.traverse((part: THREE.Object3D) => { if (part.name !== 'hub_white') { part.layers.disable(0); part.layers.enable(SHARP); } }); // but not its cable
  }, [world, made]);
  useEffect(() => () => { made.dispose(); made.touch.dispose(); }, [made]);
  return made;
}

/** The lamps of the evening, and what can be seen of light in the air. */
function useAir(world: World | null) {
  const made = useMemo(() => {
    if (!world) return null;
    const lamps = world.shining.evening as THREE.Mesh[];
    world.all.updateMatrixWorld(true);
    // They go on one after the other: from the middle of the wall outwards, then the small ones.
    const box = new THREE.Box3();
    const order = lamps.map((each) => { const { x } = box.setFromObject(each).getCenter(new THREE.Vector3()); return { each, late: each.name.startsWith('wall_strip') ? 0.12 + Math.abs(x) * 0.34 : each.name === 'desk_strip' ? 0.08 : 0.5 + ((Math.abs(x) * 7.3) % 0.3), x }; });
    return { order, halos: makeHalos(lamps), dust: makeDust() };
  }, [world]);
  useEffect(() => () => { made?.halos.dispose(); made?.dust.dispose(); }, [made]);
  return made;
}
/** A lamp that goes on flickers once. */
const flicker = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.3 ? t * 2 : t < 0.45 ? 0.15 : THREE.MathUtils.smoothstep(t, 0.4, 1));

/** Whether a part of something of this size, in metres, is in the picture. */
function inPicture(camera: THREE.PerspectiveCamera, middle: THREE.Vector3, size: number, point: THREE.Vector3) {
  const far = camera.position.distanceTo(middle);
  const { x, y, z } = point.copy(middle).project(camera);
  const scale = camera.projectionMatrix.elements;
  return z < 1 && Math.abs(x) < 1 + (size * scale[0]) / far && Math.abs(y) < 1 + (size * scale[5]) / far;
}

/** How sharp it is drawn, best first: points for each point of the page, for the hub and for what is behind it.
 *  A slower device takes a later step. moving, whole, mirror: the parts of the points that are left while the picture
 *  moves: behind the hub, of the finished picture (only on phones), and in the mirror of the desk. As soon as it
 *  stands still, every phone shows each point of its screen, in every step: with fewer it looks blurred there. */
type Step = readonly [hub: number, behind: number, moving: number, whole: number, mirror: number, glides?: boolean];
function stepsFor(): Step[] {
  const own = devicePixelRatio;
  if (!isPhone()) {
    const steps: Step[] = [];
    // Give small bevels and screen labels extra samples on 1x displays.
    // Leave large canvases at native resolution and keep the adaptive steps.
    const start = innerWidth * innerHeight <= 2_100_000 ? Math.max(own, 1.5) : own;
    for (let hub = Math.min(start, 2); ; hub = Math.max(1, hub - 0.25)) { steps.push([hub, Math.max(1, hub * 0.86), 1, 1, 1]); if (hub <= 1) return [...steps, [1, 1, 0.8, 1, 1], [1, 1, 0.64, 1, 0.7], [1, 1, 0.5, 1, 0.7]]; }
  }
  const full = Math.min(own, 3.5) + 0.0003; // a trace more, so that rounding does not leave out the last row of the screen
  // More points for what is behind the hub take up to 30 MB more. Not every phone tells how much memory it has.
  const most = Math.min(((navigator as { deviceMemory?: number }).deviceMemory ?? 0) >= 6 ? 2.5 : 2, own);
  // whole: only for Before / After, where the camera stands still. Elsewhere all but the first glide (blur.ts).
  return [[own, 1.75, 1], [1.9, 1.75, 0.75], [1.7, 1.45, 0.55], [1.5, 1.2, 0.55], [1.3, 1, 0.55]].map(([whole, behind, mirror], i) => [full, most, Math.min(1, behind / most), Math.min(1, whole / own), mirror, i > 0] as const);
}
/** The step a phone begins with. It goes up by itself as long as the picture stays smooth, and down if not. */
function firstStep(gl: THREE.WebGLRenderer) {
  const context = gl.getContext();
  const name = String(context.getParameter(context.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER));
  if (isPhone()) return /Apple/.test(name) ? 0 : /Adreno\D*([2-5]\d\d|6[01]\d)\b|Mali-([4T]|G[35]\d|G68)|PowerVR|Tegra/i.test(name) ? 2 : 1;
  // The graphics part of a processor is known to be slow: it does not have to stutter first to show that.
  return /Intel(?!.*Arc)|SwiftShader|Basic Render|llvmpipe/i.test(name) ? -1 : 0;
}
type Held = { line: React.RefObject<HTMLDivElement | null>; fade: React.RefObject<HTMLCanvasElement | null>; steps: Step[]; step: number; sharpen: (to: number) => void };
function Film({ line, fade, steps, step, sharpen }: Held) {
  const { world, extra, shadows, pictures, shine, loading, ask } = useWorld();
  const numbers = useReadings();
  const message = useNote();
  /** The picture of a window that lies on the monitor. */
  const lying = useMemo(() => forScreen(new THREE.CanvasTexture(document.createElement('canvas'))), []);
  useEffect(() => () => lying.dispose(), [lying]);
  const hands = useMemo(() => (world ? makeHands(world.all) : null), [world]);
  const keys = useTiles(world);
  const air = useAir(world);
  const blur = useMemo(() => makeBlur(isPhone()), []);
  const pool = useMemo(() => makePool(isPhone()), []);
  useEffect(() => () => { blur.dispose(); pool.dispose(); }, [blur, pool]);
  const { gl, scene, size, invalidate } = useThree();
  const sharpness = useThree((state) => state.viewport.dpr);
  useEffect(() => { const [, behind, moving, whole] = steps[step]; blur.fit(gl, behind, isPhone() ? (moving < 1 ? [moving] : []) : step ? [...new Set([moving, 0.68 * moving])].filter((each) => each < 1) : [], whole); pool.fit(gl); pool.fit(gl, steps[step][4]); }, [blur, pool, gl, size, sharpness, steps, step]);
  // The room is kept in numbers with more than 256 steps, which almost every device can draw into.
  const canGlide = useMemo(() => isPhone() && (gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float')), [gl]);
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const [way, middle, still, tall] = useMemo(() => { const shape = shapeOf(size.width, size.height); return [wayFor(size.width / size.height, shape), middleOf(shape), calm(), shape === 'tall'] as const; }, [size]);
  const kept = useRef({ pose: newPose(), lamps: newLamps(), old: newLamps(), before: newLamps(), slow: 0, waits: [] as number[], low: 0, sure: false, last: 0, point: new THREE.Vector3(), key: '', at: 0, seen: true, turns: 0, turned: false, window: null as [number, number] | null, glow: newLamps(), was: -1, moved: 0, rest: 0, quiet: '', nth: 0, crawl: 0, smooth: 0, lowered: 0, fell: [] as [step: number, wait: number][], tries: 0, climbed: false, lastAt: -1, start: 0 });

  useEffect(() => {
    const first = firstStep(gl);
    if (!isPhone()) { if (first < 0) sharpen(kept.current.start = Math.max(0, steps.findIndex(([hub]) => hub <= 1.25))); return; }
    sharpen(first);
    Object.assign(kept.current, { lowered: first ? performance.now() : 0, climbed: false, tries: 0 });
  }, [gl, steps, sharpen]);

  useEffect(() => { document.documentElement.dataset.step = `${step} of ${steps.length - 1}`; }, [step, steps]);
  // For the tests: a certain step, and staying there.
  useEffect(() => {
    const set = (event: Event) => { const { detail } = event as CustomEvent<number>; kept.current.sure = true; kept.current.tries = 9; sharpen(Math.min(steps.length - 1, detail < 0 ? steps.length + detail : detail)); };
    addEventListener('hubmods-step', set);
    return () => removeEventListener('hubmods-step', set);
  }, [steps, sharpen]);

  // For what goes on for a while, such as scrolling: the picture that is asked for, and one more. With only one,
  // the loop of the 3D would stop after each picture, be started again too late, and miss every second one.
  const get = useThree((state) => state.get);
  const flow = useCallback(() => { invalidate(); const { internal } = get(); internal.frames = Math.max(internal.frames, 2); }, [invalidate, get]);
  useEffect(() => {
    live.draw = flow;
    return () => { live.draw = () => {}; };
  }, [flow]);

  // The font of the numbers can come later than the first drawing.
  useEffect(() => { document.fonts?.load('600 27px "Inter Variable"').then(() => { numbers.draw(0, true); invalidate(); }); return () => numbers.texture.dispose(); }, [numbers, invalidate]);
  useEffect(() => () => message.texture.dispose(), [message]);
  // The time and the bar of the song go on, also while nothing else moves.
  useEffect(() => useMusic.subscribe(() => { if (songOn(live.shown.hub)) invalidate(); }), [invalidate]);

  // What lies under a finger.
  useEffect(() => {
    if (!hands) return;
    live.hands = {
      at: (x, y) => {
        const { up } = play;
        const story = live.shown.window;
        return hands.at(camera, x, y, size.width, size.height, extra, up ? [up.x, up.y, up.w * up.size, up.h * up.size] : story ? [story[0] + WINDOW_EDGE, story[1] + WINDOW_EDGE, WINDOW.w, WINDOW.h] : null);
      },
      desktop: (x, y) => hands.desktop(camera, x, y, size.width, size.height),
    };
    return () => { live.hands = null; };
  }, [hands, camera, size, extra]);

  // Everything is there: first the hub wakes, then the monitor.
  useEffect(() => {
    if (!world) return;
    // Draws everything once on a single point, also what comes later: otherwise the graphics card
    // would prepare it in the middle of a scroll.
    keys.tiles.renderOrder = -30; // the keys hide most of the screen below them
    const later = [keys.tiles, keys.light, keys.touch.mesh, ...(air ? [air.halos.mesh, air.dust.mesh] : [])];
    later.forEach((each) => { each.visible = true; });
    placeTiles({ from: 'deck', to: 'deck', a: '', b: '', way: 0, turn: true, lift: 1, rising: false, key: -1, deep: 0 }, keys.buffers, keys.metre);
    keys.changed();
    scene.matrixWorldAutoUpdate = false; // paint does it, once for all steps of a picture
    scene.updateMatrixWorld(true);
    gl.compile(scene, camera);
    gl.setScissorTest(true);
    gl.setScissor(0, 0, 1, 1);
    camera.layers.enable(SHARP);
    gl.render(scene, camera);
    blur.draw(gl, scene, camera, 1, 0.01);
    blur.draw(gl, scene, camera, 1, 0.01, false, 0, 1, true);
    blur.draw(gl, scene, camera, 1, 0.01, false, 0, 1, false, 0, 1, false, true);
    blur.show(gl);
    if (canGlide) for (let i = 0; i < 3; i++) blur.glide(gl, scene, camera, 1, 0.01, 0, false, () => {});
    gl.setScissorTest(false);
    pool.draw(gl, scene, camera, 0.5);
    later.forEach((each) => { each.visible = false; });
    let wake: gsap.core.Timeline | null = null;
    useStore.setState({ warm: true, loaded: 1 });
    const begin = setTimeout(() => {
      useStore.setState({ warm: false, ready: true });
      wake = gsap.timeline({ onUpdate: flow, onComplete: () => { document.documentElement.dataset.awake = 'yes'; } }).to(live.power, { hub: 1, duration: 0.7, ease: 'power2.out' }, 0.5).to(live.power, { monitor: 1, duration: 0.9, ease: 'power2.out' }, 1.1);
      if (still) wake.progress(1);
      invalidate();
    }, 350);
    return () => { clearTimeout(begin); wake?.kill(); };
  }, [world, gl, scene, camera, invalidate, flow, still, keys, blur, pool, air, canGlide]);

  // The sideboard comes last. It is drawn once on a single point too, with its shadows.
  useEffect(() => {
    if (!extra) return;
    scene.add(extra);
    extra.updateMatrixWorld(true);
    shadows.current?.draw(gl, scene, 1);
    const all: THREE.Object3D[] = [];
    extra.traverse((each) => { if (each.frustumCulled) { each.frustumCulled = false; all.push(each); } });
    gl.compile(scene, camera);
    gl.setScissorTest(true);
    gl.setScissor(0, 0, 1, 1);
    gl.render(scene, camera);
    gl.setScissorTest(false);
    all.forEach((each) => { each.frustumCulled = true; });
    document.documentElement.dataset.row = 'there';
    invalidate();
  }, [extra, shadows, gl, scene, camera, invalidate]);

  useEffect(() => {
    // The graphics card can take everything back, for example while a phone sleeps.
    const lost = (event: Event) => { event.preventDefault(); useStore.setState({ failed: true, page: false }); };
    const canvas = gl.domElement;
    canvas.addEventListener('webglcontextlost', lost);
    // Below the film nobody sees the fans.
    const now = kept.current;
    const seen = new IntersectionObserver(([each]) => { now.seen = each.isIntersecting; if (now.seen) invalidate(); });
    seen.observe(canvas);
    return () => { canvas.removeEventListener('webglcontextlost', lost); seen.disconnect(); clearTimeout(now.turns); };
  }, [gl, invalidate]);
  /** Where the fans of the PC are. The PC itself never moves. */
  const fans = useMemo(() => world?.fans.map((fan) => { fan.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(fan.matrixWorld); }) ?? [], [world]);

  useFrame((_, passed) => {
    const now = kept.current;
    if (!still) return paint(live.progress, passed);
    // Less motion: no travelling. Each moment stands still, and gives way to the next one softly.
    const { key, progress } = stillAt(live.progress);
    if (now.key && now.key !== key && fade.current && world) {
      paint(now.at, 0);
      const [from, onto] = [gl.domElement, fade.current];
      [onto.width, onto.height] = [from.width, from.height];
      onto.getContext('2d')!.drawImage(from, 0, 0);
      onto.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
    }
    [now.key, now.at] = [key, progress];
    paint(progress, 0);
  }, 1);

  /** How far a lamp is on: as the light of the day says, or as it was switched by hand. */
  function lampOn(mesh: string, usual: number, before: boolean | null) {
    const own = before ? undefined : play.lamps.get(lampOf(mesh));
    return own ? (own.on ? flicker(own.t) * (own.level ?? 1) : 1 - smooth(own.t * 2.5)) * (own.on || usual > 0 || own.t < 0.4 ? 1 : 0) : usual;
  }

  /** What the visitor does, on top of the story. Says whether something is still on its way. */
  function playOn(progress: number, passed: number, story: Scene) {
    const now = kept.current;
    const time = still ? 1 : Math.min(passed, 0.05);
    let busy = false;
    const near = (from: number, to: number, speed: number) => { const at = still ? to : from + (to - from) * (1 - Math.exp(-time * speed)); if (Math.abs(to - at) < 0.0004) return to; busy = true; return at; };
    if (movedOn()) letGo();

    // Looking around. Let go, the view waits a moment and turns back.
    const { turn } = play;
    if (!turn.held && (turn.toX || turn.toY)) { busy = true; if (performance.now() - turn.since > 900) turn.toX = turn.toY = 0; }
    const speed = turn.held ? 14 : turn.toX || turn.toY ? 8 : 2.6;
    [turn.x, turn.y] = [near(turn.x, turn.toX, speed), near(turn.y, turn.toY, speed)];
    if (turn.x || turn.y) {
      const { eye, look } = now.pose;
      const away = now.point.copy(eye).sub(look);
      const [far, flat] = [away.length(), Math.hypot(away.x, away.z)];
      const [around, up] = [Math.atan2(away.x, away.z) + turn.x, THREE.MathUtils.clamp(Math.atan2(away.y, flat) + turn.y, 0.03, 1.2)];
      eye.set(Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)).multiplyScalar(far).add(look);
      eye.z = Math.max(eye.z, -0.2);
    }
    play.back.now = near(play.back.now, play.back.to, 3.4);
    if (play.back.now) {
      const { eye, look } = now.pose;
      const by = smooth(play.back.now);
      eye.sub(look).multiplyScalar(1 + (tall ? 0.95 : 0.8) * by).add(look);
      for (const each of [eye, look]) each.y += (tall ? 0.085 : 0.07) * by;
    }

    // Pictures that were chosen, over those of the story. They wait until they are loaded.
    const step = (each: Slot, prefix: string) => {
      if (each.mix >= 1) return;
      if (each.to && !pictures.current.has(prefix + each.to)) return;
      each.mix = still ? 1 : Math.min(1, each.mix + time / 0.55);
      busy = true;
    };
    const over = <T extends string>(each: Slot, { now: a, next: b, mix }: { now: T; next: T; mix: number }) => {
      if (!each.to && each.mix >= 1) return { now: a, next: b, mix };
      const main = mix >= 0.5 ? b : a;
      return { now: (each.from ?? main) as T, next: (each.to ?? main) as T, mix: smooth(each.mix) };
    };
    step(play.hub, 'hub-');
    step(play.monitor, 'monitor-');
    for (const each of play.row.values()) step(each, '');
    [story.hub, story.monitor] = [over(play.hub, story.hub), over(play.monitor, story.monitor)];
    // The keys that stand out of the glass turn over to the chosen ones.
    const turning = play.hub.to || play.hub.mix < 1;
    if (story.tiles?.to === 'deck' && turning && story.hub.now.startsWith('deck') && story.hub.next.startsWith('deck')) {
      const { tiles } = story;
      const main = tiles.way > 0.5 ? tiles.b : tiles.a;
      Object.assign(tiles, { a: play.hub.from ?? main, b: play.hub.to ?? main, way: play.hub.mix, turn: true, key: -1, deep: 0 });
    }

    // The hub is used right here: the keys and parts sink back into the glass, and the real page lies on it.
    const { page } = play;
    page.now = near(page.now, page.to, 9);
    if (page.now > 0) {
      if (story.tiles) { story.tiles.lift *= 1 - smooth(page.now * 1.2); if (page.now > 0.9) story.tiles = null; }
      story.plain = Math.max(story.plain, smooth(page.now));
      story.page ||= page.now > 0.97;
      story.touch = null;
      if (page.to) story.window = null;
    }

    // The finger of the visitor, and the key it presses.
    if (play.touch) {
      const { touch } = play;
      touch.t += still ? 1 : time / 0.6;
      if (touch.t >= 1) play.touch = null;
      else {
        busy = true;
        story.touch = { x: touch.x, y: touch.y, on: smooth(Math.min(1, touch.t * 8)) * (1 - smooth((touch.t - 0.6) / 0.4)), ring: touch.t, onKey: Boolean(story.tiles) };
        if (story.tiles && story.tiles.to === 'deck') Object.assign(story.tiles, { key: touch.key, deep: Math.sin(Math.PI * Math.min(1, touch.t * 1.5)) });
      }
    }

    // The window, dragged by hand.
    now.window = story.window && story.window.on > 0.5 ? [story.window.monitor[0] * 3440, (1 - story.window.monitor[1] - story.window.monitor[3]) * 1440] : null;
    if (play.up) {
      const { up } = play;
      [up.x, up.y] = [near(up.x, up.toX, 22), near(up.y, up.toY, 22)];
      const [left, top, wide, high] = [up.x - SHEET.edge * up.size, up.y - SHEET.edge * up.size, SHEET.w * up.size, SHEET.h * up.size];
      story.window = { on: 1, held: 0, monitor: [left / MONITOR.wide, 1 - (top + high) / MONITOR.high, wide / MONITOR.wide, high / MONITOR.high], hub: [-9, -9, 1, 1] };
    }

    hearFans(story.load);
    play.busy = story.load;

    for (const lamp of play.lamps.values()) if (lamp.t < 1) { lamp.t = still ? 1 : Math.min(1, lamp.t + time / 0.7); busy = true; }
    if (play.blink < 1) { play.blink = still ? 1 : Math.min(1, play.blink + time / 1.3); busy = true; }

    // The message on the monitor.
    const { note } = play;
    if (note.fresh) { message.draw(note); note.fresh = false; }
    if (note.t < 2.6) { note.t += still ? 0 : time; busy = !still || busy; }
    screens.monitor.note.on.value = note.t < 2.6 ? smooth(note.t / 0.16) * (1 - smooth((note.t - 2.2) / 0.4)) : 0;
    if (still && note.t < 2.6) screens.monitor.note.on.value = 1;
    return busy;
  }

  function paint(progress: number, passed: number) {
    const now = kept.current;
    ask.current();
    const story: Scene = sceneAt(progress, live.moved, middle);
    way(viewAt(progress), now.pose, slidAt(progress));
    const busy = playOn(progress, passed, story);
    aim(camera, now.pose);

    const dark = live.dark;
    const steam = inPicture(camera, CUP, .078, now.point);
    if (still || document.documentElement.dataset.air === 'still') airTime.value = 0; // the second is for tests that compare pictures
    else if (now.seen) airTime.value += Math.min(.07, passed);
    const show = (lamps: Lamps, hub: Scene['hub'], monitor: Scene['monitor']) => {
      for (const name of ['sky', 'key', 'glow', 'inside', 'mirror', 'wall'] as const) light[name].value.copy(lamps[name]);
      light.lift.value = lamps.lift;
      light.shape.value = lamps.shape;
      scene.environmentRotation.y = lamps.turn;
      const set = (screen: typeof screens.hub, prefix: string, { now: a, next: b, mix }: { now: string; next: string; mix: number }, power: number) => {
        const [one, two] = [pictures.current.get(`${prefix}-${a}`), pictures.current.get(`${prefix}-${b}`)];
        if (one ?? two) screen.now.value = (one ?? two)!;
        if (two ?? one) screen.next.value = (two ?? one)!;
        screen.mix.value = two ? mix : 0;
        screen.power.value = power;
        screen.panel.value.set(liveOn(a), liveOn(b));
      };
      set(screens.hub, 'hub', hub, live.power.hub * (play.blink < 0.5 ? 1 - smooth(play.blink * 5) : smooth((play.blink - 0.55) * 3)));
      set(screens.monitor, 'monitor', monitor, live.power.monitor * lamps.monitor);
      const send = (out: THREE.Color, prefix: string, { now: a, next: b, mix }: { now: string; next: string; mix: number }, power: number) => {
        const [one, two] = [shine.current.get(`${prefix}-${a}`), shine.current.get(`${prefix}-${b}`)];
        if (one ?? two) out.lerpColors((one ?? two)!, (two ?? one)!, mix).multiplyScalar(power * lamps.screens);
      };
      send(light.monitor.value, 'monitor', monitor, live.power.monitor);
      send(light.hub.value, 'hub', hub, live.power.hub);
      const strength = Math.max(lamps.inside.r, 0.05);
      world?.shining.inside.forEach((material) => { (material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35 + strength * 0.6; });
      world?.shining.lamp.forEach((material) => { (material as THREE.MeshStandardMaterial).emissiveIntensity = lampOn('lamp_light', lamps.on, story.before && lamps !== now.lamps) * 2.2; });
      if (air) {
        air.order.forEach(({ each, late }, i) => {
          const on = lampOn(each.name, flicker((dark - late * 0.75) / 0.25) * lamps.on, story.before && lamps !== now.lamps);
          (each.material as THREE.MeshStandardMaterial).emissiveIntensity = on * (LEVELS.find(([what]) => what.test(each.name))?.[1] ?? 2);
          air.halos.levels.setX(i, on);
          if (LOWEST.test(each.name)) each.layers[on > 0 ? 'enable' : 'disable'](MIRRORED); // when it is off, the desk need not mirror it
        });
        air.halos.levels.needsUpdate = true;
        air.halos.mesh.visible = lamps.on * dark > 0.001 || play.lamps.size > 0;
        air.dust.strength.value = (1 - dark) * lamps.rays * 0.48;
        air.dust.mesh.visible = steam || air.dust.strength.value > 0.01;
        blur.haze.setRGB(0.87 - dark * 0.52, 0.58, 0.29 + dark * 0.6).multiplyScalar(lamps.rays);
      }
    };

    numbers.draw(story.load);
    live.load?.(story.load);
    screens.hub.gloss.value = 1 - story.plain;

    // The tiles, the window that moves from the monitor to the hub, and the finger.
    const { tiles, touch } = story;
    const [carried, carries] = [tiles && pictures.current.get(`hub-${tiles.a}`), tiles && pictures.current.get(`hub-${tiles.b}`)];
    const flying = Boolean(tiles && carried && carries && keys.metre);
    keys.tiles.visible = keys.light.visible = flying;
    const gone = flying ? Math.min(1, tiles!.lift * 25) : 0;
    screens.hub.bare.value.set(gone, tiles?.from === 'display' ? gone : 0);
    if (flying) {
      placeTiles(tiles!, keys.buffers, keys.metre);
      keys.changed();
      keys.uniforms.uA.value = carried!;
      keys.uniforms.uB.value = carries!;
      keys.uniforms.uPanel.value.set(liveOn(tiles!.a), liveOn(tiles!.b));
      keys.uniforms.uDark.value = +(tiles!.to === 'panel' || tiles!.to === 'dashhub');
      // The keys throw their light on the glass. The cards are dark, and only the white picture of the song would smear.
      keys.uniforms.uShine.value = tiles!.to === 'dashhub' ? 0.12 : tiles!.to === 'panel' ? 1 - 0.8 * tiles!.way : 1;
      keys.uniforms.uReadings.value = readings.picture.value;
      keys.uniforms.uReadingsAt.value.copy(readings.at.value);
      keys.uniforms.uSongAt.value.copy(readings.songAt.value);
      keys.uniforms.uSongPart.value.copy(readings.songPart.value);
    }
    if (play.up?.fresh) {
      play.up.fresh = false;
      lying.dispose(); // its size may be another one
      lying.image = play.up.canvas;
      lying.needsUpdate = true;
    }
    const [free, held] = play.up ? [lying, lying] : [pictures.current.get('window'), pictures.current.get('window-held')];
    for (const name of ['hub', 'monitor'] as const) {
      const w = screens[name].window;
      w.on.value = story.window && free && held ? story.window.on : 0;
      if (!story.window || !free || !held) continue;
      w.free.value = free;
      w.held.value = held;
      w.mix.value = story.window.held;
      w.at.value.set(...story.window[name]);
      w.above.value = name === 'monitor' ? 64 / 1440 : 0; // it passes behind the task bar
    }
    keys.touch.mesh.visible = Boolean(touch && keys.metre);
    if (touch) {
      keys.touch.uniforms.uOn.value = touch.on;
      keys.touch.uniforms.uRing.value = touch.ring;
      keys.touch.mesh.position.set((touch.x - 512) * keys.metre, (300 - touch.y) * keys.metre, touch.onKey ? 0.0092 - (tiles?.deep ?? 0) * 0.006 : 0.0006);
    }

    const lamps = lampsAt(story.view, dark, now.lamps);
    if (play.lamps.size) {
      // Each lamp gives its share of the light in the room.
      let [all, own] = [0, 0];
      for (const [name, share] of Object.entries(SHARE)) { all += share; own += share * lampOn(name, dark, false); }
      // And each one lights what is around it, which is seen best close to it.
      OWN.forEach(([name, much], i) => { const middle = hands?.middle(name, now.point); if (middle) { const more = lampOn(name, dark, false) - dark; light.own.value[i].set(middle.x, middle.y, middle.z + (i < 5 ? 0.05 : 0), much * more * (more > 0 ? 1.5 : 0.7)); } }); // against the sun it needs more
      light.ownOn.value = 1;
      lampsAt(story.view, 1, now.glow);
      lamps.glow.copy(now.glow.glow).multiplyScalar((own / all) * (1 - 0.3 * (1 - dark)));
    }
    keys.uniforms.uMirror.value = 0.35 + lamps.mirror.g * 0.65;
    light.sweep.value = still ? 0 : .165 + .19 * story.load;
    lamps.inside.multiplyScalar(1 + story.load * 1.6); // the PC gets to work

    const { width, height } = size;
    if (extra) story.row.forEach(({ power }, i) => {
      const { id, shows } = ROW[i];
      const [screen, own] = [screens.row[id], play.row.get(id)];
      screen.power.value = power;
      if (!own) return;
      const [a, b] = [own.from ?? shows, own.to ?? shows];
      const [one, two] = [pictures.current.get(a), pictures.current.get(b)];
      if (!one || !two) return;
      [screen.now.value, screen.next.value, screen.mix.value] = [one, two, smooth(own.mix)];
      screen.panel.value.set(liveOn(a.slice(4)), liveOn(b.slice(4)));
    });
    const focus = hubFar(now.pose, story.view);
    const open = openAt(story.view) * (tall ? 0.5 : 1) * (1 - 0.75 * play.back.now); // on a small upright screen, a strong blur looks like a fault
    // A slow phone draws what is behind the hub with fewer points while it moves, and with all of them again as
    // soon as it stands still.
    let [, , part, whole, mirror, glides] = steps[step];
    if (part < 1 || whole < 1 || glides) {
      const here = performance.now();
      if (progress !== now.was || (busy && isPhone())) {
        [now.was, now.moved] = [progress, here];
        clearTimeout(now.rest);
        now.rest = window.setTimeout(() => { now.turned = true; invalidate(); }, 160);
      }
      if (here - now.moved > 150) [part, whole, mirror, glides] = [1, 1, 1, false];
    }
    const veiled = tall || document.documentElement.dataset.bare ? [0, 0] : veilAt(progress); // `bare`: for the pictures of tests/stills.mjs
    blur.veil.sides.set(veiled[0], veiled[1]);
    blur.veil.colour.lerpColors(VEIL[0], VEIL[1], dark);

    // Mirror the active screens and lighting before drawing that side of the desk.
    // Only the final canvas is clipped. Each reflection needs the whole room.
    // While only the fans, the steam and the leaves move, most of what the desk mirrors and of the light in the
    // air stays as it is. They are made anew in turn, not all of it in each picture.
    const same = [progress, live.moved, dark, live.power.hub, live.power.monitor, width, height, step, part, whole, story.load.toFixed(2), pictures.current.size].join();
    const calmNow = !still && now.seen && !busy && !story.before && same === now.quiet && (steam || fans.some((each) => inPicture(camera, each, 0.07, now.point)));
    now.quiet = same;
    now.nth = calmNow ? now.nth + 1 : 0;
    const draw = (from = 0, to = 1) => {
      if (now.nth % 3 !== 1 && now.nth % 3 !== 2) pool.draw(gl, scene, camera, Math.max(0.12, focus * 0.55), mirror);
      const dim = Math.max(blur.haze.r, blur.haze.g, blur.haze.b) < 0.002;
      blur.draw(gl, scene, camera, focus, open, step > 0 && !isPhone(), Math.floor(progress * 40000) % 211, part, step > 0, from, to, now.nth % 2 === 1, dim, whole);
    };
    scene.updateMatrixWorld(); // once for all steps of this picture
    const edge = Math.round(width * (story.before?.line ?? 0));
    const split = edge > 0 && edge < width;
    if (split) gl.setScissorTest(true);
    if (story.before && edge > 0) {
      const { mix } = story.before;
      if (split) gl.setScissor(0, 0, edge, height);
      show(mixLamps(now.old, lamps, oldLamps(dark, now.before), mix),
        { now: story.hub.next, next: compare.hub, mix },
        { now: story.monitor.next, next: compare.monitor, mix });
      draw(0, edge / width);
    }
    if (edge < width) {
      if (split) gl.setScissor(edge, 0, width - edge, height);
      show(lamps, story.hub, story.monitor);
      if (glides && canGlide && !story.before && live.power.hub > 0.99) blur.glide(gl, scene, camera, focus, open, Math.floor(progress * 40000) % 211, Math.max(blur.haze.r, blur.haze.g, blur.haze.b) < 0.002, (from) => pool.draw(gl, scene, from, Math.max(0.12, focus * 0.55), mirror));
      else draw(edge / width, 1);
    }
    if (split) gl.setScissorTest(false);
    blur.show(gl);
    if (line.current && !useStore.getState().warm) {
      const at = story.before && story.before.line < 1 ? story.before.line : -1;
      line.current.style.transform = `translateX(${at < 0 ? -200 : at * width}px)`;
      // The handle hangs in the gap between the monitor and the hub, wherever that is on this screen.
      if (at >= 0) line.current.style.setProperty('--y', `${((1 - now.point.set(0, 0.141, -0.035).project(camera).y) / 2) * height}px`);
    }

    // The words about each device stand under it.
    if (hands && live.marks) {
      const where: Record<string, [number, number] | null> = {};
      for (const name of ['monitor', 'hub', 'pc', 'tiles_glow_left', 'lamp_light']) {
        const middle = name === 'hub' ? now.point.copy(HUB_MIDDLE) : hands.middle(name, now.point);
        if (!middle) continue;
        const { x, y, z } = middle.project(camera);
        where[name] = z < 1 && Math.abs(x) < 0.97 && Math.abs(y) < 0.94 ? [((x + 1) / 2) * width, ((1 - y) / 2) * height] : null;
      }
      live.marks(where);
    }
    live.shown = { hub: story.hub.mix >= 0.5 ? story.hub.next : story.hub.now, monitor: story.monitor.mix >= 0.5 ? story.monitor.next : story.monitor.now, window: now.window };
    showSong(songOn(live.shown.hub) && live.power.hub > 0.99);
    if (busy) invalidate();
    if (extra) live.words?.(story.row.map(({ words }) => words), (i) => { now.point.set(ROW[i].x, WORDS.y, WORDS.z).project(camera); return [((now.point.x + 1) / 2) * width, ((1 - now.point.y) / 2) * height]; });

    // Where the picture can be touched, a real page lies exactly on the glass.
    const ready = story.page && Boolean(world) && live.power.hub > 0.99;
    if (useStore.getState().page !== ready) useStore.setState({ page: ready });
    if (story.plain > 0 && live.page && keys.corners.length) {
      const points = keys.corners.map((corner) => { const v = now.point.copy(corner).project(camera); return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height] as [number, number]; });
      live.page.style.transform = layOn(1024, 600, points);
    }

    // The PC is on, so its fans turn: slowly, and faster when it works. While nothing else moves, about 30
    // pictures a second are enough for that. Steam alone uses a slower cadence.
    const ownTurn = now.turned;
    now.turned = false;
    const spinning = fans.some((each) => inPicture(camera, each, 0.07, now.point));
    // On a slower phone they only turn while the page moves: a sharp picture that stands still costs nothing there.
    const rests = isPhone() && step > 0 && !busy;
    if (!still && now.seen && (spinning || steam)) {
      if (spinning) world?.fans.forEach((fan, i) => fan.rotateZ(-Math.min(passed, 0.05) * (5.5 + story.load * 11) * (i % 2 ? 1 : 0.84)));
      if (rests) { /* nothing more to draw */ }
      else if (story.load > 0.001) invalidate();
      else if (!now.turns) now.turns = window.setTimeout(() => { now.turns = 0; now.turned = true; invalidate(); }, spinning ? (isPhone() ? 38 : 26) : 52);
    }

    // Fewer points if this computer cannot keep up. While pictures are still loading, pauses say nothing about
    // its strength.
    const time = performance.now();
    const between = time - now.last;
    now.last = time;
    const travels = now.lastAt >= 0 && progress !== now.lastAt;
    now.lastAt = progress;
    // Perhaps it was slow only for a while, because of another program. If it has long been smooth since, it gets
    // the step before back, while the picture stands still, and then the next one. If that is too much twice, not again.
    if (travels) now.smooth = between < 21 ? now.smooth + 1 : Math.max(0, now.smooth - 12);
    if (now.lowered && step > now.start && now.tries < 2 && now.smooth > 240 && !travels && time - now.lowered > (now.climbed || isPhone() ? 5000 : 15000)) {
      [now.smooth, now.lowered, now.sure, now.low, now.waits, now.slow] = [0, time, false, 0, [], 0];
      now.climbed = true;
      now.fell = [];
      sharpen(step - 1);
      return;
    }
    if (ownTurn) return; // it was asked for late, so it says nothing about the strength
    // Hopeless: many pictures in a row that took longer than a tenth of a second each, though nothing is loading.
    // First the lowest step at once. Only if it still crawls after several seconds of moving, the still pictures,
    // which are smooth everywhere. A computer that is busy for a moment keeps the 3D.
    const crawls = travels && live.power.hub > 0.99 && between > 110 && between < 1500 && !loading.current && !document.hidden;
    now.crawl = crawls ? now.crawl + Math.min(between, 250) : travels ? 0 : now.crawl;
    if (step < steps.length - 1 ? now.crawl > 900 : now.crawl > 7000) {
      now.crawl = 0;
      if (step < steps.length - 1) { now.lowered = time; sharpen(steps.length - 1); invalidate(); } else useStore.setState({ failed: true, slow: true, page: false });
      return;
    }
    if (now.sure || between >= 120 || loading.current) return;
    now.waits.push(between);
    if (now.waits.length > 60) now.waits.splice(0, 40);
    // Before / After draws the desk twice, but the camera stands still there: it may take longer.
    now.slow = between > (story.before ? 30 : 21) ? now.slow + 1 : Math.max(0, now.slow - 0.5);
    // The middle one, so that one long pause does not count. A phone that glides needs longer for every second
    // picture, so there it is the mean of the middle half, of two in a row each.
    const usual = () => {
      const some = now.waits.slice(isPhone() ? -24 : -15);
      const all = (isPhone() ? some.slice(1).map((each, i) => (each + some[i]) / 2) : some).sort((x, y) => x - y);
      [now.waits, now.slow] = [[], 0];
      if (!isPhone()) return all[all.length >> 1];
      const inner = all.slice(all.length >> 2, Math.ceil(all.length * 0.75));
      return inner.reduce((x, y) => x + y, 0) / inner.length;
    };
    const last = steps.length - 1;
    if (now.low) {
      // Trying full sharpness, and staying there as long as it is no slower than the lowest was.
      if (now.waits.length < 18) return;
      if (usual() > now.low * 1.15) { now.sure = true; sharpen(last); }
    } else if (isPhone() ? now.slow > 14 && now.waits.length > 16 : now.slow > (between > 40 ? 8 : 14)) {
      const wait = usual();
      now.smooth = 0;
      now.lowered = time;
      if (now.climbed) { now.climbed = false; now.tries++; }
      // On phones, fewer points only help if the graphics card is what takes so long. If all the steps down have
      // made it hardly faster than it was on an earlier one, the processor is, and it goes back there: just as fast,
      // and sharper.
      if (isPhone()) {
        const before = now.fell.find(([, long]) => wait > long * 0.92);
        if (before) { sharpen(before[0]); [now.fell, now.sure] = [[], true]; invalidate(); return; }
        if (step) now.fell.push([step, wait]);
      }
      if (step < last) sharpen(Math.min(last, step + (wait > 40 || (isPhone() && (step === 1 || step === 2)) ? 2 : 1))); // far too slow: not one by one
      // As low as it goes, and still slow. Perhaps the browser itself shows fewer pictures, as phones do to
      // save power: 30 a second, very evenly. Then full sharpness is just as fast, and a short try tells.
      else if (wait > 31 && wait < 36) { now.low = wait; sharpen(0); }
      else now.sure = true;
    } else return;
    invalidate();
  }

  return world ? <><primitive object={world.all} />{extra && <primitive object={extra} />}<primitive object={keys.glass} />{air && <><primitive object={air.halos.mesh} /><primitive object={air.dust.mesh} /></>}</> : null;
}

export default function Stage({ line }: Pick<Held, 'line'>) {
  const fade = useRef<HTMLCanvasElement>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [step, sharpen] = useState(0); // held here: the canvas goes back to what it is told whenever its place changes
  useEffect(() => setSteps(stepsFor()), []);
  if (!steps) return null;
  return (
    <>
      <Canvas
        aria-hidden
        frameloop="demand"
        dpr={steps[step][0]}
        camera={{ near: 0.03, far: 14 }}
        gl={{ antialias: !isPhone(), powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping }}
        // Asking for the errors of a program makes the browser wait until it is ready, in the middle of a scroll.
        onCreated={({ gl }) => { gl.debug.checkShaderErrors = process.env.NODE_ENV !== 'production'; }}
        fallback={null}
      >
        <Film line={line} fade={fade} steps={steps} step={step} sharpen={sharpen} />
      </Canvas>
      {calm() && <canvas ref={fade} aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-0" />}
    </>
  );
}
