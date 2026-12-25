// Draws the installer's pictures: the house with its lights off, some on and all on, and the buttons. Each is made for
// 100, 125, 150 and 200% screens, as Windows bitmaps of 256 colours, the only kind the installer can show.
//   bun run installer
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { planHouse } from '../src/lib/houseplan.ts';

const OUT = 'src-tauri/installer/pictures', SCALES = [96, 120, 144, 192];
const SKY = '#10231c', GROUND = '#0b1813', LAMP = '#ffb874', DARK = '#0c1a15';
const BUTTONS = { install: 'Install', update: 'Update', again: 'Install again', open: 'Open Bulbhouse', remove: 'Remove', close: 'Close' };

/** The house from the Welcome page, with the light its ground floor throws on the grass. `on` is how many rooms are lit. */
function house(on) {
  const { windows, height: h } = planHouse([{ name: 'a', panes: 3 }, { name: 'b', panes: 2 }, { name: 'c', panes: 1 }]), light = [['#d99e64', '#b8a48e', '#4b72cc'], ['#9a683b', '#d99e64'], ['#e0b070']], low = Math.max(...windows.map((w) => w.y));
  const panes = windows.map((w, k) => { const each = (w.w - 7) / w.panes; return `<path d="M${w.x} ${w.y}h${w.w}v${w.h}h${-w.w}z" fill="#163026"/>${Array.from({ length: w.panes }, (_, i) => `<path d="M${w.x + 5 + i * each} ${w.y + 5}h${each - 3}v${w.h - 10}h${3 - each}z" fill="${k < on ? light[k][i] : DARK}"/>${k < on && w.y === low ? `<path d="M${w.x + 5 + i * each} ${h}h${each - 3}l${-10 + i * 6} 46h${-each - 6}z" fill="${light[k][i]}" opacity=".2"/>` : ''}`).join('')}`; });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 20 640 512" width="300" height="240"><path d="M0 0h640v${h}H0z" fill="${SKY}"/><path d="M0 ${h}h640v200H0z" fill="${GROUND}"/>
    <path d="M470 26h46v96h-46z" fill="#1b3a2e"/><path d="M60 ${h}V174h400v${h - 174}z" fill="#234539"/><path d="M460 ${h}V174h120v${h - 174}z" fill="#1c3a2f"/><path d="M20 178 236 34h252l132 144z" fill="#3b6655"/><path d="M488 34 620 178H452L236 34z" fill="#315848"/>
    <path d="M492 ${h - 140}h64v140h-64z" fill="#10231c"/><circle cx="546" cy="${h - 68}" r="3.5" fill="#a9c0b3"/><path d="M484 ${h - 146}h80v8h-80z" fill="#3b6655"/>${panes.join('')}</svg>`;
}

/** Rows from the bottom up, one byte a pixel, and the 256 most used colours in front. */
function bitmap(rgba, w, h) {
  const count = new Map(), at = (i) => (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
  for (let i = 0; i < rgba.length; i += 4) count.set(at(i), (count.get(at(i)) ?? 0) + 1);
  const colours = [...count].sort((a, b) => b[1] - a[1]).slice(0, 256).map(([c]) => c), index = new Map(colours.map((c, i) => [c, i]));
  const nearest = (c) => { let best = 0, least = Infinity; colours.forEach((p, i) => { const d = ((p >> 16) - (c >> 16)) ** 2 + (((p >> 8) & 255) - ((c >> 8) & 255)) ** 2 + ((p & 255) - (c & 255)) ** 2; if (d < least) { least = d; best = i; } }); index.set(c, best); return best; };
  const row = (w + 3) & ~3, start = 54 + 1024, out = Buffer.alloc(start + row * h);
  out.write('BM'); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(start, 10); out.writeUInt32LE(40, 14); out.writeInt32LE(w, 18); out.writeInt32LE(h, 22); out.writeUInt16LE(1, 26); out.writeUInt16LE(8, 28); out.writeUInt32LE(row * h, 34); out.writeUInt32LE(256, 46);
  colours.forEach((c, i) => out.writeUInt32LE(c, 54 + i * 4));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = at(((h - 1 - y) * w + x) * 4); out[start + y * row + x] = index.get(c) ?? nearest(c); }
  return out;
}

mkdirSync(OUT, { recursive: true });
const font = readFileSync('src/fonts/google-sans-flex.woff2').toString('base64');
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch({ channel: 'msedge' })).catch(() => chromium.launch());
for (const scale of SCALES) {
  const page = await browser.newPage({ deviceScaleFactor: scale / 96 });
  const save = async (name, html, width, height) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${font});font-weight:400 700}body{margin:0;background:${GROUND}}svg{display:block}p{margin:0;height:${height}px;border-radius:12px;display:grid;place-items:center;font:600 16px G;color:#0d1d17}</style>${html}`);
    await page.evaluate(() => document.fonts.ready);
    const shot = (await page.screenshot()).toString('base64');
    const { data, w, h } = await page.evaluate(async (png) => { const i = new Image(); i.src = `data:image/png;base64,${png}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return { data: [...c.getImageData(0, 0, i.width, i.height).data], w: i.width, h: i.height }; }, shot);
    writeFileSync(`${OUT}/${name}-${scale}.bmp`, bitmap(data, w, h));
  };
  for (const [name, on] of [['off', 0], ['some', 1], ['on', 3]]) await save(`house-${name}`, house(on), 300, 240);
  for (const [name, words] of Object.entries(BUTTONS)) for (const [state, colour] of [['', LAMP], ['-hot', '#ffcb98']]) await save(`${name}${state}`, `<p style="background:${colour}">${words}</p>`, 168, 44);
  await page.close();
}
await browser.close();
