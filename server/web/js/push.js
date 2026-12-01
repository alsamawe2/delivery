// تفعيل إشعارات Web Push: تسجيل الـ Service Worker والاشتراك وحفظه في القاعدة
import { sb, cfg } from './lib.js';

const key = () => cfg.VAPID_PUBLIC_KEY || '';
export const pushConfigured = () => !!key() && !/YOUR/.test(key());
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

function b64ToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4), raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
const swUrl = () => new URL(document.querySelector('meta[name="sw-path"]').content, location.href).href;
async function register() {
  const reg = await navigator.serviceWorker.register(swUrl());
  await navigator.serviceWorker.ready;
  return reg;
}
async function save(sub) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('register_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
  if (error) throw error;
}

// 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'
export async function pushState() {
  if (!pushConfigured() || !pushSupported()) return isIos() && !isStandalone() && pushConfigured() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await navigator.serviceWorker.getRegistration(swUrl());
  const sub = reg && (await reg.pushManager.getSubscription());
  return sub ? 'on' : 'off';
}

// يُستدعى مباشرة من ضغطة زر (طلب الإذن يحتاج تفاعلاً من المستخدم)
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await register();
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options && sub.options.applicationServerKey) {
    const cur = new Uint8Array(sub.options.applicationServerKey), want = b64ToBytes(key());
    if (cur.length !== want.length || cur.some((v, i) => v !== want[i])) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key()) });
  await save(sub);
  return 'on';
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration(swUrl());
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) { const ep = sub.endpoint; await sub.unsubscribe(); await sb.rpc('unregister_push', { p_endpoint: ep }); }
  return 'off';
}

// عند فتح الصفحة: إن كان الإذن ممنوحاً يتأكد أن الاشتراك محفوظ لهذا الحساب (يعالج تجديد الاشتراك وتبديل الحسابات)
export async function syncPush() {
  try {
    if (!pushConfigured() || !pushSupported() || Notification.permission !== 'granted') return;
    const reg = await register();
    const sub = await reg.pushManager.getSubscription();
    if (sub) await save(sub); else await enablePush();
  } catch (e) { /* غير حرج */ }
}

export function pushHint(state) {
  return {
    unsupported: 'هذا المتصفح أو الإعداد لا يدعم التنبيهات في الخلفية.',
    'ios-install': 'على الآيفون: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»، وافتح التطبيق من هناك ثم فعّل التنبيهات.',
    denied: 'التنبيهات مرفوضة. فعّلها من إعدادات المتصفح لهذا الموقع ثم أعد المحاولة.',
    off: 'التنبيهات متوقفة على هذا الجهاز.',
    on: 'التنبيهات مفعّلة على هذا الجهاز.'
  }[state];
}
