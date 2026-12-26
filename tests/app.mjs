// The installed app itself: its real window and its real Rust part, with a pretend bulb on this computer and a
// throwaway data file. It never searches the network, so no real light is contacted. Windows only.
// Run: bun run test:app   (APP=<path> to test another build)
import assert from 'node:assert';
import { execFileSync, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const APP = process.env.APP ?? 'src-tauri/target/release/bulbhouse.exe', MAC = 'aabbccddeeff', DEBUG = 9333, shots = process.env.SHOTS, dir = mkdtempSync(path.join(tmpdir(), 'bulbhouse-app-')), data = path.join(dir, 'bulbs.json');
if (!existsSync(APP)) { console.error(`There is no app at ${APP}. Build it first: bun run app:build`); process.exit(1); }
const save = (more = {}) => writeFileSync(data, JSON.stringify({ devices: { [`wiz:${MAC}`]: { driver: 'wiz', id: MAC, ip: '127.0.0.1', name: 'Desk lamp', room: 'Study', kind: 'bulb', moduleName: 'ESP25_SHRGB_01', fwVersion: '1', limits: { fw: '1' } } }, ...more })), saved = () => JSON.parse(readFileSync(data, 'utf8'));
let light = { state: true, dimming: 60, temp: 2700 }, writes = 0; const bulb = dgram.createSocket('udp4');
bulb.on('message', (m, from) => { const q = JSON.parse(m); if (q.method === 'setPilot') { writes++; light = { ...light, ...q.params }; } bulb.send(JSON.stringify({ method: q.method, id: q.id, result: q.method === 'getPilot' ? { mac: MAC, ...light } : {} }), from.port, from.address); });
await new Promise((yes, no) => { bulb.once('error', no); bulb.bind(38899, '127.0.0.1', yes); });
const ok = (what) => console.log(`ok   ${what}`), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (what, test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await test()) return ok(what); } catch { /* not yet */ } await sleep(80); } throw new Error(`${what} (bulb: ${JSON.stringify(light)})`); };
/** The app's windows a person can see; it also has invisible helpers. With close, presses their X. */
const WINDOWS = `Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class W { delegate bool E(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
[DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); static string Title(IntPtr h) { var s = new StringBuilder(99); GetWindowText(h, s, 99); return s.ToString(); } public static int See(uint pid, bool close) { int n = 0; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h) && Title(h) == "Bulbhouse") { n++; if (close) PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); } return true; }, IntPtr.Zero); return n; }
[DllImport("user32.dll")] static extern bool IsIconic(IntPtr h); public static int Down(uint pid) { int n = 0; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h) && IsIconic(h) && Title(h) == "Bulbhouse") n++; return true; }, IntPtr.Zero); return n; }
[DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h); public static int Wide(uint pid) { int n = 0; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h) && IsZoomed(h) && Title(h) == "Bulbhouse") n++; return true; }, IntPtr.Zero); return n; } }
"@`;
const ask = (what) => Number(execFileSync('powershell', ['-NoProfile', '-Command', `${WINDOWS}\n[W]::${what}`], { encoding: 'utf8' }).trim());
const windows = (pid, close = false) => ask(`See(${pid}, $${close})`), minimised = (pid) => ask(`Down(${pid})`) === 1, maximised = (pid) => ask(`Wide(${pid})`) === 1;
let app, browser;
const PATIENCE = process.env.CI ? 90_000 : 20_000; // GitHub's computers are slow, most of all the first time
async function open(...args) {
  const t0 = Date.now(); app = spawn(APP, args, { env: { ...process.env, BULBHOUSE_DATA: data, WEBVIEW2_USER_DATA_FOLDER: path.join(dir, 'webview'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG}` } }); app.gone = new Promise((r) => app.once('exit', r)); let said = ''; app.stderr.on('data', (d) => { said += d; });
  for (;;) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG}`); break; } catch (e) { if (app.exitCode !== null || Date.now() - t0 > PATIENCE) throw new Error(`the app did not open: ${app.exitCode === null ? `still running, ${e.message.split('\n')[0]}` : `it quit with ${app.exitCode}`} ${said.slice(-600)}`); await sleep(50); } }
  let page; while (!(page = browser.contexts()[0]?.pages()[0])) await sleep(30); page.setDefaultTimeout(6000); await page.locator('.window').waitFor(); return { page, took: Date.now() - t0 };
}
try {
  save(); const { page, took } = await open(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  ok(`opens straight onto the lights, ${(took / 1000).toFixed(1)} s after starting`); const level = () => page.locator('.level').first().innerText(); await until('and knows what they are doing', async () => (await level()) === '60%');
  await page.locator('.window').click(); await until('a tap switches the bulb', () => light.state === false); await page.keyboard.press('Control+z'); await until('Ctrl+Z switches it back', () => light.state === true && light.dimming === 60);
  const s = await page.locator('.strip').first().boundingBox(), before = writes, t0 = Date.now(); await page.mouse.move(s.x + s.width * 0.6, s.y + 20); await page.mouse.down(); for (let i = 0; i < 60; i++) { await page.mouse.move(s.x + s.width * (0.6 - i * 0.005), s.y + 20); await sleep(12); } await page.mouse.up();
  const shown = parseInt(await level(), 10); await until('a drag ends at the level on screen', () => light.dimming === shown); assert.ok((writes - before) / ((Date.now() - t0) / 1000) < 11); await sleep(2700); light = { ...light, dimming: 15 }; await until('changes made elsewhere show up', async () => (await level()) === '15%', 9000);
  if (shots) await page.screenshot({ path: `${shots}/app.png` });
  await page.getByRole('link', { name: 'Settings' }).first().click(); await page.getByLabel('Name of Desk lamp').fill('Reading lamp'); await page.getByLabel('Name of Desk lamp').press('Enter'); await until('a new name is saved to the file', () => saved().devices[`wiz:${MAC}`].name === 'Reading lamp');
  const refused = await page.evaluate(async () => { const out = []; for (const [c, a] of [['udp_send', { id: 0, data: [1], port: 53, ip: '8.8.8.8' }], ['http', { url: 'https://example.com/', method: 'GET', body: null, timeout: 500 }], ['tcp_open', { ip: '8.8.8.8', port: 80 }], ['plugin:opener|open_url', { url: 'https://example.com/' }], ['plugin:fs|read_text_file', { path: 'C:/Windows/win.ini' }], ['plugin:autostart|enable', {}]]) try { await window.__TAURI_INTERNALS__.invoke(c, a); out.push(c); } catch { /* as it should be */ } return out; }); assert.deepEqual(refused, []); ok('the window can’t reach the internet, other files or other settings');
  const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => 'reached', () => 'blocked')); assert.equal(blocked, 'blocked'); ok('and no web page elsewhere');
  const second = spawn(APP, [], { env: { ...process.env, BULBHOUSE_DATA: data } }); assert.equal(await Promise.race([new Promise((r) => second.once('exit', () => r('left'))), sleep(8000).then(() => 'stayed')]), 'left'); ok('opening it twice keeps one app');
  await page.getByLabel('Name of Reading lamp').fill('Last lamp'); await page.getByLabel('Name of Reading lamp').press('Enter');
  { const n = windows(app.pid, true); assert.equal(n, 1, `one window to close, not ${n}`); } await until('closing the window quits the app', () => app.exitCode === 0, 5000); await until('and what was just changed is saved', () => saved().devices[`wiz:${MAC}`].name === 'Last lamp');
  assert.deepEqual(errors.filter((e) => !/example\.com|Content.Security|Failed to fetch/i.test(e)), []); await browser.close().catch(() => {}); await sleep(800);
  // another program holds the file for longer than one try lasts, just as the app is closed
  { save(); const { page } = await open(), holder = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${data}', 'Open', 'Read', 'Read'); 'held'; Start-Sleep 5; $f.Close()`]); await new Promise((r) => holder.stdout.once('data', r)); const freed = new Promise((r) => holder.once('exit', r));
    await page.getByRole('link', { name: 'Settings' }).first().click(); await page.getByLabel('Name of Desk lamp').fill('Held lamp'); await page.getByLabel('Name of Desk lamp').press('Enter'); await page.evaluate(() => { void window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' }); }).catch(() => {});
    await until('with its file held by another program, closing still quits', () => app.exitCode === 0, 15_000); await freed; assert.equal(saved().devices[`wiz:${MAC}`].name, 'Held lamp', 'the last change is lost'); ok('and the last change is saved'); assert.match(readFileSync(path.join(dir, 'bulbs.problems.log'), 'utf8'), /UTC Could not save/); ok('with a note of what went wrong'); await browser.close().catch(() => {}); await sleep(800); }
  // started with the computer: minimised, and a routine that is due runs anyway
  save({ timers: [{ id: 'aaaaaaaaaa', name: '', enabled: true, target: 'all', action: { type: 'set', dimming: 77 }, when: { type: 'once', at: Date.now() + 20_000 }, next: Date.now() + 20_000 }] }); await open('--quiet'); await until('started with the computer, it waits minimised in the taskbar', () => minimised(app.pid)); await until('a routine runs while it is minimised', () => light.dimming === 77, 40_000); await until('and is then done with', () => saved().timers.length === 0); assert.ok(minimised(app.pid)); const again = spawn(APP, [], { env: { ...process.env, BULBHOUSE_DATA: data } }); await new Promise((r) => again.once('exit', r)); await until('opening it again brings the window up', () => !minimised(app.pid) && windows(app.pid) === 1);
  // the app's own title bar; the sizes say whether Windows still draws one of its own
  { const page = browser.contexts()[0].pages()[0], press = (name) => page.locator('.title-bar').getByRole('button', { name }).click(), frame = () => page.evaluate(() => outerHeight - innerHeight);
    await until('Windows draws no title bar of its own', async () => (await frame()) < 20); const was = maximised(app.pid);
    await press(was ? 'Restore' : 'Maximise'); await until(`its middle button ${was ? 'restores' : 'maximises'} the window`, () => maximised(app.pid) !== was); await page.locator('.title-bar').getByRole('button', { name: was ? 'Maximise' : 'Restore' }).waitFor(); await press(was ? 'Maximise' : 'Restore'); await until('and back again', () => maximised(app.pid) === was);
    // one handler in Tauri does both: a double click maximises, a press moves. The move itself needs a real mouse.
    for (const [what, where] of [['the bar', '.title-bar'], ['the page’s head', 'header']]) { const twice = () => page.locator(where).dblclick({ position: { x: 300, y: 4 } }); await twice(); await until(`a double click on ${what} does the same`, () => maximised(app.pid) !== was); await twice(); await until('and undoes it', () => maximised(app.pid) === was); }
    await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|start_dragging')); ok('the page may ask Windows to move the window');
    await press('Minimise'); await until('its first button minimises', () => minimised(app.pid)); const up = spawn(APP, [], { env: { ...process.env, BULBHOUSE_DATA: data } }); await new Promise((r) => up.once('exit', r)); await until('and the window comes back', () => !minimised(app.pid));
    await press('Close'); await until('its X quits the app', () => app.exitCode === 0, 5000); }
  console.log(`\nAll passed. The app is ${(statSync(APP).size / 1e6).toFixed(1)} MB.`);
} catch (e) { console.error(`FAIL ${e.message}`); process.exitCode = 1; }
finally { await browser?.close().catch(() => {}); if (app?.exitCode === null) { app.kill(); await Promise.race([app.gone, sleep(3000)]); } bulb.close(); await sleep(500); try { rmSync(dir, { recursive: true, force: true }); } catch { /* the web view is still letting go of it */ } process.exit(); }
