// Draws every icon file from brand/app-icon.svg, and from brand/app-icon-small.svg for 24 pixels and less.
//   bun run icons
import { execSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const large = readFileSync('brand/app-icon.svg', 'utf8'), small = readFileSync('brand/app-icon-small.svg', 'utf8');
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch({ channel: 'msedge' })).catch(() => chromium.launch());
const page = await browser.newPage();
async function draw(size) {
  const svg = size <= 24 ? small : large;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  return page.screenshot({ omitBackground: true });
}

// the Windows icon: one picture for each size Windows asks for
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256], pictures = [];
for (const size of sizes) pictures.push(await draw(size));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((size, i) => {
  const entry = 6 + 16 * i;
  head[entry] = head[entry + 1] = size % 256;
  head.writeUInt16LE(1, entry + 4); head.writeUInt16LE(32, entry + 6); head.writeUInt32LE(pictures[i].length, entry + 8); head.writeUInt32LE(at, entry + 12);
  at += pictures[i].length;
});
const ico = Buffer.concat([head, ...pictures]);

// the rest of the app's icons
const folder = mkdtempSync(join(tmpdir(), 'bulbhouse-icons-')), source = join(folder, 'source.png'), made = join(folder, 'made');
writeFileSync(source, await draw(1024));
execSync(`bunx tauri icon "${source}" -o "${made}"`, { stdio: 'ignore' });
for (const file of ['32x32.png', '128x128.png', '128x128@2x.png']) copyFileSync(join(made, file), join('src-tauri/icons', file));
rmSync(folder, { recursive: true });
writeFileSync('src-tauri/icons/icon.ico', ico);

copyFileSync('brand/app-icon-small.svg', 'public/icon.svg');
await browser.close();
