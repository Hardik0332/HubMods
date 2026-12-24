// Lets this screen draw the panel itself. Pictures of it come first, because they are there at
// once. Meanwhile the page of PhoneBox loads unseen behind them, and takes over when it is ready.
// From then on, swiping and touching need no way to the PC and back.
'use strict';

const panel_ = (() => {
  const PAGE = '/panel/?device=hub';
  const USUAL = [1024, 600]; // on every display the page looks like on a Nest Hub
  const PATIENCE = 90000; // milliseconds for the page to load
  const LOOK_AGAIN = 5000; // whether PhoneBox runs now
  const REPORT = 20000;
  // Each page of the panel gets a layer of its own, which is painted once and then only slides. All
  // of them in one layer are painted anew while they move: 36 pictures a second instead of 58 on a
  // Nest Hub.
  const LAYERS = '#pager > .page { will-change: transform; }';
  let given = null; // the key and the size, while the PC lets this screen do it
  let wanted = false; // whether the panel is what is to be seen
  let frame = null;
  let ready = false;
  let timer = 0;
  let pause = 60; // seconds until it is tried again after it went wrong
  let at = 0; // the page of the panel that a screen is on, for the preview
  let night = null; // whether it shows the night screen of PhoneBox, if that is known

  const tell = (word) => send({ t: 'panel', k: word });
  const showKey = (key) => { document.cookie = `panel=${key}; Path=/; SameSite=Strict`; };

  // Why this screen cannot do it, or nothing.
  function obstacle({ key, minute }) {
    if (!CSS.supports('font-size', '1cqw')) return 'its browser is too old';
    // The clock on the panel is the one of this screen, so it has to be right.
    const now = new Date();
    const apart = Math.abs((now.getHours() * 60 + now.getMinutes() - minute + 2160) % 1440 - 720);
    if (apart > 2) return `its clock is ${apart} minutes wrong`;
    // The preview needs none, and cannot keep any.
    showKey(key);
    return viewOnly || document.cookie.includes(key) ? '' : 'its browser keeps no cookies';
  }

  // What the PC allows, and whether the panel is shown. Comes with every change and new connection.
  function set(offer, shown) {
    wanted = shown;
    const why = offer && obstacle(offer);
    given = offer && !why ? offer : null;
    if (why) {
      window.note(`this screen gets pictures of the panel, because ${why}`);
      tell('stops');
    }
    if (!given) return close();
    if (viewOnly) [at, night] = [given.at, given.night];
    if (frame) {
      tell(ready ? 'draws' : 'opens');
      place();
    } else if (wanted) open();
  }

  async function open() {
    clearTimeout(timer);
    if (!given || !wanted || frame) return;
    showKey(given.key);
    const there = await fetch('/panel/manifest.webmanifest').then((answer) => answer.ok, () => false);
    if (!given || !wanted || frame) return;
    if (!there) {
      tell('stops');
      clearTimeout(timer);
      timer = setTimeout(open, LOOK_AGAIN);
      return;
    }
    tell('opens');
    const mine = document.createElement('iframe');
    const began = performance.now();
    frame = mine;
    Object.assign(mine, { id: 'panel', src: PAGE, allow: 'autoplay' });
    mine.onload = () => { if (mine === frame) loaded(mine.contentWindow, began); };
    timer = setTimeout(() => giveUp('it did not load in time'), PATIENCE);
    document.getElementById('screen').after(mine);
    place();
  }

  // Also called when the page loads itself again, as after an update of PhoneBox.
  function loaded(page, began) {
    let problem;
    try {
      const box = page.document.getElementById('jsfail');
      problem = box && !box.hidden ? box.textContent : page.document.querySelectorAll('*').length < 50 && 'it is empty';
    } catch (error) {
      problem = error.message; // the browser shows a page of its own instead
    }
    if (problem) return giveUp(problem);
    clearTimeout(timer);
    const style = page.document.createElement('style');
    style.textContent = LAYERS;
    page.document.head.append(style);
    page.addEventListener('contextmenu', (event) => event.preventDefault());
    if (!viewOnly) {
      watchSwipes(page);
      new MutationObserver(tellPlace).observe(page.document.body, { attributeFilter: ['class'] });
    }
    if (ready) return place();
    const start = () => {
      if (ready || !frame || frame.contentWindow !== page) return;
      ready = true;
      pause = 60;
      place();
      screen_.endVideo();
      tell('draws');
      if (viewOnly) follow();
      else {
        at = -1; // nobody knows yet
        tellPlace();
      }
      window.note(`the panel is drawn here, loaded in ${((performance.now() - began) / 1000).toFixed(1)} s, `
        + `${page.innerWidth}x${page.innerHeight}@${page.devicePixelRatio}`);
    };
    // Not before it has something to show, which it mostly has by now.
    const news = page.performance.getEntriesByType('resource').some(({ name }) => name.includes('/agent/api/state'));
    page.addEventListener('phonebox-state', () => setTimeout(start, 100), { once: true });
    setTimeout(start, news ? 100 : 2500);
  }

  // Shows it, or lets it sleep while something else is to be seen.
  function place() {
    const on = ready && wanted;
    frame.classList.toggle('on', on);
    frame.classList.toggle('sleeps', ready && !wanted);
    document.documentElement.classList.toggle('panel', on);
    const sharp = window.devicePixelRatio || 1;
    const larger = Math.max(1, Math.min(innerWidth * sharp / USUAL[0], innerHeight * sharp / USUAL[1]));
    const zoom = larger * given.zoom / 100 / sharp;
    const { style, contentWindow: page } = frame;
    Object.assign(style, { zoom, width: '', height: '', transform: '' });
    frame.getBoundingClientRect(); // only now it has the new size
    try {
      // Browsers from before 2024 enlarge only the frame and not what is in it.
      if (Math.abs(page.innerWidth * zoom - innerWidth) > 2) {
        const part = `${100 / zoom}%`;
        Object.assign(style, { zoom: '', width: part, height: part, transform: `scale(${zoom})` });
      }
      // The way PhoneBox' own app tells the page that nobody sees it.
      if (ready && page.onAppPause) page.onAppPause(!wanted);
    } catch { /* the browser shows a page of its own, and loaded() deals with that */ }
  }

  function close() {
    clearTimeout(timer);
    if (!frame) return;
    frame.remove();
    [frame, ready] = [null, false];
    document.documentElement.classList.remove('panel');
    document.cookie = 'panel=; Path=/; Max-Age=0';
    tell('stops');
  }

  function giveUp(why) {
    window.note(`the panel cannot be drawn here: ${why.slice(0, 200)}, next try in ${pause} s`);
    close();
    timer = setTimeout(open, pause * 1000);
    pause = Math.min(pause * 2, 3600);
  }

  // ---- which of its pages is shown

  // The pages of the panel are side by side, and swiping scrolls to the next one.
  const strip = () => frame.contentWindow.document.getElementById('pager');

  const sleeps = () => frame.contentWindow.document.body.classList.contains('night');

  // The preview shows the page that the screen is on. By itself it would go back to the first one,
  // and stay on the night screen, because nobody touches it.
  function follow(place = at, dark = night) {
    [at, night] = [place, dark];
    if (ready && night !== null) {
      const page = frame.contentWindow;
      // Counts as a touch and turns no page. The way PhoneBox' own app tells of a key.
      if (!night && page.onAndroidKey) page.onAndroidKey('');
      page.document.body.classList.toggle('night', night);
    }
    const pages = ready && strip();
    if (!pages || Math.abs(pages.scrollLeft - at * pages.clientWidth) < 2) return;
    pages.style.scrollSnapType = 'none'; // or it could not stop in between
    pages.scrollLeft = at * pages.clientWidth;
  }

  function tellPlace() {
    const pages = frame && ready && strip();
    const now = pages ? Math.round(pages.scrollLeft / pages.clientWidth * 1000) / 1000 : at;
    const dark = pages ? sleeps() : night;
    if (now !== at || dark !== night) send({ t: 'at', x: at = now, night: night = dark });
  }

  // Also tells the log how smoothly it is swiped: the time between two pictures while something moves.
  function watchSwipes(page) {
    let [last, until, told, gaps] = [0, 0, performance.now(), []];
    const picture = () => {
      const now = performance.now();
      tellPlace();
      gaps.push(now - last);
      last = now < until ? now : 0;
      if (last) requestAnimationFrame(picture);
      else if (now - told > REPORT && gaps.length > 60) {
        const all = gaps.reduce((sum, gap) => sum + gap, 0);
        const at = (part) => Math.round(gaps[Math.floor((gaps.length - 1) * part)]);
        gaps.sort((a, b) => a - b);
        window.note(`swiped here: ${Math.round(gaps.length * 1000 / all)} pictures a second, one after ${at(0.5)} ms, `
          + `95 of 100 after ${at(0.95)} at most, the latest after ${at(1)}`);
        [told, gaps] = [now, []];
      }
    };
    page.document.addEventListener('scroll', () => {
      until = performance.now() + 100;
      if (last) return;
      last = performance.now();
      requestAnimationFrame(picture);
    }, { capture: true, passive: true });
  }

  window.addEventListener('resize', () => { if (frame) place(); });
  // A page that ends without this has crashed, and the PC counts that.
  window.addEventListener('pagehide', () => { if (frame) tell('leaves'); });

  if (viewOnly) setInterval(() => follow(), 1000);

  return { set, follow, loads: () => Boolean(frame) && !ready, page: () => (ready ? frame.contentWindow : null) };
})();
