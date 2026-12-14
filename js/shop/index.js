// The shop behind the levels (4.11, ARCHITECTURE §10 D75): one small interface, whoever takes the money. Today there is only
// the mock-up (./mock.js): every step of buying, no card, no money, kept on this device for testing. Google Play, the App
// Store and a shop on the web each become one more file with the same five functions; the pages never know which one it is.
// What the stores ask for is in ARCHITECTURE §13. Pure.

import { createMockShop } from './mock.js';

/**
 * @typedef {import('../core/levels.js').Hold} Hold what somebody holds
 * @typedef {object} Shop
 * @property {'mock'|'play'|'apple'|'web'} kind
 * @property {boolean} ownCodes whether the shop takes our own codes; a store does not (its offers and offer codes do that)
 * @property {() => Hold|null} current what is held now, as far as this device knows
 * @property {(order: { level: string, period: 'month'|'year', price: number }) => Promise<Hold>} buy
 * @property {() => Promise<Hold>} tryOut starts the trial
 * @property {() => Promise<Hold|null>} cancel it lasts until the period ends
 * @property {() => Promise<Hold|null>} restore what was bought before, on another device
 */

/** The id of a product in a store: the same in every one. @param {string} level @param {string} period */
export const productId = (level, period) => `momentum.${level}.${period}`;

/** @param {string} kind @param {object} deps @returns {Shop} */
export function createShop(kind, deps) {
  if (kind !== 'mock') throw new Error(`No shop "${kind}" yet`);
  return createMockShop(deps);
}
