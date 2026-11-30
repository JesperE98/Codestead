-- supabase test db: the documents table, put_document and delete_account as two students, as an anonymous client
-- and as a client without a session. Everything runs in one transaction that is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.com', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.com', 'authenticated', 'authenticated');

-- Student A.
set local role authenticated;
set local request.jwt.claims to '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select results_eq(
  $$ select ok, revision, content from public.put_document('codestead-gp', 'state', '{"a":1}', null) $$,
  $$ values (true, 1::bigint, null::text) $$,
  'a new file is written with revision 1');

select results_eq(
  $$ select ok, revision, content from public.put_document('codestead-gp', 'state', '{"other":1}', null) $$,
  $$ values (false, 1::bigint, '{"a":1}'::text) $$,
  'writing a "new" file that is already there hands back the one that is there');

select results_eq(
  $$ select ok, revision, content from public.put_document('codestead-gp', 'state', '{"a":2}', 1, 'laptop') $$,
  $$ values (true, 2::bigint, null::text) $$,
  'a write with the revision it read goes through and counts up');

select results_eq(
  $$ select ok, revision, content from public.put_document('codestead-gp', 'state', '{"stale":1}', 1) $$,
  $$ values (false, 2::bigint, '{"a":2}'::text) $$,
  'a write with an old revision is refused and gets the current version');

select results_eq(
  $$ select ok, revision, content from public.put_document('codestead-gp', 'project.opengl.textures', '{}', 3) $$,
  $$ values (false, null::bigint, null::text) $$,
  'a write to a file that is gone is refused without a current version');

select results_eq(
  $$ select tool, name, content, revision, device from public.documents $$,
  $$ values ('codestead-gp'::text, 'state'::text, '{"a":2}'::text, 2::bigint, 'laptop'::text) $$,
  'the student reads their own file');

select ok(
  (select updated_at from public.documents where name = 'state') <= now(),
  'updated_at is set by the database');

select throws_ok(
  $$ insert into public.documents (user_id, tool, name, content)
     values ('11111111-1111-1111-1111-111111111111', 'codestead-gp', 'x', '{}') $$,
  '42501', null, 'the table cannot be written directly');
select throws_ok($$ update public.documents set content = '{}' $$, '42501', null, 'nor updated directly');
select throws_ok($$ delete from public.documents $$, '42501', null, 'nor emptied directly');

select throws_ok(
  $$ select * from public.put_document('codestead-hub', 'state', '{}', null) $$,
  '23514', null, 'only synced tools are accepted');
select throws_ok(
  $$ select * from public.put_document('codestead-gp', '../state', '{}', null) $$,
  '23514', null, 'a name with a path is refused');
select throws_ok(
  $$ select * from public.put_document('codestead-gp', '.hidden', '{}', null) $$,
  '23514', null, 'a name with a leading dot is refused');
select throws_ok(
  $$ select * from public.put_document('codestead-gp', 'big', repeat('x', 1048577), null) $$,
  '23514', null, 'a file over 1 MB is refused');
select lives_ok(
  $$ select * from public.put_document('codestead-linux', 'shell.linux-basics', repeat('x', 1048576), null) $$,
  'a file of exactly 1 MB is accepted');

-- Student B: the same tool and file name are their own row.
set local request.jwt.claims to '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select is_empty($$ select * from public.documents $$, 'another student sees none of the files');

select results_eq(
  $$ select ok, revision from public.put_document('codestead-gp', 'state', '{"b":1}', null) $$,
  $$ values (true, 1::bigint) $$,
  'another student writes their own state');

select results_eq(
  $$ select ok, revision, content from public.put_document('codestead-gp', 'state', '{"b":2}', 2) $$,
  $$ values (false, 1::bigint, '{"b":1}'::text) $$,
  'the revision of the first student''s file means nothing for the second');

select results_eq(
  $$ select content from public.documents $$,
  $$ values ('{"b":1}'::text) $$,
  'each student reads only their own file');

-- No session at all, and a session without a user.
reset role;
set local role anon;
select throws_ok($$ select * from public.documents $$, '42501', null, 'an anonymous client reads nothing');
select throws_ok(
  $$ select * from public.put_document('codestead-gp', 'state', '{}', null) $$,
  '42501', null, 'an anonymous client cannot write');
select throws_ok($$ select public.delete_account() $$, '42501', null, 'an anonymous client cannot delete an account');

reset role;
set local role authenticated;
set local request.jwt.claims to '{"role": "authenticated"}';
select throws_ok(
  $$ select * from public.put_document('codestead-gp', 'state', '{}', null) $$,
  '42501', 'not signed in', 'a session without a user cannot write');

-- The number of files per student is limited.
reset role;
insert into public.documents (user_id, tool, name, content)
select '11111111-1111-1111-1111-111111111111', 'codestead-linux', 'shell.n' || i, '{}'
from generate_series(1, public.max_documents() - 2) as i;

set local role authenticated;
set local request.jwt.claims to '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select throws_ok(
  $$ select * from public.put_document('codestead-gp', 'one-too-many', '{}', null) $$,
  '54000', 'too many files', 'a student cannot write more files than the limit');

-- Deleting the account removes the student and their files, and nobody else's.
select lives_ok($$ select public.delete_account() $$, 'a student deletes their account');

reset role;
select is((select count(*) from auth.users where id = '11111111-1111-1111-1111-111111111111'), 0::bigint,
  'the account is gone');
select is((select count(*) from public.documents where user_id = '11111111-1111-1111-1111-111111111111'), 0::bigint,
  'and so are its files');
select is((select count(*) from public.documents where user_id = '22222222-2222-2222-2222-222222222222'), 1::bigint,
  'the other student''s file is still there');

select * from finish();
rollback;
