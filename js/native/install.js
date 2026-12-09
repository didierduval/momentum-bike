// Inside the Android app (ARCHITECTURE §11), the first module js/app.js imports: before any other module runs, the page
// gets what Chrome would give it, navigator.bluetooth (js/native/bluetooth.js) and the rest (js/native/platform.js),
// carried out by the app. In a browser there is no MomentumNative and nothing happens.

import { createBridge } from './bridge.js';
import { createNativeBluetooth } from './bluetooth.js';
import { installPlatform } from './platform.js';
import { installPip } from './pip.js';

/** The app's bridge (call, on, ready), or null in a browser. */
export const nativeApp = install(globalThis);

function install(g) {
  const bridge = createBridge(g.MomentumNative);
  if (!bridge) return null;
  try {
    Object.defineProperty(g.navigator, 'bluetooth', {
      value: createNativeBluetooth(bridge), configurable: true, enumerable: true,
    });
  } catch (err) {
    console.error('[native] Bluetooth not installed', err);
  }
  installPlatform(bridge, g);
  try {
    installPip(bridge, g);   // the floating numbers in Android's picture-in-picture (§11.7)
  } catch (err) {
    console.error('[native] picture-in-picture not installed', err);
  }
  return bridge;
}
