-- نظام توصيل السماوة: المخطط الكامل (جداول، صلاحيات RLS، دوال، تحديث لحظي)
-- يُنفَّذ مرة واحدة من Supabase: SQL Editor ← New query ← الصق الملف ← Run

-- ---------------------------------------------------------------- الجداول

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text not null default '',
  role        text not null default 'pending' check (role in ('pending','admin','dispatcher','driver')),
  created_at  timestamptz not null default now()
);

create table public.settings (
  id           int primary key default 1 check (id = 1),
  name         text not null default 'مركز توصيل السماوة',
  accepting    boolean not null default true,
  driver_share int not null default 80 check (driver_share between 0 and 100),
  alert_min    int not null default 5,
  late_min     int not null default 45,
  currency     text not null default 'د.ع',
  default_fee  int not null default 2000,
  phone        text not null default '',
  address      text not null default '',
  footer       text not null default 'شكراً لتعاملكم معنا',
  updated_at   timestamptz not null default now()
);
insert into public.settings (id) values (1);

create table public.areas (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  fee         int  not null default 2000 check (fee >= 0),
  lat         double precision,
  lng         double precision,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.shops (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  owner       text not null default '',
  phone       text not null default '',
  address     text not null default '',
  area_id     uuid references public.areas(id) on delete set null,
  commission  numeric(5,2) not null default 10 check (commission between 0 and 100),
  active      boolean not null default true,
  notes       text not null default '',
  created_at  timestamptz not null default now()
);

create table public.drivers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid unique references public.profiles(id) on delete set null,
  name        text not null,
  phone       text not null default '',
  vehicle     text not null default 'bike' check (vehicle in ('bike','tuktuk','car')),
  plate       text not null default '',
  rental      boolean not null default false,
  active      boolean not null default true,
  online      boolean not null default false,
  area_id     uuid references public.areas(id) on delete set null,
  notes       text not null default '',
  lat         double precision,
  lng         double precision,
  pinged_at   timestamptz,
  created_at  timestamptz not null default now()
);

create table public.orders (
  id            uuid primary key default gen_random_uuid(),
  no            bigint generated always as identity unique,
  tk            text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  shop_id       uuid references public.shops(id) on delete set null,
  shop_name     text not null default '',
  area_id       uuid references public.areas(id) on delete set null,
  area_name     text not null default '',
  customer      text not null,
  phone         text not null,
  address       text not null default '',
  items         text not null,
  price         int  not null default 0 check (price >= 0),
  fee           int  not null default 0 check (fee >= 0),
  payment       text not null default 'cash' check (payment in ('cash','prepaid')),
  driver_id     uuid references public.drivers(id) on delete set null,
  driver_name   text not null default '',
  status        text not null default 'pending'
                check (status in ('pending','searching','accepted','picked','delivering','delivered','returned','cancelled')),
  cancel_reason text not null default '',
  times         jsonb not null default '{}'::jsonb,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index orders_created_idx on public.orders (created_at desc);
create index orders_driver_idx  on public.orders (driver_id, status);
create index orders_shop_idx    on public.orders (shop_id);

create table public.settlements (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('driver','shop')),
  ref_id      uuid not null,
  amount      bigint not null,
  n           int not null,
  up_to       bigint not null,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index settlements_ref_idx on public.settlements (kind, ref_id, up_to desc);

create table public.complaints (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid references public.orders(id) on delete set null,
  order_no    bigint,
  type        text not null,
  text        text not null,
  status      text not null default 'open' check (status in ('open','resolved')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  actor_name  text not null default '',
  action      text not null,
  order_id    uuid
);
create index audit_at_idx on public.audit_logs (at desc);

-- ---------------------------------------------------------------- دوال مساعدة

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() in ('admin','dispatcher'), false) $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() = 'admin', false) $$;

create or replace function public.my_driver_id() returns uuid
language sql stable security definer set search_path = public as
$$ select id from public.drivers where user_id = auth.uid() $$;

create or replace function public.can_transition(a text, b text) returns boolean
language sql immutable as $$
  select case a
    when 'pending'    then b in ('searching','accepted','cancelled')
    when 'searching'  then b in ('accepted','cancelled')
    when 'accepted'   then b in ('picked','searching','cancelled')
    when 'picked'     then b in ('delivering','cancelled')
    when 'delivering' then b in ('delivered','returned','cancelled')
    else false end
