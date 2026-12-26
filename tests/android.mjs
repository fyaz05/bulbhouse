// The Android app itself, on a pretend phone (an emulator), with a pretend bulb on this computer, which the emulator
// knows as 10.0.2.2. The emulator has a network of its own (10.0.2.x), so a search there reaches no real light. It
// refuses to run on a real phone. Needs `adb` and a debug build: bunx tauri android build --debug --apk --target x86_64
// Run: bun run test:android
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import dgram from 'node:dgram';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const APK = process.env.APK ?? 'src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk', ID = 'org.bulbhouse.app', MAC = 'aabbccddeeff', PORT = 9334, shots = process.env.SHOTS;
const phone = execFileSync('adb', ['devices'], { encoding: 'utf8' }).split('\n').map((l) => l.split('\t')[0]).find((n) => n.startsWith('emulator-'));
if (!phone) { console.error('Start an emulator first.'); process.exit(1); }
const adb = (...args) => execFileSync('adb', ['-s', phone, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim(), sh = (cmd) => adb('shell', cmd);
let light = { state: true, dimming: 60, temp: 2700 }, deaf = 0; const bulb = dgram.createSocket('udp4');
bulb.on('message', (m, from) => { if (deaf-- > 0) return; const q = JSON.parse(m); if (q.method === 'setPilot') light = { ...light, ...q.params }; bulb.send(JSON.stringify({ method: q.method, id: q.id, result: q.method === 'getPilot' ? { mac: MAC, ...light } : q.method === 'getSystemConfig' ? { mac: MAC, moduleName: 'ESP25_SHRGB_01', fwVersion: '1' } : {} }), from.port, from.address); });
await new Promise((yes, no) => { bulb.once('error', no); bulb.bind(38899, '127.0.0.1', yes); });
const ok = (what) => console.log(`ok   ${what}`), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 15_000) => { let saw; for (const end = Date.now() + ms; Date.now() < end;) { try { saw = await test(); if (saw) return ok(what); } catch (e) { saw = e.message; } await sleep(150); } throw new Error(`${what} (saw: ${saw}, bulb: ${JSON.stringify(light)})`); };
const save = (more = {}) => { const text = JSON.stringify({ devices: { [`wiz:${MAC}`]: { driver: 'wiz', id: MAC, ip: '10.0.2.2', name: 'Desk lamp', room: 'Study', kind: 'bulb', moduleName: 'ESP25_SHRGB_01', fwVersion: '1', limits: { fw: '1' } } }, ...more }); execFileSync('adb', ['-s', phone, 'shell', `run-as ${ID} sh -c 'cat > bulbs.json'`], { input: text }); };
const saved = () => JSON.parse(sh(`run-as ${ID} cat bulbs.json`)), pid = () => { try { return sh(`pidof ${ID}`); } catch { return ''; } }, front = () => sh('dumpsys activity activities').match(/topResumedActivity=.*/)?.[0]?.includes(ID) ?? false;
const shot = (name) => { if (shots) writeFileSync(path.join(shots, `${name}.png`), execFileSync('adb', ['-s', phone, 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })); };
const open = () => sh(`am start -W -n ${ID}/.MainActivity`), errors = [];
let ws;
/** The page inside the app, over the web view's own debugging port. */
async function page() {
  ws?.close(); const end = Date.now() + 40_000; let target;
  while (!target) { try { adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid()}`); target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not yet */ } if (!target && Date.now() > end) throw new Error('the app did not open'); if (!target) await sleep(200); }
  ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; }); const waiting = new Map(); let n = 0;
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`); };
  const ask = (method, params = {}) => new Promise((yes, no) => { const id = ++n; waiting.set(id, yes); setTimeout(() => no(new Error(`${method} got no answer`)), 8000); ws.send(JSON.stringify({ id, method, params })); });
  await ask('Runtime.enable'); await ask('Log.enable');
  return async (code) => { const { result } = await ask('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'failed'); return result.result.value; };
}
/** A finger on the middle of something. */
async function tap(see, find) { const [x, y] = JSON.parse(await see(`(() => { const r = (${find}).getBoundingClientRect(), d = devicePixelRatio; return JSON.stringify([Math.round((r.x + r.width / 2) * d), Math.round((r.y + r.height / 2) * d)]); })()`)); sh(`input tap ${x} ${y}`); }
const link = (name) => `[...document.querySelectorAll('nav[aria-label="Main, bottom"] a')].find((a) => a.textContent === '${name}')`, h1 = (see, text) => async () => (await see('document.querySelector("h1")?.innerText')) === text;
try {
  adb('install', '-r', '-t', APK); sh(`pm clear ${ID}`); sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 0');
  open(); let see = await page(); await until('the first start shows the welcome, and contacts nobody', () => see('document.body.innerText.includes("Connect to my lights")')); await sleep(700); shot('welcome');
  // most addresses belong to nobody, and Android holds what is sent there: a search must get through its list all the same
  deaf = 2; await tap(see, `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Connect to my lights')`); await until('the first search finds the bulb by itself, even if it misses the first questions', () => see('document.body.innerText.includes("Found one new light")'), 12_000);
  sh(`am force-stop ${ID}`); save(); open(); see = await page();
  await until('opens straight onto the lights, and knows what they are doing', async () => (await see('document.querySelector(".level")?.innerText')) === '60%'); await until('with the house on the screen', async () => (await see('getComputedStyle(document.querySelector("#main > div")).opacity')) === '1'); await sleep(1500); shot('lights');
  const at = JSON.parse(await see('JSON.stringify({ top: document.querySelector("#page").getBoundingClientRect().top, foot: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--foot")), bars: document.querySelectorAll(".title-bar").length, wide: document.querySelector("#page").scrollWidth - innerWidth, tall: innerHeight })')); assert.ok(at.top >= 20 && at.foot > 0 && !at.bars && at.wide <= 0, JSON.stringify(at)); ok(`the page keeps clear of the clock and the Back bar (${at.top} above, ${at.foot} below)`);
  await tap(see, 'document.querySelector(".window")'); await until('a tap on the window switches the bulb', () => light.state === false); await tap(see, 'document.querySelector(".window")'); await until('and back', () => light.state === true);
  { const [x, y, w] = JSON.parse(await see('(() => { const r = document.querySelector(".strip").getBoundingClientRect(), d = devicePixelRatio; return JSON.stringify([r.x * d, (r.y + r.height / 2) * d, r.width * d].map(Math.round)); })()')); sh(`input swipe ${Math.round(x + w * 0.6)} ${y} ${Math.round(x + w * 0.25)} ${y} 600`); await until('a dragged slider ends at the level on screen', async () => light.dimming < 45 && (await see('parseInt(document.querySelector(".level").innerText)')) === light.dimming); }
  await sleep(2700); light = { ...light, dimming: 15 }; await until('changes made elsewhere show up', async () => (await see('document.querySelector(".level").innerText')) === '15%');

  await tap(see, link('Routines')); await until('routines open', h1(see, 'Routines')); assert.ok(await see('document.body.innerText.includes("only while Bulbhouse is open on the screen")')); await sleep(500); shot('routines');
  await tap(see, link('Settings')); await until('settings open', h1(see, 'Settings')); await sleep(500); shot('settings');
  await see('document.querySelector(\'[aria-label="Name of Desk lamp"]\').scrollIntoView({ block: "center" })'); await sleep(300); await tap(see, 'document.querySelector(\'[aria-label="Name of Desk lamp"]\')'); await until('the keyboard makes the page shorter instead of covering it', async () => (await see('innerHeight')) < at.tall - 100); await sleep(500); shot('keyboard');
  assert.ok(await see('(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === document.activeElement; })()')); ok('and nothing covers what you type into');
  sh('input keyevent KEYCODE_MOVE_END'); sh('input text 2'); sh('input keyevent KEYCODE_BACK'); await until('Back puts the keyboard away', async () => (await see('innerHeight')) === at.tall); assert.equal(await see('location.pathname'), '/settings');
  sh('input keyevent KEYCODE_HOME'); await until('leaving the app', () => !front()); open(); see = await page(); await see('document.activeElement.blur()'); await until('a new name is saved', () => saved().devices[`wiz:${MAC}`].name === 'Desk lamp2');
  await see('[...document.querySelectorAll("button")].find((b) => b.textContent === "Start over").click()'); await until('a dialog', () => see('!!document.querySelector(\'[role="dialog"]\')')); await sleep(400); shot('dialog'); sh('input keyevent KEYCODE_BACK'); await until('Back closes it, and stays on the page', async () => !(await see('!!document.querySelector(\'[role="dialog"]\')')) && (await see('location.pathname')) === '/settings');
  sh('input keyevent KEYCODE_BACK'); await until('Back goes to the page before', h1(see, 'Routines')); sh('input keyevent KEYCODE_BACK'); await until('and to the lights', () => see('location.pathname === "/"')); const before = pid(); sh('input keyevent KEYCODE_BACK'); await until('and then leaves the app', () => !front()); open(); await until('which is as it was when it comes back', () => front() && pid() === before);

  see = await page(); await until('and still hears the bulb', async () => { light = { ...light, dimming: 33 }; return (await see('document.querySelector(".level").innerText')) === '33%'; });
  sh('svc wifi disable'); await sleep(3000); sh('svc wifi enable'); await until('after the Wi-Fi was away it finds the bulb again', async () => { light = { ...light, dimming: 48 }; return (await see('document.querySelector(".level").innerText')) === '48%'; }, 45_000);
  const refused = JSON.parse(await see(`(async () => { const out = []; for (const [c, a] of [['udp_send', { id: 0, data: [1], port: 53, ip: '8.8.8.8' }], ['http', { url: 'https://example.com/', method: 'GET', body: null, timeout: 500 }], ['tcp_open', { ip: '8.8.8.8', port: 80 }], ['plugin:opener|open_url', { url: 'https://example.com/' }], ['plugin:fs|read_text_file', { path: '/proc/version' }]]) try { await window.__TAURI_INTERNALS__.invoke(c, a); out.push(c); } catch { /* as it should be */ } return JSON.stringify(out); })()`)); assert.deepEqual(refused, []); ok('the page can’t reach the internet or other files');
  const hue = await see(`window.__TAURI_INTERNALS__.invoke('http', { url: 'https://discovery.meethue.com/', method: 'GET', body: null, timeout: 8000 }).then((t) => 'answer ' + t.slice(0, 40), (e) => 'error ' + e)`); assert.ok(pid() === before, 'the app survives it'); console.log(`     Philips' lookup says: ${hue}`);

  sh('settings put system user_rotation 1'); await sleep(1800); assert.ok(await see('innerWidth < innerHeight')); ok('a phone that is turned keeps the page upright'); sh('settings put system user_rotation 0');
  // Android's own window asks where to put a backup; its Save button is found by its text
  sh('rm -f /sdcard/Download/bulbhouse-*.json'); await tap(see, link('Settings')); await until('settings again', h1(see, 'Settings')); await see('[...document.querySelectorAll("button")].find((b) => b.textContent === "Download a backup").click()');
  await until('Android asks where to put a backup', () => { sh('uiautomator dump /sdcard/ui.xml'); const m = /text="SAVE"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/i.exec(sh('cat /sdcard/ui.xml')); if (!m) return false; const [a, b, c, d] = m.slice(1).map(Number); sh(`input tap ${(a + c) / 2} ${(b + d) / 2}`); return true; }, 25_000);
  await until('and it is a whole backup', () => JSON.parse(sh('cat /sdcard/Download/bulbhouse-*.json')).type === 'bulbhouse-backup'); sh('rm -f /sdcard/Download/bulbhouse-*.json /sdcard/ui.xml');
  sh(`am force-stop ${ID}`); const due = Number(sh('date +%s')) * 1000 + 15_000; save({ timers: [{ id: 'aaaaaaaaaa', name: '', enabled: true, target: 'all', action: { type: 'set', dimming: 77 }, when: { type: 'once', at: due }, next: due }] }); open(); see = await page(); await until('a routine runs while the app is open', () => light.dimming === 77, 40_000); await until('and is then done with', () => saved().timers.length === 0);
  assert.deepEqual(errors.filter((e) => !/example\.com/.test(e)), []); console.log('\nAll passed');
} catch (e) { shot('failed'); console.error(`FAIL ${e.message}`); if (errors.length) console.error(errors.join('\n')); process.exitCode = 1; } finally { ws?.close(); bulb.close(); try { sh(`am force-stop ${ID}`); sh('settings put system user_rotation 0'); } catch { /* the phone has gone */ } process.exit(); }
