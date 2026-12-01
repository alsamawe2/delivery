// لوحة الإدارة: طلبات، مندوبين، محلات، مناطق، حسابات، تقارير، شكاوى، مستخدمين، إعدادات
import { sb, $, esc, fmt, tstr, dstr, ago, sod, byId, pill, pad4, icon, toast, copy, beep, notify, heroHtml, toggleTheme, setPushActive,
  ACTIVE, ST, STORDER, NEXT, VEH } from './lib.js';
import { boot, logout } from './auth.js';
import { pushState, enablePush, disablePush, syncPush, pushHint } from './push.js';
import { S, onChange, loadAll, hooks, dbal, sbal, insert, update, remove, createOrder, setStatus, assign, rpc, run } from './store.js';
import { invInner, INV_CSS, printInvoice, invText, collected } from './invoice.js';

const root = $('root');
const NAV = [['dashboard', 'لوحة التحكم', 'grid'], ['orders', 'الطلبات', 'box'], ['drivers', 'المندوبين', 'bike'], ['cash', 'حسابات المندوبين', 'cash'],
  ['shops', 'المحلات', 'store'], ['areas', 'المناطق', 'pin'], ['reports', 'التقارير', 'chart'], ['complaints', 'الشكاوى', 'alert'],
  ['staff', 'المستخدمون', 'users', true], ['settings', 'الإعدادات', 'gear', true], ['log', 'سجل العمليات', 'clock']];
const COMP_TYPES = ['تأخير', 'طلب ناقص', 'سلوك المندوب', 'سعر غير صحيح', 'أخرى'];
const ROLE = { pending: 'بانتظار الموافقة', admin: 'مدير', dispatcher: 'موظف إدارة', driver: 'مندوب' };

let me = null, ready = false;
const ui = { view: 'dashboard', nav: false, filter: 'all', q: '', shop: 'all', period: 'today', rp: '7', dq: '', sq: '', sheet: null, detail: null, cancelOpen: false, confirm: '', push: 'off' };
const navItems = () => NAV.filter((n) => !n[3] || me.role === 'admin');

// ---------------------------------------------------------------- حسابات مالية للعرض
const driverPay = (o) => Math.round((+o.fee || 0) * S.cfg.driverShare / 100);
const commission = (o) => { const s = byId(S.shops, o.shopId); return s ? Math.round((+o.price || 0) * (+s.commission || 0) / 100) : 0; };
const money = (n) => fmt(n) + ' ' + esc(S.cfg.currency);
const dTime = (o) => (o.times && o.times.delivered) || o.createdAt;
const trackUrl = (tk) => new URL('track/?t=' + tk, location.href).href;
function attention() {
  const now = Date.now(), out = [], c = S.cfg;
  S.orders.forEach((o) => {
    if (o.status === 'pending' || o.status === 'searching') { if (now - o.createdAt > c.alertMin * 60000) out.push({ o, why: 'ما انقبل من ' + ago(o.createdAt) }); }
    else if (['accepted', 'picked', 'delivering'].includes(o.status)) { const t = (o.times && o.times.accepted) || o.createdAt; if (now - t > c.lateMin * 60000) out.push({ o, why: 'متأخر ' + ago(t) }); }
  });
  return out;
}

// ---------------------------------------------------------------- الخريطة (Leaflet)
let map = null, mapEl = null, layer = null, fitted = false;
function ensureMap() {
  if (map || !window.L) return;
  mapEl = document.createElement('div'); mapEl.className = 'mapbox';
  map = L.map(mapEl).setView([31.332, 45.281], 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  layer = L.layerGroup().addTo(map);
}
function mountMap() {
  const ph = $('mapph'); if (!ph) return;
  ensureMap(); if (!map) { ph.innerHTML = '<div class="empty">تعذر تحميل الخريطة</div>'; return; }
  ph.appendChild(mapEl); setTimeout(() => { map.invalidateSize(); }, 0); updateMap();
}
const icn = (txt, cls) => L.divIcon({ className: '', html: `<div class="pin ${cls || ''}">${esc(txt)}</div>`, iconSize: null });
function updateMap() {
  if (!map) return;
  layer.clearLayers(); const pts = [], cnt = {};
  S.orders.forEach((o) => { if (ACTIVE.includes(o.status) && o.areaId) cnt[o.areaId] = (cnt[o.areaId] || 0) + 1; });
  S.areas.forEach((a) => { if (a.lat != null && a.lng != null && cnt[a.id]) { L.marker([a.lat, a.lng], { icon: icn(cnt[a.id]) }).bindTooltip(a.name + ': ' + cnt[a.id] + ' طلب').addTo(layer); pts.push([a.lat, a.lng]); } });
  S.drivers.forEach((d) => {
    if (d.online && d.lat != null && d.pingedAt && Date.now() - d.pingedAt < 600000) { L.marker([d.lat, d.lng], { icon: icn(d.name, 'd') }).bindTooltip('آخر تحديث ' + ago(d.pingedAt)).addTo(layer); pts.push([d.lat, d.lng]); }
  });
  if (!fitted && pts.length) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); fitted = true; }
}

// ---------------------------------------------------------------- الهيكل
function render() {
  if (!ready) return;
  const ae = document.activeElement; let keep = null;
  if (ae && ae.id && root.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) keep = { id: ae.id, s: ae.selectionStart, e: ae.selectionEnd };
  if (['settings', 'staff'].includes(ui.view) && ae && root.contains(ae) && ['INPUT', 'SELECT'].includes(ae.tagName)) return;
  const y = scrollY;
  root.innerHTML = shell();
  if (ui.view === 'dashboard') mountMap();
  scrollTo(0, y);
  if (keep) { const el = $(keep.id); if (el) { el.focus(); try { el.setSelectionRange(keep.s, keep.e); } catch (x) { /* لا يدعمه الحقل */ } } }
  if (ui.sheet === 'detail' && !sheetBody.contains(document.activeElement)) renderDetail();
}
function shell() {
  const att = attention().length, items = navItems(), main = items.slice(0, 4), rest = items.slice(4), c = S.cfg;
  const nb = (n, cls) => `<button type="button" class="${cls}${ui.view === n[0] ? ' on' : ''}" data-act="go" data-v="${n[0]}">${icon(n[2])}<span>${n[1]}</span>${n[0] === 'dashboard' && att ? `<i class="cnt">${att}</i>` : ''}</button>`;
  const restOn = rest.some((n) => n[0] === ui.view);
  const rail = `<aside class="rail"><div class="brand"><div class="logo">${icon('truck')}</div><div><b>${esc(c.name)}</b><span class="sm muted">${esc(me.fullName || 'لوحة الإدارة')}</span></div></div>${items.map((n) => nb(n, 'navb')).join('')}
    <div style="flex:1"></div><button type="button" class="navb" data-act="logout"><span>تسجيل الخروج</span></button></aside>`;
  const tab = `<nav class="tabbar">${main.map((n) => nb(n, 'tab')).join('')}<button type="button" class="tab${restOn ? ' on' : ''}" data-act="openNav">${icon('menu')}<span>المزيد</span></button></nav>`;
  const more = ui.nav ? `<div class="scrim mob" data-act="closeNav"></div><div class="more">${rest.map((n) => nb(n, 'navb')).join('')}<button type="button" class="navb" data-act="logout"><span>تسجيل الخروج</span></button></div>` : '';
  const title = (items.find((n) => n[0] === ui.view) || items[0])[1];
  const hero = heroHtml('السماوة · على الفرات', title, `<button type="button" class="iconb${ui.push === 'on' ? ' on' : ''}" data-act="push" aria-label="تنبيهات الخلفية" title="${esc(pushHint(ui.push))}">${icon('bell')}</button><button type="button" class="iconb" data-act="theme" aria-label="الثيم">${icon('moon')}</button>`,
    `<div class="row between" style="margin-top:10px"><span class="clock num" id="clock">${clockStr()}</span><button type="button" class="btn s sw${c.accepting ? ' on' : ''}" data-act="toggleAccept"><i></i>${c.accepting ? 'الطلبات شغالة' : 'الطلبات متوقفة'}</button></div>`);
  const v = (VIEWS[ui.view] || VIEWS.dashboard)();
  return `<div class="shell">${rail}<div class="main">${hero}${v}</div>${tab}${more}${ui.view === 'orders' || ui.view === 'dashboard' ? `<button type="button" class="fab" data-act="newOrder">${icon('plus')} طلب جديد</button>` : ''}</div>`;
}
function clockStr() { const d = new Date(), s = d.getSeconds(); return tstr(d.getTime()).replace(/ (ص|م)/, ':' + (s < 10 ? '0' : '') + s + ' $1'); }