$$;

create or replace function public.status_label(s text) returns text
language sql immutable as $$
  select case s
    when 'pending' then 'بانتظار الإدارة' when 'searching' then 'يدوّر على مندوب' when 'accepted' then 'مقبول'
    when 'picked' then 'استلم الطلب' when 'delivering' then 'بالطريق للزبون' when 'delivered' then 'تم التوصيل'
    when 'returned' then 'راجع للمحل' when 'cancelled' then 'ملغي' else s end
$$;

-- ---------------------------------------------------------------- مستخدمون جدد

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          coalesce(new.raw_user_meta_data->>'phone', ''),
          -- أول مستخدم يسجّل يصبح المدير، والبقية بانتظار الموافقة
          case when exists (select 1 from public.profiles where role = 'admin') then 'pending' else 'admin' end);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- منطق الطلبات

create or replace function public.orders_before() returns trigger
language plpgsql set search_path = public as $$
declare
  ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if tg_op = 'INSERT' then
    if new.driver_id is not null and new.status in ('pending','searching') then new.status := 'accepted'; end if;
    new.times := coalesce(new.times, '{}'::jsonb) || jsonb_build_object('pending', ms);
    if new.status <> 'pending' then new.times := new.times || jsonb_build_object(new.status, ms); end if;
  else
    if new.driver_id is distinct from old.driver_id then
      if new.driver_id is not null and new.status in ('pending','searching') then new.status := 'accepted';
      elsif new.driver_id is null and new.status = 'accepted' then new.status := 'searching'; end if;
    end if;
    if new.status is distinct from old.status then
      if not public.can_transition(old.status, new.status) then
        raise exception 'انتقال حالة غير مسموح: % إلى %', old.status, new.status using errcode = 'P0001';
      end if;
      new.times := new.times || jsonb_build_object(new.status, ms);
    end if;
    new.no := old.no; new.tk := old.tk; new.created_at := old.created_at;
  end if;

  if new.shop_id is not null and (tg_op = 'INSERT' or new.shop_id is distinct from old.shop_id) then
    select name into new.shop_name from public.shops where id = new.shop_id;
  end if;
  if new.area_id is not null and (tg_op = 'INSERT' or new.area_id is distinct from old.area_id) then
    select name into new.area_name from public.areas where id = new.area_id;
  end if;
  if tg_op = 'INSERT' or new.driver_id is distinct from old.driver_id then
    new.driver_name := coalesce((select name from public.drivers where id = new.driver_id), '');
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger orders_before_trg before insert or update on public.orders
  for each row execute function public.orders_before();

create or replace function public.orders_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := coalesce((select full_name from public.profiles where id = auth.uid()), '');
begin
  if tg_op = 'INSERT' then
    insert into public.audit_logs (actor, actor_name, action, order_id) values (auth.uid(), nm, 'طلب جديد #' || new.no, new.id);
  else
    if new.status is distinct from old.status then
      insert into public.audit_logs (actor, actor_name, action, order_id)
      values (auth.uid(), nm, '#' || new.no || ' ← ' || public.status_label(new.status), new.id);
    end if;
    if new.driver_id is distinct from old.driver_id then
      insert into public.audit_logs (actor, actor_name, action, order_id)
      values (auth.uid(), nm, '#' || new.no || case when new.driver_id is null then ' ← بدون مندوب' else ' ← المندوب ' || new.driver_name end, new.id);
    end if;
  end if;
  return null;
end $$;

create trigger orders_audit_trg after insert or update on public.orders
  for each row execute function public.orders_audit();

-- ---------------------------------------------------------------- دوال المندوب

