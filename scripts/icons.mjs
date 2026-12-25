import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

/**
 * Draws the app icons from the product's own mark: the thread that runs from the first message to the last, with a knot
 * in the middle. Run it by hand after the mark changes, and commit what it writes to `public/icons`.
 */
const thread = (line, knot, scale = 1) =>
  `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <path d="M80 256 C 132 132, 204 132, 256 256 S 380 380, 432 256" fill="none" stroke="${line}" stroke-width="44"
      stroke-linecap="round"/>
    <circle cx="256" cy="256" r="58" fill="${knot}"/>
  </g>`;
const ground = '<rect width="512" height="512" fill="#0b2a24"/>';
const colours = ['#f2a41b', '#eaf5ef'];

const files = {
  // Android shows this one as it is, so it brings its own corners.
  app: [`<rect width="512" height="512" rx="112" fill="#0b2a24"/>${thread(...colours)}`, [192, 512]],
  // Cut to a circle or a square by the phone. Everything that matters stays inside the middle four fifths.
  maskable: [ground + thread(...colours, 0.92), [192, 512]],
  apple: [ground + thread(...colours, 0.96), [180]],
  // The small sign in the bar at the top of the phone, which keeps only the shape.
  badge: [thread('#fff', '#fff', 1.15), [96]],
};

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, [drawing, sizes]] of Object.entries(files))
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"
        width="${size}" height="${size}">${drawing}</svg>`,
    );
    writeFileSync(
      new URL(`../public/icons/${name}-${size}.png`, import.meta.url),
      await page.screenshot({ omitBackground: true }),
    );
  }
await browser.close();
