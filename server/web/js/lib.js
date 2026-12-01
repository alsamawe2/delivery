// أدوات مشتركة: عميل Supabase، تنسيق، أيقونات، رسائل
export const cfg = window.APP_CONFIG || {};
export const configured = !!cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes('YOUR-PROJECT');
export const sb = configured ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
  realtime: { params: { eventsPerSecond: 10 } }
}) : null;

export const ACTIVE = ['pending', 'searching', 'accepted', 'picked', 'delivering'];
export const ST = {
  pending: ['بانتظار الإدارة', 'new'], searching: ['يدوّر على مندوب', 'prep'], accepted: ['مقبول', 'acc'],
  picked: ['استلم الطلب', 'road'], delivering: ['بالطريق للزبون', 'road'], delivered: ['تم التوصيل', 'done'],
  returned: ['راجع للمحل', 'bad'], cancelled: ['ملغي', 'bad']
};
export const STORDER = ['pending', 'searching', 'accepted', 'picked', 'delivering', 'delivered', 'returned', 'cancelled'];
export const NEXT = { pending: ['searching', 'ابدأ البحث عن مندوب'], accepted: ['picked', 'استلم من المحل'], picked: ['delivering', 'انطلق للزبون'], delivering: ['delivered', 'تم التسليم'] };
export const VEH = { bike: 'دراجة', tuktuk: 'تكتك', car: 'سيارة' };

const IC = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', box: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  bike: 'M5 18a3 3 0 100-6 3 3 0 000 6zM19 18a3 3 0 100-6 3 3 0 000 6zM12 18l-3-6h7l3 6M10 8h3', cash: 'M3 7h18v10H3zM12 12m-2 0a2 2 0 104 0 2 2 0 10-4 0',
  store: 'M4 9l1-5h14l1 5M4 9v11h16V9M4 9c0 2 3 2 4 0 1 2 3 2 4 0 1 2 3 2 4 0 1 2 4 2 4 0', pin: 'M12 22s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12zM12 10m-2 0a2 2 0 104 0 2 2 0 10-4 0',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', alert: 'M12 3l10 18H2zM12 10v5M12 18v.01',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1-2-1-1-2h-4l-1 2-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1 1 2h4l1-2 2-1 2 1 2-4-2-1z',
  clock: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2', menu: 'M4 6h16M4 12h16M4 18h16', plus: 'M12 5v14M5 12h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M5 13l4 4L19 7', truck: 'M2 6h11v10H2zM13 9h5l4 4v3h-9zM6 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  signal: 'M5 12a10 10 0 0114 0M8 15a6 6 0 018 0M12 19v.01', moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  bell: 'M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 00-4-5.7V5a2 2 0 10-4 0v.3A6 6 0 006 11v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
  users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8'
};
export const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]}"/></svg>`;

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
export function tstr(ts) {
  if (!ts) return '—';
  const d = new Date(ts); let h = d.getHours(); const m = d.getMinutes(), ap = h >= 12 ? 'م' : 'ص';
  h = h % 12 || 12; return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
}
export const dstr = (ts) => { const d = new Date(ts); return d.getDate() + '/' + (d.getMonth() + 1); };
export function ago(ts) { const m = Math.max(0, Math.round((Date.now() - ts) / 60000)); return m < 60 ? m + ' د' : Math.floor(m / 60) + ' س ' + (m % 60) + ' د'; }
export function sod(ts) { const d = new Date(ts || Date.now()); d.setHours(0, 0, 0, 0); return d.getTime(); }
export const byId = (list, id) => list.find((x) => x.id === id) || null;
export const pill = (st) => { const s = ST[st] || [st, 'new']; return `<span class="pill" style="--c:var(--${s[1]})">${s[0]}</span>`; };
export const pad4 = (n) => ('0000' + n).slice(-4);

let toastT;
export function toast(msg, bad) {
  let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = bad ? 'bad' : ''; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500);
}
export async function copy(txt) {
  try { await navigator.clipboard.writeText(txt); toast('تم النسخ'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('تم النسخ'); } catch (x) { toast(txt); } ta.remove(); }
}
let actx;
export function beep() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.22].forEach((t) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.15); });
  } catch (e) { /* الصوت غير متاح */ }
}
export let pushActive = false;
export const setPushActive = (v) => { pushActive = !!v; };
export function notify(title, body) {
  if (pushActive) return; // التنبيه يصل عبر Web Push
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body }); } catch (e) { /* غير مدعوم */ }
  if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
}
export function heroHtml(eyebrow, title, right, extra) {
  return `<div class="hero"><div class="row between"><div><span class="eyebrow">${eyebrow}</span><h1>${title}</h1></div><div class="row">${right || ''}</div></div>${extra || ''}</div>`;
}
export function errMsg(e) {
  const m = (e && (e.message || e.error_description)) || 'خطأ غير معروف';
  if (e && (e.code === '42501' || /row-level security|permission denied/i.test(m))) return 'لا تملك صلاحية هذا الإجراء';
  return m;
}
export function darkTheme() { const r = document.documentElement; return r.getAttribute('data-theme') ? r.getAttribute('data-theme') === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; }
export function toggleTheme() { document.documentElement.setAttribute('data-theme', darkTheme() ? 'light' : 'dark'); }
