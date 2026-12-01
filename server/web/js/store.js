// الحالة المشتركة، التحميل، التحديث اللحظي، والعمليات على قاعدة البيانات
import { sb, errMsg, toast } from './lib.js';

export const S = { orders: [], drivers: [], shops: [], areas: [], complaints: [], logs: [], settlements: [], profiles: [], cfg: defaults(), dbal: {}, sbal: {} };
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
let raf = 0;
function emit(table) { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; listeners.forEach((f) => f(table)); }); }

function defaults() {
  return { name: 'مركز توصيل السماوة', accepting: true, driverShare: 80, alertMin: 5, lateMin: 45, currency: 'د.ع', defaultFee: 2000, phone: '', address: '', footer: '' };
}
const camelKey = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const snakeKey = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const camel = (r) => { const o = {}; for (const k in r) o[camelKey(k)] = r[k]; return o; };
export const snake = (r) => { const o = {}; for (const k in r) o[snakeKey(k)] = r[k]; return o; };
const ms = (v) => (v ? Date.parse(v) : 0);
function norm(table, r) {
  const o = camel(r);
  if (o.createdAt) o.createdAt = ms(o.createdAt);
  if (table === 'logs') o.at = ms(o.at);
  if (table === 'settlements') o.at = o.createdAt;
  if (table === 'complaints') o.at = o.createdAt;
  if (table === 'drivers' && o.pingedAt) o.pingedAt = ms(o.pingedAt);
  if (table === 'orders') o.updatedAt = ms(o.updatedAt);
  return o;
}
const TABLE = { orders: 'orders', drivers: 'drivers', shops: 'shops', areas: 'areas', complaints: 'complaints', logs: 'audit_logs', settlements: 'settlements', profiles: 'profiles' };
const ORDER_BY = { orders: ['created_at', 500], complaints: ['created_at', 200], logs: ['at', 100], settlements: ['created_at', 300] };

async function fetchTable(key) {
  let q = sb.from(TABLE[key]).select('*');
  if (ORDER_BY[key]) q = q.order(ORDER_BY[key][0], { ascending: false }).limit(ORDER_BY[key][1]);
  else q = q.order('created_at', { ascending: true });
  const { data, error } = await q;
  if (error) throw error;
  S[key] = data.map((r) => norm(key, r));
}
async function fetchSettings() {
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (data) S.cfg = Object.assign(defaults(), camel(data));
}
let balT;
export function refreshBalances() {
  clearTimeout(balT);
  balT = setTimeout(async () => {
    const [d, s] = await Promise.all([sb.rpc('driver_balances'), sb.rpc('shop_balances')]);
    if (!d.error) { S.dbal = {}; d.data.forEach((r) => { S.dbal[r.driver_id] = { n: +r.n, collected: +r.collected, earn: +r.earn, owes: +r.owes, upTo: +r.up_to }; }); }
    if (!s.error) { S.sbal = {}; s.data.forEach((r) => { S.sbal[r.shop_id] = { n: +r.n, sales: +r.sales, commission: +r.commission, owed: +r.owed, upTo: +r.up_to }; }); }
    emit('balances');
  }, 250);
}
export const dbal = (id) => S.dbal[id] || { n: 0, collected: 0, earn: 0, owes: 0, upTo: 0 };
export const sbal = (id) => S.sbal[id] || { n: 0, sales: 0, commission: 0, owed: 0, upTo: 0 };

let channel, hadDown = false, role = 'staff';
export async function loadAll(r) {
  role = r;
  const keys = r === 'admin' ? ['orders', 'drivers', 'shops', 'areas', 'complaints', 'logs', 'settlements', 'profiles']
    : ['orders', 'drivers', 'shops', 'areas', 'complaints', 'logs', 'settlements'];
  await Promise.all([fetchSettings(), ...keys.map(fetchTable)]);
  refreshBalances();
  const tables = keys.map((k) => [k, TABLE[k]]);
  channel = sb.channel('app-' + Math.random().toString(36).slice(2));
  tables.forEach(([key, name]) => channel.on('postgres_changes', { event: '*', schema: 'public', table: name }, (p) => apply(key, p)));
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, (p) => { if (p.new) { S.cfg = Object.assign(defaults(), camel(p.new)); emit('settings'); } });
  channel.subscribe((st) => {
    if (st === 'SUBSCRIBED' && hadDown) { hadDown = false; reload(keys); }
    if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') hadDown = true;
  });
}
async function reload(keys) { try { await Promise.all([fetchSettings(), ...keys.map(fetchTable)]); refreshBalances(); emit('all'); } catch (e) { /* يعيد المحاولة عند الاتصال التالي */ } }