// ---------------------------------------------------------------- الواجهات
const VIEWS = {};
VIEWS.dashboard = () => {
  const t0 = sod(), t = S.orders.filter((o) => o.createdAt >= t0), act = S.orders.filter((o) => ['accepted', 'picked', 'delivering'].includes(o.status)).length;
  const del = t.filter((o) => o.status === 'delivered'); let fees = 0; del.forEach((o) => { fees += +o.fee || 0; });
  const act2 = S.drivers.filter((d) => d.active), on = act2.filter((d) => d.online).length, att = attention();
  const st = (ic, c, val, lab) => `<div class="stat" style="--c:var(--${c})"><div class="ico">${icon(ic)}</div><b class="num">${val}</b><span>${lab}</span></div>`;
  const legend = ACTIVE.map((s) => `<span style="--c:var(--${ST[s][1]})"><i></i>${ST[s][0]} <b class="num">${S.orders.filter((o) => o.status === s).length}</b></span>`).join('');
  const latest = S.orders.slice(0, 6).map(orderItem).join('') || '<div class="empty">لا توجد طلبات بعد. اضغط «+ طلب جديد».</div>';
  const attHtml = att.length ? att.map((a) => `<button type="button" class="item" style="--c:var(--bad)" data-act="open" data-id="${a.o.id}"><div class="l1"><b><bdi>#${a.o.no}</bdi> · ${esc(a.o.customer)}</b>${pill(a.o.status)}</div><div class="l2"><span style="color:var(--bad)">${a.why}</span><span>${esc(a.o.areaName || '')}</span></div></button>`).join('') : '<div class="empty">لا توجد طلبات متأخرة.</div>';
  const noLoc = act2.filter((d) => d.online && (d.lat == null || !d.pingedAt || Date.now() - d.pingedAt > 600000)).map((d) => esc(d.name));
  return `<div class="stats">${st('box', 'prep', t.length, 'طلبات اليوم')}${st('truck', 'new', act, 'قيد التوصيل')}${st('alert', 'bad', att.length, 'تحتاج متابعة')}${st('signal', 'done', on + '/' + act2.length, 'مندوبين متصلين')}${st('check', 'done', del.length, 'تم التوصيل اليوم')}${st('cash', 'prep', money(fees), 'أجور اليوم')}</div>
    <div class="grid2"><div><div class="panel"><div class="row between"><h2>الخريطة الحية</h2><span class="sm muted">${on} مندوب متصل</span></div><div class="legend">${legend}</div><div id="mapph"></div>
    <div class="sm muted" style="margin-top:6px">${noLoc.length ? 'بدون موقع حالياً: ' + noLoc.join('، ') + '. ' : ''}تظهر مواقع المندوبين من هواتفهم أثناء اتصالهم. الأرقام على الخريطة هي الطلبات الجارية في كل منطقة.</div></div></div>
    <div><div class="panel"><h2>تحتاج متابعة</h2>${attHtml}</div><div class="panel"><h2>آخر الطلبات</h2>${latest}</div></div></div>`;
};
function orderItem(o) {
  const s = ST[o.status] || ST.pending, age = ACTIVE.includes(o.status) ? ago(o.createdAt) : tstr(o.createdAt);
  const flow = ['pending', 'accepted', 'picked', 'delivering', 'delivered'], idx = o.status === 'searching' ? 0 : flow.indexOf(o.status);
  const dots = idx < 0 ? '<i class="f" style="flex:1"></i>' : flow.map((f, i) => `<i${idx >= i ? ' class="f"' : ''}></i>`).join('');
  return `<button type="button" class="ticket" style="--c:var(--${s[1]})" data-act="open" data-id="${o.id}"><div class="tk1"><span class="no"><bdi>#${o.no}</bdi></span><b class="grow">${esc(o.customer)}</b>${pill(o.status)}</div>
    <div class="route"><span>${esc(o.shopName || 'طلب خاص')}</span><span class="ln"></span><span>${esc(o.areaName || '')}</span></div><div class="steps">${dots}</div>
    <div class="tk3"><span class="muted">${o.driverName ? esc(o.driverName) : 'بدون مندوب'} · <span class="num">${age}</span></span><b class="num">${money((+o.price || 0) + (+o.fee || 0))}</b></div></button>`;
}
VIEWS.orders = () => {
  let base = S.orders.filter((o) => ui.period === 'all' || o.createdAt >= sod());
  if (ui.shop !== 'all') base = base.filter((o) => o.shopId === ui.shop);
  const q = ui.q.trim().toLowerCase();
  if (q) base = base.filter((o) => `${o.no} ${o.customer} ${o.phone} ${o.areaName} ${o.shopName}`.toLowerCase().includes(q));
  const list = base.filter((o) => ui.filter === 'all' || o.status === ui.filter);
  const chips = [['all', 'الكل'], ...STORDER.map((s) => [s, ST[s][0]])].map((c) => `<button type="button" class="chip${ui.filter === c[0] ? ' on' : ''}" data-act="filter" data-v="${c[0]}">${c[1]} <span class="num">${c[0] === 'all' ? base.length : base.filter((o) => o.status === c[0]).length}</span></button>`).join('');
  const shopOpts = '<option value="all">كل المحلات</option>' + S.shops.map((s) => `<option value="${s.id}"${ui.shop === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  return `<div class="tools"><div class="full"><label for="q">بحث</label><input id="q" data-bind="q" value="${esc(ui.q)}" placeholder="رقم الطلب، اسم الزبون، الهاتف، المنطقة"></div>
    <div><label for="shopf">المحل</label><select id="shopf" data-bind="shop">${shopOpts}</select></div>
    <div><label for="perf">الفترة</label><select id="perf" data-bind="period"><option value="today"${ui.period === 'today' ? ' selected' : ''}>اليوم</option><option value="all"${ui.period === 'all' ? ' selected' : ''}>آخر 500 طلب</option></select></div></div>
    <div class="chips">${chips}</div>${list.length ? list.map(orderItem).join('') : '<div class="empty">لا توجد طلبات مطابقة.</div>'}<div style="height:60px"></div>`;
};
VIEWS.drivers = () => {
  const q = ui.dq.trim().toLowerCase();
  const list = S.drivers.filter((d) => !q || `${d.name} ${d.phone} ${d.plate}`.toLowerCase().includes(q));
  const cards = list.map((d) => {
    const actv = S.orders.filter((o) => o.driverId === d.id && ACTIVE.includes(o.status)).length, done = S.orders.filter((o) => o.driverId === d.id && o.status === 'delivered' && dTime(o) >= sod()).length;
    const a = byId(S.areas, d.areaId), state = !d.active ? ['موقوف', 'bad'] : !d.online ? ['غير متصل', 'bad'] : actv ? ['مشغول', 'prep'] : ['متاح', 'done'], b = dbal(d.id);
    return `<div class="item" style="--c:var(--${state[1]})"><div class="l1"><b>${esc(d.name)}</b><span class="pill" style="--c:var(--${state[1]})">${state[0]}</span></div>
      <div class="l2"><span>${VEH[d.vehicle] || ''}${d.plate ? ' · ' + esc(d.plate) : ''}${d.rental ? ' · مؤجرة' : ''}${d.userId ? '' : ' · بدون حساب'}</span><span class="num" dir="ltr">${esc(d.phone)}</span></div>
      <div class="l2"><span>المنطقة: ${a ? esc(a.name) : '—'}</span><span class="num">حالية ${actv} · اليوم ${done} · عليه ${money(b.owes)}</span></div>
      <div class="row" style="margin-top:8px"><button type="button" class="btn s" data-act="profDriver" data-id="${d.id}">الملف</button><button type="button" class="btn s" data-act="editDriver" data-id="${d.id}">تعديل</button></div></div>`;
  }).join('') || `<div class="empty">${S.drivers.length ? 'لا توجد نتائج مطابقة.' : 'لا يوجد مندوبين. أضف مندوباً هنا، أو اطلب منه إنشاء حساب ثم وافق عليه من «المستخدمون».'}</div>`;
  return `<div class="row between" style="margin-bottom:10px"><span class="muted">${S.drivers.length} مندوب</span><button type="button" class="btn primary" data-act="newDriver">${icon('plus')} إضافة مندوب</button></div>
    <div class="field" style="margin-bottom:10px"><label for="dq">بحث</label><input id="dq" data-bind="dq" value="${esc(ui.dq)}" placeholder="الاسم، الهاتف، رقم اللوحة"></div>${cards}`;
};
const askBtn = (k, label, confirmLabel, doAct, id, cls) => `<button type="button" class="btn s ${cls || ''} ${ui.confirm === k ? 'ask' : ''}" data-act="ask" data-k="${k}" data-do="${doAct}" data-id="${id}">${ui.confirm === k ? confirmLabel : label}</button>`;
VIEWS.cash = () => {
  const rows = S.drivers.map((d) => { const b = dbal(d.id);
    return `<tr><td><b>${esc(d.name)}</b></td><td class="num">${b.n}</td><td class="num">${money(b.collected)}</td><td class="num">${money(b.earn)}</td><td class="num"><b>${money(b.owes)}</b></td><td>${b.n ? askBtn('sd' + d.id, 'استلام الفلوس', 'تأكيد الاستلام', 'settleDriver', d.id, 'primary') : '<span class="muted sm">لا شيء</span>'}</td></tr>`; }).join('');
  const hist = S.settlements.filter((x) => x.kind === 'driver').slice(0, 10).map((x) => { const d = byId(S.drivers, x.refId);
    return `<div class="item"><div class="l1"><b>${d ? esc(d.name) : 'مندوب محذوف'}</b><span class="num">${money(x.amount)}</span></div><div class="l2"><span>${dstr(x.at)} ${tstr(x.at)}</span><span>${x.n} طلب</span></div></div>`; }).join('');
  return `<div class="panel"><h2>فلوس عند المندوبين</h2><div class="scroll"><table class="tbl"><thead><tr><th>المندوب</th><th>طلبات</th><th>المقبوض</th><th>أجرته</th><th>عليه للإدارة</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">لا يوجد مندوبين</td></tr>'}</tbody></table></div>
    <div class="sm muted" style="margin-top:8px">تُحسب الأرقام على الخادم. المقبوض = سعر الطلب + التوصيل للدفع عند الاستلام، أو التوصيل فقط للمدفوع مسبقاً. أجرة المندوب = ${S.cfg.driverShare}% من التوصيل.</div></div>
    <div class="panel"><h2>آخر عمليات الاستلام</h2>${hist || '<div class="empty">لا توجد عمليات استلام بعد.</div>'}</div>`;
};
VIEWS.shops = () => {
  const q = ui.sq.trim().toLowerCase();
  const list = S.shops.filter((s) => !q || `${s.name} ${s.phone} ${s.owner}`.toLowerCase().includes(q));
  const cards = list.map((s) => { const b = sbal(s.id), n = S.orders.filter((o) => o.shopId === s.id && o.createdAt >= sod()).length;
    return `<div class="item" style="--c:var(--${s.active ? 'done' : 'bad'})"><div class="l1"><b>${esc(s.name)}</b><span class="pill" style="--c:var(--${s.active ? 'done' : 'bad'})">${s.active ? 'فعال' : 'موقوف'}</span></div>
      <div class="l2"><span>${esc((byId(S.areas, s.areaId) || {}).name || '')} · عمولة ${+s.commission || 0}%</span><span class="num" dir="ltr">${esc(s.phone)}</span></div>
      <div class="l2"><span>طلبات اليوم: <b class="num">${n}</b></span><span>مستحق للمحل: <b class="num">${money(b.owed)}</b></span></div>
      <div class="row" style="margin-top:8px">${b.n ? askBtn('ss' + s.id, 'تسديد المستحقات', 'تأكيد تسديد ' + money(b.owed), 'settleShop', s.id, 'grow') : '<span class="grow muted sm">لا مستحقات</span>'}
      <button type="button" class="btn s" data-act="profShop" data-id="${s.id}">الملف</button><button type="button" class="btn s" data-act="editShop" data-id="${s.id}">تعديل</button></div></div>`; }).join('')
    || `<div class="empty">${S.shops.length ? 'لا توجد نتائج مطابقة.' : 'لا توجد محلات. أضف أول محل.'}</div>`;
  return `<div class="row between" style="margin-bottom:10px"><span class="muted">${S.shops.length} محل</span><button type="button" class="btn primary" data-act="newShop">${icon('plus')} إضافة محل</button></div>
    <div class="field" style="margin-bottom:10px"><label for="sq">بحث</label><input id="sq" data-bind="sq" value="${esc(ui.sq)}" placeholder="اسم المحل، المالك، الهاتف"></div>${cards}`;
};
VIEWS.areas = () => {
  const cards = S.areas.map((a) => { const n = S.orders.filter((o) => o.areaId === a.id).length;
    return `<div class="item" style="--c:var(--${a.active ? 'done' : 'bad'})"><div class="l1"><b>${esc(a.name)}</b><span class="num">${money(a.fee)}</span></div><div class="l2"><span>${a.active ? 'فعالة' : 'موقوفة'}${a.lat == null ? ' · بدون موقع على الخريطة' : ''}</span><span class="num">${n} طلب</span></div>
      <div class="row" style="margin-top:8px"><button type="button" class="btn s grow" data-act="editArea" data-id="${a.id}">تعديل</button></div></div>`; }).join('') || '<div class="empty">لا توجد مناطق. أضف أول منطقة.</div>';
  return `<div class="row between" style="margin-bottom:10px"><span class="muted">${S.areas.length} منطقة</span><button type="button" class="btn primary" data-act="newArea">${icon('plus')} منطقة جديدة</button></div>${cards}`;
};
const periodOrders = () => { const from = sod() - (+ui.rp - 1) * 86400000; return S.orders.filter((o) => o.createdAt >= from); };
VIEWS.reports = () => {
  const days = +ui.rp, po = periodOrders(), del = po.filter((o) => o.status === 'delivered'), canc = po.filter((o) => ['cancelled', 'returned'].includes(o.status));
  let sales = 0, fees = 0, dpay = 0, comm = 0, mins = 0;
  del.forEach((o) => { sales += +o.price || 0; fees += +o.fee || 0; dpay += driverPay(o); comm += commission(o); mins += Math.max(0, dTime(o) - o.createdAt) / 60000; });
  const profit = fees - dpay + comm, avg = del.length ? Math.round(mins / del.length) : 0, series = [];
  for (let i = days - 1; i >= 0; i--) { const s = sod() - i * 86400000, e = s + 86400000; series.push({ l: dstr(s), v: po.filter((o) => o.createdAt >= s && o.createdAt < e).length }); }
  const top = (keyFn, nameFn) => { const m = {}; del.forEach((o) => { const k = keyFn(o); if (!k) return; m[k] = m[k] || { n: 0, s: 0, name: nameFn(o) }; m[k].n++; m[k].s += (+o.price || 0) + (+o.fee || 0); });
    const a = Object.values(m).sort((x, y) => y.n - x.n).slice(0, 5), mx = a.length ? a[0].n : 1;
    return a.length ? a.map((x) => `<div style="margin-bottom:8px"><div class="row between sm"><b>${esc(x.name)}</b><span class="num">${x.n} طلب · ${money(x.s)}</span></div><div class="bar"><i style="width:${Math.round(x.n / mx * 100)}%"></i></div></div>`).join('') : '<div class="muted sm">لا توجد بيانات في هذه الفترة.</div>'; };
  const pers = [['1', 'اليوم'], ['7', '7 أيام'], ['30', '30 يوم']].map((p) => `<button type="button" class="chip${ui.rp === p[0] ? ' on' : ''}" data-act="rp" data-v="${p[0]}">${p[1]}</button>`).join('');
  const k = (l, v) => `<div class="kpi"><span class="sm muted">${l}</span><b class="num">${v}</b></div>`;
  return `<div class="row between wrap" style="margin-bottom:10px"><div class="chips" style="margin:0">${pers}</div><button type="button" class="btn s" data-act="exportCsv">تنزيل CSV</button></div>
    <div class="kpis" style="margin-bottom:14px">${k('كل الطلبات', po.length)}${k('تم التوصيل', del.length)}${k('ملغي / راجع', canc.length + (po.length ? ` (${Math.round(canc.length / po.length * 100)}%)` : ''))}${k('متوسط زمن التوصيل', avg + ' د')}
    ${k('مبيعات المحلات', money(sales))}${k('أجور التوصيل', money(fees))}${k('أجور المندوبين', money(dpay))}${k('ربح الإدارة', money(profit))}</div>
    <div class="panel"><h2>الطلبات حسب اليوم</h2>${barChart(series)}</div>
    <div class="grid2"><div class="panel"><h2>أكثر المحلات</h2>${top((o) => o.shopId, (o) => o.shopName || '—')}</div><div class="panel"><h2>أكثر المندوبين</h2>${top((o) => o.driverId, (o) => o.driverName || '—')}</div></div>
    <div class="panel"><h2>أكثر المناطق</h2>${top((o) => o.areaId, (o) => o.areaName || '—')}</div>${S.orders.length >= 500 ? '<div class="sm muted">التقارير تغطي آخر 500 طلب محمّلة.</div>' : ''}`;
};
function barChart(data) {
  const n = data.length, W = Math.max(300, n * 34), H = 150, pt = 20, pb = 22, mx = Math.max(1, ...data.map((d) => d.v)), bw = W / n;
  let g = `<line x1="0" x2="${W}" y1="${H - pb}" y2="${H - pb}" stroke="var(--line)"/>`;
  data.forEach((d, i) => { const h = (H - pt - pb) * d.v / mx, x = i * bw + bw * 0.2, y = H - pb - h;
    g += `<rect x="${x}" y="${y}" width="${bw * 0.6}" height="${h}" rx="3" fill="var(--brand)"/><text x="${x + bw * 0.3}" y="${y - 4}" font-size="11" text-anchor="middle" fill="var(--fg)" font-weight="700">${d.v}</text>${n <= 14 || i % Math.ceil(n / 10) === 0 ? `<text x="${x + bw * 0.3}" y="${H - 6}" font-size="10" text-anchor="middle" fill="var(--muted)">${d.l}</text>` : ''}`; });
  return `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" style="min-width:${Math.min(W, 340)}px;width:100%;height:auto" role="img" aria-label="الطلبات حسب اليوم">${g}</svg></div>`;
}
VIEWS.complaints = () => {
  const list = S.complaints.map((c) => { const open = c.status !== 'resolved';
    return `<div class="item" style="--c:var(--${open ? 'bad' : 'done'})"><div class="l1"><b>${esc(c.type)}${c.orderNo ? ' · طلب #' + c.orderNo : ''}</b><span class="pill" style="--c:var(--${open ? 'bad' : 'done'})">${open ? 'مفتوحة' : 'تم الحل'}</span></div>
      <div style="margin:4px 0;overflow-wrap:anywhere">${esc(c.text)}</div><div class="l2"><span>${dstr(c.at)} ${tstr(c.at)}</span></div>
      <div class="row" style="margin-top:6px"><button type="button" class="btn s grow" data-act="resolve" data-id="${c.id}">${open ? 'تم الحل' : 'إعادة فتح'}</button>${askBtn('dc' + c.id, 'حذف', 'تأكيد الحذف', 'delComplaint', c.id, 'danger')}</div></div>`; }).join('') || '<div class="empty">لا توجد شكاوى.</div>';
  return `<div class="row between" style="margin-bottom:10px"><span class="muted">${S.complaints.filter((c) => c.status !== 'resolved').length} مفتوحة</span><button type="button" class="btn primary" data-act="newComplaint">${icon('plus')} شكوى جديدة</button></div>${list}`;
};
VIEWS.log = () => S.logs.map((l) => `<div class="item"><div class="l1"><span>${esc(l.action)}</span></div><div class="l2"><span>${esc(l.actorName || '—')}</span><span class="num">${dstr(l.at)} ${tstr(l.at)}</span></div></div>`).join('') || '<div class="empty">لا توجد عمليات مسجلة.</div>';
VIEWS.staff = () => {
  const free = S.drivers.filter((d) => !d.userId);
  const rows = S.profiles.map((p) => {
    const mine = p.id === me.id, d = S.drivers.find((x) => x.userId === p.id);
    return `<div class="profrow" style="border-inline-start:4px solid var(--${p.role === 'pending' ? 'prep' : 'done'})"><div class="row between"><b>${esc(p.fullName || 'بدون اسم')}${mine ? ' (أنت)' : ''}</b><span class="pill" style="--c:var(--${p.role === 'pending' ? 'prep' : 'done'})">${ROLE[p.role]}</span></div>
      <div class="sm muted num" dir="ltr" style="text-align:right">${esc(p.phone)}</div>
      <div class="fgrid" style="margin-top:8px"><div class="field"><label for="pr_${p.id}">الصلاحية</label><select id="pr_${p.id}">${Object.keys(ROLE).map((r) => `<option value="${r}"${p.role === r ? ' selected' : ''}>${ROLE[r]}</option>`).join('')}</select></div>
      <div class="field"><label for="pd_${p.id}">ربط بمندوب (عند اختيار «مندوب»)</label><select id="pd_${p.id}"><option value="">${d ? esc(d.name) + ' (الحالي)' : 'إنشاء مندوب جديد باسمه'}</option>${free.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div></div>
      <div class="row"><button type="button" class="btn primary s grow" data-act="saveUser" data-id="${p.id}">حفظ</button></div></div>`; }).join('');
  return `<div class="panel"><h2>المستخدمون والصلاحيات</h2><p class="sm muted" style="margin:0 0 10px">كل من ينشئ حساباً يظهر هنا بانتظار الموافقة. «موظف إدارة» يدير الطلبات والمندوبين والحسابات، و«مندوب» يرى طلباته فقط من صفحة المندوب. الإعدادات وهذه الصفحة للمدير فقط.</p>${rows}</div>`;
};
VIEWS.settings = () => {
  const c = S.cfg, f = (id, l, v, t, x) => `<div class="field"><label for="${id}">${l}</label><input id="${id}" type="${t || 'text'}" value="${esc(v)}" ${x || ''}></div>`;
  return `<div class="panel"><h2>إعدادات النظام</h2><form id="setForm"><div class="fgrid">
    ${f('s_name', 'اسم النظام', c.name)}${f('s_cur', 'العملة', c.currency)}${f('s_phone', 'هاتف الشركة (للفاتورة)', c.phone, 'tel', 'dir="ltr"')}${f('s_addr', 'عنوان الشركة (للفاتورة)', c.address)}
    ${f('s_fee', 'أجرة التوصيل الافتراضية', c.defaultFee, 'number', 'min="0" step="250"')}${f('s_share', 'نسبة المندوب من التوصيل %', c.driverShare, 'number', 'min="0" max="100"')}
    ${f('s_alert', 'تنبيه: طلب ما انقبل بعد (دقيقة)', c.alertMin, 'number', 'min="1"')}${f('s_late', 'تنبيه: توصيل متأخر بعد (دقيقة)', c.lateMin, 'number', 'min="5"')}
    <div class="field full"><label for="s_foot">نص أسفل الفاتورة</label><input id="s_foot" value="${esc(c.footer)}"></div></div>
    <button type="submit" class="btn primary block" style="margin-top:12px">حفظ الإعدادات</button></form></div>
    <div class="panel"><h2>رابط المندوبين</h2><p class="muted sm" style="margin:0"><b dir="ltr">${esc(new URL('driver/', location.href).href)}</b><br>يفتحه المندوب من هاتفه وينشئ حسابه، ثم توافق عليه من «المستخدمون».</p></div>`;
};

// ---------------------------------------------------------------- النوافذ
const sheet = $('sheet'), sheetBody = $('sheetBody');
function openSheet(html, kind) { ui.sheet = kind || 'form'; sheetBody.innerHTML = html; sheet.hidden = false; }
function closeSheet() { ui.sheet = null; ui.detail = null; ui.cancelOpen = false; sheet.hidden = true; sheetBody.innerHTML = ''; }
let FORM = null;
function fieldHtml(f) {
  const id = 'f_' + f.n, v = f.v == null ? '' : f.v, cls = f.full ? ' full' : '';
  if (f.t === 'checkbox') return `<div class="field${cls}"><label><input type="checkbox" id="${id}" name="${f.n}" style="width:auto"${v ? ' checked' : ''}> ${f.l}</label></div>`;
  let h;
  if (f.t === 'select') h = `<select id="${id}" name="${f.n}"${f.req ? ' required' : ''}>${f.o.map((o) => `<option value="${esc(o[0])}"${String(o[0]) === String(v) ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
  else if (f.t === 'textarea') h = `<textarea id="${id}" name="${f.n}" rows="2"${f.req ? ' required' : ''}>${esc(v)}</textarea>`;
  else h = `<input id="${id}" name="${f.n}" type="${f.t || 'text'}" value="${esc(v)}"${f.req ? ' required' : ''}${f.t === 'number' ? ` min="${f.min == null ? 0 : f.min}" step="${f.step || 250}" inputmode="decimal"` : ''}${f.t === 'tel' ? ' dir="ltr" inputmode="tel"' : ''}${f.ph ? ` placeholder="${esc(f.ph)}"` : ''} autocomplete="off">`;
  return `<div class="field${cls}"><label for="${id}">${f.l}</label>${h}</div>`;
}
function openForm(cfg) {
  FORM = cfg;
  openSheet(`<form id="theForm"><div class="row between" style="margin-bottom:12px"><b style="font-size:16px">${cfg.title}</b><button type="button" class="btn s" data-act="closeSheet">إغلاق</button></div><div class="fgrid">${cfg.fields.map(fieldHtml).join('')}</div>
    <button type="submit" class="btn primary block" style="margin-top:14px">${cfg.submit || 'حفظ'}</button>${cfg.del ? `<button type="button" class="btn danger block" id="delBtn" style="margin-top:8px" data-act="delForm">${cfg.del.label}</button>` : ''}</form>`);
  if (cfg.after) cfg.after($('theForm'));
  const first = $('theForm').querySelector('input,select,textarea'); if (first) first.focus();
}
function formVals(form) {
  const v = {}; FORM.fields.forEach((f) => { const el = form.elements[f.n]; if (!el) return; v[f.n] = f.t === 'checkbox' ? el.checked : f.t === 'number' ? (+el.value || 0) : el.value.trim(); });
  return v;
}
const areaOpts = () => [['', 'اختر المنطقة'], ...S.areas.filter((a) => a.active).map((a) => [a.id, a.name])];
const nul = (v) => (v === '' ? null : v);

function newOrder() {
  const shops = [['', 'بدون محل (طلب خاص)'], ...S.shops.filter((s) => s.active).map((s) => [s.id, s.name])];
  const drs = [['', 'بدون مندوب (يدوّر على مندوب)'], ...S.drivers.filter((d) => d.online && d.active).map((d) => [d.id, d.name])];
  openForm({ title: 'طلب جديد', submit: 'إضافة الطلب', fields: [
    { n: 'shopId', l: 'المحل', t: 'select', o: shops }, { n: 'areaId', l: 'المنطقة', t: 'select', o: areaOpts(), req: true },
    { n: 'customer', l: 'اسم الزبون', req: true }, { n: 'phone', l: 'رقم الهاتف', t: 'tel', req: true, ph: '07XXXXXXXXX' },
    { n: 'address', l: 'أقرب نقطة دالة', full: true }, { n: 'items', l: 'محتوى الطلب', t: 'textarea', full: true, req: true },
    { n: 'price', l: 'سعر الطلب', t: 'number', v: 0 }, { n: 'fee', l: 'أجرة التوصيل', t: 'number', v: S.cfg.defaultFee },
    { n: 'payment', l: 'الدفع', t: 'select', o: [['cash', 'عند الاستلام'], ['prepaid', 'مدفوع مسبقاً']] }, { n: 'driverId', l: 'المندوب', t: 'select', o: drs }],
  after(f) { let touched = false; f.elements.fee.addEventListener('input', () => { touched = true; });
    f.elements.areaId.addEventListener('change', () => { const a = byId(S.areas, f.elements.areaId.value); if (a && !touched) f.elements.fee.value = a.fee; }); },
  async onSubmit(v) {
    const o = await createOrder({ shopId: nul(v.shopId), areaId: nul(v.areaId), customer: v.customer, phone: v.phone, address: v.address, items: v.items, price: v.price, fee: v.fee, payment: v.payment, driverId: nul(v.driverId) });
    if (o) { toast('تمت إضافة الطلب #' + o.no); closeSheet(); }
  } });
}
function driverForm(d) {
  const isNew = !d; d = d || { active: true, vehicle: 'bike' };
  openForm({ title: isNew ? 'مندوب جديد' : 'تعديل المندوب', fields: [
    { n: 'name', l: 'الاسم', v: d.name, req: true }, { n: 'phone', l: 'الهاتف', t: 'tel', v: d.phone, req: true },
    { n: 'vehicle', l: 'المركبة', t: 'select', v: d.vehicle, o: Object.keys(VEH).map((k) => [k, VEH[k]]) }, { n: 'plate', l: 'رقم اللوحة', v: d.plate },
    { n: 'areaId', l: 'المنطقة الحالية', t: 'select', v: d.areaId || '', o: [['', 'غير محددة'], ...S.areas.map((a) => [a.id, a.name])] },
    { n: 'notes', l: 'ملاحظات', v: d.notes },
    { n: 'rental', l: 'يستأجر الدراجة من الشركة', t: 'checkbox', v: d.rental }, { n: 'active', l: 'فعال (غير موقوف)', t: 'checkbox', v: d.active, full: true }],
  del: isNew ? null : { label: 'حذف المندوب', run: () => remove('drivers', d.id, 'تم الحذف') },
  async onSubmit(v) { const row = { name: v.name, phone: v.phone, vehicle: v.vehicle, plate: v.plate, areaId: nul(v.areaId), notes: v.notes, rental: v.rental, active: v.active };
    if (await (isNew ? insert('drivers', row) : update('drivers', d.id, row, 'تم الحفظ'))) { toast('تم الحفظ'); closeSheet(); } } });
}
function shopForm(s) {
  const isNew = !s; s = s || { active: true, commission: 10 };
  openForm({ title: isNew ? 'محل جديد' : 'تعديل المحل', fields: [
    { n: 'name', l: 'اسم المحل', v: s.name, req: true }, { n: 'owner', l: 'اسم المالك', v: s.owner }, { n: 'phone', l: 'الهاتف', t: 'tel', v: s.phone }, { n: 'address', l: 'العنوان', v: s.address },
    { n: 'areaId', l: 'المنطقة', t: 'select', v: s.areaId || '', o: areaOpts() }, { n: 'commission', l: 'عمولة الإدارة %', t: 'number', step: 'any', v: s.commission },
    { n: 'notes', l: 'ملاحظات', v: s.notes, full: true }, { n: 'active', l: 'فعال', t: 'checkbox', v: s.active, full: true }],
  del: isNew ? null : { label: 'حذف المحل', run: () => remove('shops', s.id, 'تم الحذف') },
  async onSubmit(v) { const row = { name: v.name, owner: v.owner, phone: v.phone, address: v.address, areaId: nul(v.areaId), commission: v.commission, notes: v.notes, active: v.active };
    if (await (isNew ? insert('shops', row) : update('shops', s.id, row, 'تم الحفظ'))) closeSheet(); } });
}
function areaForm(a) {
  const isNew = !a; a = a || { active: true, fee: S.cfg.defaultFee, lat: 31.332, lng: 45.281 };
  openForm({ title: isNew ? 'منطقة جديدة' : 'تعديل المنطقة', fields: [
    { n: 'name', l: 'اسم المنطقة', v: a.name, req: true }, { n: 'fee', l: 'أجرة التوصيل', t: 'number', v: a.fee },
    { n: 'lat', l: 'خط العرض (lat)', t: 'number', step: 'any', min: -90, v: a.lat }, { n: 'lng', l: 'خط الطول (lng)', t: 'number', step: 'any', min: -180, v: a.lng },
    { n: 'active', l: 'فعالة', t: 'checkbox', v: a.active, full: true }],
  del: isNew ? null : { label: 'حذف المنطقة', run: () => remove('areas', a.id, 'تم الحذف') },
  async onSubmit(v) { const row = { name: v.name, fee: v.fee, lat: v.lat || null, lng: v.lng || null, active: v.active };
    if (await (isNew ? insert('areas', row) : update('areas', a.id, row, 'تم الحفظ'))) closeSheet(); } });
}
function complaintForm(orderId) {
  const o = orderId ? byId(S.orders, orderId) : null;
  openForm({ title: 'شكوى جديدة', submit: 'تسجيل الشكوى', fields: [
    { n: 'orderId', l: 'الطلب', t: 'select', v: o ? o.id : '', o: [['', 'غير مرتبطة بطلب'], ...S.orders.slice(0, 40).map((x) => [x.id, '#' + x.no + ' · ' + x.customer])] },
    { n: 'type', l: 'النوع', t: 'select', o: COMP_TYPES.map((t) => [t, t]) }, { n: 'text', l: 'التفاصيل', t: 'textarea', full: true, req: true }],
  async onSubmit(v) { const x = byId(S.orders, v.orderId);
    if (await insert('complaints', { orderId: nul(v.orderId), orderNo: x ? x.no : null, type: v.type, text: v.text })) { toast('تم تسجيل الشكوى'); closeSheet(); } } });
}

// ---------------------------------------------------------------- تفاصيل الطلب
function renderDetail() {
  const o = byId(S.orders, ui.detail); if (!o) { closeSheet(); return; }
  if (ui.sheet !== 'detail' && ui.sheet !== null) return;
  ui.sheet = 'detail';
  const open = ACTIVE.includes(o.status), nx = NEXT[o.status];
  const drOpts = '<option value="">بدون مندوب</option>' + S.drivers.filter((d) => d.active).map((d) => `<option value="${d.id}"${d.id === o.driverId ? ' selected' : ''}>${esc(d.name)}${d.online ? '' : ' (غير متصل)'}</option>`).join('');
  const tl = STORDER.filter((s) => o.times && o.times[s]).map((s) => `<li style="--c:var(--${ST[s][1]})"><i></i><span class="grow">${ST[s][0]}</span><span class="num muted">${tstr(o.times[s])}</span></li>`).join('');
  const cancelBox = ui.cancelOpen ? `<div class="field" style="margin:8px 0"><label for="creason">سبب الإلغاء</label><input id="creason" placeholder="مثال: الزبون ما رد"></div><div class="row"><button type="button" class="btn ask grow" data-act="doCancel">تأكيد الإلغاء</button><button type="button" class="btn" data-act="cancelBox">رجوع</button></div>` : '';
  const summary = `طلب #${o.no}\n${o.customer} - ${o.phone}\n${o.areaName || ''}${o.address ? ' - ' + o.address : ''}\n${o.items}\nالمبلغ: ${fmt(collected(o))} ${S.cfg.currency}`;
  sheetBody.innerHTML = `<div class="row between" style="margin-bottom:8px"><b style="font-size:17px">طلب #${o.no}</b>${pill(o.status)}<button type="button" class="btn s" data-act="closeSheet">إغلاق</button></div>
    <dl class="kv"><dt>الزبون</dt><dd>${esc(o.customer)}</dd><dt>الهاتف</dt><dd class="num" dir="ltr" style="text-align:right">${esc(o.phone)}</dd><dt>العنوان</dt><dd>${esc(o.areaName || '')}${o.address ? ' · ' + esc(o.address) : ''}</dd>
    <dt>المحل</dt><dd>${esc(o.shopName || '—')}</dd><dt>المحتوى</dt><dd>${esc(o.items)}</dd><dt>السعر</dt><dd class="num">${money(o.price)}</dd><dt>التوصيل</dt><dd class="num">${money(o.fee)}</dd>
    <dt>يدفع الزبون</dt><dd class="num">${money(collected(o))}${o.payment === 'prepaid' ? ' (الطلب مدفوع)' : ''}</dd></dl>
    ${o.cancelReason ? `<div class="banner bad">سبب الإلغاء: ${esc(o.cancelReason)}</div>` : ''}
    ${open ? `<div class="field" style="margin-bottom:10px"><label for="asg">المندوب</label><select id="asg" data-bind="assign">${drOpts}</select></div>` : `<div class="muted" style="margin-bottom:10px">المندوب: ${esc(o.driverName || '—')}</div>`}
    <ul class="tl" style="margin-bottom:12px">${tl}</ul>
    ${open && !ui.cancelOpen ? `<div class="row wrap">${nx ? `<button type="button" class="btn primary grow" data-act="advance">${nx[1]}</button>` : '<span class="muted sm grow">اختر مندوباً ليقبل الطلب</span>'}${o.status === 'delivering' ? '<button type="button" class="btn" data-act="doReturn">راجع للمحل</button>' : ''}<button type="button" class="btn danger" data-act="cancelBox">إلغاء</button></div>` : ''}${cancelBox}
    <div class="row wrap" style="margin-top:10px"><button type="button" class="btn s" data-act="copy" data-txt="${esc(summary)}">${icon('copy')} نسخ ملخص الطلب</button><button type="button" class="btn s" data-act="compFor" data-id="${o.id}">تسجيل شكوى</button>
    <button type="button" class="btn s" data-act="invoice" data-id="${o.id}">فاتورة</button><button type="button" class="btn s" data-act="trackLink" data-id="${o.id}">رابط تتبع للزبون</button></div>`;
  sheet.hidden = false;
}
function showInvoice(o) {
  if (!$('invcss')) { const st = document.createElement('style'); st.id = 'invcss'; st.textContent = INV_CSS; document.head.appendChild(st); }
  ui.sheet = 'inv';
  sheetBody.innerHTML = `<div class="row between" style="margin-bottom:10px"><b style="font-size:16px">فاتورة #${o.no}</b><button type="button" class="btn s" data-act="backDetail">رجوع</button></div><div class="invwrap">${invInner(o, trackUrl(o.tk))}</div>
    <div class="row wrap" style="margin-top:12px"><button type="button" class="btn primary grow" data-act="printInv" data-id="${o.id}">طباعة</button><button type="button" class="btn" data-act="copy" data-txt="${esc(invText(o, trackUrl(o.tk)))}">نسخ كنص</button></div>
    <p class="sm muted" style="margin:10px 0 0">الحجم مضبوط لطابعة الإيصالات 80 مم ويعمل أيضاً على A4. إن لم تفتح نافذة الطباعة اسمح بالنوافذ المنبثقة لهذا الموقع.</p>`;
}
function trackSheet(o) {
  const url = trackUrl(o.tk), first = (o.customer || '').split(' ')[0];
  const msg = `مرحباً ${first}،\nطلبك رقم ${o.no}${o.shopName ? ' من ' + o.shopName : ''}.\nيمكنك متابعة حالته من الرابط:\n${url}`;
  ui.sheet = 'trk';
  sheetBody.innerHTML = `<div class="row between" style="margin-bottom:10px"><b style="font-size:16px">رابط تتبع الطلب #${o.no}</b><button type="button" class="btn s" data-act="backDetail">رجوع</button></div>
    <div class="field"><label for="turl">الرابط</label><input id="turl" readonly value="${esc(url)}" dir="ltr"></div>
    <div class="row wrap" style="margin:10px 0"><button type="button" class="btn primary grow" data-act="copy" data-txt="${esc(url)}">نسخ الرابط</button><button type="button" class="btn grow" data-act="copy" data-txt="${esc(msg)}">نسخ رسالة للزبون</button></div>
    <a class="btn block" href="${esc(url)}" target="_blank" rel="noopener">معاينة صفحة الزبون</a>
    <p class="sm muted" style="margin-top:12px">الرابط يفتحه أي شخص بدون حساب. يرى الزبون حالة طلبه والاسم الأول للمندوب والمبلغ، ولا يرى أي بيانات أخرى. وإذا كان المندوب في الطريق يرى موقعه.</p>`;
}
function profile(kind, id) {
  const isD = kind === 'driver', x = byId(isD ? S.drivers : S.shops, id); if (!x) return;
  const os = S.orders.filter((o) => (isD ? o.driverId : o.shopId) === id), del = os.filter((o) => o.status === 'delivered');
  let a = 0, b = 0; del.forEach((o) => { a += isD ? driverPay(o) : (+o.price || 0); b += commission(o); });
  const bl = isD ? dbal(id) : sbal(id), ar = byId(S.areas, isD ? x.areaId : x.areaId);
  const kv = (arr) => `<dl class="kv">${arr.map((r) => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>`;
  const rows = os.slice(0, 8).map((o) => `<button type="button" class="item" style="--c:var(--${(ST[o.status] || ST.pending)[1]})" data-act="open" data-id="${o.id}"><div class="l1"><b><bdi>#${o.no}</bdi> · ${esc(o.customer)}</b>${pill(o.status)}</div><div class="l2"><span>${esc(o.areaName || '')}</span><span class="num">${dstr(o.createdAt)} · ${money((+o.price || 0) + (+o.fee || 0))}</span></div></button>`).join('') || '<div class="empty">لا توجد طلبات.</div>';
  const k = (l, v) => `<div class="kpi"><span class="sm muted">${l}</span><b class="num">${v}</b></div>`;
  ui.sheet = 'prof';
  sheetBody.innerHTML = `<div class="row between" style="margin-bottom:6px"><b style="font-size:17px">${esc(x.name)}</b><button type="button" class="btn s" data-act="closeSheet">إغلاق</button></div>
    ${kv(isD ? [['الهاتف', `<bdi dir="ltr">${esc(x.phone || '—')}</bdi>`], ['المركبة', (VEH[x.vehicle] || '—') + (x.plate ? ' · ' + esc(x.plate) : '') + (x.rental ? ' (مؤجرة)' : '')], ['المنطقة', ar ? esc(ar.name) : '—'], ['الحساب', x.userId ? 'مربوط بحساب' : 'بدون حساب'], ['الحالة', !x.active ? 'موقوف' : x.online ? 'متصل' : 'غير متصل']]
      : [['المالك', esc(x.owner || '—')], ['الهاتف', `<bdi dir="ltr">${esc(x.phone || '—')}</bdi>`], ['العنوان', (ar ? esc(ar.name) : '—') + (x.address ? ' · ' + esc(x.address) : '')], ['العمولة', (+x.commission || 0) + '%'], ['الحالة', x.active ? 'فعال' : 'موقوف']])}
    ${x.notes ? kv([['ملاحظات', esc(x.notes)]]) : ''}
    <div class="kpis" style="margin:10px 0">${k('كل الطلبات', os.length)}${k('المسلّمة', del.length)}${isD ? k('إجمالي أجرته', money(a)) + k('عليه للإدارة', money(bl.owes)) : k('إجمالي المبيعات', money(a)) + k('مستحق للمحل', money(bl.owed))}</div>
    <b style="font-size:14px">آخر الطلبات</b><div style="margin-top:8px">${rows}</div>
    <button type="button" class="btn primary block" style="margin-top:6px" data-act="${isD ? 'editDriver' : 'editShop'}" data-id="${id}">تعديل البيانات</button>`;
  sheet.hidden = false;
}

// ---------------------------------------------------------------- الإجراءات
const ACT = {
  go(d) { ui.view = d.v; ui.nav = false; ui.confirm = ''; location.hash = d.v; render(); },
  openNav() { ui.nav = true; render(); }, closeNav() { ui.nav = false; render(); },
  theme: toggleTheme, logout,
  async push() {
    if (ui.push === 'on') { await disablePush(); toast('تم إيقاف تنبيهات هذا الجهاز'); }
    else if (ui.push === 'off') { try { await enablePush(); toast('تم تفعيل التنبيهات على هذا الجهاز'); } catch (e) { toast('تعذر تفعيل التنبيهات: ' + (e.message || e), true); } }
    else { toast(pushHint(ui.push), true); return; }
    await refreshPush();
  },
  async toggleAccept() { await update('settings', 1, { accepting: !S.cfg.accepting }, S.cfg.accepting ? 'تم إيقاف استقبال الطلبات' : 'تم تشغيل استقبال الطلبات'); },
  filter(d) { ui.filter = d.v; render(); }, rp(d) { ui.rp = d.v; render(); },
  open(d) { ui.detail = d.id; ui.cancelOpen = false; ui.sheet = 'detail'; renderDetail(); },
  closeSheet, newOrder, newDriver() { driverForm(); }, newShop() { shopForm(); }, newArea() { areaForm(); }, newComplaint() { complaintForm(); },
  editDriver(d) { driverForm(byId(S.drivers, d.id)); }, editShop(d) { shopForm(byId(S.shops, d.id)); }, editArea(d) { areaForm(byId(S.areas, d.id)); },
  profDriver(d) { profile('driver', d.id); }, profShop(d) { profile('shop', d.id); },
  compFor(d) { complaintForm(d.id); }, copy(d) { copy(d.txt); },
  advance() { const o = byId(S.orders, ui.detail); if (o && NEXT[o.status]) setStatus(o, NEXT[o.status][0]); },
  doReturn() { const o = byId(S.orders, ui.detail); if (o) setStatus(o, 'returned'); },
  cancelBox() { ui.cancelOpen = !ui.cancelOpen; renderDetail(); },
  doCancel() { const o = byId(S.orders, ui.detail), r = ($('creason') || {}).value || ''; if (o) { ui.cancelOpen = false; setStatus(o, 'cancelled', { cancelReason: r }); } },
  invoice(d) { const o = byId(S.orders, d.id); if (o) showInvoice(o); },
  printInv(d) { const o = byId(S.orders, d.id); if (o && !printInvoice(o, trackUrl(o.tk))) toast('اسمح بالنوافذ المنبثقة لتتم الطباعة', true); },
  trackLink(d) { const o = byId(S.orders, d.id); if (o) trackSheet(o); },
  backDetail() { ui.sheet = 'detail'; renderDetail(); },
  ask(d) {
    if (ui.confirm === d.k) { ui.confirm = ''; const f = DO[d.do]; if (f) f(d); render(); return; }
    ui.confirm = d.k; render(); clearTimeout(ACT.t); ACT.t = setTimeout(() => { if (ui.confirm === d.k) { ui.confirm = ''; render(); } }, 4000);
  },
  resolve(d) { const c = byId(S.complaints, d.id); if (c) update('complaints', c.id, { status: c.status === 'resolved' ? 'open' : 'resolved' }); },
  delForm() { const b = $('delBtn'); if (!b) return; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.classList.add('ask'); b.textContent = 'اضغط مرة ثانية للتأكيد'; return; } FORM.del.run().then(closeSheet); },
  async saveUser(d) {
    const role = $('pr_' + d.id).value, drv = $('pd_' + d.id).value;
    await rpc('approve_user', { p_user: d.id, p_role: role, p_driver: role === 'driver' && drv ? drv : null }, 'تم حفظ الصلاحية');
    await reloadProfiles();
  },
  exportCsv() {
    const rows = [['رقم', 'التاريخ', 'الزبون', 'الهاتف', 'المنطقة', 'المحل', 'المندوب', 'السعر', 'التوصيل', 'الدفع', 'الحالة']];
    periodOrders().forEach((o) => rows.push([o.no, new Date(o.createdAt).toISOString().slice(0, 16).replace('T', ' '), o.customer, o.phone, o.areaName, o.shopName, o.driverName, o.price, o.fee, o.payment === 'prepaid' ? 'مسبق' : 'استلام', ST[o.status] ? ST[o.status][0] : o.status]));
    const csv = '﻿' + rows.map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'orders.csv'; document.body.appendChild(a); a.click(); a.remove();
  }
};
const DO = {
  async settleDriver(d) { const r = await rpc('settle_driver', { p_driver: d.id }); if (r) toast('تم استلام المبلغ'); },
  async settleShop(d) { const r = await rpc('settle_shop', { p_shop: d.id }); if (r) toast('تم تسديد المستحقات'); },
  delComplaint(d) { remove('complaints', d.id); }
};
async function reloadProfiles() {
  const { data } = await sb.from('profiles').select('*').order('created_at'); if (data) { S.profiles = data.map((r) => ({ id: r.id, fullName: r.full_name, phone: r.phone, role: r.role })); render(); }
}

document.addEventListener('click', (e) => {
  if (e.target === sheet) { closeSheet(); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const f = ACT[el.dataset.act]; if (f) { f(el.dataset, el); }
});
document.addEventListener('input', (e) => { const b = e.target.dataset && e.target.dataset.bind; if (['q', 'dq', 'sq'].includes(b)) { ui[b] = e.target.value; render(); } });
document.addEventListener('change', (e) => {
  const t = e.target, b = t.dataset && t.dataset.bind; if (!b) return;
  if (b === 'shop') { ui.shop = t.value; render(); } else if (b === 'period') { ui.period = t.value; render(); }
  else if (b === 'assign') { const o = byId(S.orders, ui.detail); if (o) assign(o, t.value); }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'theForm' && FORM) { await FORM.onSubmit(formVals(e.target)); }
  else if (e.target.id === 'setForm') {
    await update('settings', 1, { name: $('s_name').value.trim() || S.cfg.name, currency: $('s_cur').value.trim() || 'د.ع', phone: $('s_phone').value.trim(), address: $('s_addr').value.trim(), defaultFee: +$('s_fee').value || 0,
      driverShare: Math.min(100, Math.max(0, +$('s_share').value || 0)), alertMin: +$('s_alert').value || 5, lateMin: +$('s_late').value || 45, footer: $('s_foot').value.trim() }, 'تم حفظ الإعدادات');
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (navItems().some((n) => n[0] === h)) { ui.view = h; render(); } });
setInterval(() => { const c = $('clock'); if (c) c.textContent = clockStr(); }, 1000);
setInterval(() => { if (ui.view === 'dashboard') render(); }, 30000);

// ---------------------------------------------------------------- التشغيل
async function refreshPush() { ui.push = await pushState(); setPushActive(ui.push === 'on'); render(); }
(async function main() {
  me = null;
  const r = await boot(root, { allow: ['admin', 'dispatcher'], home: 'driver/', title: 'مركز توصيل السماوة' });
  me = { id: r.profile.id, role: r.profile.role, fullName: r.profile.full_name };
  root.innerHTML = '<div class="auth"><div class="panel">جارٍ تحميل البيانات…</div></div>';
  try { await loadAll(me.role); } catch (e) { root.innerHTML = `<div class="auth"><div class="panel banner bad">تعذر تحميل البيانات: ${esc(e.message)}. تأكد من تنفيذ ملف المخطط في Supabase.</div></div>`; return; }
  if (me.role === 'admin') await reloadProfiles();
  hooks.onOrderInsert = (o) => { if (!ready || o.createdBy === me.id) return; toast('طلب جديد #' + o.no); beep(); notify('طلب جديد #' + o.no, o.customer + ' · ' + (o.areaName || '')); };
  const h = location.hash.slice(1); if (navItems().some((n) => n[0] === h)) ui.view = h;
  ready = true; onChange(() => { render(); if (ui.view === 'dashboard') updateMap(); });
  refreshPush(); syncPush();
  render();
})();
