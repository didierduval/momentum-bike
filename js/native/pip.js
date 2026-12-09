// Floating numbers in the Android app (ARCHITECTURE §11.7). Chrome floats them with video picture-in-picture
// (js/ui/floating-pip.js: a canvas streamed into a <video>, then video.requestPictureInPicture()), which a WebView
// cannot open. In the app the same calls work: requestPictureInPicture() shows the picture's canvas over the whole
// page and asks the app for Android's picture-in-picture, where the activity — the page, now only that picture — floats
// over other apps. Back to the app, or the window closed: leavepictureinpicture on the video, as in Chrome;
// exitPictureInPicture() closes the window. Only where the app's hello lists 'pip'; elsewhere nothing changes.

import { nativeError } from './bridge.js';

/** The overlay that holds the picture while it floats (inline styles: no stylesheet change for the app). */
const OVERLAY_STYLE = 'position:fixed;inset:0;z-index:2147483647;background:#000;display:flex;align-items:center;'
  + 'justify-content:center;margin:0;padding:0';
const PICTURE_STYLE = 'display:block;width:100%;height:100%;object-fit:contain;margin:0';

function fire(target, type, extra) {
  const event = new Event(type);
  if (extra) Object.assign(event, extra);
  target.dispatchEvent(event);
}

/** What the window shows: the canvas behind the video's stream (the floating numbers' picture), or the video itself. */
export function pictureOf(video) {
  try {
    const track = video?.srcObject?.getVideoTracks?.()?.[0];
    if (track?.canvas && typeof track.canvas === 'object') return track.canvas;
  } catch { /* no stream */ }
  return video;
}

/**
 * Put the picture-in-picture calls floating-pip.js makes on the app's window.
 * @param {{ call: Function, on: Function, ready: Promise<object> }} bridge
 * @param {object} [g] the page's global object
 */
export function installPip(bridge, g = globalThis) {
  const doc = g.document;
  const V = g.HTMLVideoElement;
  if (!doc || !V?.prototype) return;
  let supported = false;
  let current = null;   // { video, picture, overlay, home: { parent, next, style } }
  const window16x9 = (picture) => ({
    width: Number(picture?.width) || 480, height: Number(picture?.height) || 270, onresize: null,
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
  });

  const show = (video) => {
    const picture = pictureOf(video);
    const home = { parent: picture.parentNode, next: picture.nextSibling, style: picture.getAttribute?.('style') ?? null };
    const overlay = doc.createElement('div');
    overlay.className = 'native-pip';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.setAttribute('style', OVERLAY_STYLE);
    picture.setAttribute('style', PICTURE_STYLE);
    overlay.append(picture);
    (doc.body ?? doc.documentElement).append(overlay);
    return { video, picture, overlay, home };
  };

  const hide = (entry) => {
    const { picture, overlay, home } = entry;
    if (home.style === null) picture.removeAttribute?.('style');
    else picture.setAttribute('style', home.style);
    if (home.parent?.isConnected) home.parent.insertBefore(picture, home.next?.parentNode === home.parent ? home.next : null);
    else picture.remove?.();
    overlay.remove();
  };

  /** The window went away: the picture goes back, then leavepictureinpicture (floating-pip.js stops there). */
  const leave = () => {
    const entry = current;
    if (!entry) return;
    current = null;
    hide(entry);
    fire(entry.video, 'leavepictureinpicture', { pictureInPictureWindow: window16x9(entry.picture) });
  };

  const define = (target, key, desc) => Object.defineProperty(target, key, { configurable: true, ...desc });
  define(doc, 'pictureInPictureEnabled', { get: () => supported });
  define(doc, 'pictureInPictureElement', { get: () => current?.video ?? null });
  define(doc, 'exitPictureInPicture', {
    writable: true,
    value: function exitPictureInPicture() {
      if (!current) return Promise.reject(nativeError({ name: 'InvalidStateError', message: 'There is no Picture-in-Picture element in this document.' }));
      leave();
      return bridge.call('pip.exit').then(() => undefined, () => undefined);
    },
  });
  define(V.prototype, 'requestPictureInPicture', {
    writable: true,
    value: async function requestPictureInPicture() {
      if (!supported) throw nativeError({ name: 'NotSupportedError', message: 'Picture-in-Picture is not available.' });
      if (current?.video === this) return window16x9(current.picture);
      if (current) leave();
      const entry = show(this);
      let answer = null;
      try {
        answer = await bridge.call('pip.enter', { width: Number(entry.picture.width) || 16, height: Number(entry.picture.height) || 9 });
      } catch (err) {
        hide(entry);
        throw err;
      }
      if (answer?.on !== true) {
        hide(entry);
        throw nativeError({ name: 'NotAllowedError', message: 'Android did not open the floating window.' });
      }
      current = entry;
      const win = window16x9(entry.picture);
      fire(this, 'enterpictureinpicture', { pictureInPictureWindow: win });
      return win;
    },
  });

  bridge.on('pip.change', (m) => {
    if (m?.on === false) leave();
  });
  bridge.ready.then((info) => {
    supported = Array.isArray(info?.features) && info.features.includes('pip');
  }, () => {});
}
