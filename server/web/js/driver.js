// تطبيق المندوب: طلباته، تغيير الحالة، الاتصال، وإرسال الموقع
import { sb, $, esc, fmt, tstr, ago, sod, byId, pill, icon, toast, copy, beep, notify, heroHtml, setPushActive, ACTIVE, ST, NEXT, VEH } from './lib.js';
import { boot, logout } from './auth.js';
import { pushState, enablePush, disablePush, syncPush, pushHint } from './push.js';
import { S, onChange, loadDriver, refreshDriver, hooks, dbal, rpc } from './store.js';

const root = $('root');
const money = (n) => fmt(n) + ' ' + esc(S.cfg.currency);
const collected = (o) => (o.payment === 'prepaid' ? +o.fee || 0 : (+o.price || 0) + (+o.fee || 0));
const driverPay = (o) => Math.round((+o.fee || 0) * S.cfg.driverShare / 100);
let pushSt = 'off', me = null, gps = { state: 'off', watch: null, last: 0 }, ready = false;

function stopGps() { if (gps.watch != null) navigator.geolocation.clearWatch(gps.watch); gps = { state: 'off', watch: null, last: 0 }; }
function startGps() {
  if (!('geolocation' in navigator)) { gps.state = 'unsupported'; return; }
  if (gps.watch != null) return;
  gps.state = 'wait';
  gps.watch = navigator.geolocation.watchPosition((p) => {
    gps.state = 'ok';
    const now = Date.now(); if (now - gps.last < 20000) return; gps.last = now;
    sb.rpc('driver_ping', { p_lat: p.coords.latitude, p_lng: p.coords.longitude });
    if ($('gpsst')) $('gpsst').textContent = 'الموقع يُرسل · ' + tstr(now);
  }, (e) => { gps.state = e.code === 1 ? 'denied' : 'error'; render(); }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}
const gpsText = () => ({ off: 'الموقع متوقف', wait: 'جارٍ تحديد الموقع…', ok: 'الموقع يعمل', denied: 'الموقع مرفوض. فعّله من إعدادات المتصفح للموقع', error: 'تعذر تحديد الموقع', unsupported: 'الجهاز لا يدعم الموقع' }[gps.state]);

function render() {
  if (!ready) return;
  const ae = document.activeElement; if (ae && root.contains(ae) && ae.tagName === 'SELECT') return;
  const d = S.drivers[0], c = S.cfg;
  const mine = S.orders.filter((o) => o.driverId === d.id && ACTIVE.includes(o.status)).sort((a, b) => a.createdAt - b.createdAt);
  const done = S.orders.filter((o) => o.driverId === d.id && o.status === 'delivered' && ((o.times && o.times.delivered) || o.createdAt) >= sod());
  let earn = 0; done.forEach((o) => { earn += driverPay(o); });
  const b = dbal(d.id);
  const cards = mine.map((o) => { const nx = NEXT[o.status];
    return `<div class="item" style="--c:var(--${ST[o.status][1]})"><div class="l1"><b><bdi>#${o.no}</bdi> · ${esc(o.customer)}</b>${pill(o.status)}</div>
      <div style="margin:6px 0"><div>${esc(o.areaName || '')}${o.address ? ' · ' + esc(o.address) : ''}</div><div class="muted">${o.shopName ? 'من: ' + esc(o.shopName) : ''}</div><div>${esc(o.items)}</div></div>
      <div class="row between wrap"><a class="btn s" href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a><button type="button" class="btn s" data-act="copy" data-txt="${esc(o.phone)}">${icon('copy')} نسخ الرقم</button></div>
      <div class="row between" style="margin:8px 0"><span class="muted">المطلوب من الزبون</span><b class="num">${money(collected(o))}</b></div>
      ${nx ? `<button type="button" class="btn primary block" data-act="next" data-id="${o.id}">${nx[1]}</button>` : ''}</div>`; }).join('')
    || '<div class="empty">لا توجد طلبات حالياً. اترك الصفحة مفتوحة وستصلك الطلبات تلقائياً.</div>';
  const areaOpts = '<option value="">منطقتي الحالية</option>' + S.areas.map((a) => `<option value="${a.id}"${d.areaId === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
  const pushCard = pushSt === 'on'
    ? `<div class="row sm muted" style="margin-bottom:10px">${icon('bell')}<span class="grow">تنبيهات الطلبات مفعّلة على هذا الجهاز</span><button type="button" class="btn s" data-act="push">إيقاف</button></div>`
    : `<div class="panel"><b>تنبيهات الطلبات</b><p class="sm muted" style="margin:4px 0 10px">${esc(pushHint(pushSt))} لتصلك الطلبات الجديدة حتى والتطبيق مغلق.</p>${pushSt === 'off' ? '<button type="button" class="btn primary block" data-act="push">تفعيل التنبيهات</button>' : ''}</div>`;
  root.innerHTML = `<div style="max-width:520px;margin:0 auto;padding-block:14px calc(24px + env(safe-area-inset-bottom,0px))">
    ${heroHtml(esc(c.name), esc(d.name), '<button type="button" class="btn s" data-act="logout">خروج</button>')}${pushCard}
    <div class="row" style="margin-bottom:6px"><button type="button" class="btn grow ${d.online ? '' : 'primary'}" data-act="toggle"><span class="live${d.online ? '' : ' off'}"><i></i></span>${d.online ? 'متصل · اضغط للإيقاف' : 'غير متصل · اضغط للاتصال'}</button>
    <select id="dloc" style="max-width:48%">${areaOpts}</select></div>
    <div class="sm muted" id="gpsst" style="margin-bottom:12px">${d.online ? gpsText() : 'اتصل ليبدأ إرسال موقعك للإدارة'}</div>
    <div class="stats"><div class="stat" style="--c:var(--done)"><b class="num">${done.length}</b><span>مسلّمة اليوم</span></div><div class="stat" style="--c:var(--prep)"><b class="num">${money(earn)}</b><span>أجرتي اليوم</span></div>
    <div class="stat" style="--c:var(--bad);grid-column:1/-1"><b class="num">${money(b.owes)}</b><span>بعهدتي للإدارة (غير مستلمة بعد)</span></div></div>
    <h2 style="font-size:15px">طلباتي الحالية (${mine.length})</h2>${cards}</div>`;
}

const ACT = {
  async push() {
    if (pushSt === 'on') { await disablePush(); toast('تم إيقاف التنبيهات'); }
    else { try { await enablePush(); toast('تم تفعيل التنبيهات'); } catch (e) { toast('تعذر تفعيل التنبيهات: ' + (e.message || e), true); } }
    await refreshPush();
  },
  logout: async () => { stopGps(); await logout(); },
  copy: (d) => copy(d.txt),
  async toggle() { const d = S.drivers[0], ok = await rpc('driver_set_online', { p_online: !d.online }); if (ok) { if (!d.online) startGps(); else stopGps(); } },
  async next(d) { await rpc('driver_advance', { p_order: d.id }); }
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return; const f = ACT[el.dataset.act]; if (f) f(el.dataset);
});
document.addEventListener('change', (e) => { if (e.target.id === 'dloc') rpc('driver_set_area', { p_area: e.target.value || null }); });

async function refreshPush() { pushSt = await pushState(); setPushActive(pushSt === 'on'); render(); }

(async function main() {
  const r = await boot(root, { allow: ['driver'], home: '../', title: 'تطبيق المندوب' });
  me = r.profile;
  root.innerHTML = '<div class="auth"><div class="panel">جارٍ التحميل…</div></div>';
  try { await loadDriver(); } catch (e) { root.innerHTML = `<div class="auth"><div class="panel banner bad">تعذر تحميل البيانات: ${esc(e.message)}</div></div>`; return; }
  if (!S.drivers.length) { root.innerHTML = '<div class="auth"><div class="panel">حسابك غير مربوط بمندوب بعد. تواصل مع الإدارة.<br><br><button class="btn block" id="lo" type="button">تسجيل الخروج</button></div></div>'; $('lo').onclick = logout; return; }
  hooks.onOrderChange = (o, prev) => {
    if (!ready || o.driverId !== S.drivers[0].id || !ACTIVE.includes(o.status)) return;
    if (!prev || prev.driverId !== o.driverId) { toast('طلب جديد #' + o.no); beep(); notify('طلب جديد #' + o.no, (o.areaName || '') + ' · ' + o.customer); }
  };
  ready = true; onChange(render); render();
  refreshPush(); syncPush();
  if (S.drivers[0].online) startGps();
  // يزامن الطلبات التي سُحبت من المندوب (لا يصله تحديث لها)
  setInterval(() => { refreshDriver().catch(() => {}); }, 60000);
})();
