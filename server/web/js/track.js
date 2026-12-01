// صفحة تتبع الزبون: عامة بدون تسجيل دخول
import { sb, $, esc, tstr, heroHtml, configured } from './lib.js';

const root = $('root'), tk = new URLSearchParams(location.search).get('t') || '';
const CL = [['pending', 'تم استلام الطلب'], ['accepted', 'تم تعيين المندوب'], ['picked', 'استلم المندوب الطلب'], ['delivering', 'الطلب في الطريق إليك'], ['delivered', 'تم التسليم']];
let map = null, marker = null, mapEl = null, lastOk = true;

function draw(d) {
  const wrap = (x) => `<div style="max-width:520px;margin:0 auto;padding-block:14px calc(30px + env(safe-area-inset-bottom,0px))">${x}</div>`;
  if (!d) { root.innerHTML = wrap(heroHtml('تتبع الطلب', 'الرابط غير صالح', '') + '<div class="panel">لا يوجد طلب مرتبط بهذا الرابط. تحقق من الرابط أو تواصل مع المحل.</div>'); return; }
  const st = d.status, bad = st === 'cancelled' || st === 'returned'; let idx = 0; CL.forEach((c, i) => { if (c[0] === st) idx = i; });
  const m = (n) => Math.round(+n || 0).toLocaleString('en-US') + ' ' + esc(d.cur || '');
  const msg = { pending: 'تم استلام طلبك وهو قيد المراجعة', searching: 'نبحث عن مندوب لتوصيل طلبك', accepted: `المندوب ${esc(d.driver || '')} في طريقه إلى المحل`, picked: 'استلم المندوب طلبك',
    delivering: 'طلبك في الطريق إليك', delivered: 'تم تسليم الطلب. شكراً لتعاملك معنا', cancelled: 'تم إلغاء الطلب', returned: 'تمت إعادة الطلب إلى المحل' }[st] || '';
  const steps = CL.map((s, i) => { const t = d.times && d.times[s[0]], on = !bad && i <= idx;
    return `<li class="${on ? 'on' : ''}${!bad && i === idx ? ' cur' : ''}"><i></i><span class="grow">${s[1]}</span><span class="num muted">${on && t ? tstr(t) : ''}</span></li>`; }).join('');
  const hasLoc = d.lat != null && d.lng != null;
  root.innerHTML = wrap(heroHtml(esc(d.co || ''), 'طلب #' + esc(d.no), '') +
    `<div class="panel" style="text-align:center"><div style="font-family:var(--display);font-size:18px;font-weight:600;color:${bad ? 'var(--bad)' : 'var(--brand)'}">${msg}</div></div>` +
    (hasLoc ? '<div class="panel"><h2>موقع المندوب</h2><div id="mapph"></div></div>' : '') +
    (bad ? '' : `<div class="panel"><ul class="trk">${steps}</ul></div>`) +
    `<div class="panel"><dl class="kv" style="margin:0"><dt>المحل</dt><dd>${esc(d.shop || '—')}</dd><dt>منطقة التوصيل</dt><dd>${esc(d.area || '—')}</dd><dt>المندوب</dt><dd>${esc(d.driver || '—')}</dd>
    <dt>المبلغ عند الاستلام</dt><dd class="num">${d.pay === 'prepaid' && !(+d.total) ? 'لا شيء' : m(d.total)}${d.pay === 'prepaid' ? ' (أجرة التوصيل فقط، الطلب مدفوع مسبقاً)' : ''}</dd></dl></div>` +
    `<div class="sm muted" style="text-align:center">تتحدث الصفحة تلقائياً. آخر تحديث ${tstr(d.upd)}${lastOk ? '' : ' · تعذر الاتصال حالياً'}</div>`);
  if (hasLoc && window.L) {
    if (!map) { mapEl = document.createElement('div'); mapEl.className = 'mapbox sm'; map = L.map(mapEl).setView([d.lat, d.lng], 15); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map); marker = L.marker([d.lat, d.lng]).addTo(map); }
    else { marker.setLatLng([d.lat, d.lng]); map.panTo([d.lat, d.lng]); }
    $('mapph').appendChild(mapEl); setTimeout(() => map.invalidateSize(), 0);
  }
}
async function poll() {
  const { data, error } = await sb.rpc('track_order', { p_token: tk });
  lastOk = !error; if (error && root.innerHTML) return;
  draw(data);
}
if (!configured) root.innerHTML = '<div class="auth"><div class="panel">لم يُضبط الاتصال بقاعدة البيانات بعد.</div></div>';
else if (!/^[a-f0-9]{16}$/.test(tk)) draw(null);
else { poll(); setInterval(poll, 8000); }
