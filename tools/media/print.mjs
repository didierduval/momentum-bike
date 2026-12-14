// Turns a page of HTML into a PDF or a picture with the installed Chrome.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { sleep } from './chrome.mjs';

/**
 * @param {Awaited<ReturnType<import('./chrome.mjs').launch>>} chrome
 * @param {string} base the local server's address (relative addresses in the page start there)
 * @param {string} html a whole page; its @page rule gives a PDF's paper
 * @param {{ pdf?: string, png?: string, width?: number, height?: number, scale?: number, dark?: boolean }} o files to write
 */
export async function print(chrome, base, html, { pdf, png, width = 1200, height = 900, scale = 1, dark = true }) {
  const page = await chrome.page({ width, height, scale, dark, mobile: false });
  try {
    await page.go(`${base}site/imprint.html`);   // a page of the same place, so that pictures and icons load
    await page.run(`(async () => { document.open(); document.write(${JSON.stringify(html.replace('<head>', `<head><base href="${base}">`))}); document.close(); })()`);
    await page.until('document.readyState === "complete" && [...document.images].every((i) => i.complete)');
    const broken = await page.run('[...document.images].filter((i) => !i.naturalWidth).map((i) => i.src)');
    if (broken.length) throw new Error(`no picture: ${broken.join(' ')}`);
    await sleep(250);
    const spills = await page.run('[...document.querySelectorAll("[data-fit]")].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => `${e.dataset.fit}: ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`)');
    if (spills.length) console.warn('TOO MUCH', pdf ?? png, spills);
    for (const f of [pdf, png]) if (f) mkdirSync(dirname(f), { recursive: true });
    if (pdf) writeFileSync(pdf, await page.pdf());
    if (png) writeFileSync(png, await page.png());
  } finally { await page.close(); }
}
