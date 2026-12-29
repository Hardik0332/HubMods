// Shows the page of DashHub, which comes from DashHub itself and not through HubMods. So DashHub
// decides whether this screen may see it and what it may do.
'use strict';

const dashhub_ = (() => {
  let frame = null;
  let from = 0; // the port its page came from

  // `port` is 0 while DashHub does not run.
  function set(port, shown) {
    document.documentElement.classList.toggle('dashhub', shown);
    if (!shown) return close();
    // Its page notices by itself when DashHub ends or comes back.
    if (!port || port === from) return;
    close();
    from = port;
    frame = document.createElement('iframe');
    Object.assign(frame, { id: 'dashhub', src: `http://${location.hostname}:${port}/`, title: 'DashHub' });
    if (!viewOnly) {
      frame.allow = 'autoplay';
      const began = performance.now();
      // Only the first time: until its owner allows this screen, its page loads itself every few seconds.
      frame.addEventListener('load', () => {
        window.note(`the page of DashHub is here after ${((performance.now() - began) / 1000).toFixed(1)} s`);
      }, { once: true });
    }
    document.getElementById('waits').after(frame); // and over it
  }

  function close() {
    if (frame) frame.remove();
    [frame, from] = [null, 0];
  }

  return { set };
})();
