-- إشعارات Web Push: جدول الاشتراكات، دوال التسجيل، ومشغّل يرسل عند أحداث الطلبات
-- يُنفَّذ بعد 001_schema.sql. الإرسال الفعلي يتم في Edge Function اسمها send-push (انظر README).

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net غير متاح هنا: لن تُرسل التنبيهات حتى تفعّله من Database ← Extensions';
end $$;

-- مخطط خاص غير مكشوف عبر API: يحمل الإعدادات السرية ودوال الإرسال
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

create table if not exists app_private.config (key text primary key, value text not null);
revoke all on app_private.config from public, anon, authenticated;

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text not null default '',
  created_at  timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy push_select_own on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon, authenticated;
grant select on public.push_subscriptions to authenticated;

-- تسجيل الاشتراك عبر دالة: تنقل الاشتراك للمستخدم الحالي إذا كان الجهاز مشتركاً بحساب آخر
create or replace function public.register_push(p_endpoint text, p_p256dh text, p_auth text, p_ua text default '') returns void
language sql security definer set search_path = public as $$
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  select auth.uid(), p_endpoint, p_p256dh, p_auth, coalesce(p_ua, '')
  where auth.uid() is not null and exists (select 1 from public.profiles where id = auth.uid() and role <> 'pending')
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent
$$;
create or replace function public.unregister_push(p_endpoint text) returns void
language sql security definer set search_path = public as
$$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid() $$;
revoke all on function public.register_push(text, text, text, text), public.unregister_push(text) from public, anon, authenticated;
grant execute on function public.register_push(text, text, text, text), public.unregister_push(text) to authenticated;

-- إرسال طلب للـ Edge Function. لا يكسر كتابة الطلبات أبداً إذا فشل أو لم يُضبط
create or replace function app_private.push_notify(p_users uuid[], p_title text, p_body text, p_url text, p_tag text) returns void
language plpgsql security definer set search_path = public, app_private as $$
declare u text; s text;
begin
  if p_users is null or coalesce(array_length(p_users, 1), 0) = 0 then return; end if;
  select value into u from app_private.config where key = 'push_url';
  select value into s from app_private.config where key = 'push_secret';
  if u is null or s is null then return; end if;
  perform net.http_post(
    url := u,
    body := jsonb_build_object('user_ids', to_jsonb(p_users), 'title', p_title, 'body', p_body, 'url', p_url, 'tag', p_tag),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', s));
exception when others then
  raise warning 'push_notify failed: %', sqlerrm;
end $$;

create or replace function app_private.orders_push() returns trigger
language plpgsql security definer set search_path = public, app_private as $$
declare drv uuid[]; oldd uuid[]; staff uuid[]; amt int; tag text := 'order-' || new.no;
begin
  amt := case new.payment when 'prepaid' then new.fee else new.price + new.fee end;
  -- طلب جديد للمندوب
  if new.driver_id is not null and (tg_op = 'INSERT' or new.driver_id is distinct from old.driver_id) then
    select array_agg(user_id) into drv from public.drivers where id = new.driver_id and user_id is not null;
    perform app_private.push_notify(drv, 'طلب جديد #' || new.no, coalesce(new.area_name, '') || ' · ' || new.customer || ' · ' || amt, 'driver/', tag);
  end if;
  if tg_op = 'UPDATE' then
    -- سُحب الطلب من مندوب
    if old.driver_id is not null and new.driver_id is distinct from old.driver_id then
      select array_agg(user_id) into oldd from public.drivers where id = old.driver_id and user_id is not null;
      perform app_private.push_notify(oldd, 'سُحب الطلب #' || new.no, 'تم تعيينه لمندوب آخر أو إزالته منك', 'driver/', tag);
    end if;
    -- أُلغي طلب المندوب
    if new.status = 'cancelled' and old.status <> 'cancelled' and new.driver_id is not null then
      select array_agg(user_id) into drv from public.drivers where id = new.driver_id and user_id is not null;
      perform app_private.push_notify(drv, 'أُلغي الطلب #' || new.no, coalesce(new.cancel_reason, ''), 'driver/', tag);
    end if;
    -- تسليم أو رجوع للمحل: يُبلَّغ فريق الإدارة
    if new.status in ('delivered', 'returned') and old.status <> new.status then
      select array_agg(id) into staff from public.profiles where role in ('admin', 'dispatcher');
      perform app_private.push_notify(staff,
        case new.status when 'delivered' then 'تم تسليم الطلب #' else 'رجع الطلب للمحل #' end || new.no,
        coalesce(nullif(new.driver_name, ''), 'بدون مندوب') || ' · ' || coalesce(new.area_name, ''), '#orders', tag);
    end if;
  end if;
  return null;
end $$;

create trigger orders_push_trg after insert or update on public.orders
  for each row execute function app_private.orders_push();
