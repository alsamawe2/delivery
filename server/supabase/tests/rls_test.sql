\set ON_ERROR_STOP on
-- مستخدمون: الأول يصبح مديراً
insert into auth.users (id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001', '{"full_name":"المدير"}'),
 ('00000000-0000-0000-0000-000000000002', '{"full_name":"موظف"}'),
 ('00000000-0000-0000-0000-000000000003', '{"full_name":"علي المندوب","phone":"0771"}'),
 ('00000000-0000-0000-0000-000000000004', '{"full_name":"غريب"}');
do $$ begin
  assert (select role from profiles where id='00000000-0000-0000-0000-000000000001')='admin', 'first user admin';
  assert (select role from profiles where id='00000000-0000-0000-0000-000000000002')='pending', 'second pending';
end $$;

-- كمدير
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
insert into areas (id,name,fee) values ('a0000000-0000-0000-0000-000000000001','الجمهوري',2500);
insert into shops (id,name,commission,area_id) values ('b0000000-0000-0000-0000-000000000001','مطعم',10,'a0000000-0000-0000-0000-000000000001');
select approve_user('00000000-0000-0000-0000-000000000002','dispatcher');
select approve_user('00000000-0000-0000-0000-000000000003','driver');
do $$ begin
  assert (select count(*) from drivers)=1, 'driver row created from profile';
  assert (select name from drivers)='علي المندوب', 'driver name from profile';
end $$;
insert into orders (id,shop_id,area_id,customer,phone,items,price,fee,driver_id)
 values ('c0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','زبون','0780','برغر',10000,2500,(select id from drivers));
insert into orders (id,customer,phone,items,price,fee) values ('c0000000-0000-0000-0000-000000000002','زبون2','0781','x',5000,2000);
do $$ declare o orders; begin
  select * into o from orders where id='c0000000-0000-0000-0000-000000000001';
  assert o.status='accepted', 'auto accepted when driver on insert';
  assert o.shop_name='مطعم' and o.area_name='الجمهوري' and o.driver_name='علي المندوب', 'denormalised names';
  assert o.times ? 'pending' and o.times ? 'accepted', 'times';
  assert (select status from orders where id='c0000000-0000-0000-0000-000000000002')='pending', 'no driver pending';
end $$;
-- تعيين مندوب لاحقاً يقبل الطلب تلقائياً، وإزالته يعيده للبحث
update orders set driver_id=(select id from drivers) where id='c0000000-0000-0000-0000-000000000002';
do $$ begin assert (select status from orders where id='c0000000-0000-0000-0000-000000000002')='accepted','assign accepts'; end $$;
update orders set driver_id=null where id='c0000000-0000-0000-0000-000000000002';
do $$ begin assert (select status from orders where id='c0000000-0000-0000-0000-000000000002')='searching','unassign searching'; end $$;

-- انتقال غير مسموح
do $$ begin
  begin update orders set status='delivered' where id='c0000000-0000-0000-0000-000000000002'; assert false,'should fail';
  exception when sqlstate 'P0001' then null; end;
end $$;

-- كغريب (pending): لا يرى شيئاً ولا يكتب
reset role; set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
do $$ begin
  assert (select count(*) from orders)=0, 'pending sees no orders';
  assert (select count(*) from drivers)=0, 'pending sees no drivers';
  begin insert into areas(name) values('x'); assert false,'pending insert area'; exception when insufficient_privilege or sqlstate '42501' then null; end;
  begin update profiles set role='admin' where id='00000000-0000-0000-0000-000000000004'; assert false,'escalation'; exception when sqlstate '42501' then null; end;
end $$;

-- كمندوب
reset role; set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
do $$ declare s text; begin
  assert (select count(*) from orders)=1, 'driver sees only own order';
  assert (select count(*) from shops)=0, 'driver sees no shops';
  update orders set price=1 where id='c0000000-0000-0000-0000-000000000001';
  assert (select price from orders where id='c0000000-0000-0000-0000-000000000001')=10000, 'driver cannot edit order';
  begin perform driver_advance('c0000000-0000-0000-0000-000000000002'); assert false,'foreign order'; exception when sqlstate '42501' then null; end;
  s := driver_advance('c0000000-0000-0000-0000-000000000001'); assert s='picked';
  s := driver_advance('c0000000-0000-0000-0000-000000000001'); assert s='delivering';
  perform driver_set_online(true);
  perform driver_ping(31.33,45.28);
  assert (select lat from drivers)=31.33, 'ping stored';
  s := driver_advance('c0000000-0000-0000-0000-000000000001'); assert s='delivered';
  assert (select owes from driver_balances())=10500, 'driver sees own balance';
  begin perform settle_driver((select id from drivers)); assert false,'driver cannot settle'; exception when sqlstate '42501' then null; end;
end $$;

-- كموظف: الحساب والتسوية
reset role; set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ declare b record; begin
  select * into b from driver_balances();
  assert b.n=1 and b.collected=12500 and b.earn=2000 and b.owes=10500, 'balance math';
  assert (select owed from shop_balances())=9000, 'shop owed 10000-10%';
  assert settle_driver((select id from drivers))=10500, 'settle amount';
  assert (select n from driver_balances())=0, 'zero after settle';
  begin perform settle_driver((select id from drivers)); assert false,'double settle'; exception when sqlstate 'P0001' then null; end;
  assert (select count(*) from audit_logs)>=5, 'audit logged';
  begin perform approve_user('00000000-0000-0000-0000-000000000004','admin'); assert false,'dispatcher cannot approve'; exception when sqlstate '42501' then null; end;
end $$;

-- كزائر (anon): التتبع فقط
reset role; set role anon;
do $$ declare t text; j jsonb; begin
  reset role; select tk into t from orders where id='c0000000-0000-0000-0000-000000000001'; set role anon;
  j := track_order(t);
  assert j->>'status'='delivered' and (j->>'total')::int=12500, 'track json';
  assert not (j ? 'customer') and not (j ? 'phone') and not (j ? 'address'), 'no PII in track';
  assert j->>'lat' is null, 'no location after delivery';
  assert track_order('nope') is null, 'unknown token';
  begin perform count(*) from orders; assert false,'anon select orders'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'ALL TESTS PASSED' as result;
