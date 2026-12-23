// Shows a Windows screen instead of the deck, and sends touches back.
'use strict';

const screen_ = (() => {
  const canvas = document.getElementById('screen');
  const back = document.getElementById('switch');
  const pen = canvas.getContext('2d', { alpha: false });
  let mode = 'deck';
  let described = false;
  let queue = Promise.resolve();
  let counted = { pictures: 0, unpack: 0, bytes: 0, since: 0 };

  function room() {
    const sharp = window.devicePixelRatio || 1;
    send({ t: 'room', w: Math.round(innerWidth * sharp), h: Math.round(innerHeight * sharp) });
  }

  function setMode(message) {
    mode = message.mode;
    document.body.classList.toggle('display', mode === 'display');
    back.hidden = viewOnly || !message.button;
    back.textContent = mode === 'display' ? 'Deck' : 'Display';
    counted = { pictures: 0, unpack: 0, bytes: 0, since: 0 };
    if (mode !== 'display') return endVideo();
    room();
    if (!described) {
      described = true;
      if (!viewOnly) describe();
      quiet = examineOnce();
    }
    if (canPlay) Promise.resolve(quiet).then(() => tell('can'));
  }

  function setSize({ w, h }) {
    endVideo();
    canvas.width = w;
    canvas.height = h;
    pen.imageSmoothingEnabled = false; // moves go by whole pixels
    // The largest size with the same shape that fits.
    canvas.style.setProperty('--shape', w / h);
  }

  // A picture has boxes that only move, and several new parts. The browser unpacks the parts at
  // the same time, then all is drawn at once. Pictures are drawn in order, and the PC waits for
  // each "drawn".
  function draw(data) {
    const began = performance.now();
    const head = new DataView(data);
    const [moving, coming] = [head.getUint8(1), head.getUint8(2)];
    const number = (at) => head.getUint16(at, true);
    const moves = [];
    const parts = [];
    let place = 3;
    for (let left = moving; left > 0; left -= 1, place += 12) moves.push([0, 2, 4, 6, 8, 10].map((at) => number(place + at)));
    let start = place + coming * 12;
    for (let left = coming; left > 0; left -= 1, place += 12) {
      const [x, y] = [number(place), number(place + 2)];
      const length = head.getUint32(place + 8, true);
      const jpeg = new Blob([new Uint8Array(data, start, length)], { type: 'image/jpeg' });
      parts.push(createImageBitmap(jpeg).then((picture) => ({ picture, x, y }), () => null));
      start += length;
    }
    queue = queue.then(() => Promise.all(parts)).then((all) => {
      for (const [x, y, width, height, toX, toY] of moves) pen.drawImage(canvas, x, y, width, height, toX, toY, width, height);
      for (const part of all) {
        if (!part) continue;
        pen.drawImage(part.picture, part.x, part.y);
        if (part.picture.close) part.picture.close();
      }
      count(performance.now() - began, data.byteLength);
    }).catch(() => {}).then(() => quiet).then(() => send({ t: 'drawn' }));
  }

  // ---- a part of the screen as real video

  // The preview in the window is on the PC itself and needs none.
  let canPlay = !viewOnly && 'requestVideoFrameCallback' in HTMLVideoElement.prototype
    && window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="avc1.4D4028"');
  const CLOCK = 90000;
  const TOO_LATE = 180; // milliseconds from the network to the eye, without the reserve
  // Seconds that a picture comes before its time. Displays need more or less for unpacking, so
  // each is tried in turn while a video plays, and what is best here is kept.
  const SPARES = [0.02, 0.05, 0.08, 0.11];
  let spare = SPARES[0];
  let tried = []; // for each of them: how many of 100 pictures went wrong
  let triedAt = 0;
  try {
    const kept = SPARES.indexOf(Number(localStorage.getItem('reserve')));
    if (kept >= 0) [spare, tried.length] = [SPARES[kept], SPARES.length];
  } catch { /* this browser keeps nothing */ }
  let video = null;
  let pause = 30; // seconds until it is tried again after it went wrong

  const tell = (word) => send({ t: 'video', k: word });
  const middle = (numbers) => [...numbers].sort((a, b) => a - b)[numbers.length >> 1];

  function setVideo(message) {
    if (!message.kind) {
      queue = queue.then(() => { endVideo(); tell('over'); }); // after the pictures that replace it
      return;
    }
    endVideo();
    const element = document.createElement('video');
    const mine = {
      element, buffer: null, plays: false, cleaned: 0, since: performance.now(),
      waiting: [], // pieces for the buffer
      arrived: new Map(), // time in the video: when it came
      spares: [], // how long before their time the last pictures came: [now, seconds]
      waits: [], stops: 0, dropped: 0, counted: 0, shown: 0,
      unpack: [], trial: null, allStops: 0,
      awake: false, owed: 0, steps: {}, // of the start
    };
    video = mine;
    Object.assign(element, { muted: true, playsInline: true, className: 'film' });
    const box = canvas.getBoundingClientRect();
    const scale = box.width / canvas.width;
    Object.assign(element.style, {
      left: `${box.left + message.x * scale}px`, top: `${box.top + message.y * scale}px`,
      width: `${message.w * scale}px`, height: `${message.h * scale}px`,
    });
    const source = new MediaSource();
    element.src = URL.createObjectURL(source);
    element.onwaiting = () => { mine.stops += 1; mine.allStops += 1; };
    element.onerror = () => giveUp(mine, element.error && element.error.message);
    source.onsourceopen = () => {
      URL.revokeObjectURL(element.src);
      mine.buffer = source.addSourceBuffer(message.kind);
      step(mine, 'open');
      mine.buffer.onupdateend = () => { if (mine === video) { forget(mine); append(mine); } };
      append(mine);
      element.play().then(() => step(mine, 'playing')).catch(() => {});
    };
    element.oncanplay = () => step(mine, 'ready');
    canvas.after(element);
    // If this player shows nothing before it has more pictures, it gets them one by one.
    const more = setInterval(() => {
      if (mine !== video || mine.awake) clearInterval(more);
      else if (mine.owed) { mine.owed -= 1; tell('taken'); }
    }, 300);
    element.requestVideoFrameCallback(function seen(now, about) {
      if (mine !== video) return;
      judge(mine, about);
      element.requestVideoFrameCallback(seen);
    });
  }

  function step(mine, name) {
    mine.steps[name] ??= Math.round(performance.now() - mine.since);
  }

  // The PC waits with more pictures until one was seen. Otherwise they would pile up while the
  // video chip wakes up, and it would have to unpack them all before it is up to date.
  function wake(mine) {
    mine.awake = true;
    step(mine, 'seen');
    for (; mine.owed; mine.owed -= 1) tell('taken');
  }

  function film(data) {
    if (!video) return;
    const time = new DataView(data).getUint32(4, true);
    video.arrived.set(time, performance.now());
    if (video.arrived.size > 90) video.arrived.delete(video.arrived.keys().next().value);
    steer(video, time / CLOCK);
    video.waiting.push(new Uint8Array(data, 8));
    append(video);
    // It does not play at all.
    if (!video.plays && performance.now() - video.since > 4000) giveUp(video, `after 4 s ${video.shown} pictures, ${middle(video.waits)} ms late`);
  }

  function append(mine) {
    if (!mine.buffer || mine.buffer.updating || !mine.waiting.length) return;
    try {
      mine.buffer.appendBuffer(mine.waiting.shift());
      if (mine.awake) tell('taken');
      else mine.owed += 1;
      step(mine, 'given');
    } catch (error) {
      giveUp(mine, error);
    }
  }

  // The network is not even, so a picture has to come a little before its time, or motion
  // stutters. But not long before, or everything is late. So the speed changes a little, until
  // the latest one of the last second comes just in time.
  function steer(mine, time) {
    const { element, spares } = mine;
    const now = performance.now();
    spares.push([now, time - element.currentTime]);
    while (spares[0][0] < now - 1000) spares.shift();
    if (element.readyState < 3 || spares.length < 5) return;
    const tooEarly = Math.min(...spares.map(([, spare]) => spare)) - spare;
    let speed = element.playbackRate;
    if (Math.abs(tooEarly) < 0.004) speed = 1;
    else if (tooEarly > 0.05) speed = mine.plays ? 1.1 : 1.5; // nobody sees it yet
    else if (tooEarly > 0.012) speed = 1.03;
    else if (tooEarly < -0.012) speed = 0.97;
    if (tooEarly > (mine.plays ? 1 : 0.6)) {
      element.currentTime = time - 0.05;
      spares.length = 0;
    }
    if (speed !== element.playbackRate) element.playbackRate = speed;
  }

  // Counts what goes wrong with this reserve for a while, then takes the next one or the best.
  function tryOut(mine) {
    if (tried.length >= SPARES.length) return;
    const now = performance.now();
    const { totalVideoFrames, droppedVideoFrames } = mine.element.getVideoPlaybackQuality();
    const wrong = droppedVideoFrames + mine.allStops;
    if (!mine.trial) {
      mine.trial = { from: now + 2500, until: now + 9500 }; // it needs a moment to settle
    } else if (now >= mine.trial.from && mine.trial.all === undefined) {
      Object.assign(mine.trial, { all: totalVideoFrames, wrong });
    } else if (now >= mine.trial.until) {
      const all = totalVideoFrames - mine.trial.all;
      const share = (wrong - mine.trial.wrong) / Math.max(all, 1) * 100;
      mine.trial = null;
      if (all < 100) return; // hardly a video
      tried.push(share);
      window.note(`video with ${spare * 1000} ms in reserve: ${share.toFixed(1)} of 100 pictures go wrong`);
      if (share < 2) keepSpare();
      else if (tried.length < SPARES.length) spare = SPARES[tried.length];
      else {
        // 10 ms more are worth it if one picture less of 100 goes wrong.
        const costs = SPARES.map((each, number) => tried[number] + each * 100);
        spare = SPARES[costs.indexOf(Math.min(...costs))];
        keepSpare();
      }
    }
  }

  // For the next time that this page is loaded, too.
  function keepSpare() {
    tried.length = SPARES.length;
    triedAt = performance.now();
    window.note(`video: ${spare * 1000} ms in reserve are best here`);
    try { localStorage.setItem('reserve', spare); } catch { /* then it is tried again */ }
  }

  function forget(mine) {
    const now = mine.element.currentTime;
    if (now - mine.cleaned < 20) return;
    mine.cleaned = now;
    mine.buffer.remove(0, now - 12);
  }

  // How long each picture took from its arrival until it was seen.
  function judge(mine, about) {
    const time = Math.round(about.mediaTime * CLOCK);
    for (const [each, arrived] of mine.arrived) {
      if (Math.abs(each - time) < 200) { mine.waits.push(about.expectedDisplayTime - arrived); break; }
    }
    mine.shown += 1;
    if (!mine.awake) wake(mine);
    if (about.processingDuration !== undefined) mine.unpack.push(about.processingDuration * 1000);
    if (mine.plays) tryOut(mine);
    if (!mine.plays && mine.waits.length >= 6) {
      if (middle(mine.waits.slice(-4)) < TOO_LATE + spare * 1000) {
        mine.plays = true;
        mine.element.classList.add('plays');
        window.note(`video plays, ${Math.round(middle(mine.waits.slice(-4)))} ms late, begun in ${Math.round(performance.now() - mine.since)} ms, `
          + `${spare * 1000} ms in reserve, steps ${JSON.stringify(mine.steps)}`);
        tell('plays');
      }
      mine.waits.splice(0, mine.waits.length - 4);
    }
    if (mine.plays && mine.waits.length >= 600) {
      const now = performance.now();
      const waits = [...mine.waits].sort((a, b) => a - b);
      const at = (part) => Math.round(waits[Math.floor(waits.length * part)]);
      const dropped = mine.element.getVideoPlaybackQuality().droppedVideoFrames;
      if (mine.counted) {
        window.note(`video: ${Math.round(600000 / (now - mine.counted))} pictures a second, ${at(0.5)} ms late, `
          + `most ${at(0.05)} to ${at(0.95)}, ${dropped - mine.dropped} dropped, ${mine.stops} stops, ${spare * 1000} ms in reserve, `
          + `${mine.unpack.length ? Math.round(middle(mine.unpack)) : '?'} ms to unpack`);
      }
      // Something changed since the reserve was chosen.
      const wrong = (dropped - mine.dropped + mine.stops) / 600;
      if (mine.counted && wrong > 0.05 && tried.length >= SPARES.length && now - triedAt > 600000) [spare, tried] = [SPARES[0], []];
      Object.assign(mine, { counted: now, dropped, stops: 0, unpack: [] });
      mine.waits.length = 0;
      if (at(0.5) > TOO_LATE + spare * 1000) giveUp(mine, 'too late');
      else pause = 30;
    }
  }

  function giveUp(mine, why) {
    if (mine !== video) return;
    window.note(`video does not work here: ${why}, next try in ${pause} s`);
    endVideo();
    canPlay = false;
    tell('cannot');
    // Perhaps it was only a bad moment.
    setTimeout(() => { canPlay = true; tell('can'); }, pause * 1000);
    pause = Math.min(pause * 2, 600);
  }

  function endVideo() {
    if (!video) return;
    const { element } = video;
    video = null;
    element.onerror = null;
    element.remove();
    element.removeAttribute('src');
    element.load();
  }

  // What this device could do, for later improvements.
  function describe() {
    const video = window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01F"');
    window.note(`can do: ${navigator.hardwareConcurrency} cores, ${innerWidth}x${innerHeight}@${devicePixelRatio}, `
      + `video ${Boolean(video)}, decoder ${'VideoDecoder' in window}, peer ${'RTCPeerConnection' in window}, ${navigator.userAgent}`);
  }

  // Finds out what this device is slow at, for the log. Only once on each device, because it
  // takes some seconds. The PC sends nothing meanwhile: it waits for "drawn".
  const EXAMINED = '1'; // another number, and it is done again
  let quiet = null;
  function examineOnce() {
    try {
      if (viewOnly || localStorage.getItem('examined') === EXAMINED) return null;
      localStorage.setItem('examined', EXAMINED); // first, or a failure would come each time
    } catch {
      return null;
    }
    const wait = (time) => new Promise((go) => { setTimeout(go, time); });
    const work = wait(1500).then(examine).catch((error) => window.note(`examines nothing: ${error}`));
    return Promise.race([work, wait(20000)]);
  }

  async function examine() {
    const [width, height, part] = [1024, 600, 128];
    const page = new OffscreenCanvas(width, height);
    const ink = page.getContext('2d');
    ink.fillStyle = '#fff';
    ink.fillRect(0, 0, width, height);
    ink.fillStyle = '#111';
    ink.font = '13px sans-serif';
    for (let y = 12; y < height; y += 17) ink.fillText('The quick brown fox jumps over the lazy dog and runs along the stream. '.repeat(3).slice(y % 60), 4, y);
    const pack = async (top, rows) => {
      const piece = new OffscreenCanvas(width, rows);
      piece.getContext('2d').drawImage(page, 0, -top);
      return piece.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    };
    const unpack = async (rows, pieces) => {
      const list = await Promise.all([...Array(pieces).keys()].map((each) => pack(each * rows / pieces, rows / pieces)));
      const times = [];
      for (let turn = 0; turn < 7; turn += 1) {
        const began = performance.now();
        (await Promise.all(list.map((each) => createImageBitmap(each)))).forEach((picture) => picture.close());
        times.push(performance.now() - began);
      }
      return Math.round(middle(times) * 10) / 10;
    };
    const found = { 'unpack 128 rows': await unpack(128, 1), 'in 4': await unpack(128, 4), 'unpack 600 rows in 4': await unpack(600, 4) };
    window.note(`unpacks in ms: ${JSON.stringify(found)}`);
    const drawn = {};
    const lines = await createImageBitmap(await pack(0, part));
    // How often it can show something new when this is done for each picture. On a canvas of its
    // own that nobody can see, but that the browser has to show.
    const show = async (options, act) => {
      const trial = document.createElement('canvas');
      [trial.width, trial.height] = [width, height];
      trial.style.cssText = 'position:fixed;left:0;top:0;opacity:.01;pointer-events:none';
      const tool = trial.getContext('2d', { alpha: false, ...options });
      tool.drawImage(page, 0, 0);
      document.body.append(trial);
      // A browser that shows nothing at the moment must not stop this.
      const next = () => new Promise((go) => { requestAnimationFrame(go); setTimeout(go, 100); });
      for (let turn = 0; turn < 5; turn += 1) await next();
      const began = performance.now();
      let own = 0;
      for (let turn = 0; turn < 30; turn += 1) {
        const from = performance.now();
        act(tool, trial);
        own += performance.now() - from;
        await next();
      }
      const took = performance.now() - began;
      trial.remove();
      return `${Math.round(30000 / took)}/s (${(own / 30).toFixed(1)} ms)`;
    };
    const draw = (tool) => tool.drawImage(lines, 0, height - part);
    const move = (tool, trial) => {
      tool.drawImage(trial, 0, part, width, height - part, 0, 0, width, height - part);
      draw(tool);
    };
    drawn.nothing = await show({}, () => {});
    drawn['128 rows'] = await show({}, draw);
    drawn.move = await show({}, move);
    drawn['move, processor'] = await show({ willReadFrequently: true }, move);
    drawn['move, at once'] = await show({ desynchronized: true }, move);
    // From one canvas to another, and back with the next picture.
    const other = document.createElement('canvas');
    [other.width, other.height] = [width, height];
    const second = other.getContext('2d', { alpha: false });
    drawn['move, two'] = await show({}, (tool, trial) => {
      second.drawImage(trial, 0, part, width, height - part, 0, 0, width, height - part);
      second.drawImage(lines, 0, height - part);
      tool.drawImage(other, 0, 0);
    });
    // The whole canvas slides, and nothing is drawn.
    let slid = 0;
    drawn.slide = await show({}, (tool, trial) => {
      slid += 1;
      trial.style.transform = `translateY(${-(slid % 5) * 20}px)`;
    });
    window.note(`draws: ${JSON.stringify(drawn)}`);
  }

  // Tells the log how fast this device is.
  function count(milliseconds, size) {
    const now = performance.now();
    if (!counted.since) counted.since = now;
    counted.pictures += 1;
    counted.unpack += milliseconds;
    counted.bytes += size;
    const seconds = (now - counted.since) / 1000;
    if (seconds < 20) return;
    if (!viewOnly) {
      window.note(`${(counted.pictures / seconds).toFixed(1)} pictures a second, ${Math.round(counted.unpack / counted.pictures)} ms each, `
        + `${Math.round(counted.bytes / counted.pictures / 1024)} KB each`);
    }
    counted = { pictures: 0, unpack: 0, bytes: 0, since: 0 };
  }

  // ---- touches

  const fingers = new Map(); // pointer id: number
  const moves = new Map(); // number: latest place, sent once per picture of this device
  let planned = false;

  function place(event) {
    const box = canvas.getBoundingClientRect();
    const inside = (value) => Math.max(0, Math.min(1, value));
    return { x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) };
  }

  function sendMoves() {
    planned = false;
    moves.forEach((at, number) => send({ t: 'finger', n: number, k: 'move', ...at }));
    moves.clear();
  }

  if (!viewOnly) {
    canvas.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      let number = 0;
      while ([...fingers.values()].includes(number)) number += 1;
      fingers.set(event.pointerId, number);
      send({ t: 'finger', n: number, k: 'down', ...place(event) });
    });
    canvas.addEventListener('pointermove', (event) => {
      const number = fingers.get(event.pointerId);
      if (number === undefined) return;
      moves.set(number, place(event));
      if (!planned) { planned = true; requestAnimationFrame(sendMoves); }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (event) => {
        const number = fingers.get(event.pointerId);
        if (number === undefined) return;
        fingers.delete(event.pointerId);
        if (moves.has(number)) sendMoves();
        send({ t: 'finger', n: number, k: 'up', ...place(event) });
      });
    }
    back.addEventListener('click', () => send({ t: 'mode', to: mode === 'display' ? 'deck' : 'display' }));
    window.addEventListener('resize', () => { if (mode === 'display') room(); });
  }

  return { setMode, setSize, setVideo, draw, film };
})();

connect(); // only now can every message be handled
