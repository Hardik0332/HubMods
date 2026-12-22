// For screens that show the deck in an ordinary browser: Echo Show, tablets, phones.
'use strict';

(() => {
  if (viewOnly || /CrKey/.test(navigator.userAgent)) return; // the preview, or a Cast display
  const agent = navigator.userAgent;
  // The browser of the Echo Show goes back to the home screen after some minutes,
  // unless it plays something. Found by the keep-silk-open project.
  const leaves = /Silk|Kepler|; AEO/.test(agent);

  function playSilence() {
    const silence = new Audio('silence.wav');
    silence.loop = true;
    const play = () => silence.play().catch((error) => window.note(`silence did not play: ${error.message}`));
    play();
    setInterval(() => { silence.load(); play(); }, 60 * 1000);
  }

  // Full screen and sound are only possible after a touch.
  const start = document.createElement('button');
  start.id = 'start';
  start.type = 'button';
  start.textContent = 'Tap to start';
  start.addEventListener('click', () => {
    start.remove();
    const page = document.documentElement;
    const full = page.requestFullscreen || page.webkitRequestFullscreen;
    if (full) Promise.resolve(full.call(page, { navigationUI: 'hide' })).catch(() => {});
    if (leaves) playSilence();
    window.note(`browser ${innerWidth}x${innerHeight}@${devicePixelRatio}, ${agent}`);
  });
  document.body.append(start);
})();
