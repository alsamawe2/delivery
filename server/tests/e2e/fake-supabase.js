(function () {
  const KEY = 'fakedb';
  const rid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const hex16 = () => Array.from({ length: 16 }, () => (Math.random() * 16 | 0).toString(16)).join('');
  const now = () => Date.now();
  let DB = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (!DB) {
    const u = ['u-admin', 'u-disp', 'u-driver', 'u-pend'];
    DB = { users: [{ id: u[0], email: 'admin@x' }, { id: u[1], email: 'disp@x' }, { id: u[2], email: 'driver@x' }, { id: u[3], email: 'pend@x' }], seq: 0,
      profiles: [{ id: u[0], full_name: 'المدير', phone: '0770', role: 'admin', created_at: new Date().toISOString() }, { id: u[1], full_name: 'موظف', phone: '0771', role: 'dispatcher', created_at: new Date().toISOString() },
        { id: u[2], full_name: 'علي كاظم', phone: '0772', role: 'driver', created_at: new Date().toISOString() }, { id: u[3], full_name: 'مستخدم جديد', phone: '0773', role: 'pending', created_at: new Date().toISOString() }],
      settings: [{ id: 1, name: 'مركز توصيل السماوة', accepting: true, driver_share: 80, alert_min: 5, late_min: 45, currency: 'د.ع', default_fee: 2000, phone: '07700000000', address: 'السماوة', footer: 'شكراً لتعاملكم' }],
      areas: [{ id: 'a1', name: 'حي الجمهوري', fee: 2500, lat: 31.34, lng: 45.27, active: true, created_at: new Date().toISOString() }, { id: 'a2', name: 'وسط السماوة', fee: 2000, lat: 31.332, lng: 45.281, active: true, created_at: new Date().toISOString() }],
      shops: [{ id: 's1', name: 'مطعم الفرات', owner: 'أبو علي', phone: '0780', address: '', area_id: 'a2', commission: 10, active: true, notes: '', created_at: new Date().toISOString() }],
      drivers: [{ id: 'd1', user_id: 'u-driver', name: 'علي كاظم', phone: '0772', vehicle: 'bike', plate: '123', rental: false, active: true, online: false, area_id: 'a1', notes: '', lat: null, lng: null, pinged_at: null, created_at: new Date().toISOString() },
        { id: 'd2', user_id: null, name: 'حيدر جواد', phone: '0774', vehicle: 'tuktuk', plate: '', rental: false, active: true, online: true, area_id: 'a2', notes: '', lat: 31.33, lng: 45.285, pinged_at: new Date().toISOString(), created_at: new Date().toISOString() }],
      orders: [], settlements: [], complaints: [], audit_logs: [], push_subscriptions: [] };
  }
  const save = () => localStorage.setItem(KEY, JSON.stringify(DB));
  const sess = () => JSON.parse(sessionStorage.getItem('fsess') || 'null');
  const me = () => { const s = sess(); return s ? s.user.id : null; };
  const myRole = () => { const p = DB.profiles.find((x) => x.id === me()); return p ? p.role : null; };
  const isStaff = () => ['admin', 'dispatcher'].includes(myRole());
  const myDriver = () => DB.drivers.find((d) => d.user_id === me());
  const handlers = [];
  const emit = (table, type, nw, old) => handlers.forEach((h) => { if (h.table === table) h.cb({ eventType: type, new: nw, old: old || {} }); });
  const T = (t) => (t === 'logs' ? 'audit_logs' : t);
  const ms = () => Date.now();
  const label = { pending: 'بانتظار الإدارة', searching: 'يدوّر على مندوب', accepted: 'مقبول', picked: 'استلم الطلب', delivering: 'بالطريق للزبون', delivered: 'تم التوصيل', returned: 'راجع للمحل', cancelled: 'ملغي' };
  const ok = { pending: ['searching', 'accepted', 'cancelled'], searching: ['accepted', 'cancelled'], accepted: ['picked', 'searching', 'cancelled'], picked: ['delivering', 'cancelled'], delivering: ['delivered', 'returned', 'cancelled'] };
  function audit(a, oid) { const p = DB.profiles.find((x) => x.id === me()); const r = { id: ++DB.seq, at: new Date().toISOString(), actor: me(), actor_name: p ? p.full_name : '', action: a, order_id: oid || null }; DB.audit_logs.unshift(r); emit('audit_logs', 'INSERT', r); }
  function orderTrigger(nw, old) {
    const t = ms();
    if (!old) { if (nw.driver_id && ['pending', 'searching'].includes(nw.status)) nw.status = 'accepted'; nw.times = { pending: t }; if (nw.status !== 'pending') nw.times[nw.status] = t; }
    else {
      if (nw.driver_id !== old.driver_id) { if (nw.driver_id && ['pending', 'searching'].includes(nw.status)) nw.status = 'accepted'; else if (!nw.driver_id && nw.status === 'accepted') nw.status = 'searching'; }
      if (nw.status !== old.status) { if (!(ok[old.status] || []).includes(nw.status)) throw { code: 'P0001', message: 'انتقال حالة غير مسموح: ' + old.status + ' إلى ' + nw.status }; nw.times = Object.assign({}, nw.times, { [nw.status]: t }); }
    }
    const sh = DB.shops.find((s) => s.id === nw.shop_id); if (nw.shop_id && (!old || nw.shop_id !== old.shop_id)) nw.shop_name = sh ? sh.name : '';
    const ar = DB.areas.find((s) => s.id === nw.area_id); if (nw.area_id && (!old || nw.area_id !== old.area_id)) nw.area_name = ar ? ar.name : '';
    if (!old || nw.driver_id !== old.driver_id) { const d = DB.drivers.find((x) => x.id === nw.driver_id); nw.driver_name = d ? d.name : ''; }
    nw.updated_at = new Date().toISOString();
    if (!old) audit('طلب جديد #' + nw.no, nw.id); else { if (nw.status !== old.status) audit('#' + nw.no + ' ← ' + label[nw.status], nw.id); if (nw.driver_id !== old.driver_id) audit('#' + nw.no + (nw.driver_id ? ' ← المندوب ' + nw.driver_name : ' ← بدون مندوب'), nw.id); }
  }
  function visible(table) {
    let rows = DB[T(table)] || [];
    if (!isStaff()) {
      if (table === 'orders') { const d = myDriver(); rows = d ? rows.filter((o) => o.driver_id === d.id) : []; }
      else if (table === 'drivers') rows = rows.filter((d) => d.user_id === me());
      else if (table === 'profiles') rows = rows.filter((p) => p.id === me());
      else if (!['areas', 'settings'].includes(table)) rows = [];
    } else if (table === 'profiles' && myRole() !== 'admin') rows = rows.filter((p) => p.id === me());
    return rows;
  }
  class Q {
    constructor(t) { this.t = t; this.op = 'select'; this.f = []; }
    select() { if (this.op === 'insert') this.sel = true; return this; }
    eq(c, v) { this.f.push([c, v]); return this; }
    order(c, o) { this.ord = [c, o && o.ascending === false]; return this; }
    limit(n) { this.lim = n; return this; }
    single() { this.one = 'single'; return this; } maybeSingle() { this.one = 'maybe'; return this; }
    insert(r) { this.op = 'insert'; this.row = r; return this; } update(p) { this.op = 'update'; this.patch = p; return this; } delete() { this.op = 'delete'; return this; }
    then(res, rej) { return new Promise((r) => setTimeout(r, 5)).then(() => this.exec()).then(res, rej); }
    exec() {
      const tbl = T(this.t), match = (r) => this.f.every(([c, v]) => r[c] === v);
      try {
        if (this.op === 'select') {
          let rows = visible(this.t).filter(match).map((r) => JSON.parse(JSON.stringify(r)));
          if (this.ord) { const [c, d] = this.ord; rows.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (d ? -1 : 1)); }
          if (this.lim) rows = rows.slice(0, this.lim);
          if (this.one) return { data: rows[0] || null, error: this.one === 'single' && !rows[0] ? { message: 'no rows' } : null };
          return { data: rows, error: null };
        }
        if (!isStaff() && !['profiles'].includes(this.t)) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
        if (this.op === 'insert') {
          const r = Object.assign({ id: rid(), created_at: new Date().toISOString() }, this.row);
          if (this.t === 'orders') { r.no = (DB.orders.reduce((m, o) => Math.max(m, o.no), 0)) + 1; r.tk = hex16(); r.status = r.status || 'pending'; r.cancel_reason = ''; r.shop_name = ''; r.area_name = ''; r.driver_name = ''; r.created_by = me(); r.payment = r.payment || 'cash'; orderTrigger(r, null); }
          if (this.t === 'drivers') Object.assign(r, { online: false, lat: null, lng: null, pinged_at: null, vehicle: 'bike', rental: false, active: true }, this.row, { id: r.id });
          DB[tbl].unshift(r); save(); emit(this.t === 'logs' ? 'audit_logs' : tbl, 'INSERT', r); return { data: this.sel ? JSON.parse(JSON.stringify(r)) : null, error: null };
        }
        if (this.op === 'update') {
          let n = 0; DB[tbl].filter(match).forEach((r) => { const old = JSON.parse(JSON.stringify(r)); Object.assign(r, this.patch); if (tbl === 'orders') orderTrigger(r, old); n++; emit(tbl, 'UPDATE', r, old); }); save(); return { data: null, error: null };
        }
        if (this.op === 'delete') { DB[tbl].filter(match).forEach((r) => { DB[tbl].splice(DB[tbl].indexOf(r), 1); emit(tbl, 'DELETE', null, r); }); save(); return { data: null, error: null }; }
      } catch (e) { return { data: null, error: e }; }
    }
  }
  const lastUp = (kind, ref) => DB.settlements.filter((s) => s.kind === kind && s.ref_id === ref).reduce((m, s) => Math.max(m, s.up_to), 0);
  const share = () => DB.settings[0].driver_share;
  function dbal() { return DB.drivers.filter((d) => isStaff() || d.user_id === me()).map((d) => { const up = lastUp('driver', d.id), os = DB.orders.filter((o) => o.driver_id === d.id && o.status === 'delivered' && o.times.delivered > up);
    const collected = os.reduce((a, o) => a + (o.payment === 'prepaid' ? o.fee : o.price + o.fee), 0), earn = os.reduce((a, o) => a + Math.round(o.fee * share() / 100), 0);
    return { driver_id: d.id, n: os.length, collected, earn, owes: collected - earn, up_to: os.reduce((m, o) => Math.max(m, o.times.delivered), 0) }; }); }
  function sbal() { if (!isStaff()) return []; return DB.shops.map((s) => { const up = lastUp('shop', s.id), os = DB.orders.filter((o) => o.shop_id === s.id && o.status === 'delivered' && o.times.delivered > up);
    const sales = os.reduce((a, o) => a + o.price, 0), commission = os.reduce((a, o) => a + Math.round(o.price * s.commission / 100), 0);
    return { shop_id: s.id, n: os.length, sales, commission, owed: sales - commission, up_to: os.reduce((m, o) => Math.max(m, o.times.delivered), 0) }; }); }
  const RPC = {
    driver_balances: () => dbal(), shop_balances: () => sbal(),
    settle_driver: (a) => { const b = dbal().find((x) => x.driver_id === a.p_driver); if (!b || !b.n) throw { code: 'P0001', message: 'لا توجد طلبات غير مسدّدة' }; DB.settlements.unshift({ id: rid(), kind: 'driver', ref_id: a.p_driver, amount: b.owes, n: b.n, up_to: b.up_to, created_at: new Date().toISOString() }); save(); emit('settlements', 'INSERT', DB.settlements[0]); return b.owes; },
    settle_shop: (a) => { const b = sbal().find((x) => x.shop_id === a.p_shop); if (!b || !b.n) throw { code: 'P0001', message: 'لا توجد مستحقات' }; DB.settlements.unshift({ id: rid(), kind: 'shop', ref_id: a.p_shop, amount: b.owed, n: b.n, up_to: b.up_to, created_at: new Date().toISOString() }); save(); emit('settlements', 'INSERT', DB.settlements[0]); return b.owed; },
    approve_user: (a) => { if (myRole() !== 'admin') throw { code: '42501', message: 'للمدير فقط' }; const p = DB.profiles.find((x) => x.id === a.p_user); p.role = a.p_role;
      if (a.p_role === 'driver') { if (a.p_driver) DB.drivers.find((d) => d.id === a.p_driver).user_id = a.p_user; else if (!DB.drivers.some((d) => d.user_id === a.p_user)) { const d = { id: rid(), user_id: a.p_user, name: p.full_name, phone: p.phone, vehicle: 'bike', plate: '', rental: false, active: true, online: false, area_id: null, notes: '', created_at: new Date().toISOString() }; DB.drivers.push(d); emit('drivers', 'INSERT', d); } } save(); return null; },
    driver_advance: (a) => { const d = myDriver(), o = DB.orders.find((x) => x.id === a.p_order); if (!o || !d || o.driver_id !== d.id) throw { code: '42501', message: 'الطلب غير مسند إليك' };
      const nx = { accepted: 'picked', picked: 'delivering', delivering: 'delivered' }[o.status]; const old = JSON.parse(JSON.stringify(o)); o.status = nx; orderTrigger(o, old); save(); emit('orders', 'UPDATE', o, old); return nx; },
    register_push: (a) => { if (!me() || myRole() === 'pending') return null; const ex = DB.push_subscriptions.find((x) => x.endpoint === a.p_endpoint);
      if (ex) Object.assign(ex, { user_id: me(), p256dh: a.p_p256dh, auth: a.p_auth }); else DB.push_subscriptions.push({ id: rid(), user_id: me(), endpoint: a.p_endpoint, p256dh: a.p_p256dh, auth: a.p_auth }); save(); return null; },
    unregister_push: (a) => { DB.push_subscriptions = DB.push_subscriptions.filter((x) => !(x.endpoint === a.p_endpoint && x.user_id === me())); save(); return null; },
    driver_set_online: (a) => { const d = myDriver(); d.online = a.p_online; save(); emit('drivers', 'UPDATE', d); return null; },
    driver_set_area: (a) => { const d = myDriver(); d.area_id = a.p_area; save(); emit('drivers', 'UPDATE', d); return null; },
    driver_ping: (a) => { const d = myDriver(); d.lat = a.p_lat; d.lng = a.p_lng; d.pinged_at = new Date().toISOString(); save(); emit('drivers', 'UPDATE', d); return null; },
    track_order: (a) => { const o = DB.orders.find((x) => x.tk === a.p_token); if (!o) return null; const d = DB.drivers.find((x) => x.id === o.driver_id), live = d && d.pinged_at && ['picked', 'delivering'].includes(o.status);
      return { no: o.no, status: o.status, times: o.times, shop: o.shop_name, area: o.area_name, driver: (o.driver_name || '').split(' ')[0], pay: o.payment, total: o.payment === 'prepaid' ? o.fee : o.price + o.fee, co: DB.settings[0].name, cur: DB.settings[0].currency, upd: Date.parse(o.updated_at), lat: live ? d.lat : null, lng: live ? d.lng : null }; }
  };
  window.supabase = { createClient() {
    return {
      from: (t) => new Q(t),
      rpc: (n, a) => new Promise((r) => setTimeout(r, 5)).then(() => { try { return { data: RPC[n](a || {}), error: null }; } catch (e) { return { data: null, error: e }; } }),
      channel: () => { const ch = { on(type, f, cb) { handlers.push({ table: f.table, cb }); return ch; }, subscribe(cb) { setTimeout(() => cb && cb('SUBSCRIBED'), 5); return ch; } }; return ch; },
      auth: {
        getSession: async () => ({ data: { session: sess() } }),
        signInWithPassword: async ({ email }) => { const u = DB.users.find((x) => x.email === email); if (!u) return { error: { message: 'Invalid login credentials' } }; sessionStorage.setItem('fsess', JSON.stringify({ user: { id: u.id } })); return { data: {}, error: null }; },
        signUp: async ({ email, options }) => { const id = rid(); DB.users.push({ id, email }); DB.profiles.push({ id, full_name: options.data.full_name, phone: options.data.phone, role: 'pending', created_at: new Date().toISOString() }); save(); sessionStorage.setItem('fsess', JSON.stringify({ user: { id } })); return { data: { session: sess() }, error: null }; },
        signOut: async () => { sessionStorage.removeItem('fsess'); return {}; }
      }
    };
  } };
})();
