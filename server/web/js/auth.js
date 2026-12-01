// تسجيل الدخول وانتظار الموافقة وفحص الدور
import { sb, $, esc, configured, heroHtml, errMsg } from './lib.js';

export async function boot(root, { allow, home, title }) {
  if (!configured) {
    root.innerHTML = `<div class="auth">${heroHtml('إعداد مطلوب', 'لم يُضبط الاتصال', '')}<div class="panel">افتح الملف <b dir="ltr">js/config.js</b> وضع رابط مشروع Supabase والمفتاح العام، ثم أعد تحميل الصفحة. التفاصيل في ملف README.</div></div>`;
    return new Promise(() => {});
  }
  for (;;) {
    const { data } = await sb.auth.getSession();
    if (!data.session) { await loginScreen(root, title); continue; }
    const { data: prof, error } = await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle();
    if (error || !prof) { await sb.auth.signOut(); continue; }
    if (prof.role === 'pending') { await pendingScreen(root, prof); continue; }
    if (!allow.includes(prof.role)) { await wrongScreen(root, prof, home); continue; }
    return { user: data.session.user, profile: prof };
  }
}

function loginScreen(root, title) {
  return new Promise((resolve) => {
    let mode = 'in';
    const draw = (msg) => {
      root.innerHTML = `<div class="auth">${heroHtml('السماوة', esc(title), '')}
        <div class="panel"><div class="seg"><button type="button" data-m="in" class="${mode === 'in' ? 'on' : ''}">دخول</button><button type="button" data-m="up" class="${mode === 'up' ? 'on' : ''}">حساب جديد</button></div>
        <form id="authForm" autocomplete="on">
          ${mode === 'up' ? `<div class="field" style="margin-bottom:10px"><label for="a_name">الاسم الكامل</label><input id="a_name" required autocomplete="name"></div>
          <div class="field" style="margin-bottom:10px"><label for="a_phone">الهاتف</label><input id="a_phone" type="tel" dir="ltr" required autocomplete="tel"></div>` : ''}
          <div class="field" style="margin-bottom:10px"><label for="a_email">البريد الإلكتروني</label><input id="a_email" type="email" dir="ltr" required autocomplete="email"></div>
          <div class="field" style="margin-bottom:12px"><label for="a_pass">كلمة المرور</label><input id="a_pass" type="password" dir="ltr" minlength="6" required autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}"></div>
          <button class="btn primary block" type="submit" id="a_go">${mode === 'in' ? 'دخول' : 'إنشاء الحساب'}</button>
          <div class="err" id="a_err" role="alert">${msg || ''}</div></form>
          ${mode === 'up' ? '<p class="sm muted" style="margin:6px 0 0">بعد إنشاء الحساب يوافق المدير عليه ويحدد صلاحيتك.</p>' : ''}</div></div>`;
      root.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; draw(''); }));
      $('authForm').addEventListener('submit', async (e) => {
        e.preventDefault(); $('a_go').disabled = true; $('a_err').textContent = '';
        const email = $('a_email').value.trim(), password = $('a_pass').value;
        try {
          if (mode === 'in') {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) throw error; resolve();
          } else {
            const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name: $('a_name').value.trim(), phone: $('a_phone').value.trim() } } });
            if (error) throw error;
            if (data.session) resolve(); else { mode = 'in'; draw('تم إنشاء الحساب. افتح رابط التأكيد المرسل إلى بريدك ثم سجّل الدخول.'); }
          }
        } catch (err) {
          $('a_go').disabled = false;
          $('a_err').textContent = /invalid login/i.test(err.message) ? 'البريد أو كلمة المرور غير صحيحة' : errMsg(err);
        }
      });
    };
    draw('');
  });
}

function pendingScreen(root, prof) {
  return new Promise((resolve) => {
    root.innerHTML = `<div class="auth">${heroHtml('بانتظار الموافقة', esc(prof.full_name || 'حسابك'), '')}
      <div class="panel"><p style="margin:0 0 12px">تم إنشاء حسابك. ينتظر موافقة المدير وتحديد صلاحيتك. تتحدث هذه الصفحة تلقائياً.</p>
      <button class="btn block" id="p_out" type="button">تسجيل الخروج</button></div></div>`;
    const t = setInterval(async () => {
      const { data } = await sb.from('profiles').select('role').eq('id', prof.id).maybeSingle();
      if (data && data.role !== 'pending') { clearInterval(t); resolve(); }
    }, 8000);
    $('p_out').addEventListener('click', async () => { clearInterval(t); await sb.auth.signOut(); resolve(); });
  });
}

function wrongScreen(root, prof, home) {
  return new Promise((resolve) => {
    root.innerHTML = `<div class="auth">${heroHtml('صلاحية غير مناسبة', esc(prof.full_name || ''), '')}
      <div class="panel"><p style="margin:0 0 12px">هذا الحساب لا يملك صلاحية هذه الصفحة.</p>
      <a class="btn primary block" href="${esc(home)}" style="margin-bottom:8px">الذهاب للصفحة المناسبة</a>
      <button class="btn block" id="w_out" type="button">تسجيل الخروج</button></div></div>`;
    $('w_out').addEventListener('click', async () => { await sb.auth.signOut(); resolve(); });
  });
}

export async function logout() { await sb.auth.signOut(); location.reload(); }
