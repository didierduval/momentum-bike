# tools/look: see the app, and check that every screen fits

The real app in a Chrome without a window, with a made-up month of data. Needs Chrome and Node 22, nothing to install.
It starts its own small server and an empty browser profile and takes both away again. Nothing leaves the computer.
It is not part of `npm test` (Chrome is not everywhere) nor of the app (sw.js does not hold it).

## Does everything fit?

    node tools/look/check.mjs

Opens the pages, the sheets used most, a ride on the demo bike, every phase of a workout and a walk with made-up GPS, at
320 x 648 (a phone with large text) in English, French and German: about 290 screens in a minute and a half. Run it before
a push. It ends with 1 and says what and where when

- a page moves sideways, or a button or text stands outside the window;
- Pause or Finish is not in view during a walk, a ride or a workout;
- a text is cut off or ends in "…";
- a text is wider than its button, card, tile or column;
- the page reports an error, or the start reads every ride more often than now. The rides come frozen here: they are shared by
  the whole app (4.17.1), so a page that changes one reports an error.

`--pics <folder>` keeps a picture of each screen with a fault. `--lang de`, `--only walk,ride,food` (also `reps`, `timed`,
`wait` for the workout, `sheet` for all sheets) and `--theme light` make it shorter. `--root <folder>` looks at another
checkout, for example an old version in a `git worktree`.

What may stay as it is stands in `exceptions.mjs`, each with its reason. A new page or sheet gets a line in `pages.mjs`.
It does not see: words broken in the middle, texts that are wrong, colours. Look at those yourself.

## Pictures

    node tools/look/pictures.mjs <folder> --only food,sheet-add-food --lang fr --theme light --size rider --full

One picture each, and one with all side by side. Sizes: rider 320 x 648, small, phone, landscape, tablet, desktop, or 390x844.

## A script of your own

```js
import { start, sleep } from './tools/look/app.mjs';
const look = await start();                                   // or start({ root: 'another checkout' })
try {
  const app = await look.open({ lang: 'fr', theme: 'light', size: 'rider', data: 'month', out: './pictures' });
  await app.show('#/water');
  await app.tap('[data-fk=quick-0]');                         // a CSS selector, or a name: /^Ajouter/; { long: 900 } holds
  console.log(await app.text(), await app.measure(), await app.errors());
  await app.shot('water', { full: true });
} finally { await look.stop(); }
```

`data`: `month` (the made-up month of tools/media and four activities added by hand, `BY_HAND` in `pages.mjs`), `rides` (40
more, with every second), `bare` (set up, empty), `new` (the first start). `query: '&demo=1'` is
the demo bike. `app.speed(8)` runs the page's clock eight times as fast; `app.run('…')` is JavaScript in the page, where
`__momentum` is the app's ctx, `__jump(ms)` moves the clock and `__pos(52.52, 13.405)` the GPS.