export const hooks = { onOrderInsert: null, onOrderChange: null };
function apply(key, p) {
  const list = S[key];
  if (p.eventType === 'DELETE') { const i = list.findIndex((x) => x.id === p.old.id); if (i > -1) list.splice(i, 1); }
  else {
    const row = norm(key, p.new), i = list.findIndex((x) => x.id === row.id);
    const prev = i > -1 ? list[i] : null;
    if (i > -1) list[i] = row; else if (['orders', 'logs', 'complaints', 'settlements'].includes(key)) list.unshift(row); else list.push(row);
    if (key === 'orders') { if (p.eventType === 'INSERT' && hooks.onOrderInsert) hooks.onOrderInsert(row); if (hooks.onOrderChange) hooks.onOrderChange(row, prev); }
  }
  if (['orders', 'settlements', 'drivers', 'shops'].includes(key) && role !== 'driver') refreshBalances();
  emit(key);
}

// -------- عمليات الكتابة
export async function run(fn, okMsg) {
  try { const r = await fn(); if (r && r.error) throw r.error; if (okMsg) toast(okMsg); return true; }
  catch (e) { toast(errMsg(e), true); return false; }
}
export const insert = (table, row) => run(() => sb.from(table).insert(snake(row)));
export const update = (table, id, patch, ok) => run(() => sb.from(table).update(snake(patch)).eq('id', id), ok);
export const remove = (table, id, ok) => run(() => sb.from(table).delete().eq('id', id), ok);
export const createOrder = async (row) => { const { data, error } = await sb.from('orders').insert(snake(row)).select().single(); if (error) { toast(errMsg(error), true); return null; } return norm('orders', data); };
export const setStatus = (o, st, extra) => update('orders', o.id, Object.assign({ status: st }, extra || {}));
export const assign = (o, driverId) => update('orders', o.id, { driverId: driverId || null });
export const rpc = (name, args, ok) => run(() => sb.rpc(name, args || {}), ok);
export async function rpcData(name, args) { const { data, error } = await sb.rpc(name, args || {}); if (error) { toast(errMsg(error), true); return null; } return data; }

// -------- تحميل المندوب
const dbalRow = (r) => ({ n: +r.n, collected: +r.collected, earn: +r.earn, owes: +r.owes, upTo: +r.up_to });
export async function refreshDriver() {
  const [o, a, d] = await Promise.all([
    sb.from('orders').select('*').order('created_at', { ascending: false }).limit(100),
    sb.from('areas').select('*').eq('active', true).order('name'),
    sb.from('drivers').select('*').maybeSingle()
  ]);
  if (o.error) throw o.error;
  S.orders = o.data.map((r) => norm('orders', r)); S.areas = (a.data || []).map((r) => norm('areas', r));
  S.drivers = d.data ? [norm('drivers', d.data)] : [];
  await fetchSettings();
  const { data: bal } = await sb.rpc('driver_balances');
  if (bal && bal[0]) S.dbal[bal[0].driver_id] = dbalRow(bal[0]);
  emit('all');
}
export async function loadDriver() {
  role = 'driver';
  await refreshDriver();
  channel = sb.channel('drv-' + Math.random().toString(36).slice(2));
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, async (p) => {
    apply('orders', p);
    const { data: b } = await sb.rpc('driver_balances'); if (b && b[0]) { S.dbal[b[0].driver_id] = dbalRow(b[0]); emit('balances'); }
  });
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'drivers' }, (p) => apply('drivers', p));
  channel.subscribe((st) => {
    if (st === 'SUBSCRIBED' && hadDown) { hadDown = false; refreshDriver().catch(() => {}); }
    if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') hadDown = true;
  });
}
