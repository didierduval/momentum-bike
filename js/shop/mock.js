// The mock-up shop (4.11, §10 D75): buying, the trial, cancelling and restoring, without a card and without money. What is
// "bought" lives in this device's storage through `read` and `write` and goes with the test. Pure.

/** @param {{ read: () => object|null, write: (hold: object|null) => void, now?: () => number }} deps @returns {import('./index.js').Shop} */
export function createMockShop({ read, write, now = Date.now }) {
  const put = async (hold) => {
    write(hold);
    return hold;
  };
  return {
    kind: 'mock',
    ownCodes: true,
    current: () => read(),
    buy: ({ level, period, price }) => put({ as: level, since: now(), period, price }),
    tryOut: () => put({ as: 'trial', since: now() }),
    cancel: () => {
      const hold = read();
      return hold?.period ? put({ ...hold, cancelled: true }) : put({ as: 'free', since: now() });
    },
    restore: () => {
      const hold = read();
      return hold?.cancelled ? put({ ...hold, cancelled: false }) : Promise.resolve(hold);
    },
  };
}
