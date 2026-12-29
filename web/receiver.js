// Runs the page as a Cast receiver on the Hub. The methods that keep the page
// open and its touches working come from hub-spotify-dashboard (MIT, Copyright
// (c) 2026 George Tislenko); see THIRD_PARTY_NOTICES.md.
'use strict';

(() => {
  if (!/CrKey/.test(navigator.userAgent)) return; // an ordinary browser

  // The Hub covers an app that has no media loaded after about ten minutes.
  const RELOAD_IMAGE_EVERY = 9 * 60 * 1000;

  function keepImageLoaded(framework, context) {
    const player = document.createElement('cast-media-player');
    player.style.display = 'none';
    document.body.append(player);
    const load = async () => {
      try {
        const media = new framework.messages.MediaInformation();
        media.contentId = new URL('keepalive.png', location.href).href;
        media.contentType = 'image/png';
        media.streamType = framework.messages.StreamType.NONE;
        media.metadata = new framework.messages.GenericMediaMetadata();
        media.metadata.title = 'HubMods';
        const request = new framework.messages.LoadRequestData();
        request.autoplay = true;
        request.requestId = 0;
        request.media = media;
        await context.getPlayerManager().load(request);
        window.note('keepalive image loaded');
      } catch (error) {
        window.note(`keepalive image failed: ${(error && error.message) || JSON.stringify(error)}`);
      }
    };
    context.addEventListener(framework.system.EventType.READY, () => {
      load();
      setInterval(load, RELOAD_IMAGE_EVERY);
    });
  }

  // The layer that swallows touches can be added or shown again at any time.
  new MutationObserver(() => {
    document.querySelectorAll('touch-controls').forEach((element) => {
      element.style.setProperty('display', 'none', 'important');
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.closeReceiver = () => window.close(); // until there is a better way
  const script = document.createElement('script');
  script.src = 'https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js';
  script.onerror = () => window.note('the Cast framework did not load');
  script.onload = () => {
    try {
      const framework = cast.framework;
      const context = framework.CastReceiverContext.getInstance();
      const options = new framework.CastReceiverOptions();
      options.disableIdleTimeout = true;
      options.skipPlayersLoad = true;
      options.uiConfig = new framework.ui.UiConfig();
      options.uiConfig.touchScreenOptimizedApp = true;
      keepImageLoaded(framework, context);
      window.closeReceiver = () => context.stop();
      context.start(options);
      window.note('Cast receiver started');
    } catch (error) {
      window.note(`Cast receiver failed: ${error && error.message}`);
    }
  };
  document.head.append(script);
})();
