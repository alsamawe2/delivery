\set ON_ERROR_STOP on
-- يحاكي pg_net: يسجل الطلبات بدل إرسالها
create schema net;
create table public.test_calls (id serial primary key, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$ begin insert into public.test_calls(url, body, headers) values (url, body, headers); return 1; end $$;

insert into auth.users (id, raw_user_meta_data) values
 ('10000000-0000-0000-0000-000000000001', '{"full_name":"مدير"}'),
 ('10000000-0000-0000-0000-000000000002', '{"full_name":"موظف"}'),
 ('10000000-0000-0000-0000-000000000003', '{"full_name":"مندوب1","phone":"1"}'),
 ('10000000-0000-0000-0000-000000000004', '{"full_name":"مندوب2","phone":"2"}'),
 ('10000000-0000-0000-0000-000000000005', '{"full_name":"معلّق"}');
-- (قاعدة الاختبار فيها مستخدمون سابقون من rls_test؛ هؤلاء إضافيون والأول بينهم ليس مديراً)
update profiles set role='admin' where id='10000000-0000-0000-0000-000000000001';
update profiles set role='dispatcher' where id='10000000-0000-0000-0000-000000000002';
update profiles set role='driver' where id in ('10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000004');
insert into drivers (id,user_id,name) values
 ('e0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','مندوب1'),
 ('e0000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000004','مندوب2');

-- بدون إعداد: لا إرسال ولا خطأ
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
insert into orders (id,customer,phone,items,price,fee,driver_id,area_id) values
 ('f0000000-0000-0000-0000-000000000001','ز1','1','x',10000,2500,'e0000000-0000-0000-0000-000000000001', null);
reset role;
do $$ begin assert (select count(*) from test_calls)=0, 'no config → no call'; end $$;

insert into app_private.config values ('push_url','https://x.supabase.co/functions/v1/send-push'),('push_secret','s3cret');

-- تعيين مندوب عند الإنشاء
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
insert into orders (id,customer,phone,items,price,fee,driver_id) values
 ('f0000000-0000-0000-0000-000000000002','ز2','2','x',10000,2500,'e0000000-0000-0000-0000-000000000001');
reset role;
do $$ declare c record; begin
  select * into c from test_calls order by id desc limit 1;
  assert c.url='https://x.supabase.co/functions/v1/send-push', 'url';
  assert c.headers->>'x-webhook-secret'='s3cret', 'secret header';
  assert c.body->'user_ids' = '["10000000-0000-0000-0000-000000000003"]'::jsonb, 'driver recipient';
  assert c.body->>'title' like 'طلب جديد #%', 'title';
  assert c.body->>'url'='driver/', 'driver url';
end $$;

-- سحب الطلب من مندوب وإعطاؤه لآخر: يُبلَّغ القديم والجديد
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
reset role; delete from test_calls;
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
update orders set driver_id='e0000000-0000-0000-0000-000000000002' where id='f0000000-0000-0000-0000-000000000002';
reset role;
do $$ begin
  assert (select count(*) from test_calls)=2, 'old+new driver notified';
  assert exists (select 1 from test_calls where body->>'title' like 'سُحب الطلب%' and body->'user_ids'='["10000000-0000-0000-0000-000000000003"]'::jsonb), 'old driver';
  assert exists (select 1 from test_calls where body->>'title' like 'طلب جديد%' and body->'user_ids'='["10000000-0000-0000-0000-000000000004"]'::jsonb), 'new driver';
end $$;

-- تسليم: يُبلَّغ الإدارة فقط (لا المعلّق ولا المندوبين)
delete from test_calls;
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
select driver_advance('f0000000-0000-0000-0000-000000000002');
select driver_advance('f0000000-0000-0000-0000-000000000002');
select driver_advance('f0000000-0000-0000-0000-000000000002');
reset role;
do $$ declare c record; begin
  select * into c from test_calls where body->>'title' like 'تم تسليم%';
  assert c.id is not null, 'delivered push';
  assert c.body->'user_ids' @> '["10000000-0000-0000-0000-000000000001","10000000-0000-0000-0000-000000000002"]'::jsonb, 'staff recipients';
  assert not (c.body->'user_ids' ? '10000000-0000-0000-0000-000000000005'), 'pending excluded';
  assert not (c.body->'user_ids' ? '10000000-0000-0000-0000-000000000004'), 'driver excluded';
  assert c.body->>'url'='#orders', 'staff url';
end $$;

-- إلغاء طلب مُسند: يُبلَّغ مندوبه
delete from test_calls;
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
insert into orders (id,customer,phone,items,price,fee,driver_id) values ('f0000000-0000-0000-0000-000000000003','ز3','3','x',1,1,'e0000000-0000-0000-0000-000000000001');
update orders set status='cancelled', cancel_reason='الزبون ما رد' where id='f0000000-0000-0000-0000-000000000003';
reset role;
do $$ begin assert exists (select 1 from test_calls where body->>'title' like 'أُلغي الطلب%' and body->>'body'='الزبون ما رد'), 'cancel push'; end $$;

-- فشل pg_net لا يكسر كتابة الطلب
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$ begin raise exception 'network down'; end $$;
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
insert into orders (id,customer,phone,items,price,fee,driver_id) values ('f0000000-0000-0000-0000-000000000004','ز4','4','x',1,1,'e0000000-0000-0000-0000-000000000001');
reset role;
do $$ begin assert exists (select 1 from orders where id='f0000000-0000-0000-0000-000000000004'), 'order survives push failure'; end $$;

-- الاشتراكات: تسجيل، نقل بين المستخدمين، عزل
set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
select register_push('https://push.example/abc','k1','a1','UA');
do $$ begin assert (select count(*) from push_subscriptions)=1, 'own sub visible'; end $$;
reset role; set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ begin assert (select count(*) from push_subscriptions)=0, 'other user sees none'; end $$;
select register_push('https://push.example/abc','k2','a2','UA2');  -- نفس الجهاز بحساب آخر
do $$ begin assert (select count(*) from push_subscriptions)=1 and (select p256dh from push_subscriptions)='k2', 'moved to new user'; end $$;
select unregister_push('https://push.example/abc');
do $$ begin assert (select count(*) from push_subscriptions)=0, 'unregistered'; end $$;
-- المعلّق لا يسجل
reset role; set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
select register_push('https://push.example/p','k','a','');
reset role;
do $$ begin assert (select count(*) from push_subscriptions)=0, 'pending cannot subscribe'; end $$;
-- العميل لا يصل لإعدادات السر ولا لدالة الإرسال
set role authenticated;
do $$ begin
  begin perform * from app_private.config; assert false,'config readable'; exception when insufficient_privilege then null; end;
  begin perform app_private.push_notify(array[gen_random_uuid()],'x','y','z','t'); assert false,'push_notify callable'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'PUSH TESTS PASSED' as result;