create or replace function public.driver_advance(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare o public.orders; nxt text;
begin
  select * into o from public.orders where id = p_order;
  if not found or o.driver_id is distinct from public.my_driver_id() then
    raise exception 'الطلب غير مسند إليك' using errcode = '42501';
  end if;
  nxt := case o.status when 'accepted' then 'picked' when 'picked' then 'delivering' when 'delivering' then 'delivered' end;
  if nxt is null then raise exception 'لا يمكن تقديم هذه الحالة' using errcode = 'P0001'; end if;
  update public.orders set status = nxt where id = p_order;
  return nxt;
end $$;

create or replace function public.driver_set_online(p_online boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.drivers set online = p_online where user_id = auth.uid() and active;
  if not found then raise exception 'حساب المندوب غير مفعّل' using errcode = '42501'; end if;
end $$;

create or replace function public.driver_set_area(p_area uuid) returns void
language sql security definer set search_path = public as
$$ update public.drivers set area_id = p_area where user_id = auth.uid() $$;

create or replace function public.driver_ping(p_lat double precision, p_lng double precision) returns void
language sql security definer set search_path = public as
$$ update public.drivers set lat = p_lat, lng = p_lng, pinged_at = now() where user_id = auth.uid() and active and online $$;

-- ---------------------------------------------------------------- الحسابات

create or replace function public.driver_balances()
returns table (driver_id uuid, n bigint, collected bigint, earn bigint, owes bigint, up_to bigint)
language sql stable security definer set search_path = public as $$
  with share as (select driver_share from public.settings where id = 1),
  last as (select ref_id, max(up_to) as up from public.settlements where kind = 'driver' group by ref_id),
  agg as (
    select d.id as did,
           count(o.id) as n,
           coalesce(sum(case o.payment when 'prepaid' then o.fee else o.price + o.fee end), 0)::bigint as collected,
           coalesce(sum(round(o.fee * (select driver_share from share) / 100.0)), 0)::bigint as earn,
           coalesce(max((o.times->>'delivered')::bigint), 0) as up_to
    from public.drivers d
    left join last l on l.ref_id = d.id
    left join public.orders o on o.driver_id = d.id and o.status = 'delivered'
         and (o.times->>'delivered')::bigint > coalesce(l.up, 0)
    where public.is_staff() or d.id = public.my_driver_id()
    group by d.id)
  select did, n, collected, earn, collected - earn, up_to from agg
$$;

create or replace function public.shop_balances()
returns table (shop_id uuid, n bigint, sales bigint, commission bigint, owed bigint, up_to bigint)
language sql stable security definer set search_path = public as $$
  with last as (select ref_id, max(up_to) as up from public.settlements where kind = 'shop' group by ref_id),
  agg as (
    select s.id as sid,
           count(o.id) as n,
           coalesce(sum(o.price), 0)::bigint as sales,
           coalesce(sum(round(o.price * s.commission / 100.0)), 0)::bigint as commission,
           coalesce(max((o.times->>'delivered')::bigint), 0) as up_to
    from public.shops s
    left join last l on l.ref_id = s.id
    left join public.orders o on o.shop_id = s.id and o.status = 'delivered'
         and (o.times->>'delivered')::bigint > coalesce(l.up, 0)
    where public.is_staff()
    group by s.id)
  select sid, n, sales, commission, sales - commission, up_to from agg
$$;

create or replace function public.settle_driver(p_driver uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare b record; nm text;
begin
  if not public.is_staff() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into b from public.driver_balances() where driver_id = p_driver;
  if b.n is null or b.n = 0 then raise exception 'لا توجد طلبات غير مسدّدة' using errcode = 'P0001'; end if;
  insert into public.settlements (kind, ref_id, amount, n, up_to) values ('driver', p_driver, b.owes, b.n, b.up_to);
  select name into nm from public.drivers where id = p_driver;
  insert into public.audit_logs (actor, actor_name, action)
  values (auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'استلام فلوس من ' || nm || ': ' || b.owes);
  return b.owes;
end $$;

create or replace function public.settle_shop(p_shop uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare b record; nm text;
begin
  if not public.is_staff() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into b from public.shop_balances() where shop_id = p_shop;
  if b.n is null or b.n = 0 then raise exception 'لا توجد مستحقات' using errcode = 'P0001'; end if;
  insert into public.settlements (kind, ref_id, amount, n, up_to) values ('shop', p_shop, b.owed, b.n, b.up_to);
  select name into nm from public.shops where id = p_shop;
  insert into public.audit_logs (actor, actor_name, action)
  values (auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'تسديد للمحل ' || nm || ': ' || b.owed);
  return b.owed;
end $$;

-- ---------------------------------------------------------------- إدارة المستخدمين

create or replace function public.approve_user(p_user uuid, p_role text, p_driver uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  if not public.is_admin() then raise exception 'للمدير فقط' using errcode = '42501'; end if;
  if p_role not in ('pending','admin','dispatcher','driver') then raise exception 'دور غير صالح'; end if;
  select * into pr from public.profiles where id = p_user;
  if not found then raise exception 'المستخدم غير موجود'; end if;
  if p_user = auth.uid() and p_role <> 'admin' then raise exception 'لا يمكنك إنزال صلاحيتك أنت'; end if;
  update public.profiles set role = p_role where id = p_user;
  update public.drivers set user_id = null, online = false where user_id = p_user and p_role <> 'driver';
  if p_role = 'driver' then
    if p_driver is not null then
      update public.drivers set user_id = p_user where id = p_driver;
    elsif not exists (select 1 from public.drivers where user_id = p_user) then
      insert into public.drivers (user_id, name, phone) values (p_user, pr.full_name, pr.phone);
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- تتبع الزبون (عام، بدون دخول)

create or replace function public.track_order(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'no', o.no, 'status', o.status, 'times', o.times,
    'shop', o.shop_name, 'area', o.area_name,
    'driver', split_part(o.driver_name, ' ', 1),
    'pay', o.payment,
    'total', case o.payment when 'prepaid' then o.fee else o.price + o.fee end,
    'co', (select name from public.settings where id = 1),
    'cur', (select currency from public.settings where id = 1),
    'upd', floor(extract(epoch from o.updated_at) * 1000),
    'lat', case when o.status in ('picked','delivering') and d.pinged_at > now() - interval '10 minutes' then d.lat end,
    'lng', case when o.status in ('picked','delivering') and d.pinged_at > now() - interval '10 minutes' then d.lng end)
  from public.orders o left join public.drivers d on d.id = o.driver_id
  where o.tk = p_token
$$;

-- ---------------------------------------------------------------- الصلاحيات (RLS)

alter table public.profiles    enable row level security;
alter table public.settings    enable row level security;
alter table public.areas       enable row level security;
alter table public.shops       enable row level security;
alter table public.drivers     enable row level security;
alter table public.orders      enable row level security;
alter table public.settlements enable row level security;
alter table public.complaints  enable row level security;
alter table public.audit_logs  enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid() and role = public.my_role());

-- settings: الكل (بعد الدخول) يقرأ، المدير يعدّل
create policy settings_select on public.settings for select to authenticated using (true);
create policy settings_update on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- areas: قراءة لكل المسجلين، تعديل للموظفين
create policy areas_select on public.areas for select to authenticated using (true);
create policy areas_write  on public.areas for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- shops: الموظفون فقط
create policy shops_all on public.shops for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- drivers: الموظفون كل شيء، المندوب يقرأ سجله فقط (التعديل عبر الدوال)
create policy drivers_staff on public.drivers for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy drivers_self_select on public.drivers for select to authenticated using (user_id = auth.uid());

-- orders: الموظفون كل شيء، المندوب يقرأ طلباته فقط (التقديم عبر driver_advance)
create policy orders_staff on public.orders for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy orders_driver_select on public.orders for select to authenticated
  using (driver_id is not null and driver_id = public.my_driver_id());

-- بقية الجداول: الموظفون فقط
create policy settlements_staff on public.settlements for select to authenticated using (public.is_staff());
create policy complaints_staff  on public.complaints  for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy audit_select      on public.audit_logs  for select to authenticated using (public.is_staff());

-- منح الجداول والدوال
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select, update on public.settings to authenticated;
grant select, insert, update, delete on public.areas, public.shops, public.drivers, public.orders, public.complaints to authenticated;
grant select on public.settlements, public.audit_logs to authenticated;

grant execute on function public.my_role(), public.is_staff(), public.is_admin(), public.my_driver_id(),
  public.driver_advance(uuid), public.driver_set_online(boolean), public.driver_set_area(uuid),
  public.driver_ping(double precision, double precision), public.driver_balances(), public.shop_balances(),
  public.settle_driver(uuid), public.settle_shop(uuid), public.approve_user(uuid, text, uuid), public.status_label(text),
  public.can_transition(text, text) to authenticated;
grant execute on function public.track_order(text) to anon, authenticated;

-- ---------------------------------------------------------------- التحديث اللحظي

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.orders, public.drivers, public.shops, public.areas, public.complaints,
      public.settlements, public.audit_logs, public.profiles, public.settings;
  end if;
end $$;
