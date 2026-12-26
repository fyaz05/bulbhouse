// Uses the app's screens the way a person would, in a real browser. The engine's place is taken by the demo home, or by
// answers written here; the engine itself is tested in core/test, native.mjs and app.mjs.
//   bun run test:screens              everything
//   bun run test:screens phone speed  just these
// Times are pretend: it is always 20:40 on a Monday evening. SHOTS=<folder> saves screenshots.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { preview } from 'vite';

const PORT = Number(process.env.TEST_PORT ?? 4174);
await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' });
const URL = `http://localhost:${PORT}`;
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch({ channel: 'msedge' })).catch(() => chromium.launch());
const shots = process.env.SHOTS, axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOCALE = 'en-GB', DESK = { locale: 'en-GB', viewport: { width: 1440, height: 932 } }, PHONE = { locale: LOCALE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const AHEAD = 'input[aria-label="Look ahead"]';
let failed = 0;
const lines = [];
const ok = (what, pass, saw = '') => { if (!pass) failed++; lines.push(`${pass ? 'ok   ' : 'FAIL '}${what}${pass || saw === '' ? '' : `  [saw: ${JSON.stringify(saw)}]`}`); };

/** Stands in for the engine: every question goes to `home`. */
const ENGINE = `const ask = async (...q) => { const r = await window.__ask(...q); if (r.error) throw Object.assign(new Error(r.error), { status: r.status }); return r.answer; };
export async function startNative() { const info = await ask('GET', '/api/ping'), devices = await ask('GET', '/api/devices'); return { info: () => info, ask, store: { devices: () => (Array.isArray(devices) ? devices : []) }, onLight: () => () => {} }; }`;
/** Makes a page believe it is the app's window. Without a `home` it is the very first start. */
async function inApp(page, home) {
  await page.exposeFunction('__ask', async (method, path, body) => { try { return { answer: (await home?.(method, path.slice(5), body)) ?? {} }; } catch (e) { return { error: e.message, status: e.status }; } });
  await page.addInitScript((known) => {
    if (known) localStorage.setItem('bulbhouse.mode', 'home');
    window.__windowAsked = []; window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: (f) => { window.__resized = f; return 1; }, invoke: async (name, data) => { if (name === 'plugin:event|listen') return 1; if (name.startsWith('plugin:window|')) { const what = name.slice(14); if (what === 'is_maximized') return !!window.__big; window.__windowAsked.push(what); return null; } if (name === 'plugin:dialog|save') return 'C:/backup.json'; if (name === 'plugin:fs|write_text_file') { window.__saved = new TextDecoder().decode(data); return null; } throw new Error(`No such command: ${name}`); } };
  }, !!home);
  await page.route('**/assets/native-*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: ENGINE }));
}
/** What the engine says about itself. */
const INFO = { version: '1.2.3', wifi: '', wizKey: false, dataFile: '', home: '', autostart: null };
/** An ordinary day, for lights that follow it. */
const baseDay = { wake: '07:00', bed: '22:30', dayTemp: 5000, dayDimming: 100, nightTemp: 2200, nightDimming: 20, custom: false, steps: [] };
/** A home where nothing changes. */
const still = (answers) => (_, path) => ({ ping: INFO, scenes: [], history: {}, ...answers })[path];

async function open(options, path = '/?demo', home) {
  const context = await browser.newContext(options), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install({ time: new Date(2027, 0, 4, 20, 40) });
  await inApp(page, home);
  await page.goto(URL + path);
  // the clock is pretend, but the browser plays its animations in real time: let them finish too
  const wait = async (ms = 400) => { await page.clock.runFor(ms); await Promise.race([page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {})))), new Promise((r) => setTimeout(r, 700))]); await new Promise((r) => setTimeout(r, 50)); await page.clock.runFor(60); };
  await page.waitForSelector('h1'); await wait(1200);
  const plot = () => page.locator(AHEAD).evaluate((e) => { const r = e.parentElement.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  /** Drag the timeline to a time, in hours after its left edge (17:00). */
  const lookAt = async (hours) => {
    const p = await plot(), y = p.y + p.h / 2, at = (h) => p.x + (p.w * h) / 14;
    if (options === PHONE) await page.touchscreen.tap(at(hours), y);
    else { const now = await page.locator(AHEAD).evaluate((e) => e.value / 60); await page.mouse.move(at(now), y); await page.mouse.down(); await page.mouse.move(at(hours), y, { steps: 6 }); await page.mouse.up(); }
    await wait();
  };
  /** Things leave with a short animation. Give them up to two seconds, then say whether they went. */
  const soon = async (test) => { for (let i = 0; i < 20; i++) { if (await test()) return true; await wait(100); } return false; };
  return {
    page, errors, wait, soon, plot, lookAt,
    h1: () => page.locator('h1').innerText(),
    under: () => page.locator('h1 + p, :has(> h1) + p').innerText(),
    message: async () => (await page.locator('[role="status"], [role="alert"]').filter({ visible: true }).allInnerTexts()).join(' ').trim(),
    undo: async () => { await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).click(); await wait(); },
    level: (name) => page.locator('.strip', { hasText: name }).locator('.level').first().innerText(),
    close: () => context.close(),
  };
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
/** Lays the whole page out at once instead of scrolling it: axe misjudges what is scrolled out of sight inside a box. */
const unrolled = async (page, work) => { const to = await page.evaluate(() => { const p = document.querySelector('#page'), at = p.scrollTop; p.style.overflow = 'visible'; return at; }); try { return await work(); } finally { await page.evaluate((at) => { const p = document.querySelector('#page'); p.style.overflow = ''; p.scrollTop = at; scrollTo(0, 0); }, to); } };
async function check(page, name) {
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* endless on purpose */ } })); await new Promise((r) => setTimeout(r, 60)); // half-faded text would fail for no reason
  await page.evaluate(axe);
  const v = await unrolled(page, () => page.evaluate(() => window.axe.run().then((r) => r.violations.map((x) => `${x.id} x${x.nodes.length} ${x.nodes[0].target}`))));
  ok(`${name}: no accessibility violations`, !v.length, v);
}

