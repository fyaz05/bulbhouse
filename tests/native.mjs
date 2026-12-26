// The app's own code, with a stand-in for its Rust part: the same commands, done by Node. It shows that
// the engine works inside the window, talks to a (pretend) bulb, saves, and keeps routines going while hidden.
// Run: bun run test:native
import assert from 'node:assert';
import dgram from 'node:dgram';
import { chromium } from 'playwright';
import { preview } from 'vite';

const PORT = Number(process.env.TEST_PORT ?? 4175), MAC = 'aabbccddeeff', shots = process.env.SHOTS;
await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' });
let light = { state: true, dimming: 60, temp: 2700 }; const bulb = dgram.createSocket('udp4');
bulb.on('message', (m, from) => { const q = JSON.parse(m); if (q.method === 'setPilot') light = { ...light, ...q.params }; bulb.send(JSON.stringify({ method: q.method, id: q.id, result: q.method === 'getPilot' ? { mac: MAC, ...light } : q.method === 'getSystemConfig' ? { mac: MAC, moduleName: 'ESP25_SHRGB_01', fwVersion: '1' } : {} }), from.port, from.address); });
await new Promise((r) => bulb.bind(0, '127.0.0.1', r)); const bulbPort = bulb.address().port;
const ok = (what) => console.log(`ok   ${what}`), until = async (what, test, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await test()) return ok(what); await new Promise((r) => setTimeout(r, 80)); } throw new Error(what); };
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch({ channel: 'msedge' })).catch(() => chromium.launch());
/** Everything one window has open. `file` outlives it, like the real file does. */
async function open(file) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } }), page = await context.newPage(), sockets = new Map(), errors = []; let next = 1, autostart = false, quit = false, clock;
  page.setDefaultTimeout(6000); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const tell = (channel, index, message) => page.evaluate(([c, i, m]) => window.__pretend.tell(c, i, m), [channel, index, message]).catch(() => {});
  const commands = {
    begin: () => {}, data_good: () => {}, http: () => { throw new Error('nobody there'); },
    data_read: () => ({ name: 'C:/pretend/bulbs.json', text: file.text ?? null, previous: file.previous ?? null, earlier: file.earlier ?? null }), data_write: ({ text }) => { file.text = text; }, data_set_aside: () => 'aside',
    wifi_name: () => 'Hill Cottage', networks: () => [{ ip: '127.0.0.1', netmask: '255.255.255.255' }], autostart: ({ on }) => (autostart = on ?? autostart), leaving: () => {}, quit: () => { quit = true; },
    clock: ({ tick }) => { let i = 0; clock = setInterval(() => tell(tick, i++, null), 1000); },
    udp_open: ({ heard }) => new Promise((r) => { const s = dgram.createSocket('udp4'), id = next++; let i = 0; s.on('message', (d, f) => tell(heard, i++, { kind: 'data', data: [...d], ip: f.address })); sockets.set(id, s); s.bind(0, () => r(id)); }),
    udp_send: ({ id, data, port, ip }) => { if (ip === '127.0.0.1') sockets.get(id)?.send(Buffer.from(data), port === 38899 ? bulbPort : port, ip); }, udp_close: ({ id }) => { sockets.get(id)?.close(); sockets.delete(id); },
    'plugin:event|listen': ({ event, handler }) => { page.listening ??= {}; page.listening[event] = handler; return 1; },
  };
  await page.exposeFunction('__command', async (name, args) => { if (!commands[name]) throw new Error(`No such command: ${name}`); return (await commands[name](args)) ?? null; });
  await page.addInitScript(() => {
    const calls = new Map(); let id = 1;
    window.__pretend = { tell: (c, index, message) => calls.get(c)?.({ index, message }), emit: (h, payload) => calls.get(h)?.({ event: '', id: 1, payload }) };
    window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: (f) => { calls.set(id, f); return id++; }, unregisterCallback: (c) => calls.delete(c), invoke: (name, args) => window.__command(name, JSON.parse(JSON.stringify(args ?? {}, (_, v) => (typeof v === 'string' && v.startsWith('__CHANNEL__:') ? Number(v.slice(12)) : v)))) };
  });
  await page.goto(`http://localhost:${PORT}`); await page.waitForSelector('h1');
  return { page, errors, leave: () => page.evaluate((h) => window.__pretend.emit(h), page.listening.leave), quit: () => quit, close: async () => { clearInterval(clock); await context.close(); for (const s of sockets.values()) s.close(); } };
}
try {
  const file = {}, a = await open(file), { page } = a; if (shots) await page.screenshot({ path: `${shots}/native-welcome.png` });
  await page.getByRole('button', { name: 'Connect to my lights' }).click(); await page.waitForSelector('h1:has-text("Add lights")'); ok('Connect leads straight to finding lights');
  await a.close();
  // a home with one light, as saved last time
  file.text = JSON.stringify({ devices: { [`wiz:${MAC}`]: { driver: 'wiz', id: MAC, ip: '127.0.0.1', name: 'Desk lamp', room: 'Study', kind: 'bulb', moduleName: 'ESP25_SHRGB_01' } } });
  const b = await open(file); await b.page.locator('.window').waitFor(); ok('next time it opens straight onto the lights');
  await b.page.locator('.window').click(); await until('a tap switches the bulb, with nothing in between', () => light.state === false); light = { ...light, state: true, dimming: 35 };
  await until('changes made elsewhere show up', async () => (await b.page.locator('.level').first().innerText()) === '35%');
  const soon = await b.page.evaluate(() => Date.now() + 4000); await b.page.getByRole('link', { name: 'Routines' }).first().click(); await b.page.waitForSelector('h1:has-text("Routines")');
  await b.page.getByRole('link', { name: 'Settings' }).first().click(); await b.page.waitForSelector('h1:has-text("Settings")'); assert.match(await b.page.locator('main').innerText(), /runs on this computer, on the Wi-Fi Hill Cottage/); if (shots) await b.page.screenshot({ path: `${shots}/native-settings.png`, fullPage: true });
  await b.page.getByRole('switch', { name: 'Start with the computer' }).click(); await until('it can start with the computer', async () => (await b.page.getByRole('switch', { name: 'Start with the computer' }).getAttribute('aria-checked')) === 'true');
  await until('changes are saved', () => JSON.parse(file.text).devices[`wiz:${MAC}`].limits !== undefined || JSON.parse(file.text).devices !== undefined); await b.page.getByLabel('Name of Desk lamp').fill('Night lamp'); await b.page.getByLabel('Name of Desk lamp').press('Enter'); await b.leave(); await until('closing the window saves first, then quits', () => b.quit() && JSON.parse(file.text).devices[`wiz:${MAC}`].name === 'Night lamp'); await b.close(); assert.deepEqual(b.errors, []);
  // a routine that is due while the window's own clock stands still, as it nearly does in a minimised window
  const saved = JSON.parse(file.text); saved.timers = [{ id: 'aaaaaaaaaa', name: '', enabled: true, target: 'all', action: { type: 'set', dimming: 77 }, when: { type: 'once', at: soon + 6000 }, next: Date.now() + 5000 }]; file.text = JSON.stringify(saved);
  const c = await open(file); await c.page.locator('.window').waitFor(); await c.page.evaluate(() => { for (let i = 0; i < 1e4; i++) { clearInterval(i); clearTimeout(i); } }); await until('routines run even when the window’s own timers stand still', () => light.dimming === 77, 15_000); await c.close();
  // the first start brings earlier lights along
  const d = await open({ earlier: JSON.stringify({ bulbs: { [MAC]: { mac: MAC, name: 'Old lamp', ip: '127.0.0.1' } } }) }); await d.page.locator('.strip', { hasText: 'Old lamp' }).waitFor(); ok('lights from before are brought along'); await d.close();
  // a damaged file is put aside, never written over, and the last good one takes its place
  const hurt = { text: '{"devices": tru', previous: file.text }, e = await open(hurt); await e.page.locator('.strip', { hasText: 'Night lamp' }).waitFor(); assert.match(await e.page.locator('body').innerText(), /went back to how they were/); ok('a damaged file: the last good one takes its place'); await e.close();
  console.log('\nAll passed');
} catch (e) { console.error(`FAIL ${e.message}`); process.exitCode = 1; } finally { bulb.close(); await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]); process.exit(); }
