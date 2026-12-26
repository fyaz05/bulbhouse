// Draws every icon file from brand/app-icon.svg, and from brand/app-icon-small.svg for 24 pixels and less.
//   bun run icons
import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const large = readFileSync('brand/app-icon.svg', 'utf8'), small = readFileSync('brand/app-icon-small.svg', 'utf8');
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch({ channel: 'msedge' })).catch(() => chromium.launch());
const page = await browser.newPage();
async function draw(size, svg = size <= 24 ? small : large) {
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

// Android cuts its own shape out of two layers, the sky and the lamp, a third of which may be out of sight. The cord
// therefore goes on to the very top. A third, plain layer is for people who like all their icons in one colour.
const res = 'src-tauri/gen/android/app/src/main/res', put = (path, data) => { mkdirSync(join(res, path, '..'), { recursive: true }); writeFileSync(join(res, path), data); };
const layer = (svg) => svg.replace(/viewBox="[^"]+"/, 'viewBox="-32 -32 192 192"').replace(/<rect [^>]+>/, ''), cord = (svg) => svg.replace('M62 0h4v36h-4z', 'M62-32h4v68h-4z').replace('M61.500 16h5v20h-5z', 'M62-32h4v68h-4z');
const lamp = cord(layer(large)), plain = cord(layer(readFileSync('brand/mark-one-colour.svg', 'utf8')));
const round = large.replace(/rx="29"/, 'rx="64"');
for (const [folder, scale] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  for (const [name, svg, size] of [['ic_launcher', large, 48], ['ic_launcher_round', round, 48], ['ic_launcher_foreground', lamp, 108], ['ic_launcher_monochrome', plain, 108]]) put(`mipmap-${folder}/${name}.png`, await draw(size * scale, svg));
}
put('drawable/ic_launcher_background.xml', `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android"><gradient android:angle="270" android:startColor="#28503f" android:endColor="#0c1c16" /></shape>
`);
for (const name of ['ic_launcher', 'ic_launcher_round']) put(`mipmap-anydpi-v26/${name}.xml`, `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`);
await browser.close();