async function basicRoutines() {
  const t = await open(DESK), { page } = t, form = page.locator('form'), row = (text) => page.locator('li', { hasText: text });
  await page.getByRole('link', { name: 'Routines' }).filter({ visible: true }).click(); await page.waitForSelector('h1:has-text("Routines")'); await t.wait(); await shot(page, 'routines');
  ok('routines: says what is next', /Next: Living room dims to 46%, today at 22:00/.test(await t.under()), await t.under());
  await page.getByRole('button', { name: 'New routine' }).click(); await t.wait(); await page.getByLabel('What').selectOption('wake'); await page.getByLabel('Where').selectOption('room:Bedroom'); await page.getByLabel('Fully bright at').fill('06:30'); for (const d of ['Saturday', 'Sunday']) await page.getByRole('button', { name: d }).click(); await t.wait(); await shot(page, 'routine-form'); await check(page, 'a new routine');
  await page.getByRole('button', { name: 'Add routine' }).click(); await t.wait(800); ok('routines: one can be added', /06:30[\s\S]*Bedroom wakes[\s\S]*Weekdays\. Next: tomorrow 06:30/.test(await row('Bedroom wakes').innerText()), await t.message());
  await row('Whole house off').getByRole('button').first().click(); await t.wait(); await shot(page, 'routine-open'); await page.getByRole('button', { name: 'Skip today' }).click(); await t.wait(); ok('routines: the next run can be skipped', /Every day\. Skips today, next tomorrow 23:00/.test(await row('Whole house off').innerText()), await row('Whole house off').innerText());
  await row('Whole house off').getByRole('button', { name: 'Delete' }).click(); await t.wait(1000); const gone = await t.soon(async () => (await row('Whole house off').count()) === 0); await t.undo(); await t.wait(800); ok('routines: deleting can be undone', gone && (await row('Whole house off').count()) === 1, [gone]);
  await page.getByRole('button', { name: 'New routine' }).click(); await t.wait(); await page.getByRole('button', { name: 'Soon' }).first().click(); await t.wait(); await page.getByRole('button', { name: 'Add routine' }).click(); await t.wait(800); ok('routines: in half an hour', /21:1\d[\s\S]*Once, today/.test(await row('Once, today').first().innerText()), await row('Once, today').allInnerTexts()); await row('Once, today').getByRole('button').first().click(); await t.wait(); await row('Once, today').getByRole('button', { name: 'Delete' }).click(); await t.wait(800);
  await row('Pendant wakes').getByRole('switch').click(); await t.wait(); ok('routines: one can be switched off', (await row('Pendant wakes').getByRole('switch').getAttribute('aria-checked')) === 'false');
  await page.getByRole('button', { name: 'My own steps' }).click(); await t.wait(); await page.getByRole('button', { name: 'Add a step' }).click(); await t.wait(); ok('day and night: own steps', (await page.getByRole('button', { name: /Remove the step/ }).count()) === 3); await page.getByRole('button', { name: 'Bedside', exact: true }).click(); await t.wait(); ok('day and night: a light can follow', (await page.getByRole('button', { name: 'Bedside', exact: true }).getAttribute('aria-pressed')) === 'true');
  await page.getByRole('switch', { name: 'Vacation mode' }).click(); await t.wait(); ok('vacation mode says what it does', /routines are waiting/.test(await t.under()), await t.under()); if (shots) await page.screenshot({ path: `${shots}/routines-full.png`, fullPage: true }); await check(page, 'routines, all open');
  ok('routines: no errors', !t.errors.length, t.errors); await t.close();
}
async function routinesOnPhone() {
  const p = await open(PHONE); await p.page.getByRole('link', { name: 'Routines' }).filter({ visible: true }).tap(); await p.page.waitForSelector('h1:has-text("Routines")'); await p.wait(); await p.page.getByRole('button', { name: 'New routine' }).tap(); await p.wait(); await shot(p.page, 'phone-routines');
  const small = () => p.page.evaluate(() => [...document.querySelectorAll('main :is(button, a, input, select, [role=switch])')].filter((e) => e.checkVisibility() && !e.matches('[type=checkbox], [aria-hidden]')).map((e) => [e.getAttribute('aria-label') || e.textContent || e.type, e.getBoundingClientRect()]).filter(([, b]) => b.height < 40 || b.width < 40 || b.right > innerWidth || b.left < 0).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`));
  await p.page.getByRole('button', { name: 'Sunset', exact: true }).tap(); await p.wait(); await p.page.getByRole('button', { name: 'Change location' }).tap(); await p.wait();
  ok('routines on a phone: nothing sticks out', await p.page.evaluate(() => document.querySelector('#page').scrollWidth <= innerWidth)); ok('routines on a phone: everything is big enough to touch', !(await small()).length, await small());
  await p.page.getByRole('button', { name: 'Cancel' }).tap(); await p.wait(); await p.page.locator('li', { hasText: 'Whole house off' }).getByRole('button').first().tap(); await p.wait(); ok('and so is an open routine', !(await small()).length, await small()); await check(p.page, 'routines on a phone'); await p.close();
}
/** Names, lengths, the sun, copies, ideas and trying out. */
async function moreRoutines() {
  const t = await open(DESK, '/routines?demo'), { page } = t, row = (text) => page.locator('li', { hasText: text }), press = async (name, at = page) => { await at.getByRole('button', { name, exact: true }).click(); await t.wait(); }, slide = async (name, key, n) => { await page.getByRole('slider', { name, exact: true }).focus(); for (let i = 0; i < n; i++) await page.keyboard.press(key); await t.wait(); }, says = (name) => page.getByRole('slider', { name, exact: true }).getAttribute('aria-valuetext'), form = () => page.locator('form').innerText();
  await page.waitForSelector('h1:has-text("Routines")'); ok('routines: says once what has to be awake', (await page.getByText(/run only while it is open/).count()) === 1);
  await press('Lights on at sunset'); ok('an idea opens the form filled in', (await page.getByLabel('What').inputValue()) === 'on' && /Today’s sunset is at \d\d:\d\d\./.test(await form()), await form()); ok('and the keyboard is in it', await page.evaluate(() => document.activeElement?.tagName === 'SELECT'));
  const before = /sunset is at ([\d:]+)/.exec(await form())[1]; await press('Add routine'); await t.wait(800); ok('a sunset routine is added', /Every day, at sunset\. Next: \w+ \d\d:\d\d/.test(await row('at sunset').innerText()), await row('at sunset').innerText());
  await t.soon(async () => !(await page.getByRole('heading', { name: 'New routine' }).count())); await row('at sunset').getByRole('button').first().click(); await t.wait(); await press('Change location'); await page.getByLabel('Latitude').fill('51,5'); await page.getByLabel('Longitude').fill('-0.1'); await page.keyboard.press('Enter'); await t.wait(); await t.wait();
  ok('the location can change while a sunset routine exists', /Today’s sunset is at/.test(await form()) && /sunset is at ([\d:]+)/.exec(await form())[1] !== before && (await page.getByRole('button', { name: 'Save', exact: true }).count()) === 1, await form());
  await press('Change location'); await page.getByLabel('Latitude').fill('78.2'); await page.getByLabel('Longitude').fill('15.6'); await press('Use these numbers'); await t.wait(); ok('says when there is no sunset', /There is no sunset at your location today/.test(await form()) && /No sunset coming up there/.test(await row('at sunset').innerText()), await row('at sunset').innerText()); await press('Cancel');
  const off = row('23:00'); await off.getByRole('button').first().click(); await t.wait(); await off.getByLabel('Name, if you like').fill('Bedtime off'); await press('Save', off); await t.wait(800); ok('a routine can be named', /Bedtime off\s+Whole house off\s+Every day/.test(await off.innerText()), await off.innerText());
  await off.getByRole('button').first().click(); await t.wait(); await off.getByLabel('What').selectOption('sleep'); await off.getByRole('slider', { name: 'Over' }).waitFor(); await t.wait(); await slide('Over', 'End', 1); const long = await says('Over'); await slide('Over', 'Home', 1); ok('a fade takes 1 minute to 2 hours', long === '2 hours' && (await says('Over')) === '1 minute', [long, await says('Over')]); await press('Save', off); await t.wait(800); ok('a name can’t lie about what it does', /Bedtime off\s+Whole house fades out/.test(await off.innerText()), await off.innerText());
  await off.getByRole('button').first().click(); await t.wait(); await press('Try it now'); ok('trying a fade says it takes a minute', /one minute/.test(await t.message()) && !/Done/.test(await t.message()), await t.message()); await t.undo();
  await press('Duplicate', off); const panel = page.locator('main .bg-panel', { has: page.locator('h2') }); await t.wait(800); ok('a routine can be duplicated', (await panel.getByLabel('What').inputValue()) === 'sleep' && (await panel.getByLabel('Name, if you like').inputValue()) === '' && (await panel.getByRole('button', { name: 'Add routine' }).isVisible()));
  await press('Soon', panel); await slide('Starts in', 'Home', 1); const least = await says('Starts in'); await slide('Starts in', 'ArrowRight', 2); const three = await says('Starts in'), when = await panel.innerText(); await slide('Starts in', 'End', 1); ok('a countdown from 1 minute to 24 hours', least === '1 minute' && three === '3 minutes' && /Starts today at 20:4\d, dark at/.test(when) && (await says('Starts in')) === '24 hours', [least, three, await says('Starts in'), when]);
  await press('Once', panel); await panel.getByLabel('Date').fill('2027-01-04'); await panel.getByLabel('Time').fill('08:00'); await t.wait(); ok('a time that has passed is caught', /too soon/.test(await panel.innerText()) && await panel.getByRole('button', { name: 'Add routine' }).isDisabled(), await panel.innerText()); await press('Cancel', panel);
  ok('more routines: no errors', !t.errors.length, t.errors); await t.close();
}
/** The same page with a home of its own, on canned answers. */
async function routinesAtHome() {
  const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime();
  const automation = { favourites: [], scenes: [], place: null, holiday: { on: false, from: '18:30', to: '23:00' }, daylight: { wake: '07:00', bed: '22:30', dayTemp: 5000, dayDimming: 100, nightTemp: 2200, nightDimming: 20, custom: true, steps: [{ time: '07:00', dimming: 100, temp: 5000 }, { time: '22:00', dimming: 20, temp: 2200 }] }, timers: [{ id: 'a', name: 'Good morning', enabled: true, target: 'all', action: { type: 'wake', minutes: 20 }, when: { type: 'weekly', time: '07:00', days: [1, 2, 3, 4, 5] }, next: at(5, 6, 40), missed: at(4, 6, 40) }] };
  const light = { key: 'wiz:a', name: 'Lamp', room: 'Hall', driver: 'wiz', kind: 'bulb', online: true, dimmable: true, tunableWhite: true, color: true, summary: { on: true, brightness: 50, mode: 'white', temp: 2700 } };
  const see = async (autostart, test, home = {}) => { const t = await open(DESK, '/routines', still({ ping: { ...INFO, autostart }, devices: [light], automation, ...home })); await t.page.waitForSelector('h1:has-text("Routines")'); await test(t.page, t.wait); await t.close(); };
  await see(false, async (page, wait) => {
    const row = await page.locator('main li').first().innerText(); ok('a missed run says when, and keeps its days', /Good morning[\s\S]*Whole house wakes[\s\S]*Weekdays\. Next: tomorrow 07:00[\s\S]*Missed today 07:00: Bulbhouse was closed, or the computer was asleep/.test(row), row);
    ok('says what has to be on', await page.getByText('need this computer awake and Bulbhouse open').isVisible() && await page.getByRole('link', { name: 'Start it with the computer' }).isVisible()); ok('explains a day step', await page.getByText('eases in over half an hour and lasts until the next').isVisible());
    await page.getByRole('button', { name: 'New routine' }).click(); await wait(); await page.getByRole('button', { name: 'Sunrise', exact: true }).click(); await wait(); ok('without a location, it is asked for right there', await page.getByLabel('Latitude').isVisible() && await page.getByRole('button', { name: 'Add routine' }).isDisabled());
    await page.getByLabel('Latitude').evaluate((e) => { const d = new DataTransfer(); d.setData('text', '28.6139, 77.2090'); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); ok('both numbers can be pasted together', (await page.getByLabel('Longitude').inputValue()) === '77.2090'); await check(page, 'asking for a location');
  });
  await see(false, async (page, wait) => { ok('no routines: four ways to start', (await page.getByRole('button', { name: /^(Everything off at 23:00|Wake me at 07:00|Lights on at sunset|Dim the lights at 21:30)$/ }).count()) === 4); await wait(); await shot(page, 'routines-empty'); await check(page, 'no routines yet'); }, { automation: { ...automation, timers: [] } });
  await see(false, async (page) => ok('no lights: says to add one first', /Add a light first/.test(await page.locator('h1 + p, :has(> h1) + p').innerText()) && await page.getByRole('link', { name: 'Add lights' }).isVisible() && !(await page.getByRole('button', { name: 'New routine' }).count())), { devices: [], automation: { ...automation, timers: [] } });
  await see(true, async (page) => ok('nothing more to do once it starts with the computer', await page.getByText('need this computer awake and Bulbhouse open').isVisible() && !(await page.getByRole('link', { name: 'Start it with the computer' }).count())));
}

const tests = {
  async everyday() {
    const first = async () => {
    const t = await open(DESK), { page } = t, living = page.locator('.window').filter({ has: page.locator('.pane:nth-child(3)') });
    ok('says how many lights are on', (await t.h1()) === 'Four lights on', await t.h1()); await shot(page, 'desktop');
    await living.click(); await t.wait();
    ok('a tap on a window switches the room', (await t.h1()) === 'One light on', await t.h1());
    ok('and says so', /Living room off/.test(await t.message()), await t.message());
    await t.undo(); ok('undo brings it back', (await t.h1()) === 'Four lights on' && (await t.level('Floor lamp')) === '72%', [await t.h1(), await t.level('Floor lamp')]);
    const r = await living.boundingBox();
    await page.mouse.move(r.x + 40, r.y + 20); await page.mouse.down(); await page.mouse.move(r.x + 40, r.y + 68, { steps: 8 });
    ok('dragging a window dims the room together', (await t.level('Floor lamp')) === '42%' && (await t.level('Ceiling')) === '15%', [await t.level('Floor lamp'), await t.level('Ceiling')]);
    await page.mouse.up(); await t.wait(); await t.undo();
    ok('undo restores every level', (await t.level('Floor lamp')) === '72%' && (await t.level('Ceiling')) === '45%', [await t.level('Floor lamp'), await t.level('Ceiling')]);
    await page.getByRole('button', { name: 'Whole house off' }).click(); await t.wait();
    ok('the house goes dark', (await t.h1()) === 'The house is dark', await t.h1());
    ok('and says until when', /Dark until Pendant wakes at 06:40/.test(await t.under()), await t.under());
    const later = await page.locator('section[aria-label="The hours ahead"] svg path[fill^="rgb"]').evaluateAll((e) => e.map((x) => +x.getAttribute('d').slice(1).split(' ')[0]).filter((x) => x > 222));
    ok('the timeline is empty until then', later.length > 0 && later.every((x) => x > 815), later);
    await page.keyboard.press('Control+z'); await t.wait(); ok('Ctrl+Z undoes', (await t.h1()) === 'Four lights on', await t.h1());
    await page.getByRole('button', { name: 'Evening' }).click(); await t.wait();
    ok('a favourite sets every light', (await t.level('Pendant')) === 'Off' && (await t.level('Ceiling')) === '40%', [await t.level('Pendant'), await t.level('Ceiling')]);
    ok('and shows as chosen', (await page.getByRole('button', { name: 'Evening' }).getAttribute('aria-pressed')) === 'true');
    await page.getByRole('button', { name: 'Look again', exact: true }).click(); await t.wait(1600);
    ok('a lost light is found', /Counter is back/.test(await t.message()), await t.message());
    ok('everyday: no errors', !t.errors.length, t.errors); await t.close();
    };
    const more = async () => {
    const t = await open(DESK), { page } = t;
    await page.getByRole('button', { name: 'Evening' }).click(); await t.wait();
    ok('some on, some off: both ends in one press', await page.getByRole('button', { name: 'Whole house off' }).isVisible() && await page.getByRole('button', { name: 'Whole house on' }).isVisible());
    await page.getByRole('button', { name: 'Whole house on' }).click(); await t.wait(); ok('the rest comes on too', (await t.h1()) === 'Five lights on', await t.h1());
    // one drag is one undo, and Ctrl+Z goes further back than the message does
    const strip = await page.locator('.strip', { hasText: 'Floor lamp' }).boundingBox(), y = strip.y + 20, at = (f) => strip.x + strip.width * f, slide = async (from, to) => { await page.mouse.move(at(from), y); await page.mouse.down(); await page.mouse.move(at(to), y, { steps: 8 }); await page.mouse.up(); await t.wait(); };
    await slide(0.4, 0.7); const one = await t.level('Floor lamp'); ok('a drag says where it ended', (await t.message()).startsWith(`Floor lamp ${one}`), [await t.message(), one]);
    await slide(0.7, 0.3); await t.wait(9000); ok('its message goes away', await t.soon(async () => !(await t.message())), await t.message());
    await page.keyboard.press('Control+z'); await t.wait(); ok('Ctrl+Z still takes back the whole drag', (await t.level('Floor lamp')) === one && /^Undone: Floor lamp/.test(await t.message()), [await t.level('Floor lamp'), one, await t.message()]);
    await page.keyboard.press('Control+z'); await t.wait(); ok('and the one before it', (await t.level('Floor lamp')) === '40%', await t.level('Floor lamp'));
    await page.keyboard.press('Control+z'); await t.wait(); ok('and what came before that', (await t.h1()) === 'Four lights on', await t.h1());
    await page.getByRole('slider', { name: 'Brightness, Floor lamp' }).focus(); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); await t.wait(1000); await t.undo(); ok('a few presses of an arrow key are one change', (await t.level('Floor lamp')) === '40%', await t.level('Floor lamp'));
    ok('everyday, more: no errors', !t.errors.length, t.errors); await t.close();
    };
    const looks = async () => {
    const t = await open(DESK), { page } = t; await page.getByRole('button', { name: 'Evening' }).click(); await t.wait();
    const shelf = () => page.locator('.strip', { hasText: 'Shelf strip' }).innerText(), plain = await shelf(); await page.getByRole('button', { name: 'Movie' }).click(); await t.wait(); ok('a row says what is special about its light', !/Blue|Violet/.test(plain) && /Blue|Violet/.test(await shelf()), [plain, await shelf()]);
    const room = page.getByRole('slider', { name: 'Brightness, Living room' }); await page.getByRole('button', { name: 'Evening' }).click(); await t.wait(); await room.fill('70'); await t.wait(1000); ok('a room has its own slider', (await t.level('Floor lamp')) === '70%' && (await t.level('Ceiling')) === '70%' && /Living room 70%/.test(await t.message()), [await t.level('Floor lamp'), await t.message()]); await t.undo(); ok('with one undo for all its lights', (await t.level('Floor lamp')) === '40%' && (await t.level('Ceiling')) === '40%');
    for (const name of ['Reading', 'Late']) { await page.getByRole('button', { name: 'Save look' }).click(); await t.wait(); await page.getByLabel('Name', { exact: true }).fill(name); await page.getByRole('button', { name: 'Save', exact: true }).click(); await t.wait(600); }
    await page.getByRole('button', { name: 'Dinner', exact: true }).click(); await t.wait(); await page.getByRole('button', { name: 'More' }).click(); await t.wait(); await shot(page, 'more-looks'); await check(page, 'more looks'); await page.getByRole('button', { name: 'Reading' }).click(); await t.wait(); ok('every saved look can be used', (await t.level('Floor lamp')) === '40%' && /Reading is on/.test(await t.message()), await t.message()); ok('and saving stays', await page.getByRole('button', { name: 'Save look' }).isVisible());
    await page.getByRole('link', { name: 'Routines' }).filter({ visible: true }).click(); await page.waitForSelector('h1:has-text("Routines")'); await t.wait(); await page.getByRole('switch', { name: 'Vacation mode' }).click(); await t.wait(); await page.getByRole('link', { name: 'Lights', exact: true }).filter({ visible: true }).click(); await page.waitForSelector('.strip'); await t.wait(); ok('the Lights page says it is vacation', await page.getByRole('link', { name: 'Vacation mode is on' }).isVisible()); await shot(page, 'vacation'); await check(page, 'lights on vacation');
    ok('everyday, looks: no errors', !t.errors.length, t.errors); await t.close();
    };
    await Promise.all([first(), more(), looks()]);
  },

  async rooms() {
    { const { page, wait, close } = await open(DESK), add = page.locator('main').getByRole('link', { name: 'Add lights' }); await add.hover(); await wait();
      const seen = await add.evaluate((e) => ({ text: getComputedStyle(e).color, room: Math.round(e.querySelector('svg').getBoundingClientRect().left - e.getBoundingClientRect().left) })); ok('a quiet button under the pointer: dark words on the light, clear of its edge', seen.text === 'rgb(13, 29, 23)' && seen.room >= 10, seen); await shot(page, 'quiet-hover'); await close(); }
    const t = await open(DESK), { page } = t;
    const pick = page.getByRole('button', { name: 'Living room', exact: true }); await pick.click(); await t.wait(); await page.getByRole('group', { name: 'Colours, Living room' }).getByRole('button', { name: 'Blue' }).click(); await t.wait(); ok('a whole room takes one colour', /Living room: Blue/.test(await t.message()) && (await page.locator('.strip', { hasText: 'Blue' }).count()) === 3 && !(await page.locator('.strip', { hasText: 'Sky blue' }).count()), await t.message()); await check(page, 'room tools'); await shot(page, 'room'); await t.undo();
    await page.getByLabel('Name of the room').fill('Lounge'); await page.getByLabel('Name of the room').press('Enter'); await t.wait(1000); ok('a room is renamed once, routines included', await page.getByRole('button', { name: 'Lounge', exact: true }).isVisible() && /lounge dims to 46%/.test(await page.locator('main').innerText()), await t.message()); await t.undo(); await t.wait(1000); ok('and back', await pick.isVisible());
    await page.getByRole('button', { name: 'Living room, turn off' }).click(); await t.wait(9000); ok('undo stays after its message has gone', await t.soon(async () => !(await t.message()) && (await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).count()) === 1));
    ok('rooms: no errors', !t.errors.length, t.errors); await t.close();
  },

  async planning() {
    const t = await open(DESK), { page } = t, y = (await t.plot()).y;
    await page.getByRole('button', { name: 'Evening' }).click(); await t.wait(); await t.lookAt(5.42);
    ok('dragging ahead shows that time', (await t.h1()) === 'At 22:25', await t.h1());
    ok('nothing moves under the finger', (await t.plot()).y === y, [(await t.plot()).y, y]);
    ok('an undo for now does not linger', await t.soon(async () => !(await t.message())), await t.message());
    ok('planning looks different', await page.locator('.strip').first().evaluate((e) => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)'));
    ok('buttons name the time', await page.getByRole('button', { name: 'Turn off from 22:25' }).first().isVisible());
    const s = await page.locator('.strip').first().boundingBox(); await page.mouse.click(s.x + s.width * 0.24, s.y + 20); await t.wait(); await shot(page, 'planning');
    ok('a plan says what, when and until', /Planned: Floor lamp 2\d% tonight, 22:25 until 23:00/.test(await t.message()), await t.message());
    ok('and is marked on the timeline', (await page.locator('section[aria-label="The hours ahead"] button[aria-label^="Plan:"]').count()) === 1);
    await page.locator('section[aria-label="The hours ahead"] button[aria-label^="Plan:"]').click(); await t.wait();
    ok('plan dot opens details popover', await page.getByRole('link', { name: 'Edit in Routines' }).isVisible());
    await page.keyboard.press('Escape'); await t.wait();
    await page.getByRole('button', { name: 'Every night' }).click(); await t.wait(); ok('it can repeat', /every night, 22:25/.test(await t.message()), await t.message());
    await t.lookAt(7); ok('later timers still win', /Everything off/.test(await t.under()), await t.under());
    await page.getByRole('button', { name: 'Back to now' }).filter({ visible: true }).click(); await t.wait();
    ok('the lights now are untouched', (await t.level('Floor lamp')) === '40%', await t.level('Floor lamp'));
    await t.undo(); await t.lookAt(5.42); ok('a plan can be undone', (await t.level('Floor lamp')) === '46%', await t.level('Floor lamp'));
    await page.keyboard.press('Escape'); await t.wait(600); ok('Escape returns to now', (await t.h1()) === 'Four lights on', await t.h1());
    await page.getByRole('button', { name: 'Dinner' }).click(); await t.wait(); await page.keyboard.press('t'); await t.wait(600); await page.keyboard.press('Control+z'); await t.wait(); ok('Ctrl+Z leaves now alone while looking ahead', (await t.level('Floor lamp')) === '60%', await t.level('Floor lamp')); ok('T looks an hour ahead, without an undo for now', /At 21:4\d/.test(await t.h1()) && await t.soon(async () => !(await t.message())), [await t.h1(), await t.message()]);
    ok('planning: no errors', !t.errors.length, t.errors); await t.close();
  },

  async details() {
    const desk = async () => {
    const t = await open(DESK), { page } = t;
    await page.getByRole('button', { name: 'Colour and options, Floor lamp' }).click(); await t.wait(); await shot(page, 'details'); await check(page, 'light details');
    await page.getByRole('tab', { name: 'Scenes' }).click(); await page.getByRole('button', { name: 'Sunset' }).click(); await t.wait();
    ok('a scene can be undone', /Floor lamp: Sunset/.test(await t.message()) && (await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).count()) === 1, await t.message());
    ok('nothing moves under the finger', !(await page.getByRole('heading', { name: 'Recent' }).count())); await page.getByRole('tab', { name: 'White' }).click(); await page.getByRole('tab', { name: 'Scenes' }).click(); await t.wait(); ok('next time it is among the recent ones', await page.getByRole('heading', { name: 'Recent' }).isVisible());
    { const list = page.getByRole('heading', { name: 'Recent' }); await shot(page, 'recent-scenes'); await page.getByRole('button', { name: 'Clear recent scenes' }).click(); await t.wait(); ok('recent scenes can be cleared', !(await list.count()) && /recent scenes cleared/.test(await t.message()), await t.message()); await t.undo(); ok('and brought back', await list.isVisible()); await page.getByRole('status').getByRole('button', { name: 'Undo' }).waitFor({ state: 'hidden' }); }
    await t.undo(); ok('undo brings the white back', await page.getByText('Warm white, 2700 K', { exact: true }).isVisible());
    await page.getByRole('tab', { name: 'White' }).click(); await page.getByRole('button', { name: 'Daylight' }).click(); await t.wait(); ok('one tap for a white', await page.getByText('Daylight, 5000 K', { exact: true }).isVisible() && (await page.getByRole('button', { name: 'Daylight' }).getAttribute('aria-pressed')) === 'true'); const warm = await page.getByRole('slider', { name: 'Warmth, Floor lamp' }).boundingBox(); await page.mouse.move(warm.x + warm.width * 0.6, warm.y + 9); await page.mouse.down(); await page.mouse.move(warm.x + warm.width * 0.2, warm.y + 9, { steps: 6 }); await page.mouse.up(); await t.wait(); ok('a drag for warmth says the exact white', /Floor lamp: Warm white, 30\d\d K/.test(await t.message()), await t.message()); await t.undo(); ok('and can be undone', await page.getByText('Daylight, 5000 K', { exact: true }).isVisible());
    await page.getByRole('tab', { name: 'Colour' }).click(); await t.wait();
    const c = await page.getByRole('slider', { name: 'Colour, Floor lamp' }).boundingBox(); await page.mouse.click(c.x + c.width * 0.33, c.y + 10); await t.wait();
    ok('a colour can be picked', await page.locator('.doing', { hasText: 'Green' }).isVisible());
    await page.getByRole('tab', { name: 'More' }).click(); await t.wait(); await page.getByRole('button', { name: '30 minutes' }).click(); await t.wait(3500); ok('it can fade out', await page.getByText(/Fading out, \d+ min left/).isVisible()); ok('the closed row says so too', /Fading out/.test(await page.locator('.strip', { hasText: 'Floor lamp' }).innerText())); await page.getByRole('button', { name: 'Stop', exact: true }).click(); await t.wait(600); ok('and stop', await page.getByRole('button', { name: 'No', exact: true }).isVisible());
    await page.getByRole('button', { name: 'Change name or room' }).click(); await page.getByLabel('Name', { exact: true }).fill('Reading lamp'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await t.wait();
    ok('it can be renamed', await page.getByRole('switch', { name: 'Power, Reading lamp' }).isVisible());
    await page.getByRole('switch', { name: 'Power, Ceiling' }).focus(); await page.keyboard.press('Space'); await t.wait(); ok('works from the keyboard', (await t.level('Ceiling')) === 'Off', await t.level('Ceiling'));
    ok('details: no errors', !t.errors.length, t.errors); await t.close();
    };
    /** The finer controls, side by side with the rest: together they take too long. */
    const finer = async () => {
    const t = await open(DESK), { page } = t; await page.getByRole('button', { name: 'Colour and options, Floor lamp' }).click(); await page.getByRole('tab', { name: 'More' }).click(); await t.wait(); await page.getByRole('button', { name: 'Change name or room' }).click(); await page.getByLabel('Name', { exact: true }).fill('Reading lamp'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await t.wait();
    const row = () => page.locator('.rounded-2xl', { has: page.getByRole('switch', { name: 'Power, Reading lamp' }) }).first();
    await page.getByRole('tab', { name: 'White' }).click(); await page.getByRole('switch', { name: 'Warm dimming, Reading lamp' }).click(); await t.wait(); ok('warm dimming can be switched on', (await page.getByRole('switch', { name: 'Warm dimming, Reading lamp' }).getAttribute('aria-checked')) === 'true'); await page.getByRole('tab', { name: 'More' }).click(); await t.wait(); ok('says what the wall switch does', /Switched on\s+Warm white, 2700 K, 60%\s+Off and on again quickly\s+Cozy, 40%\s+After a power cut\s+same as switched on\s+Fades\s+0.5 s on, 0.5 s off/.test(await row().innerText()), await row().innerText()); await page.getByRole('button', { name: 'Make the room match' }).click(); await t.wait(); ok('the room can match one light', /living room is like Reading lamp/.test(await t.message()), await t.message()); await t.undo(); await check(page, 'the More tab');
    await page.getByRole('tab', { name: 'Colour' }).click(); await page.getByRole('button', { name: 'Exact colour' }).click(); await t.wait(); await page.getByLabel('Colour code').fill('#3366ff'); await page.getByLabel('Colour code').press('Enter'); await t.wait(); await shot(page, 'exact'); const exactly = await t.message(); ok('an exact colour', /Reading lamp: #3366ff/.test(exactly) && (await page.getByLabel('Strength, Reading lamp').inputValue()) === '80', [await t.message(), await page.getByLabel('Strength, Reading lamp').inputValue()]); await check(page, 'exact colour');
    await page.getByLabel('Colour code').fill('blue'); await page.getByLabel('Colour code').press('Enter'); await t.wait(); ok('a wrong code says what to type', /like #ff8800/.test(await page.getByRole('alert').filter({ hasText: /./ }).innerText()) && (await page.getByLabel('Colour code').inputValue()) === 'blue'); await page.getByLabel('Colour code').fill('F80'); await page.getByLabel('Colour code').press('Enter'); await t.wait(); ok('a short code is fine', /#ff8800/.test(await t.message()) && !(await page.getByRole('alert').filter({ hasText: /./ }).count()), await t.message());
    await page.getByRole('slider', { name: 'Strength, Reading lamp' }).fill('0'); await t.wait(); await page.getByRole('slider', { name: 'Strength, Reading lamp' }).fill('60'); await t.wait(1000); ok('strength keeps the colour, even past white', await page.locator('.doing', { hasText: 'Orange' }).isVisible());
    await page.getByRole('button', { name: 'Purple', exact: true }).click(); await t.wait(); ok('one tap for a colour', /Reading lamp: Purple/.test(await t.message()), await t.message()); const again = page.getByRole('group', { name: 'Recent colours' }).getByRole('button', { name: /#3366ff/ }); await again.click(); await t.wait(); ok('recent colours are kept exactly', (await page.getByRole('slider', { name: 'Strength, Reading lamp' }).inputValue()) === '80' && (await page.getByLabel('Colour code').inputValue()) === '#3366ff', await page.getByLabel('Colour code').inputValue());
    { const list = page.getByRole('group', { name: 'Recent colours' }), many = await list.getByRole('button').count(); await shot(page, 'recent-colours'); await page.getByRole('button', { name: 'Clear recent colours' }).click(); await t.wait(); ok('recent colours can be cleared', !(await list.count())); await t.undo(); ok('and all come back', (await list.getByRole('button').count()) === many, many); }
    await page.getByRole('tab', { name: 'Scenes' }).click(); await page.getByRole('button', { name: 'Ocean' }).first().click(); await t.wait(); await page.getByLabel('Speed, Reading lamp').fill('150'); await t.wait(1000); ok('a speed is said and can be undone', /Reading lamp: speed 150%/.test(await t.message()), await t.message()); ok('says how a scene usually starts', await page.getByText('Ocean usually starts at 100% brightness, normal speed').isVisible()); await page.getByRole('button', { name: 'Reset Ocean' }).click(); await t.wait(); ok('and goes back to it', (await page.getByLabel('Speed, Reading lamp').inputValue()) === '100' && (await t.level('Reading lamp')) === '100%', await t.level('Reading lamp')); await page.getByLabel('Speed, Reading lamp').fill('150'); await t.wait(); await page.getByRole('button', { name: 'Always start like this' }).click(); await t.wait(600); await shot(page, 'scene-speed'); ok('a scene remembers how you like it', await page.getByRole('button', { name: 'Forget how I like it' }).isVisible()); await check(page, 'scene speed');
    await page.getByLabel('Speed, Reading lamp').fill('60'); await t.wait(1000); await page.getByRole('button', { name: 'Forget how I like it' }).click(); await t.wait(600); ok('forgetting also returns the light to normal', (await page.getByLabel('Speed, Reading lamp').inputValue()) === '100' && !(await page.getByRole('button', { name: 'Forget how I like it' }).count()), await page.getByLabel('Speed, Reading lamp').inputValue());
    await page.getByRole('button', { name: 'Edit Slow dusk' }).click(); await t.wait(); await page.getByRole('slider', { name: 'Time for each colour' }).press('End'); await t.wait(); ok('a colour can last ten minutes', await page.getByText('10 minutes', { exact: true }).isVisible()); await shot(page, 'scene-edit'); await check(page, 'editing a scene'); await page.getByRole('button', { name: 'Save and play' }).click(); await t.wait(800); ok('a scene of your own is edited and plays', (await page.getByRole('button', { name: 'Slow dusk', exact: true }).getAttribute('aria-pressed')) === 'true' && /Slow dusk/.test(await page.locator('.strip', { hasText: 'Reading lamp' }).innerText()), await t.message());
    ok('finer details: no errors', !t.errors.length, t.errors); await t.close();
    };
    const waking = async () => {
    const t = await open(DESK), { page } = t; await page.getByRole('link', { name: 'Routines' }).filter({ visible: true }).click(); await page.waitForSelector('h1:has-text("Routines")'); await t.wait(); await page.locator('li', { hasText: 'Pendant wakes' }).getByRole('button').first().click(); await t.wait(); await page.getByRole('button', { name: /Try/ }).click(); await t.wait(600); await page.getByRole('link', { name: 'Lights', exact: true }).filter({ visible: true }).click(); await page.waitForSelector('.strip'); await t.wait();
    await page.getByRole('button', { name: 'Colour and options, Pendant' }).click(); await t.wait(); await page.getByRole('tab', { name: 'More' }).click(); await t.wait(); ok('says a light is waking someone', await page.getByText('Waking, 1 min left').isVisible()); await page.getByRole('button', { name: 'Stop waking, Pendant' }).click(); await t.wait(600); ok('and can be told to stop', !(await page.getByText(/^Waking, /).count())); await t.close();

    };
    const small = async () => {
    // one light that can't go below 10%, and one that still needs its key
    const lamp = { key: 'wiz:a', name: 'Lamp', room: 'Study', driver: 'wiz', kind: 'bulb', online: true, color: true, tunableWhite: true, dimmable: true, effects: true, limits: { minDimming: 10, tempMin: 2700, tempMax: 6500 }, summary: { on: true, brightness: 50, mode: 'white', temp: 2700 } }, sent = [];
    const automation = { favourites: [], timers: [], scenes: [], place: null, daylight: { wake: '07:00', bed: '22:30', steps: [] }, holiday: { on: false } };
    const home = async (devices) => { const answer = still({ devices, automation }), s = await open(DESK, '/', (method, path, body) => { if (method === 'POST') sent.push(body); return answer(method, path); }); await s.page.waitForSelector('.window'); await s.wait(); return s; };
    const only = await home([lamp]), bar = only.page.getByRole('slider', { name: 'Brightness, Lamp' }), box = await only.page.locator('.strip').boundingBox(); ok('the only light starts open', await only.page.getByRole('tab', { name: 'White' }).isVisible()); ok('whites it can’t show are left out', !(await only.page.getByRole('button', { name: 'Candle' }).count()));
    const drag = async (f) => { await only.page.mouse.move(box.x + box.width / 2, box.y + 9); await only.page.mouse.down(); await only.page.mouse.move(box.x + box.width * f, box.y + 9, { steps: 5 }); await only.page.mouse.up(); await only.wait(); };
    await drag(0.06); ok('never dimmer than the light can go', (await only.level('Lamp')) === '10%' && sent.every((p) => !p.dimming || p.dimming >= 10), [await only.level('Lamp'), sent]); await bar.press('ArrowLeft'); await only.wait(1000); ok('one key below that is off', (await only.level('Lamp')) === 'Off', await only.level('Lamp')); await bar.press('ArrowRight'); await only.wait(1000); ok('and one up is on', (await only.level('Lamp')) === '10%', await only.level('Lamp')); await drag(-0.05); ok('the far left is off', (await only.level('Lamp')) === 'Off', await only.level('Lamp')); await only.close();
    const plug = await home([lamp, { ...lamp, key: 'wiz:plug', name: 'Fan', kind: 'plug', dimmable: false, color: false, tunableWhite: false, effects: false, ip: '192.168.1.77', signal: -70, summary: { on: true } }]); ok('a plug is on or off, never a percentage', (await plug.level('Fan')) === 'On', await plug.level('Fan')); ok('a plug looks like one', (await plug.page.locator('.strip', { hasText: 'Fan' }).locator('.words').first().locator('svg').count()) === 1 && !(await plug.page.locator('.strip', { hasText: 'Lamp' }).locator('svg').count())); await plug.page.getByRole('button', { name: 'Options, Fan' }).click(); await plug.wait(600); await plug.page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch {} })); await plug.page.waitForTimeout(80); ok('a plug has no tab bar or wall switch section', !(await plug.page.getByRole('tablist').count()) && !(await plug.page.getByLabel('Wall switch').count())); ok('a light says its brand, address and signal', await plug.page.getByText('WiZ · 192.168.1.77 · fair signal −70').isVisible()); await shot(plug.page, 'plug'); await check(plug.page, 'a plug'); await plug.close();
    const two = await home([lamp, { ...lamp, key: 'tuya:b', driver: 'tuya', name: 'Strip', online: false, needsKey: true, offline: 'This light needs its key first', summary: null }]); ok('a light without its key says where to add it', (await two.page.getByRole('link', { name: 'Add its key' }).getAttribute('href')).startsWith('/add?light=tuya') && await two.page.getByText('1 of 2 answering').isVisible()); await check(two.page, 'a light without its key'); await two.close();
    };
    const phone = async () => {
    const p = await open(PHONE), fits = async (name) => { const r = await p.page.evaluate(() => ({ wide: document.querySelector('#page').scrollWidth - innerWidth, small: [...document.querySelectorAll('main button, main a, main [role=tab], main .covered')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && !e.matches('.window') && (b.height < 40 || b.width < 40); }).map((e) => `${e.getAttribute('aria-label') ?? e.textContent} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`) })); ok(`phone, ${name}: fits, and big enough for a thumb`, r.wide <= 0 && !r.small.length, r); await shot(p.page, `phone-${name}`); };
    const under = await p.under(); ok('phone: says what comes next while lights are on', /Next: .* at \d/.test(under) && !/Tap a window/.test(under), under); ok('phone: lights can be added from here', await p.page.locator('main').getByRole('link', { name: 'Add lights' }).isVisible());
    await p.page.getByRole('button', { name: 'Colour and options, Floor lamp' }).tap(); await p.wait(800); await fits('white'); await p.page.getByRole('tab', { name: 'Colour' }).tap(); await p.wait(); await p.page.getByRole('button', { name: 'Mint' }).tap(); await p.page.getByRole('button', { name: 'Exact colour' }).tap(); await p.wait(); for (const c of ['#111111', '#222222', '#3366ff', '#884422', '#00ff88', '#aa00ff', '#ff0066']) { await p.page.getByLabel('Colour code').fill(c); await p.page.getByLabel('Colour code').press('Enter'); } await p.wait(); await fits('colour'); await check(p.page, 'phone, colour'); await p.page.getByRole('tab', { name: 'Scenes' }).tap(); await p.page.getByRole('button', { name: 'Ocean' }).first().tap(); await p.wait(); await fits('scenes'); await check(p.page, 'phone, scenes'); await p.close();
    };
    await Promise.all([desk(), finer(), waking(), small(), phone()]);
  },

  async titlebar() {
    const { page, wait, close } = await open(DESK), bar = page.locator('.title-bar'), press = (name) => bar.getByRole('button', { name, includeHidden: true }).click(), asked = () => page.evaluate(() => window.__windowAsked.join());
    await press('Minimise'); await press('Maximise'); await press('Close'); ok('title bar: minimises, maximises and closes', (await asked()) === 'minimize,toggle_maximize,close', await asked());
    await page.evaluate(() => { window.__big = true; window.__resized({ event: 'tauri://resize', id: 1, payload: { width: 1440, height: 932 } }); }); await wait(); ok('title bar: a maximised window offers to restore', await bar.getByRole('button', { name: 'Restore' }).isVisible());
    const at = await page.evaluate(() => ({ bar: document.querySelector('.title-bar').getBoundingClientRect().bottom, page: document.querySelector('#page').getBoundingClientRect().top, right: document.querySelector('.title-bar button:last-child').getBoundingClientRect().right })); ok('title bar: the page starts below it, and the X is in the corner', at.bar === at.page && at.right === 1440, at);
    await page.getByRole('link', { name: 'Settings' }).first().click(); await wait(); await page.keyboard.press('Escape'); await page.locator('#page').evaluate((e) => e.scrollTo(0, 300)); await wait(); await page.getByRole('link', { name: 'Routines' }).first().click(); await wait(); ok('a new page starts at its top', (await page.locator('#page').evaluate((e) => e.scrollTop)) === 0);
    await page.keyboard.press('?'); await wait(); if (await page.getByRole('dialog').count()) { await press('Minimise'); await wait(); ok('title bar: works while a dialog is open, which stays', (await asked()).endsWith('close,minimize') && (await page.getByRole('dialog').isVisible()), await asked()); } else ok('title bar: a dialog to try it with', false);
    await close();
  },

  async phone() {
    const t = await open(PHONE), { page } = t, y = (await t.plot()).y; await shot(page, 'phone');
    ok('phone: nothing sticks out', await page.evaluate(() => document.querySelector('#page').scrollWidth <= innerWidth));
    const above = await page.evaluate(() => { const end = document.querySelector('nav[aria-label="Main, bottom"]').getBoundingClientRect().top; return [...document.querySelectorAll('.strip')].filter((s) => s.getBoundingClientRect().bottom <= end).length; });
    ok('phone: two or more sliders on the first screen', above >= 2, above);
    const small = await page.evaluate(() => [...document.querySelectorAll('button, a, [role=switch]')].filter((e) => { const r = e.getBoundingClientRect(), grow = e.classList.contains('window') ? 16 : 0; return r.width && !e.matches('a[href="#main"], header a, .title-bar *') && (r.height + grow < 40 || r.width + grow < 40); }).map((e) => `${e.getAttribute('aria-label') ?? e.textContent} ${Math.round(e.getBoundingClientRect().height)}`));
    ok('phone: everything is big enough for a thumb', !small.length, small);
    await t.lookAt(5.42); ok('phone: the timeline stays put', (await t.plot()).y === y, [(await t.plot()).y, y]);
    const peekFit = await page.evaluate(() => ({ overflow: document.querySelector('#page').scrollWidth - innerWidth, dimmerW: Math.round(document.querySelector('[aria-label="Brightness, Living room"]')?.getBoundingClientRect().width ?? 0) }));
    ok('phone, planning: nothing clips and room dimmer stays wide', peekFit.overflow <= 0 && peekFit.dimmerW >= 100, peekFit);
    const back = page.getByRole('button', { name: 'Back to now' }).filter({ visible: true });
    ok('phone: back to now is within reach', (await back.boundingBox()).y > 650); await shot(page, 'phone-planning'); await check(page, 'phone, planning');
    await back.tap(); await t.wait(); ok('phone: and returns', (await t.h1()) === 'Four lights on', await t.h1());
    ok('phone: no errors', !t.errors.length, t.errors); await t.close();
  },

  async pages() {
    const t = await open(DESK); await check(t.page, 'lights');
    for (const p of ['Routines', 'Settings']) { await t.page.getByRole('link', { name: p }).filter({ visible: true }).click(); await t.wait(); await check(t.page, p.toLowerCase()); }
    await t.close();
    const w = await open(DESK, '/'); await shot(w.page, 'welcome'); await check(w.page, 'welcome'); ok('the first start offers to connect', await w.page.getByRole('button', { name: 'Connect to my lights' }).isVisible());
    await w.page.getByRole('button', { name: 'Try the demo home' }).click(); await w.page.waitForSelector('.window'); await w.wait(); await w.page.getByRole('button', { name: 'Leave the demo' }).click(); await w.wait(); ok('the demo can be tried, and left again', await w.page.getByRole('button', { name: 'Connect to my lights' }).isVisible());
    await w.close();
  },

  routines: () => Promise.all([basicRoutines(), moreRoutines(), routinesAtHome(), routinesOnPhone()]),

  async settings() {
    const others = Promise.all([phone(), adding()]); others.catch(() => {}); const t = await open(DESK), { page } = t; await page.getByRole('link', { name: 'Settings' }).filter({ visible: true }).click(); await page.waitForSelector('h1:has-text("Settings")'); await t.wait(600); await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch {} })); await page.waitForTimeout(80); await shot(page, 'settings');
    const name = page.getByLabel('Name of Floor lamp'); await name.fill('Reading lamp'); await name.press('Enter'); await t.wait(); ok('settings: a name is edited in place', await page.getByLabel('Name of Reading lamp').isVisible());
    const own = page.getByLabel('Name of your home'); await own.fill('Hill Cottage'); await own.press('Enter'); await t.wait(); ok('settings: the home has a name', /^Hill Cottage/.test(await page.title()) && await page.locator('header').getByText('Hill Cottage').isVisible(), await page.title());
    await page.getByRole('button', { name: 'Edit Slow dusk' }).click(); await t.wait(); await page.getByLabel('Name', { exact: true }).fill('Late dusk'); await page.getByRole('button', { name: 'Save scene' }).click(); await t.wait(600); ok('settings: a scene can be edited', await page.getByRole('button', { name: 'Edit Late dusk' }).isVisible() && !(await page.getByRole('button', { name: 'Edit Slow dusk' }).count())); await page.getByRole('button', { name: 'Edit Late dusk' }).click(); await t.wait(); await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click(); await t.wait(600); const noScene = !(await page.getByRole('button', { name: 'Edit Late dusk' }).count()) && !(await page.getByRole('dialog').count()); await t.undo(); await t.wait(600); ok('settings: a scene can be deleted while editing it, and comes back', noScene && await page.getByRole('button', { name: 'Edit Late dusk' }).isVisible());
    await page.getByRole('button', { name: 'Delete Movie' }).click(); await t.wait(); const gone = !(await page.getByLabel('Name of the look Movie').count()); await t.undo(); ok('settings: deleting a look can be undone', gone && (await page.getByLabel('Name of the look Movie').count()) === 1);
    await page.getByRole('button', { name: 'Download a backup' }).click(); await t.wait(600); const backup = await page.evaluate(() => window.__saved); ok('settings: a backup is saved', /Backup saved/.test(await t.message()) && /bulbhouse-backup/.test(backup), await t.message()); await page.getByRole('button', { name: 'Remove it' }).first().click(); await t.wait(); ok('settings: the location can be removed', await page.getByRole('button', { name: 'Use my location' }).isVisible());
    const typed = page.getByLabel('Or type latitude and longitude'); await typed.fill('somewhere'); await typed.press('Enter'); await t.wait(); ok('settings: a place that isn’t one is explained', await page.getByText('Two numbers with a comma').isVisible()); await typed.fill('51.5° N, 0.12° W'); await typed.press('Enter'); await t.wait(600); ok('settings: a location typed as maps show it', await page.getByText('51.5° N, 0.1° W').isVisible());
    await page.getByRole('button', { name: 'Change it' }).click(); await t.wait(); await typed.fill('-33.9, 151.2'); await typed.press('Enter'); await t.wait(600); const moved = await page.getByText('33.9° S, 151.2° E').isVisible(); await t.undo(); ok('settings: the location can be changed, and back', moved && await page.getByText('51.5° N, 0.1° W').isVisible());
    const names = () => page.getByLabel(/^Name of (?!your|the look)/).evaluateAll((l) => l.map((e) => e.value)), had = await names(); await page.getByRole('button', { name: 'Delete Ceiling', exact: true }).click(); await t.wait(); const without = await names(); await t.undo(); ok('settings: a removed light comes back in its place', without.length === had.length - 1 && String(await names()) === String(had), [had, without, await names()]);
    await page.getByRole('button', { name: 'Forget all lights' }).click(); await t.wait(); await page.getByRole('button', { name: 'Forget all', exact: true }).click(); await t.wait(600); const none = await page.getByText('No lights yet.').isVisible(), looks = await page.getByLabel(/^Name of the look/).count(); await t.undo(); ok('settings: all lights go and come back, looks stay', none && looks === 4 && String(await names()) === String(had), [none, looks, await names()]);
    await page.getByRole('button', { name: 'Use Dinner' }).click(); await t.wait(); ok('settings: a look can be used from here', /Dinner is on/.test(await t.message()), await t.message()); await page.getByRole('button', { name: 'Update to now, Evening' }).click(); await t.wait(); const kept = /Evening now looks like/.test(await t.message()); await t.undo(); ok('settings: saving over a look can be undone', kept && !/Unknown|didn’t|needs/.test(await t.message()), await t.message());
    ok('settings: address and signal are shown', await page.getByText('192.168.1.21 · strong signal −48 dBm').isVisible());
    await page.getByRole('button', { name: 'Show how' }).click(); await t.wait(); const key = page.getByLabel('Signing key', { exact: true }); ok('settings: a key is typed unseen', (await key.getAttribute('type')) === 'password'); await key.fill('nonsense'); await key.press('Enter'); await t.wait(); ok('settings: nonsense is not a key', /isn’t a signing key/.test(await t.message()), await t.message());
    await page.getByLabel('Choose the exported file').setInputFiles({ name: 'home.json', mimeType: 'application/json', buffer: Buffer.from('{"home":{"id":1,"udp_signing_key" : "0123456789ABCDEF0123456789abcdef"}}') }); await t.wait(600); ok('settings: the key is found in the exported file', /key saved/.test(await t.message()) && await page.getByLabel('New key, replaces the saved one').isVisible(), await t.message());
    const restore = page.getByLabel('Restore from a file'); await restore.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) }); await page.getByRole('dialog').waitFor(); await t.wait(); const asks = await page.getByRole('dialog').innerText(); ok('settings: a backup says what is in it first', /January/.test(asks) && /3 routines, 4 looks, 1 scene and the names of 6 lights/.test(asks), asks); await shot(page, 'restore'); await page.getByRole('button', { name: 'Restore', exact: true }).click(); await page.waitForFunction(() => /Brought back/.test(document.body.innerText)).catch(() => {}); await t.wait(); ok('settings: a backup comes back', /Brought back 3 routines, 4 looks and 1 scene/.test(await t.message()), await t.message()); await restore.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('nope') }); await t.wait(); ok('settings: a wrong file is refused', /not a Bulbhouse backup/.test(await t.message()), await t.message());
    if (shots) await unrolled(page, () => page.screenshot({ path: `${shots}/settings-full.png`, fullPage: true })); await check(page, 'settings, all open');
    ok('settings: no errors', !t.errors.length, t.errors); await t.close(); await others;
    async function adding() {
    const t = await open(DESK), { page } = t; await page.getByRole('link', { name: 'Settings' }).filter({ visible: true }).click(); await page.getByRole('link', { name: 'Add lights' }).click(); await page.waitForSelector('h1:has-text("Add lights")'); await t.wait(); await page.getByRole('button', { name: /^WiZ/ }).click(); await t.wait(); await shot(page, 'add'); const look = page.getByRole('button', { name: /Look/ }); await look.click(); await t.wait(1600); ok('adding: a lost light is not a new one, and there is help', /No new WiZ lights[^]*2\.4 GHz[^]*client isolation/.test(await page.locator('main').innerText())); await check(page, 'nothing found');
    await look.click(); await t.wait(1600); await page.getByLabel('Name', { exact: true }).fill('Hall lamp'); await page.getByLabel('Room', { exact: true }).fill('Hallway'); await t.wait(); await shot(page, 'add-found'); await check(page, 'naming a new light'); await page.getByRole('link', { name: 'Done' }).click(); await t.wait(800); ok('adding: the new light has its own window', (await page.locator('.window').count()) === 4 && (await page.locator('.strip', { hasText: 'Hall lamp' }).count()) === 1);
    ok('adding in the demo: no errors', !t.errors.length, t.errors); await t.close();
    }
    /** A home of its own, in a narrow window: a Tuya light with a wrong key, a Hue Bridge that is there already. */
    async function phone() {
    const asked = [], base = { ...INFO, wifi: 'Maple', dataFile: 'C:\\Users\\someone\\AppData\\Roaming\\org.bulbhouse.app\\bulbs.json', home: 'Maple House', autostart: true };
    const tuya = { key: 'tuya:bf12345678abcdefghij', name: 'Desk lamp', room: '', driver: 'tuya', kind: 'bulb', online: false, needsKey: true, offline: 'This light needs its key first', summary: null, ip: '192.168.1.40' }, hue = (n) => ({ key: `hue:aa:${n}`, name: `Hue ${n}`, room: '', driver: 'hue', kind: 'bulb', online: true, ip: '192.168.1.50', summary: { on: true, brightness: 50, mode: 'white', temp: 2700 } });
    let devices = [tuya, { ...hue(1), key: 'wiz:aabbccddeeff', name: 'Hall', room: 'Hallway', driver: 'wiz', ip: '192.168.1.44', online: false, offline: 'Not answering' }, hue(1)], bridges = [{ driver: 'hue', ip: '192.168.1.50', saved: true }], pressed = false; const at = { wake: '07:00', bed: '22:30', dayTemp: 5000, dayDimming: 100, nightTemp: 2200, nightDimming: 20, custom: false, steps: [] };
    const reply = (method, path, body) => { asked.push([method, path, body]); switch (path) {
      case 'ping': return base; case 'scenes': return []; case 'history': return {}; case 'devices': return devices; case 'scan': return body.driver === 'hue' ? bridges : [];
      case 'automation': return { favourites: [], scenes: [], timers: [{ id: '1', name: '', enabled: true, target: 'all', action: { type: 'on' }, when: { type: 'weekly', sun: 'sunset', offset: 0, days: [1] }, next: null }], place: { lat: 51.5, lon: -0.1 }, daylight: at, holiday: { on: false, from: '18:30', to: '23:00' } };
      case 'discover': if (!devices.some((d) => d.key === 'hue:aa:2')) devices = [...devices, hue(2)]; return devices;
      case 'tuya': { const good = body.key === 'goodgoodgoodgood', d = { ...tuya, name: body.name, needsKey: undefined, online: good, offline: good ? undefined : 'The light didn’t accept its key.', summary: good ? { on: true, brightness: 50, mode: 'white', temp: 2700 } : null }; devices = devices.map((x) => (x.key === d.key ? d : x)); return d; }
      case 'hue': if (!pressed) { pressed = true; throw Object.assign(new Error('Press the button'), { status: 409 }); } devices = [...devices, hue(3)]; return [hue(3)]; default: return {};
    } };
    const p = await open(PHONE, '/settings', reply), q = p.page, small = () => q.evaluate(() => ({ wide: document.querySelector('#page').scrollWidth - innerWidth, small: [...document.querySelectorAll('main :is(a, button, input, select)')].filter((e) => e.checkVisibility() && !e.matches('.sr-only, [aria-hidden], p a, li span a')).map((e) => [e.getAttribute('aria-label') ?? e.textContent, Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 40) }));
    const fits = async (name) => { const f = await small(); ok(`${name} on a phone: fits, and easy to hit`, f.wide <= 0 && !f.small.length, f); await check(q, `${name} on a phone`); if (shots) await q.screenshot({ path: `${shots}/phone-${name}.png`, fullPage: true }); };
    await q.waitForSelector('h1:has-text("Settings")'); await p.wait(); await q.getByRole('button', { name: 'Show how' }).click(); await q.getByRole('button', { name: 'Change it' }).click(); await p.wait(); await fits('settings');
    const main = () => q.locator('main').innerText(); ok('settings: says where it runs and what it keeps', /runs on this computer, on the Wi-Fi Maple/.test(await main()) && /Lights saved\s+3/.test(await main()) && /org\.bulbhouse\.app/.test(await main()), await main()); ok('settings: a location in use can’t be removed, only changed', !(await q.getByRole('button', { name: 'Remove it' }).count()));
    await q.getByRole('link', { name: 'Enter its key' }).tap(); await q.waitForSelector('h1:has-text("Add lights")'); await p.wait(600); const secret = q.getByLabel(/^Local key/); ok('adding: a light without a key opens at its key', await secret.isVisible() && (await q.getByLabel('Name', { exact: true }).inputValue()) === 'Desk lamp'); await fits('add-key');
    await secret.fill('badbadbadbadbadb'); await q.getByRole('button', { name: 'Add it' }).tap(); await p.wait(800); ok('adding: a wrong key is not a success', /saved, but it isn’t answering[^]*accept its key/.test(await main()) && !/Found one|answered/.test(await main()), await main()); ok('adding: wrong key label is honest', !/keep the saved one/i.test(await main()), await main()); await fits('add-silent');
    await q.getByLabel('Address', { exact: true }).fill('192.168.1.41'); await q.getByLabel('Version').selectOption('3.4'); await secret.fill('goodgoodgoodgood'); await q.getByRole('button', { name: 'Try again' }).tap(); await p.wait(800); const sent = asked.findLast(([, x]) => x === 'tuya')[2]; ok('adding: address and version can be corrected, and then it answers', /Desk lamp answered/.test(await main()) && sent.ip === '192.168.1.41' && sent.version === '3.4' && sent.id === 'bf12345678abcdefghij', sent);
    await q.getByRole('button', { name: 'Add more' }).tap(); await p.wait(); await q.getByRole('button', { name: /^Philips Hue/ }).tap(); await p.wait(); const seek = q.getByRole('button', { name: /^(Find my Hue Bridge|Look again)$/ }); await seek.tap(); await p.wait(800); ok('adding: a bridge that is connected already brings its new lights', /Found one new light/.test(await main()) && (await q.getByLabel('Name', { exact: true }).inputValue()) === 'Hue 2', await main());
    await q.getByRole('button', { name: 'Add more' }).tap(); await p.wait(); if (!(await seek.count())) { await q.getByRole('button', { name: /^Philips Hue/ }).tap(); await p.wait(); } bridges = []; await seek.tap(); await p.wait(800); ok('adding: without a bridge there is help, and its address can be typed', /No Hue Bridge answered[^]*Windows Firewall/.test(await main()), await main()); await fits('add-hue');
    const ip = q.getByLabel('Address of the Hue Bridge'); await ip.fill('8.8.8.8'); await ip.press('Enter'); await p.wait(); const wrong = /looks like 192/.test(await main()); await ip.fill('192.168.1.51'); await ip.press('Enter'); await p.wait(); const press = /Press the round button/.test(await main()); await p.wait(2600); ok('adding: a typed bridge is paired once its button is pressed', wrong && press && /Found one new light/.test(await main()), await main()); ok('adding: no errors', !p.errors.filter((e) => !/409|ERR_FAILED/.test(e)).length, p.errors); await p.close();
    }
  },

  /** Homes of every size. */
  /** The same screens in the Android app. Kotlin's part (the screen's edges, the bars, leaving) is written here. */
  async android() {
    const ANDROID = { ...PHONE, userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36' }, context = await browser.newContext(ANDROID), page = await context.newPage(), errors = [];
    page.setDefaultTimeout(5000); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const devices = [{ key: 'wiz:a', name: 'Lamp', room: 'Hall', driver: 'wiz', kind: 'bulb', online: true, dimmable: true, tunableWhite: true, color: true, summary: { on: true, brightness: 50, mode: 'white', temp: 2700 } }];
    await inApp(page, still({ ping: { ...INFO, dataFile: '/data/user/0/org.bulbhouse.app/bulbs.json' }, devices, automation: { favourites: [], scenes: [], timers: [], place: null, daylight: baseDay, holiday: { on: false, from: '18:30', to: '23:00' } } }));
    await page.addInitScript(() => {
      window.__phone = []; window.BulbhousePhone = { edges: () => '40,0,24,0,0', bars: (light) => window.__phone.push(light ? 'light' : 'dark'), leave: () => window.__phone.push('left') };
      const { invoke } = window.__TAURI_INTERNALS__; window.__TAURI_INTERNALS__.invoke = async (name, data) => { if (name === 'plugin:app|register_listener') { window.__back = data.handler; return null; } return invoke(name, data); };
    });
    await page.goto(URL); await page.locator('.window').waitFor();
    const told = () => page.evaluate(() => window.__phone.join()), has = (text) => page.locator('main').innerText().then((x) => x.includes(text)), go = (name) => page.getByRole('link', { name }).filter({ visible: true }).tap().then(() => page.waitForSelector(`h1:has-text("${name}")`));
    const back = () => page.evaluate(() => { const c = window.__back; (c.onmessage ?? c)({ canGoBack: history.length > 1 }); });
    const at = await page.evaluate(() => ({ bar: document.querySelectorAll('.title-bar').length, top: document.querySelector('#page').getBoundingClientRect().top, foot: parseFloat(getComputedStyle(document.querySelector('nav[aria-label="Main, bottom"]')).paddingBottom) }));
    ok('android: no title bar, and clear of the phone’s own bars', at.bar === 0 && at.top === 40 && at.foot === 24, at); ok('android: the phone’s bars match the dark page', (await told()) === 'dark', await told()); await shot(page, 'android');
    await page.evaluate(() => dispatchEvent(new CustomEvent('bulbhouse:edges', { detail: '40,0,0,0,300' }))); ok('android: with the keyboard open the menu makes room', !(await page.locator('footer').isVisible()) && (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--foot'))) === '0px'); await page.evaluate(() => dispatchEvent(new CustomEvent('bulbhouse:edges', { detail: '40,0,24,0,0' })));
    await go('Routines'); ok('android: says that routines need the app on the screen', await has('only while Bulbhouse is open on the screen'));
    await go('Settings'); ok('android: speaks of this phone, not of a computer', await has('runs on this phone') && !/computer|minimise|Keyboard shortcuts|Open folder|Copy path|\/data\/user/i.test(await page.locator('main').innerText())); await shot(page, 'android-settings');
    await page.getByRole('button', { name: 'Start over' }).tap(); await page.getByRole('dialog').waitFor(); const where = page.url(); await back(); await page.getByRole('dialog').waitFor({ state: 'detached' }); ok('android: Back closes a dialog first', page.url() === where);
    await back(); await page.waitForSelector('h1:has-text("Routines")'); await back(); await page.locator('.window').waitFor(); ok('android: then it goes back a page', !(await told()).includes('left')); await back(); ok('android: and from the lights it leaves the app', (await told()).endsWith('left'), await told());
    ok('android: no errors', !errors.length, errors); await context.close();
  },

  async homes() {
    const names = ['Living room', 'Bedroom', 'Kitchen', 'Bathroom', 'Hallway', 'Study', 'Guest room', 'Dining room', 'Garage', 'Balcony', 'Nursery', 'Attic', 'Cellar'];
    const light = (room, i, k) => ({ key: `wiz:${i}-${k}`, name: `${room} ${k + 1}`, room, driver: 'wiz', kind: 'bulb', online: true, color: true, tunableWhite: true, dimmable: true, effects: true, summary: { on: (i + k) % 3 !== 0, brightness: 30 + ((i * 17 + k * 23) % 70), mode: 'white', temp: 2200 + ((i * 700) % 4000) } });
    await Promise.all([1, 5, 13].map(async (n) => {
      const devices = names.slice(0, n).flatMap((room, i) => Array.from({ length: [4, 2, 3, 1][i % 4] }, (_, k) => light(room, i, k)));
      const t = await open(DESK, '/', still({ devices, automation: { favourites: [], timers: [], scenes: [], daylight: { wake: '07:00', bed: '22:30', steps: [] }, holiday: { on: false } } })); await t.page.waitForSelector('.window'); await t.wait();
      const w = await t.page.locator('.window').evaluateAll((list) => { const r = list.map((e) => e.getBoundingClientRect()); return { count: r.length, height: Math.round(Math.min(...r.map((x) => x.height))), clash: r.some((a, i) => r.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)) }; });
      ok(`${n} rooms: a window each, none overlapping`, w.count === Math.min(12, n) && !w.clash, w); ok(`${n} rooms: windows still easy to hit`, w.height + 16 >= 40, w.height);
      const fit = await t.page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), house = r('.window').top && document.querySelector('.window').parentElement.getBoundingClientRect(), tl = r('section[aria-label="The hours ahead"]'); return { houseBelowTitle: Math.round(house.top - r('h1 + p, :has(> h1) + p').bottom), houseAboveGround: Math.round(tl.top - house.bottom) }; });
      ok(`${n} rooms: the house stands between the title and the ground`, fit.houseBelowTitle > 0 && fit.houseAboveGround >= -2, fit);
      if (n > 12) {
        ok('13 rooms: says how many more are in the list', await t.page.getByText('+1 more room in the list').isVisible());
        await t.page.evaluate(() => document.querySelector('#page').scrollBy(0, 260)); await t.wait(100);
        const hit = await t.page.evaluate(() => {
          const tl = document.querySelector('section[aria-label="The hours ahead"]');
          const r = tl.getBoundingClientRect();
          const el = document.elementFromPoint(r.left + r.width * 0.55, r.top + r.height * 0.5);
          return !!el && !el.closest('.strip');
        });
        ok('13 rooms: scrolled strips stay behind the timeline', hit);
      }
      await shot(t.page, `rooms-${n}`); await t.close();
    }));
  },

  async auditLooks() {
    // Light mode contrast, select chevron, ::selection, and axe checks
    const lc = await browser.newContext({ ...DESK, colorScheme: 'light' }), lpErrors = [];
    await lc.addInitScript(() => localStorage.setItem('bulbhouse.theme', 'light'));
    const lp = await lc.newPage(); lp.setDefaultTimeout(5000);
    lp.on('pageerror', (e) => lpErrors.push(e.message)); lp.on('console', (m) => { if (m.type() === 'error') lpErrors.push(m.text()); });
    await lp.clock.install({ time: new Date(2027, 0, 4, 12, 0) });
    await lp.goto(`${URL}/?demo`); await lp.waitForSelector('.strip'); await lp.waitForTimeout(700);
    const sel = await lp.evaluate(() => getComputedStyle(document.body, '::selection').color);
    ok('light mode: selection text is dark', sel === 'rgb(13, 29, 23)', sel);
    await check(lp, 'light mode lights');
    await lp.getByRole('link', { name: 'Routines' }).filter({ visible: true }).click(); await lp.waitForSelector('h1:has-text("Routines")'); await lp.waitForTimeout(500);
    await lp.keyboard.press('t'); await lp.waitForTimeout(300);
    ok('routines: pressing T does not enter planning mode', !(await lp.locator('.peek').count()));
    await lp.getByRole('button', { name: 'New routine' }).click(); await lp.waitForTimeout(500);
    const arrow = await lp.locator('select.field').first().evaluate((e) => getComputedStyle(e).backgroundImage);
    ok('light mode: select arrow uses dark stroke', arrow.includes('%23465c50'), arrow);
    await check(lp, 'light mode routines');
    await lp.getByRole('link', { name: 'Settings' }).filter({ visible: true }).click(); await lp.waitForSelector('h1:has-text("Settings")'); await lp.waitForTimeout(500);
    await check(lp, 'light mode settings');
    ok('light mode audit: no errors', !lpErrors.length, lpErrors);
    await lc.close();

    // Short laptop viewports: house must not overlap the timeline
    for (const [w, h] of [[1280, 720], [1366, 768]]) {
      const t = await open({ locale: LOCALE, viewport: { width: w, height: h } });
      const fit = await t.page.evaluate(() => {
        const house = document.querySelector('.window').parentElement.getBoundingClientRect();
        const tl = document.querySelector('section[aria-label="The hours ahead"]').getBoundingClientRect();
        const room = document.querySelector('section[aria-label="Living room"] h2 span.truncate');
        return { houseBottom: Math.round(house.bottom), timelineTop: Math.round(tl.top), roomTruncated: room ? room.scrollWidth > room.clientWidth + 1 : false };
      });
      ok(`${w}x${h}: house clears timeline and room name fits`, fit.houseBottom <= fit.timelineTop + 1 && !fit.roomTruncated, fit);
      await shot(t.page, `laptop-${w}x${h}`);
      await t.close();
    }

    // Clearing colour code reverts instead of raising an error
    const t = await open(DESK), { page } = t;
    await page.getByRole('button', { name: 'Colour and options, Shelf strip' }).click(); await t.wait();
    await page.getByRole('button', { name: 'Exact colour' }).click(); await t.wait();
    const code = page.getByLabel('Colour code'); const initial = await code.inputValue();
    await code.fill(''); await code.blur(); await t.wait();
    ok('colour code: clearing reverts without error', (await code.inputValue()) === initial && !(await page.locator('label + [role="alert"]').count()), [await code.inputValue(), initial]);
    await t.close();

    // Phone strip at 38% does not truncate "Floor lamp"
    const p = await open(PHONE);
    await p.page.getByRole('slider', { name: 'Brightness, Floor lamp' }).fill('38'); await p.wait(400);
    const trunc = await p.page.locator('.strip', { hasText: 'Floor lamp' }).locator('.name').first().evaluate((e) => ({ cw: Math.round(e.clientWidth), sw: Math.round(e.scrollWidth) }));
    ok('phone strip at 38%: Floor lamp is not truncated', trunc.sw <= trunc.cw + 1, trunc);
    await shot(p.page, 'phone-strip-38');
    await p.close();

    // External theme-init script loads with 200 and applies theme + color-scheme (no inline <script> for Tauri CSP)
    const csp = await open(DESK);
    const themeRes = await csp.page.evaluate(async () => ({
      inlineScripts: document.querySelectorAll('script:not([src])').length,
      scriptOk: (await fetch('/theme-init.js')).ok,
      dataTheme: document.documentElement.dataset.theme,
      metaScheme: document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
    }));
    ok('external theme-init.js loads and sets theme without inline script', themeRes.inlineScripts === 0 && themeRes.scriptOk && !!themeRes.dataTheme && themeRes.dataTheme === themeRes.metaScheme, themeRes);
    ok('csp check: no errors', !csp.errors.length, csp.errors);
    await csp.close();

  },

  async auditForms() {
    // 24h DayCurve ends at 24:00, TimeInput waits for blur, Bar mid-drag pause does not commit early, and setAway reverts rejected edits
    const dayCalls = [];
    const lamp = { key: 'wiz:a', name: 'Lamp', room: 'Hall', driver: 'wiz', kind: 'bulb', online: true, dimmable: true, tunableWhite: true, color: true, summary: { on: true, brightness: 50, mode: 'white', temp: 2700 } };
    const missedAt = new Date(2027, 0, 4, 6, 40).getTime();
    const dayHome = (method, path, body) => {
      if (path === 'ping') return INFO;
      if (path === 'scenes') return [];
      if (path === 'history') return {};
      if (path === 'devices') return [lamp];
      if (path === 'daynight' && method === 'PUT') { dayCalls.push(body); return { ...baseDay, ...body }; }
      if (path === 'holiday' && method === 'PUT') throw new Error('Leave at least an hour between start and end');
      if (path === 'automation') return {
        favourites: [{ id: 'f1', name: 'Warm', states: { 'wiz:a': { state: true, dimming: 50, temp: 2700 } } }],
        scenes: [], place: null, daylight: baseDay, holiday: { on: false, from: '18:30', to: '23:00' },
        timers: [
          { id: 'm1', name: 'Missed one', enabled: true, target: 'all', action: { type: 'on' }, when: { type: 'weekly', time: '06:40', days: [1, 2, 3, 4, 5] }, next: new Date(2027, 0, 5, 6, 40).getTime(), missed: missedAt },
          { id: 'c1', name: 'Named set', enabled: true, target: 'wiz:a', action: { type: 'set', dimming: 30 }, when: { type: 'once', at: new Date(2027, 0, 4, 22, 0).getTime() }, next: new Date(2027, 0, 4, 22, 0).getTime() },
          { id: 'c2', name: '', enabled: true, target: 'wiz:a', action: { type: 'set', dimming: 35, ifOn: true }, when: { type: 'once', at: new Date(2027, 0, 4, 22, 10).getTime() }, next: new Date(2027, 0, 4, 22, 10).getTime() },
          { id: 'c3', name: '', enabled: true, target: 'wiz:a', action: { type: 'set', dimming: 40 }, when: { type: 'once', at: new Date(2027, 0, 9, 22, 0).getTime() }, next: new Date(2027, 0, 9, 22, 0).getTime() },
        ],
      };
      if (path === 'favourites/f1' && method === 'PATCH') throw new Error('Look rename rejected');
      if (path === 'favourites' && method === 'POST') throw new Error('Limit reached');
      return {};
    };
    const r = await open(DESK, '/routines', dayHome);
    await r.page.waitForSelector('h1:has-text("Routines")'); await r.wait();
    const wakeInput = r.page.getByLabel('Wake up');
    const wakeVal = await wakeInput.inputValue();
    const endLabel = await r.page.locator('section[aria-label="Follow the day"] .tabular-nums span').last().innerText();
    ok('24h TimeInput and DayCurve end label stay consistent', wakeVal === '07:00' && endLabel === '24:00', [wakeVal, endLabel]);
    await wakeInput.fill('123'); await r.wait(100);
    ok('TimeInput does not commit mid-typing', dayCalls.length === 0, dayCalls.length);
    await wakeInput.press('Escape'); await r.wait(100);
    const awayFrom = r.page.getByLabel('From', { exact: true });
    await awayFrom.fill('22:30'); await awayFrom.blur(); await r.wait(400);
    ok('rejected Vacation time reverts on blur', (await awayFrom.inputValue()) === '18:30', await awayFrom.inputValue());
    const missBtns = await r.page.locator('main button', { hasText: /^(Run now|Dismiss)$/ }).evaluateAll((list) => list.map((b) => Math.round(b.getBoundingClientRect().height)));
    ok('missed routine buttons are at least 40px tall', missBtns.length === 2 && missBtns.every((h) => h >= 40), missBtns);
    ok('custom set routines are not offered in Clear tonight plans', !(await r.page.getByRole('button', { name: /Clear tonight/ }).count()));
    const daySlider = r.page.getByRole('slider', { name: 'Day brightness' });
    await daySlider.scrollIntoViewIfNeeded();
    const dayBar = await daySlider.boundingBox();
    await r.page.mouse.move(dayBar.x + dayBar.width * 0.8, dayBar.y + dayBar.height / 2);
    await r.page.mouse.down();
    await r.page.mouse.move(dayBar.x + dayBar.width * 0.4, dayBar.y + dayBar.height / 2, { steps: 4 });
    await r.page.waitForTimeout(650);
    const midCalls = dayCalls.length;
    await r.page.mouse.up();
    await r.wait();
    ok('Bar does not commit mid-drag while pointer is held', midCalls === 0 && dayCalls.length === 1, [midCalls, dayCalls.length]);
    ok('routines audit: no errors', !r.errors.length, r.errors);
    await r.close();

    // LookLine rename failure reverts input + shows toast; SaveLook failure keeps dialog open + shows toast
    const sf = await open(DESK, '/settings', dayHome);
    await sf.page.waitForSelector('h1:has-text("Settings")'); await sf.wait();
    const lookInput = sf.page.getByLabel('Name of the look Warm');
    await lookInput.fill('Rejected'); await lookInput.press('Enter'); await sf.wait(500);
    ok('look rename rejection reverts input and shows error', (await lookInput.inputValue()) === 'Warm' && /rejected/i.test(await sf.message()), [await lookInput.inputValue(), await sf.message()]);
    await sf.page.getByRole('link', { name: 'Lights', exact: true }).filter({ visible: true }).click();
    await sf.page.waitForSelector('.strip'); await sf.wait();
    await sf.page.getByRole('button', { name: 'Save look' }).click(); await sf.wait();
    await sf.page.getByLabel('Name', { exact: true }).fill('FailLook');
    await sf.page.getByRole('button', { name: 'Save', exact: true }).click(); await sf.wait(500);
    ok('SaveLook stays open on failure and shows error', await sf.page.getByRole('dialog').isVisible() && /limit reached/i.test(await sf.message()), await sf.message());
    ok('settings/lights audit: no errors', !sf.errors.length, sf.errors);
    await sf.close();

  },

  async auditPlans() {
    // Consecutive plans + setNightly undo in one Ctrl+Z with no 404/error; RoomDimmer doesn't jump up when dimming down
    const pt = await open(DESK), { page: pp } = pt;
    await pt.lookAt(5.42);
    const s0 = await pp.locator('.strip').first().boundingBox();
    await pp.mouse.click(s0.x + s0.width * 0.3, s0.y + 20); await pt.wait();
    await pp.mouse.click(s0.x + s0.width * 0.55, s0.y + 20); await pt.wait();
    await pp.getByRole('button', { name: 'Every night' }).click(); await pt.wait();
    await pp.keyboard.press('Control+z');
    const toastGone = await pt.soon(async () => !(await pt.message()));
    const afterUndo = await pt.level('Floor lamp');
    await pp.keyboard.press('Control+z'); await pt.wait(400);
    ok('consecutive plans + Every night undo cleanly in one step', toastGone && afterUndo === '46%' && !/error|unknown|not found/i.test(await pt.message()), [toastGone, afterUndo, await pt.message()]);
    await pp.keyboard.press('Escape'); await pt.wait(400);
    const roomSlider = pp.getByRole('slider', { name: 'Brightness, Living room' });
    await roomSlider.fill('10'); await pt.wait(400);
    const lvls = await Promise.all([pt.level('Floor lamp'), pt.level('Ceiling'), pt.level('Shelf strip')]);
    ok('room dimmer stays low when one bulb nears floor', lvls.every((x) => x !== 'Off' && parseInt(x, 10) <= 30), lvls);
    ok('plan/room audit: no errors', !pt.errors.length, pt.errors);
    await pt.close();

    // TuyaForm opened from Settings "Check its key" shows honest key label immediately + trims pasted whitespace + links aria-describedby
    const tuyaCheck = { key: 'tuya:bf12345678abcdefghij', name: 'Desk', room: '', driver: 'tuya', kind: 'bulb', online: false, needsKey: false, offline: 'The light didn’t accept its key.', summary: null, ip: '192.168.1.40' };
    const tc = await open(DESK, '/add?light=tuya:bf12345678abcdefghij', still({ devices: [tuyaCheck], automation: { favourites: [], scenes: [], timers: [], place: null, daylight: baseDay, holiday: { on: false, from: '18:30', to: '23:00' } } }));
    await tc.page.waitForSelector('h1:has-text("Add lights")'); await tc.wait();
    const tcText = await tc.page.locator('main').innerText();
    ok('TuyaForm from Check its key shows honest label right away', /saved one wasn’t accepted/i.test(tcText) && !/keep the saved one/i.test(tcText), tcText);
    const keyField = tc.page.getByLabel(/^Local key/);
    await keyField.evaluate((el) => { const d = new DataTransfer(); d.setData('text', '  1234567890abcdef  '); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    const trimmedVal = await keyField.inputValue();
    await keyField.fill('short'); await tc.page.getByRole('button', { name: 'Try again' }).click(); await tc.wait(200);
    const descId = await keyField.getAttribute('aria-describedby');
    ok('TuyaForm trims pasted key and links validation error', trimmedVal === '1234567890abcdef' && !!descId, [trimmedVal, descId]);
    ok('tuya audit: no errors', !tc.errors.length, tc.errors);
    await tc.close();
  },

  async auditOnce() {
    const step = (time, dimming) => ({ time, dimming, temp: 3000 }), every = [0, 1, 2, 3, 4, 5, 6], sent = [], state = { state: true, dimming: 20, temp: 2700 };
    const lamp = (key, name, more = {}) => ({ key, name, room: 'Hall', driver: 'wiz', kind: 'bulb', online: true, dimmable: true, tunableWhite: true, color: true, summary: { on: true, brightness: 50, mode: 'white', temp: 2700 }, ...more });
    let day = { ...baseDay, custom: true, steps: [step('07:00', 100), step('12:00', 80), step('22:00', 20)] }, missed = new Date(2027, 0, 3, 22, 0).getTime(), lit = false, silent = ['wiz:b'];
    const t = await open(DESK, '/routines', (method, path, body) => {
      if (method !== 'GET') sent.push([path, body]);
      if (path === 'daynight') return (day = { ...day, ...body });
      if (path === 'favourites/f1/apply') return { failed: silent.length, silent };
      if (path === 'timers/m1/try') { if (!lit) throw new Error('Turn the light on first, so there is something to dim'); return {}; }
      if (path === 'timers/m1') { missed = undefined; return {}; }
      return still({ devices: [lamp('wiz:a', 'Lamp'), lamp('wiz:b', 'Porch', { online: false, summary: null })], automation: {
        favourites: [{ id: 'f1', name: 'Cosy', states: { 'wiz:a': state, 'wiz:b': state } }], scenes: [], place: null, daylight: day, holiday: { on: false, from: '18:30', to: '23:00' },
        timers: [{ id: 'm1', name: 'Bed', enabled: true, target: 'all', action: { type: 'sleep', minutes: 30 }, when: { type: 'weekly', time: '22:00', days: every }, next: new Date(2027, 0, 4, 22, 0).getTime(), ...(missed ? { missed } : {}) }],
      } })(method, path) ?? {};
    }), { page } = t;
    await page.waitForSelector('h1:has-text("Routines")'); await t.wait();
    const first = page.locator('section[aria-label="Follow the day"] li').first().getByLabel('From'); await first.fill('13:00'); await first.press('Enter'); await t.wait(500);
    const saves = sent.filter(([p]) => p === 'daynight'); ok('Enter in a time field saves once, and only that step', saves.length === 1 && saves[0][1].steps.map((s) => `${s.time} ${s.dimming}`).join() === '12:00 80,13:00 100,22:00 20', saves);
    const notice = page.getByText(/^Missed/), again = page.getByRole('button', { name: 'Run now' });
    await again.click(); await t.wait(500); ok('a missed routine that can’t run stays missed', await notice.isVisible() && /Turn the light on first/.test(await t.message()), await t.message());
    lit = true; await again.click(); await t.wait(500); ok('and is settled once it has run', !(await notice.count()) && /Fading out/.test(await t.message()), await t.message());
    await page.getByRole('link', { name: 'Lights', exact: true }).filter({ visible: true }).click(); await page.waitForSelector('.strip'); await t.wait();
    const cosy = page.getByRole('button', { name: 'Cosy' }); await cosy.click(); await t.wait(500); ok('a look says nothing of a light known to be off at the wall', (await t.message()).startsWith('Cosy is on') && !/didn’t answer/.test(await t.message()), await t.message());
    silent = ['wiz:a', 'wiz:b']; await cosy.click(); await t.wait(500); ok('but does of one that should have answered', /1 light didn’t answer/.test(await t.message()), await t.message());
    ok('once audit: no errors', !t.errors.length, t.errors); await t.close();
  },

  /** On the real clock: messages come and go with animations that don't follow the pretend one. */
  async auditProblem() {
    const page = await browser.newPage(DESK), state = { state: true, dimming: 20, temp: 2700 }; page.setDefaultTimeout(5000); await page.clock.install({ time: new Date(2027, 0, 4, 20, 40) });
    await inApp(page, (method, path) => (path === 'favourites/f1/apply' ? { failed: 1, silent: ['wiz:a'] } : still({
      devices: [{ key: 'wiz:a', name: 'Lamp', room: 'Hall', driver: 'wiz', kind: 'bulb', online: true, dimmable: true, tunableWhite: true, color: true, summary: { on: true, brightness: 50, mode: 'white', temp: 2700 } }],
      automation: { favourites: [{ id: 'f1', name: 'Cosy', states: { 'wiz:a': state } }], scenes: [], timers: [], place: null, daylight: baseDay, holiday: { on: false, from: '18:30', to: '23:00' } },
    })(method, path) ?? {}));
    await page.goto(URL); await page.clock.runFor(1200); await page.getByRole('button', { name: 'Cosy' }).click(); await page.clock.runFor(400);
    const problem = page.getByText(/didn’t answer/).filter({ visible: true }); await problem.waitFor(); await page.mouse.move(5, 5); await page.clock.runFor(10_000);
    ok('a problem stays longer than other messages', await problem.isVisible() && await page.getByRole('button', { name: 'Dismiss message' }).filter({ visible: true }).isVisible());
    ok('and then leaves by itself', await (async () => { await page.clock.runFor(11_000); for (let i = 0; i < 20 && await problem.count(); i++) { await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* endless on purpose */ } })); await page.clock.runFor(100); } return !(await problem.count()); })()); await page.close();
  },
};

/** The others use a pretend clock, which some animations don't follow. This one looks at the real thing: at noon, and in a hurry. */
async function visible() {
  const page = await browser.newPage(DESK), errors = [], faded = () => page.evaluate(() => [...document.querySelectorAll('main, main *')].filter((e) => e.checkVisibility() && Number(getComputedStyle(e).opacity) < 0.05 && !e.matches('input, .lit, .lit-fill, .grip, .pin, .cast, .pane *, .strip .name')).map((e) => `${e.tagName} ${e.textContent.slice(0, 20)}`));
  page.setDefaultTimeout(5000); page.on('pageerror', (e) => errors.push(e.message)); await page.clock.setFixedTime(new Date(2027, 0, 4, 12, 0)); await page.goto(`${URL}/?demo`); await page.waitForSelector('.strip');
  const look = async (name) => { await page.waitForTimeout(700); const f = await faded(); ok(`${name}: everything has arrived`, !f.length, f); await shot(page, `real-${name}`); await check(page, `${name} at noon`); }, to = (name) => page.getByRole('link', { name }).first().click();
  await page.locator('button[aria-label="Colour and options, Floor lamp"]').click(); await look('lights'); await page.getByRole('tab', { name: 'Colour' }).click(); await page.getByRole('slider', { name: 'Colour, Floor lamp' }).fill('230'); await page.getByRole('button', { name: 'Exact colour' }).click(); await look('exact'); await page.getByRole('tab', { name: 'Scenes' }).click(); await page.getByRole('button', { name: 'Ocean' }).first().click(); await look('scene'); await to('Routines'); await page.waitForSelector('h1:has-text("Routines")'); await page.getByRole('button', { name: 'New routine' }).click(); await page.getByLabel('What').selectOption('wake'); await look('routines'); await to('Settings'); await page.waitForSelector('h1:has-text("Settings")'); await look('settings'); await to('Add lights'); await page.waitForSelector('h1:has-text("Add lights")'); await page.getByRole('button', { name: /^WiZ/ }).click(); await look('add');
  for (const name of ['Lights', 'Routines', 'Settings', 'Lights', 'Settings', 'Routines']) { await to(name); await page.waitForTimeout(40); } await look('in a hurry'); ok('no errors at noon', !errors.length, errors); await page.close();
  for (const [name, options] of [['welcome', DESK], ['welcome-narrow', PHONE]]) { const first = await browser.newPage(options); await inApp(first); await first.goto(URL); await first.waitForSelector('h1'); await first.waitForTimeout(700); ok(`${name}: fits`, await first.evaluate(() => document.querySelector('#page').scrollWidth <= innerWidth)); await shot(first, `real-${name}`); await check(first, `${name}, for real`); await first.close(); }
}
/** How smooth dragging is on a processor six times slower than this one. */
async function speed() {
  const context = await browser.newContext(PHONE), page = await context.newPage();
  await page.goto(`${URL}/?demo`); await page.waitForSelector('.strip'); await page.waitForTimeout(1500);
  const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const drag = async (name, x, y, dx) => {
    await page.evaluate(() => { window.f6 = []; let last = performance.now(); const tick = (n) => { window.f6.push(n - last); last = n; window.raf6 = requestAnimationFrame(tick); }; window.raf6 = requestAnimationFrame(tick); });
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 90; i++) await page.mouse.move(x + (dx * i) / 90, y);
    await page.mouse.up();
    const f = await page.evaluate(() => { cancelAnimationFrame(window.raf6); return window.f6.slice(2).sort((a, b) => a - b); }), mid = f[f.length >> 1], slow = f[Math.floor(f.length * 0.95)];
    ok(`${name}, processor slowed 6x: half of frames within ${mid.toFixed(0)} ms, 95% within ${slow.toFixed(0)} ms`, mid < 25 && slow < 60, { frames: f.length, worst: Math.round(f.at(-1)) });
  };
  const s = await page.locator('.strip').first().boundingBox(); await drag('dimming a light', s.x + 20, s.y + 20, s.width - 50);
  await page.evaluate(() => { window.f6 = []; let last = performance.now(); const tick = (n) => { window.f6.push(n - last); last = n; if (window.f6.length < 45) requestAnimationFrame(tick); }; requestAnimationFrame(tick); document.querySelector('button[aria-label^="Colour and options"]').click(); });
  await page.waitForFunction(() => window.f6.length >= 45); const o = (await page.evaluate(() => window.f6.slice(3))).sort((a, b) => a - b), late = o[Math.floor(o.length * 0.95)]; ok(`opening a light, processor slowed 6x: 95% of frames within ${late.toFixed(0)} ms`, late < 60, { worst: Math.round(o.at(-1)) }); await page.evaluate(() => { document.querySelector('button[aria-label^="Colour and options"]').click(); scrollTo(0, 0); }); await page.waitForTimeout(600);
  const p = await page.locator(AHEAD).evaluate((e) => { const r = e.parentElement.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); await drag('looking ahead', p.x + p.w * 0.3, p.y + p.h / 2, p.w * 0.6);
  await context.close();
}

const only = process.argv.slice(2), wanted = (n) => !only.length || only.includes(n);
const limit = (work, ms) => Promise.race([work, new Promise((_, no) => setTimeout(() => no(new Error(`took longer than ${ms / 1000} s`)), ms))]);
const stopped = (name) => (e) => { failed++; const at = /screens\.mjs:(\d+)/.exec(e.stack ?? '')?.[1]; lines.push(`FAIL ${name} stopped${at ? ` at line ${at}` : ''}: ${e.message.split('\n').slice(0, 3).join(' ')}`); };
tests.visible = visible;
// a few at a time, the longest first: all at once they slow each other down until one runs out of time
const LONG = ['settings', 'routines', 'details'], rank = ([n]) => (LONG.indexOf(n) + 1 || 9), queue = Object.entries(tests).filter(([n]) => wanted(n)).sort((x, y) => rank(x) - rank(y));
await Promise.all(Array.from({ length: process.env.CI ? 3 : 5 }, async () => { for (let next; (next = queue.shift());) await limit(next[1](), process.env.CI ? 150_000 : 40_000).catch(stopped(next[0])); }));
if (wanted('speed')) await limit(speed(), 25_000).catch(stopped('speed')); // on its own, so the others don't slow it down
console.log(lines.join('\n')); console.log(failed ? `\n${failed} failed` : `\nAll ${lines.length} passed`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
process.exit(failed ? 1 : 0);
