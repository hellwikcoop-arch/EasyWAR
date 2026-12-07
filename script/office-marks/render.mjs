// Раструє емблеми EasyGreen, EasyDoc, EasySlide (src/brand-art/*-mark.svg) у сирі RGBA 96×96
// (script/office-marks/<app>-mark.rgba) для шапок редакторів GridCraft, WordCraft і DeckCraft:
// egui сам не розбирає SVG/PNG, тож емблема вшивається у збірку як готові пікселі (easywar_mark.rs).
//   node script/office-marks/render.mjs   (потрібен Playwright з Chromium)
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const SIZE = 96;
const here = new URL('./', import.meta.url);
const req = createRequire(execSync('npm root -g').toString().trim() + '/');
const { chromium } = req('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
for (const app of ['easygreen', 'easydoc', 'easyslide']) {
  const svg = await readFile(new URL(`../../src/brand-art/${app}-mark.svg`, import.meta.url), 'utf8');
  const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const rgba = await page.evaluate(async ({ url, size }) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, size, size);
    return Array.from(ctx.getImageData(0, 0, size, size).data);
  }, { url, size: SIZE });
  await writeFile(new URL(`${app}-mark.rgba`, here), Buffer.from(rgba));
  console.log(`${app}-mark.rgba: ${rgba.length} байт`);
}
await browser.close();
