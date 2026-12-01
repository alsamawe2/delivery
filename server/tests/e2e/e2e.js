const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const WEB = path.resolve(__dirname, '../../web');
const OUT = path.resolve(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(WEB, p);
  if (!f.startsWith(WEB) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': (MIME[path.extname(f)] || 'text/plain') + '; charset=utf-8' }); r.end(fs.readFileSync(f)); });
(async () => {
  await new Promise((r) => srv.listen(8099, r));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1, permissions: ['geolocation'], geolocation: { latitude: 31.335, longitude: 45.283 } });
  const errs = [];
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.includes('supabase.js')) return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'fake-supabase.js')) });
    if (u.includes('leaflet.js')) return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(require.resolve('leaflet/dist/leaflet.js')) });
    if (u.includes('leaflet.css')) return route.fulfill({ contentType: 'text/css', body: fs.readFileSync(require.resolve('leaflet/dist/leaflet.css')) });
    if (u.endsWith('/js/config.js')) return route.fulfill({ contentType: 'text/javascript', body: "window.APP_CONFIG={SUPABASE_URL:'https://x.supabase.co',SUPABASE_ANON_KEY:'k'}" });
    if (u.includes('tile.openstreetmap') || u.includes('fonts.g')) return route.abort();
    return route.continue();
  });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push('PAGEERR ' + e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
  const base = 'http://localhost:8099';
  const login = async (email) => { await pg.fill('#a_email', email); await pg.fill('#a_pass', 'secret1'); await pg.click('#a_go'); await pg.waitForTimeout(500); };
  // 1) admin
  await pg.goto(base + '/'); await pg.waitForSelector('#authForm'); await pg.screenshot({ path: OUT + '/v_login.png' });
  await login('admin@x'); await pg.waitForSelector('.hero');
  console.log('dashboard title:', await pg.textContent('.hero h1'));
  await pg.screenshot({ path: OUT + '/v_dash.png', fullPage: true });
  // 2) new order
  await pg.click('.fab'); await pg.fill('#f_customer', 'سعد حسن'); await pg.fill('#f_phone', '07811111111'); await pg.selectOption('#f_areaId', 'a1');
  console.log('fee autofill:', await pg.inputValue('#f_fee'));
  await pg.selectOption('#f_shopId', 's1'); await pg.fill('#f_items', 'وجبتين'); await pg.fill('#f_price', '9000'); await pg.click('#theForm button[type=submit]'); await pg.waitForTimeout(400);
  const order = await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).orders[0]);
  console.log('order:', order.no, order.status, order.shop_name, order.area_name, order.tk.length);
  // 3) detail: assign d1 (driver user) -> accepted
  await pg.evaluate(() => { location.hash = 'orders'; }); await pg.waitForTimeout(300);
  await pg.click('[data-act=open] >> nth=0'); await pg.waitForTimeout(200);
  await pg.selectOption('#asg', 'd1'); await pg.waitForTimeout(400);
  console.log('after assign:', await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).orders[0].status));
  await pg.screenshot({ path: OUT + '/v_detail.png' });
  await pg.click('[data-act=invoice]'); await pg.waitForTimeout(200); await pg.screenshot({ path: OUT + '/v_invoice.png' });
  await pg.click('[data-act=backDetail]'); await pg.waitForTimeout(100); await pg.click('[data-act=trackLink]'); await pg.waitForTimeout(200);
  const url = await pg.inputValue('#turl'); console.log('track url:', url.replace(/\d+/, 'PORT'));
  await pg.screenshot({ path: OUT + '/v_tracklink.png' });
  await pg.keyboard.press('Escape');
  // 4) staff: approve pending user as driver, new driver
  await pg.evaluate(() => { location.hash = 'staff'; }); await pg.waitForTimeout(300);
  await pg.screenshot({ path: OUT + '/v_staff.png', fullPage: true });
  const pendId = await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).profiles.find((p) => p.role === 'pending').id);
  await pg.selectOption('#pr_' + pendId, 'driver'); await pg.click(`[data-act=saveUser][data-id="${pendId}"]`); await pg.waitForTimeout(500);
  console.log('drivers now:', await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).drivers.map((d) => d.name + ':' + (d.user_id ? 'linked' : 'free')).join(',')));
  await pg.evaluate(() => { location.hash = 'drivers'; }); await pg.waitForTimeout(300);
  await pg.click('[data-act=newDriver]'); await pg.fill('#f_name', 'كرار علي'); await pg.fill('#f_phone', '0790'); await pg.click('#theForm button[type=submit]'); await pg.waitForTimeout(400);
  await pg.screenshot({ path: OUT + '/v_drivers.png' });
  // 5) driver app
  await pg.evaluate(() => sessionStorage.removeItem('fsess'));
  await pg.goto(base + '/driver/'); await pg.waitForSelector('#authForm'); await login('driver@x'); await pg.waitForSelector('.hero');
  await pg.click('[data-act=toggle]'); await pg.waitForTimeout(800);
  console.log('driver online:', await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).drivers.find((d) => d.id === 'd1').online), 'gps ping:', await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).drivers.find((d) => d.id === 'd1').lat));
  await pg.screenshot({ path: OUT + '/v_driver.png', fullPage: true });
  for (let i = 0; i < 3; i++) { await pg.click('[data-act=next]'); await pg.waitForTimeout(350); }
  console.log('order status after driver:', await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).orders[0].status));
  // 6) track page (no login)
  const tk = order.tk; await pg.evaluate(() => sessionStorage.removeItem('fsess'));
  await pg.goto(base + '/track/?t=' + tk); await pg.waitForSelector('.trk'); await pg.screenshot({ path: OUT + '/v_track.png', fullPage: true });
  console.log('track msg:', await pg.textContent('.panel div'));
  await pg.goto(base + '/track/?t=zzzz'); await pg.waitForTimeout(300); console.log('bad token:', (await pg.textContent('.hero h1')));
  // 7) cash + settle
  await pg.goto(base + '/'); await pg.waitForSelector('#authForm'); await login('disp@x'); await pg.waitForSelector('.hero');
  await pg.evaluate(() => { location.hash = 'cash'; }); await pg.waitForTimeout(500);
  await pg.screenshot({ path: OUT + '/v_cash.png' });
  await pg.click('[data-act=ask][data-do=settleDriver]'); await pg.click('[data-act=ask][data-do=settleDriver]'); await pg.waitForTimeout(500);
  console.log('settlements:', await pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).settlements.map((s) => s.amount).join(',')));
  // dispatcher sees no staff/settings
  console.log('dispatcher nav has staff:', await pg.evaluate(() => document.body.innerText.includes('المستخدمون')));
  for (const v of ['reports', 'shops', 'areas', 'complaints', 'log']) { await pg.evaluate((x) => { location.hash = x; }, v); await pg.waitForTimeout(250); await pg.screenshot({ path: OUT + '/v_' + v + '.png' }); }
  console.log('ERRORS:', errs.length ? errs.join('\n') : 'none');
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e.message.split('\n').slice(0, 8).join('\n')); process.exit(1); });
