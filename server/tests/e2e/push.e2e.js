// اختبار تنبيهات الخلفية: تفعيل الاشتراك، حفظه، وعرض إشعار حقيقي من الـ Service Worker
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');
const WEB = path.resolve(__dirname, '../../web');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(WEB, p);
  if (!f.startsWith(WEB) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': (MIME[path.extname(f)] || 'text/plain') + '; charset=utf-8', 'cache-control': 'no-store' }); r.end(fs.readFileSync(f)); });
const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
const VAPID = ecdh.getPublicKey().toString('base64url');
const assert = require('assert');
(async () => {
  await new Promise((r) => srv.listen(8098, r));
  const b = await chromium.launch({ channel: 'chromium' }); // الوضع الكامل: الوضع المبسّط يعرض إذن الإشعارات مرفوضاً دائماً
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'allow' });
  await ctx.grantPermissions(['notifications'], { origin: 'http://localhost:8098' });
  const errs = [];
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.includes('supabase.js')) return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'fake-supabase.js')) });
    if (u.includes('leaflet.js')) return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(require.resolve('leaflet/dist/leaflet.js')) });
    if (u.includes('leaflet.css')) return route.fulfill({ contentType: 'text/css', body: fs.readFileSync(require.resolve('leaflet/dist/leaflet.css')) });
    if (u.endsWith('/js/config.js')) return route.fulfill({ contentType: 'text/javascript', body: `window.APP_CONFIG={SUPABASE_URL:'https://x.supabase.co',SUPABASE_ANON_KEY:'k',VAPID_PUBLIC_KEY:'${VAPID}'}` });
    if (u.includes('tile.openstreetmap') || u.includes('fonts.g')) return route.abort();
    return route.continue();
  });
  // Chromium بدون خدمة دفع حقيقية: نستبدل subscribe فقط، وكل ما عداه (Service Worker، الإذن) حقيقي
  await ctx.addInitScript(() => {
    if (!window.PushManager) return;
    const load = () => { const j = JSON.parse(localStorage.getItem('fakepush') || 'null'); if (!j) return null;
      return { endpoint: j.endpoint, options: { applicationServerKey: new Uint8Array(j.key).buffer }, toJSON() { return { endpoint: j.endpoint, keys: { p256dh: 'p' + j.rnd, auth: 'a' + j.rnd } }; },
        async unsubscribe() { localStorage.removeItem('fakepush'); return true; } }; };
    PushManager.prototype.getSubscription = async function () { return load(); };
    PushManager.prototype.subscribe = async function (o) {
      const rnd = Math.random().toString(16).slice(2);
      localStorage.setItem('fakepush', JSON.stringify({ endpoint: 'https://push.test/' + rnd, rnd, key: Array.from(o.applicationServerKey) }));
      return load();
    };
  });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push('PAGEERR ' + e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|net::|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
  const base = 'http://localhost:8098';
  const login = async (email) => { await pg.fill('#a_email', email); await pg.fill('#a_pass', 'secret1'); await pg.click('#a_go'); await pg.waitForTimeout(500); };
  const subs = () => pg.evaluate(() => JSON.parse(localStorage.getItem('fakedb')).push_subscriptions);

  // 1) المدير: الجرس
  await pg.goto(base + '/'); await pg.waitForSelector('#authForm'); await login('admin@x'); await pg.waitForSelector('.hero');
  assert.equal(await pg.locator('[data-act=push].on').count(), 0, 'bell off at start');
  await pg.click('[data-act=push]'); await pg.waitForFunction(() => document.querySelector('[data-act=push].on'), null, { timeout: 8000 });
  let s = await subs(); assert.equal(s.length, 1); assert.equal(s[0].user_id, 'u-admin'); console.log('admin subscribed:', s[0].endpoint.startsWith('https://push.test/'));
  const reg = await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? r.scope : null; });
  console.log('sw scope:', reg);
  // 2) إشعار حقيقي عبر Service Worker (يحاكي رسالة Web Push واردة)
  const cdp = await ctx.newCDPSession(pg); const regs = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => regs.push(...e.registrations)); await cdp.send('ServiceWorker.enable'); await pg.waitForTimeout(500);
  let delivered = false;
  try {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: regs[regs.length - 1].registrationId, data: JSON.stringify({ title: 'تم تسليم الطلب #7', body: 'علي · حي الجمهوري', url: '#orders', tag: 'order-7' }) });
    delivered = true;
  } catch (e) { console.log('CDP push unavailable:', e.message.slice(0, 80)); }
  if (delivered) {
    await pg.waitForTimeout(800);
    const n = await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const l = await r.getNotifications(); return l.map((x) => ({ t: x.title, b: x.body, tag: x.tag, dir: x.dir, url: x.data && x.data.url })); });
    console.log('notifications:', JSON.stringify(n)); assert.equal(n.length, 1); assert.equal(n[0].t, 'تم تسليم الطلب #7'); assert.equal(n[0].dir, 'rtl'); assert.equal(n[0].url, '#orders');
  }
  // 3) إيقاف
  await pg.click('[data-act=push]'); await pg.waitForFunction(() => !document.querySelector('[data-act=push].on')); assert.equal((await subs()).length, 0); console.log('admin unsubscribed');
  // 4) المندوب
  await pg.evaluate(() => sessionStorage.removeItem('fsess'));
  await pg.goto(base + '/driver/'); await pg.waitForSelector('#authForm'); await login('driver@x'); await pg.waitForSelector('.hero');
  assert.ok((await pg.textContent('body')).includes('تفعيل التنبيهات'), 'driver card');
  await pg.click('.panel [data-act=push]'); await pg.waitForFunction(() => document.body.innerText.includes('مفعّلة على هذا الجهاز'), null, { timeout: 8000 });
  s = await subs(); assert.equal(s.length, 1); assert.equal(s[0].user_id, 'u-driver'); console.log('driver subscribed');
  await pg.screenshot({ path: path.join(__dirname, 'out-push-driver.png') });
  // 5) نفس الجهاز بحساب آخر: ينتقل الاشتراك
  await pg.evaluate(() => sessionStorage.removeItem('fsess')); await pg.goto(base + '/'); await pg.waitForSelector('#authForm'); await login('admin@x'); await pg.waitForSelector('.hero'); await pg.waitForTimeout(800);
  s = await subs(); console.log('after account switch:', s.map((x) => x.user_id).join(','));
  assert.equal(s.length, 1); assert.equal(s[0].user_id, 'u-admin');
  console.log('ERRORS:', errs.length ? errs.join('\n') : 'none');
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', (e.stack || e.message).split('\n').slice(0, 8).join('\n')); process.exit(1); });
