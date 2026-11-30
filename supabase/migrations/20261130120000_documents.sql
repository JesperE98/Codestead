-- Accounts and sync (docs/PLAN-KONTON-OCH-SYNK.md): one row per synced file of a signed-in student.
--
-- The hub reads its own rows directly (row level security) and writes only through put_document, which checks the
-- revision it read, so two computers never overwrite each other. delete_account removes the student and, by the
-- foreign key, every row. The client only ever has the public anon key and the student's own session.

create table public.documents (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  -- The tool's data folder: %APPDATA%\Codestead\<tool>\.
  tool       text        not null check (tool in ('codestead-gp', 'codestead-linux')),
  -- The file name without .json, as FileStorage allows it (no leading dot, no path).
  name       text        not null check (name ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$'),
  -- The file's text as it is: jsonb would reorder its keys, and the files must stay byte for byte what the apps write.
  content    text        not null check (octet_length(content) <= 1048576),
  revision   bigint      not null default 1 check (revision >= 1),
  device     text        check (char_length(device) <= 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, tool, name)
);

comment on table public.documents is 'A synced file of a Codestead tool (state.json, project.*.json, shell.*.json).';

alter table public.documents enable row level security;

create policy "students read their own files" on public.documents
  for select to authenticated using (user_id = (select auth.uid()));

-- Reading only: every write goes through the functions below.
revoke all on public.documents from anon, authenticated;
grant select on public.documents to authenticated;

-- At most this many files per student (a whole course is a few hundred).
create function public.max_documents() returns integer language sql immutable as $$ select 2000 $$;

-- Writes a file if its revision is still p_expected (null: if there is none yet). On success: ok, the new revision and
-- time. Otherwise ok is false and the row is the current version to merge with (revision null when there is none).
create function public.put_document(
  p_tool text,
  p_name text,
  p_content text,
  p_expected bigint,
  p_device text default null
)
returns table (ok boolean, revision bigint, updated_at timestamptz, content text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  if p_expected is null then
    if (select count(*) from public.documents d where d.user_id = uid) >= public.max_documents() then
      raise exception 'too many files' using errcode = '54000';
    end if;
    return query
      insert into public.documents as d (user_id, tool, name, content, device)
      values (uid, p_tool, p_name, p_content, p_device)
      on conflict on constraint documents_pkey do nothing
      returning true, d.revision, d.updated_at, null::text;
  else
    return query
      update public.documents as d
      set content = p_content, revision = d.revision + 1, device = p_device, updated_at = now()
      where d.user_id = uid and d.tool = p_tool and d.name = p_name and d.revision = p_expected
      returning true, d.revision, d.updated_at, null::text;
  end if;
  if found then
    return;
  end if;

  -- Another computer wrote first (or the file is gone): hand back what is there now.
  return query
    select false, d.revision, d.updated_at, d.content
    from public.documents d
    where d.user_id = uid and d.tool = p_tool and d.name = p_name;
  if not found then
    return query select false, null::bigint, null::timestamptz, null::text;
  end if;
end;
$$;

-- Removes the signed-in student: the account, its sessions and, by the foreign key above, every synced file. The
-- files on the student's computers stay.
create function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.put_document(text, text, text, bigint, text) from public, anon;
revoke all on function public.delete_account() from public, anon;
revoke all on function public.max_documents() from public, anon;
grant execute on function public.put_document(text, text, text, bigint, text) to authenticated;
grant execute on function public.delete_account() to authenticated;
