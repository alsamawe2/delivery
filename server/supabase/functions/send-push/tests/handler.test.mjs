import { handle } from '../out/handler.js';
import assert from 'node:assert/strict';
const mk = (subs, behavior = {}) => {
  const calls = { sent: [], deleted: [], vapid: null };
  return { calls, deps: {
    env: (k) => ({ WEBHOOK_SECRET: 's3', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:a@b.c' })[k],
    webpush: { setVapidDetails: (...a) => { calls.vapid = a; }, sendNotification: async (s, p) => { if (behavior[s.endpoint]) throw { statusCode: behavior[s.endpoint] }; calls.sent.push([s.endpoint, JSON.parse(p)]); } },
    supabase: { from: () => ({ select: () => ({ in: async (_c, ids) => ({ data: subs.filter((s) => ids.includes(s.user_id)), error: null }) }), delete: () => ({ in: async (_c, ids) => { calls.deleted.push(...ids); return {}; } }) }) } } };
};
const req = (body, h = { 'x-webhook-secret': 's3' }, method = 'POST') => new Request('http://x/', { method, headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
const subs = [{ id: '1', user_id: 'u1', endpoint: 'e1', p256dh: 'k', auth: 'a' }, { id: '2', user_id: 'u1', endpoint: 'e2', p256dh: 'k', auth: 'a' }, { id: '3', user_id: 'u2', endpoint: 'e3', p256dh: 'k', auth: 'a' }];
let m = mk(subs);
assert.equal((await handle(req({ user_ids: ['u1'], title: 'T' }, {}), m.deps)).status, 403);
assert.equal((await handle(req({ user_ids: ['u1'], title: 'T' }, { 'x-webhook-secret': 'bad' }), m.deps)).status, 403);
assert.equal((await handle(new Request('http://x/', { method: 'GET' }), m.deps)).status, 405);
assert.equal((await handle(req('{oops'), m.deps)).status, 400);
assert.equal((await handle(req({ user_ids: [], title: 'T' }), m.deps)).status, 400);
let r = await handle(req({ user_ids: ['u1'], title: 'طلب جديد #5', body: 'حي · سعد', url: 'driver/', tag: 'order-5' }), m.deps);
let j = await r.json(); assert.equal(r.status, 200); assert.deepEqual([j.sent, j.failed, j.removed], [2, 0, 0]);
assert.deepEqual(m.calls.sent.map((x) => x[0]).sort(), ['e1', 'e2']); assert.equal(m.calls.sent[0][1].title, 'طلب جديد #5'); assert.equal(m.calls.vapid[0], 'mailto:a@b.c');
// اشتراك منتهٍ يُحذف، وفشل آخر يُحسب
m = mk(subs, { e1: 410, e2: 500 });
j = await (await handle(req({ user_ids: ['u1'], title: 'T' }), m.deps)).json();
assert.deepEqual([j.sent, j.failed, j.removed], [0, 1, 1]); assert.deepEqual(m.calls.deleted, ['1']);
// مفاتيح VAPID غير مضبوطة
m = mk(subs); m.deps.env = (k) => (k === 'WEBHOOK_SECRET' ? 's3' : undefined);
assert.equal((await handle(req({ user_ids: ['u1'], title: 'T' }), m.deps)).status, 500);
// بدون سر مضبوط يرفض الجميع
m = mk(subs); m.deps.env = () => undefined; assert.equal((await handle(req({ user_ids: ['u1'], title: 'T' }, { 'x-webhook-secret': '' }), m.deps)).status, 403);
console.log('HANDLER TESTS PASSED');
