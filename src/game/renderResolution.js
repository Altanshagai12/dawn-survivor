// Phaser 4 has no game-wide "resolution" setting: a canvas is drawn at its own
// pixel size, so a canvas the size of its CSS box looks soft on a 3x phone. The
// canvas is made `resolution` times its CSS box (styles.css stretches it back to
// the box) and every camera zooms by the same factor. Input already converts
// client points to canvas pixels (inputMath.js), so it follows by itself.
import { gameRenderResolution } from './deviceProfile.js?build=20261203b';

// Full-screen buffers above this are not worth their fill cost (a 4K monitor at 1x).
const PIXEL_BUDGET = 3840 * 2160;

// A WebView an app prepares off screen (the Usions app's GameTok on iOS) can
// report a ratio of 1. Every current iPhone and iPad is at least 2x, so below 2
// on iOS the report is wrong: draw at 3x (a 2x screen just scales it down).
export function deviceDpr(reported = globalThis.devicePixelRatio || 1, nav = globalThis.navigator) {
  if (reported >= 2 || !nav) return reported;
  const ios = /iP(hone|od|ad)/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  return ios ? 3 : reported;
}

export function renderResolution(viewport, profile = {}, dpr = deviceDpr(), cap = Infinity) {
  const wanted = gameRenderResolution(dpr, { ...profile, width: viewport.width });
  const budget = Math.sqrt(PIXEL_BUDGET / Math.max(1, viewport.width * viewport.height));
  return Math.max(1, Math.min(wanted, cap, budget));
}

export function canvasSize(viewport, resolution) {
  return { width: Math.round(viewport.width * resolution), height: Math.round(viewport.height * resolution) };
}

// Keeps the game canvas at the screen's real density for the whole session and
// publishes the factor as registry 'renderResolution' (scenes zoom by it).
// iOS keeps a canvas's composited layer at the pixel ratio it had when the layer
// was made; hiding and showing the canvas makes a new one (the bitmap stays).
export function installRenderResolution(game, { viewport, profile, dpr = deviceDpr }) {
  let cap = Infinity, layerDpr = 0, touched = false;
  const refreshLayer = () => {
    layerDpr = globalThis.devicePixelRatio || 1;
    const canvas = game.canvas;
    if (!canvas?.style) return;
    canvas.style.display = 'none';
    void canvas.offsetHeight;
    canvas.style.display = '';
  };
  const apply = () => {
    if (!game.isBooted) return;
    const view = viewport();
    const resolution = renderResolution(view, profile, dpr(), cap);
    const size = canvasSize(view, resolution);
    if (game.scale.width !== size.width || game.scale.height !== size.height) game.scale.resize(size.width, size.height);
    if (game.registry.get('renderResolution') !== resolution) game.registry.set('renderResolution', resolution);
  };
  // The ratio can change with no resize event (a WebView prepared off screen).
  game.events.on('prestep', () => {
    if ((globalThis.devicePixelRatio || 1) === layerDpr) return;
    apply();
    refreshLayer();
  });
  addEventListener('resize', apply, { passive: true });
  addEventListener('orientationchange', apply, { passive: true });
  addEventListener('pageshow', refreshLayer);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLayer(); });
  const start = () => {
    // The first tap proves the page is on screen; refresh after it ends, never mid-gesture.
    game.canvas?.addEventListener('pointerup', () => {
      if (touched) return;
      touched = true;
      setTimeout(refreshLayer, 60);
    }, { passive: true });
    apply();
    refreshLayer();
  };
  if (game.isBooted) start();
  else game.events.once('ready', start);
  return {
    apply,
    refreshLayer,
    // A phone that cannot hold the frame rate drops to `max` for the rest of the session.
    cap(max) {
      if (!(max < cap)) return;
      cap = max;
      apply();
    },
  };
}
