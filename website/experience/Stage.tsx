'use client';
// The one canvas behind the page. It draws only when something changed.
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { READINGS_AREA } from '@/interface/data';
import { drawReadings, readingsAt } from '@/interface/readings';
import { layOn } from '@/lib/corners';
import { calm } from '@/lib/scroll';
import { live, useStore } from '@/lib/store';
import { makeBlur, SHARP } from './blur';
import { makeDust, makeHalos } from './materials/air';
import { compare } from './chapters';
import { ROW, WORDS } from './row';
import { aim, hubFar, lampsAt, middleOf, mixLamps, newLamps, newPose, oldLamps, openAt, sceneAt, shapeOf, slidAt, stillAt, veilAt, viewAt, wayFor, type Lamps, type Scene } from './journey';
import { forScreen, light, load, MIRRORED, readings, screens } from './materials/stored-light';
import { roomLight } from './materials/room';
import { airTime, makeShade } from './materials/sun';
import { FIRST, LATER, SIDEBOARD, wantedAt } from './ahead';
import { meanOf, pictureWhileMoving } from './fetch-picture';
import { makeTiles, makeTouch } from './materials/tiles';
import { makePool } from './pool';
import { COUNT, newBuffers, placeTiles } from './tiles';

type World = Awaited<ReturnType<typeof load>>;
const isPhone = () => Math.min(innerWidth, innerHeight) < 600 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4;
/** How brightly the lamps shine by themselves. */
const LEVELS: [RegExp, number][] = [[/^wall_strip/, 6.5], [/^desk_strip/, 4], [/^bulb/, 44], [/^sign/, 3.4], [/^tiles/, 1.7], [/./, 1.9]];
/** The colours of --veil-side in globals.css, by day and in the evening, as they are seen. */
const VEIL = ['rgb(236, 235, 232)', 'rgb(5, 4, 4)'].map((each) => new THREE.Color().setStyle(each, THREE.LinearSRGBColorSpace));
/** The lamps low enough to be mirrored in the desk. */
const LOWEST = /_strip/;
const CUP = new THREE.Vector3(.335, .156, -.01);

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
        await gl.compileAsync(more, camera, scene);
        if (gone) return;
        setExtra(more);
      };
      // Three at a time, always what is needed next from where the visitor is now.
      let everything = false;
      ask.current = () => {
        while (!gone && loading.current < 3) {
          const name = (everything ? LATER : moved() ? wantedAt(useStore.getState().chapter, live.goal, innerWidth / innerHeight < 0.8) : []).find((each) => !asked.has(each));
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

/** The numbers of the panel, on a canvas of their own that is drawn anew only when they change. */
function useReadings() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const scale = isPhone() ? 1 : 2;
    [canvas.width, canvas.height] = [READINGS_AREA.w * scale, READINGS_AREA.h * scale];
    const pen = canvas.getContext('2d')!;
    const texture = forScreen(new THREE.CanvasTexture(canvas));
    const { x, y, w, h } = READINGS_AREA;
    readings.picture.value = texture;
    readings.at.value.set(x / 1024, 1 - (y + h) / 600, w / 1024, h / 600);
    let shown = -1;
    const draw = (load: number, again = false) => {
      const now = Math.round(load * 90) / 90;
      if (now === shown && !again) return;
      shown = now;
      drawReadings(pen, readingsAt(now));
      texture.needsUpdate = true;
    };
    draw(0);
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
 *  A slower device takes a later step. On a phone the hub stays sharp in every step: its screen has two or three
 *  points for each one of the page, and with fewer everything looks blurred there. And it saves points behind the
 *  hub only while the picture moves: as soon as it stands still, it is as sharp as in the first step. */
type Step = readonly [hub: number, behind: number];
function stepsFor(): Step[] {
  const own = devicePixelRatio;
  if (!isPhone()) {
    const steps: Step[] = [];
    // Give small bevels and screen labels extra samples on 1x displays.
    // Leave large canvases at native resolution and keep the adaptive steps.
    const start = innerWidth * innerHeight <= 2_100_000 ? Math.max(own, 1.5) : own;
    for (let hub = Math.min(start, 2); ; hub = Math.max(1, hub - 0.25)) { steps.push([hub, Math.max(1, hub * 0.86)]); if (hub <= 1) return steps; }
  }
  const full = own <= 2.85 ? own : 2.6; // exactly the points of the screen, if it can be
  return ([[full, 1.75], [full, 1.25], [2, 1.25], [2, 1], [1.75, 0.9]] as Step[]).map(([hub, behind]) => [Math.min(hub, own), Math.min(behind, own)] as const);
}
type Held = { line: React.RefObject<HTMLDivElement | null>; fade: React.RefObject<HTMLCanvasElement | null>; steps: Step[]; step: number; sharpen: (to: number) => void };
function Film({ line, fade, steps, step, sharpen }: Held) {
  const { world, extra, shadows, pictures, shine, loading, ask } = useWorld();
  const numbers = useReadings();
  const keys = useTiles(world);
  const air = useAir(world);
  const blur = useMemo(() => makeBlur(isPhone()), []);
  const pool = useMemo(() => makePool(isPhone()), []);
  useEffect(() => () => { blur.dispose(); pool.dispose(); }, [blur, pool]);
  const { gl, scene, size, invalidate } = useThree();
  const sharpness = useThree((state) => state.viewport.dpr);
  useEffect(() => { blur.fit(gl, steps[isPhone() ? 0 : step][1]); pool.fit(gl); }, [blur, pool, gl, size, sharpness, steps, step]);
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const [way, middle, still, tall] = useMemo(() => { const shape = shapeOf(size.width, size.height); return [wayFor(size.width / size.height, shape), middleOf(shape), calm(), shape === 'tall'] as const; }, [size]);
  const kept = useRef({ pose: newPose(), lamps: newLamps(), old: newLamps(), before: newLamps(), slow: 0, waits: [] as number[], low: 0, sure: false, last: 0, point: new THREE.Vector3(), key: '', at: 0, seen: true, turns: 0, turned: false, was: -1, moved: 0, rest: 0 });

  // The graphics part of a processor is known to be slow: it does not have to stutter first to show that.
  useEffect(() => {
    if (isPhone()) return;
    const context = gl.getContext();
    const name = String(context.getParameter(context.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER));
    if (/Intel(?!.*Arc)|SwiftShader|Basic Render|llvmpipe/i.test(name)) sharpen(Math.max(0, steps.findIndex(([hub]) => hub <= 1.25)));
  }, [gl, steps, sharpen]);

  useEffect(() => {
    live.draw = invalidate;
    return () => { live.draw = () => {}; };
  }, [invalidate]);

  // The font of the numbers can come later than the first drawing.
  useEffect(() => { document.fonts?.load('600 27px "Inter Variable"').then(() => { numbers.draw(0, true); invalidate(); }); return () => numbers.texture.dispose(); }, [numbers, invalidate]);

  // Everything is there: first the hub wakes, then the monitor.
  useEffect(() => {
    if (!world) return;
    // Draws everything once on a single point, also what comes later: otherwise the graphics card
    // would prepare it in the middle of a scroll.
    const later = [keys.tiles, keys.light, keys.touch.mesh, ...(air ? [air.halos.mesh, air.dust.mesh] : [])];
    later.forEach((each) => { each.visible = true; });
    placeTiles({ from: 'deck', to: 'deck', a: '', b: '', way: 0, turn: true, lift: 1, rising: false, key: -1, deep: 0 }, keys.buffers, keys.metre);
    keys.changed();
    gl.compile(scene, camera);
    gl.setScissorTest(true);
    gl.setScissor(0, 0, 1, 1);
    camera.layers.enable(SHARP);
    gl.render(scene, camera);
    blur.draw(gl, scene, camera, 1, 0.01);
    gl.setScissorTest(false);
    pool.draw(gl, scene, camera, 0.5);
    later.forEach((each) => { each.visible = false; });
    let wake: gsap.core.Timeline | null = null;
    useStore.setState({ warm: true, loaded: 1 });
    const begin = setTimeout(() => {
      useStore.setState({ warm: false, ready: true });
      wake = gsap.timeline({ onUpdate: invalidate, onComplete: () => { document.documentElement.dataset.awake = 'yes'; } }).to(live.power, { hub: 1, duration: 0.7, ease: 'power2.out' }, 0.5).to(live.power, { monitor: 1, duration: 0.9, ease: 'power2.out' }, 1.1);
      if (still) wake.progress(1);
      invalidate();
    }, 350);
    return () => { clearTimeout(begin); wake?.kill(); };
  }, [world, gl, scene, camera, invalidate, still, keys, blur, pool, air]);

  // The sideboard comes last. It is drawn once on a single point too, with its shadows.
  useEffect(() => {
    if (!extra) return;
    scene.add(extra);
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

  function paint(progress: number, passed: number) {
    const now = kept.current;
    ask.current();
    const story: Scene = sceneAt(progress, live.moved, middle);
    way(viewAt(progress), now.pose, slidAt(progress));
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
        screen.panel.value.set(+a.startsWith('panel'), +b.startsWith('panel'));
      };
      set(screens.hub, 'hub', hub, live.power.hub);
      set(screens.monitor, 'monitor', monitor, live.power.monitor * lamps.monitor);
      const send = (out: THREE.Color, prefix: string, { now: a, next: b, mix }: { now: string; next: string; mix: number }, power: number) => {
        const [one, two] = [shine.current.get(`${prefix}-${a}`), shine.current.get(`${prefix}-${b}`)];
        if (one ?? two) out.lerpColors((one ?? two)!, (two ?? one)!, mix).multiplyScalar(power * lamps.screens);
      };
      send(light.monitor.value, 'monitor', monitor, live.power.monitor);
      send(light.hub.value, 'hub', hub, live.power.hub);
      const strength = Math.max(lamps.inside.r, 0.05);
      world?.shining.inside.forEach((material) => { (material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35 + strength * 0.6; });
      world?.shining.lamp.forEach((material) => { (material as THREE.MeshStandardMaterial).emissiveIntensity = lamps.on * 2.2; });
      if (air) {
        air.order.forEach(({ each, late }, i) => {
          const on = flicker((dark - late * 0.75) / 0.25) * lamps.on;
          (each.material as THREE.MeshStandardMaterial).emissiveIntensity = on * (LEVELS.find(([what]) => what.test(each.name))?.[1] ?? 2);
          air.halos.levels.setX(i, on);
          if (LOWEST.test(each.name)) each.layers[on > 0 ? 'enable' : 'disable'](MIRRORED); // when it is off, the desk need not mirror it
        });
        air.halos.levels.needsUpdate = true;
        air.halos.mesh.visible = lamps.on * dark > 0.001;
        air.dust.strength.value = (1 - dark) * lamps.rays * 0.48;
        air.dust.mesh.visible = steam || air.dust.strength.value > 0.01;
        blur.haze.setRGB(0.87 - dark * 0.52, 0.58, 0.29 + dark * 0.6).multiplyScalar(lamps.rays);
      }
    };

    // What the visitor chose on the page stays on the glass until the chapter is over.
    const { chosen } = live;
    if (chosen && story.page) {
      story.hub = { now: chosen.hub, next: chosen.hub, mix: 1 };
      if (chosen.monitor) story.monitor = { now: chosen.monitor, next: chosen.monitor, mix: 1 };
    }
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
      keys.uniforms.uPanel.value.set(+(tiles!.a === 'panel'), +(tiles!.b === 'panel'));
      keys.uniforms.uDark.value = +(tiles!.to === 'panel');
      keys.uniforms.uReadings.value = readings.picture.value;
      keys.uniforms.uReadingsAt.value.copy(readings.at.value);
    }
    const [free, held] = [pictures.current.get('window'), pictures.current.get('window-held')];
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
    keys.uniforms.uMirror.value = 0.35 + lamps.mirror.g * 0.65;
    light.sweep.value = still ? 0 : .165 + .19 * story.load;
    lamps.inside.multiplyScalar(1 + story.load * 1.6); // the PC gets to work

    const { width, height } = size;
    if (extra) story.row.forEach(({ power }, i) => { screens.row[ROW[i].id].power.value = power; });
    const focus = hubFar(now.pose, story.view);
    const open = openAt(story.view) * (tall ? 0.5 : 1); // on a small upright screen, a strong blur looks like a fault
    // A slow phone draws what is behind the hub with fewer points while it moves, and with all of them again as
    // soon as it stands still.
    let part = isPhone() ? steps[step][1] / steps[0][1] : 1;
    if (part < 1) {
      const here = performance.now();
      if (progress !== now.was) {
        [now.was, now.moved] = [progress, here];
        clearTimeout(now.rest);
        now.rest = window.setTimeout(() => { now.turned = true; invalidate(); }, 160);
      }
      if (here - now.moved > 150) part = 1;
    }
    const veiled = tall || document.documentElement.dataset.bare ? [0, 0] : veilAt(progress); // `bare`: for the pictures of tests/stills.mjs
    blur.veil.sides.set(veiled[0], veiled[1]);
    blur.veil.colour.lerpColors(VEIL[0], VEIL[1], dark);

    // Mirror the active screens and lighting before drawing that side of the desk.
    // Only the final canvas is clipped. Each reflection needs the whole room.
    const draw = (from = 0, to = 1) => {
      pool.draw(gl, scene, camera, Math.max(0.12, focus * 0.55));
      blur.draw(gl, scene, camera, focus, open, step > 0 && !isPhone(), Math.floor(progress * 40000) % 211, part, step > 0, from, to);
    };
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
      draw(edge / width, 1);
    }
    if (split) gl.setScissorTest(false);
    if (line.current && !useStore.getState().warm) {
      const at = story.before && story.before.line < 1 ? story.before.line : -1;
      line.current.style.transform = `translateX(${at < 0 ? -200 : at * width}px)`;
      // The handle hangs in the gap between the monitor and the hub, wherever that is on this screen.
      if (at >= 0) line.current.style.setProperty('--y', `${((1 - now.point.set(0, 0.141, -0.035).project(camera).y) / 2) * height}px`);
    }

    // The words about each device stand under it.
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
    if (!still && now.seen && (spinning || steam)) {
      if (spinning) world?.fans.forEach((fan, i) => fan.rotateZ(-Math.min(passed, 0.05) * (5.5 + story.load * 11) * (i % 2 ? 1 : 0.84)));
      if (story.load > 0.001) invalidate();
      else if (!now.turns) now.turns = window.setTimeout(() => { now.turns = 0; now.turned = true; invalidate(); }, spinning ? (isPhone() ? 38 : 26) : 52);
    }

    // Fewer points if this computer cannot keep up, more again only after a new start. While pictures
    // are still loading, pauses say nothing about its strength.
    const time = performance.now();
    const between = time - now.last;
    now.last = time;
    if (ownTurn) return; // it was asked for late, so it says nothing about the strength
    if (now.sure || between >= 120 || loading.current) return;
    now.waits.push(between);
    if (now.waits.length > 60) now.waits.splice(0, 40);
    // Before / After draws the desk twice, but the camera stands still there: it may take longer.
    now.slow = between > (story.before ? 30 : 21) ? now.slow + 1 : Math.max(0, now.slow - 0.5);
    const usual = () => { const some = now.waits.slice(-15).sort((x, y) => x - y); const middle = some[some.length >> 1]; [now.waits, now.slow] = [[], 0]; return middle; }; // one long pause does not count
    const last = steps.length - 1;
    if (now.low) {
      // Trying full sharpness, and staying there as long as it is no slower than the lowest was.
      if (now.waits.length < 18) return;
      if (usual() > now.low * 1.15) { now.sure = true; sharpen(last); }
    } else if (now.slow > (between > 40 ? 8 : 14)) {
      const wait = usual();
      if (step < last) sharpen(Math.min(last, step + (wait > 40 ? 2 : 1))); // far too slow: not one by one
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
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping }}
        fallback={null}
      >
        <Film line={line} fade={fade} steps={steps} step={step} sharpen={sharpen} />
      </Canvas>
      {calm() && <canvas ref={fade} aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-0" />}
    </>
  );
}
