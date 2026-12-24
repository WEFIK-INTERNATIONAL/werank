-- WeRank: projects, prompts, and the immutable record of what an assistant did.
--
-- Two properties matter more than convenience here and are enforced by the
-- database rather than by application code:
--
--   1. Tenancy. Row-level security is on from this first migration, not
--      retrofitted. Retrofitted tenancy means a window in which every row was
--      readable by everyone, and no way to know whether anything read it.
--   2. Immutability of runs. Trend analysis is worthless if history can be
--      edited, so a run and its evidence can be inserted and read and nothing
--      else. See ADR-0005.

create schema if not exists werank;

-- ---------------------------------------------------------------- identity

/*
  Who is asking.

  Supabase sets request.jwt.claims on every PostgREST request, so that is the
  authority whenever it is present. The werank.account_id setting is a fallback
  for tests and for server-side jobs that connect directly.

  The fallback is deliberately unavailable to the client-facing roles. If a
  client could ever set that setting it would be able to choose whose rows it
  reads, so for those roles the claims are the only accepted source and an
  absent claim yields null, which every policy below treats as "no access".
*/
create or replace function werank.current_account() returns uuid
  language plpgsql
  stable
as $$
declare
  claims text;
  subject text;
begin
  claims := nullif(current_setting('request.jwt.claims', true), '');
  if claims is not null then
    subject := (claims::jsonb) ->> 'sub';
    return nullif(subject, '')::uuid;
  end if;

  if current_user in ('anon', 'authenticated') then
    return null;
  end if;

  return nullif(current_setting('werank.account_id', true), '')::uuid;
exception
  when invalid_text_representation then
    -- A malformed subject is not an identity. Returning null denies access;
    -- raising here would turn a bad token into a 500.
    return null;
  when others then
    return null;
end;
$$;

comment on function werank.current_account() is
  'The account making this request. Null means no access: every policy requires a match.';

-- ----------------------------------------------------------------- domain

create table werank.project (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  name        text not null check (length(trim(name)) > 0),
  domain      text not null check (length(trim(domain)) > 0),
  created_at  timestamptz not null default now()
);

create index project_account_idx on werank.project (account_id);

create table werank.prompt (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references werank.project (id) on delete cascade,
  text        text not null check (length(trim(text)) > 0),
  created_at  timestamptz not null default now()
);

create index prompt_project_idx on werank.prompt (project_id);

/*
  How a run's data was obtained.

  No default. ADR-0004 requires every result to carry its method, and a default
  would let a caller omit the column and have the row labelled anyway -- a
  modelled estimate silently filed as an observation. Omitting it must fail.
*/
create type werank.run_source as enum ('observed', 'api', 'modelled');

create table werank.run (
  id            uuid primary key default gen_random_uuid(),
  prompt_id     uuid not null references werank.prompt (id) on delete cascade,
  source        werank.run_source not null,
  -- Which assistant and model answered. Null for an observed run where the
  -- exact model is not knowable; that is a fact, not a missing value.
  model         text,
  cost_cents    integer check (cost_cents is null or cost_cents >= 0),
  answer_text   text,
  -- The untouched capture, kept so a parsing change can be re-applied to old
  -- runs without re-collecting them.
  raw_capture   jsonb,
  created_at    timestamptz not null default now()
);

create index run_prompt_idx on werank.run (prompt_id, created_at desc);

create table werank.retrieved_page (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references werank.run (id) on delete cascade,
  url         text not null check (length(trim(url)) > 0),
  -- Where it appeared in the retrieval set, when the capture says.
  position    integer check (position is null or position > 0),
  created_at  timestamptz not null default now(),
  unique (run_id, url),
  -- Redundant as a key, but it is what lets citation reference a page *within
  -- the same run*. See the composite foreign key below.
  unique (run_id, id)
);

create index retrieved_page_run_idx on werank.retrieved_page (run_id);

create table werank.citation (
  id                uuid primary key default gen_random_uuid(),
  run_id            uuid not null references werank.run (id) on delete cascade,
  url               text not null check (length(trim(url)) > 0),
  -- A citation usually corresponds to a retrieved page, but a capture can show
  -- one without the other, and forcing the link would mean inventing a row.
  retrieved_page_id uuid,
  created_at        timestamptz not null default now(),
  unique (run_id, url),

  /*
    The link must point at a page of the *same run*.

    A plain reference to retrieved_page(id) let one account attach a citation to
    another account's page row: the insert policy checks only that run_id
    belongs to the caller, and foreign keys are not subject to row-level
    security, so the reference resolved. Making the key composite means the
    referenced page shares this citation's run, and therefore its owner.
  */
  foreign key (run_id, retrieved_page_id)
    references werank.retrieved_page (run_id, id) on delete set null
);

create index citation_run_idx on werank.citation (run_id);

create type werank.action_kind as enum ('get_listed', 'build_page', 'fix_page');

create table werank.action (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references werank.project (id) on delete cascade,
  kind         werank.action_kind not null,
  title        text not null check (length(trim(title)) > 0),
  detail       text,
  impact       integer check (impact is null or impact between 1 and 5),
  effort       integer check (effort is null or effort between 1 and 5),
  -- Which runs led to this. S5 requires every action to name its evidence.
  evidence     jsonb not null default '[]'::jsonb,
  done_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index action_project_idx on werank.action (project_id);

-- ------------------------------------------------------------ immutability

/*
  A run and its evidence are append-only.

  Immutability here means history cannot be rewritten. It does not mean data can
  never be withdrawn: an account deleting its project is removing a dataset, not
  editing one, and must be able to. The dangerous operations are editing a run
  and deleting a single run, because both change what the record says happened
  while leaving the rest of it standing.

  So a DELETE arriving through a cascade from the parent project is allowed and
  a direct DELETE is refused. pg_trigger_depth() tells them apart: a foreign-key
  cascade runs as a nested trigger at depth 2 or more, a statement the caller
  issued runs at depth 1. Verified in Postgres 16.

  The REVOKE below is what an ordinary role hits first, and it raises a clear
  permission error. This trigger is the backstop for a role that has been
  granted too much or that bypasses row-level security.
*/
create or replace function werank.refuse_change() returns trigger
  language plpgsql
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    -- Cascading from the parent: the whole dataset is going.
    return old;
  end if;

  raise exception
    'werank.% is append-only: a direct % is not permitted. Delete the project to remove its history. (ADR-0005)',
    tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger run_is_append_only
  before update or delete on werank.run
  for each row execute function werank.refuse_change();

create trigger retrieved_page_is_append_only
  before update or delete on werank.retrieved_page
  for each row execute function werank.refuse_change();

create trigger citation_is_append_only
  before update or delete on werank.citation
  for each row execute function werank.refuse_change();

-- ------------------------------------------------------- row-level security

alter table werank.project        enable row level security;
alter table werank.prompt         enable row level security;
alter table werank.run            enable row level security;
alter table werank.retrieved_page enable row level security;
alter table werank.citation       enable row level security;
alter table werank.action         enable row level security;

-- FORCE so the table owner is subject to the policies too. Without it, the role
-- that owns these tables -- which in Supabase is the role migrations run as --
-- reads every tenant's rows.
alter table werank.project        force row level security;
alter table werank.prompt         force row level security;
alter table werank.run            force row level security;
alter table werank.retrieved_page force row level security;
alter table werank.citation       force row level security;
alter table werank.action         force row level security;

create policy project_select on werank.project
  for select using (account_id = werank.current_account());
create policy project_insert on werank.project
  for insert with check (account_id = werank.current_account());
create policy project_update on werank.project
  for update using (account_id = werank.current_account())
  with check (account_id = werank.current_account());
create policy project_delete on werank.project
  for delete using (account_id = werank.current_account());

/*
  Child tables are reached through their parent's ownership rather than by
  copying account_id onto every table. A copied column is faster and is one
  more place for the two to disagree; a row whose account_id says one thing and
  whose parent says another is a tenancy hole, so the parent stays the single
  source of truth.
*/
create policy prompt_select on werank.prompt
  for select using (exists (
    select 1 from werank.project p
    where p.id = prompt.project_id and p.account_id = werank.current_account()));
create policy prompt_insert on werank.prompt
  for insert with check (exists (
    select 1 from werank.project p
    where p.id = prompt.project_id and p.account_id = werank.current_account()));
create policy prompt_update on werank.prompt
  for update using (exists (
    select 1 from werank.project p
    where p.id = prompt.project_id and p.account_id = werank.current_account()));
create policy prompt_delete on werank.prompt
  for delete using (exists (
    select 1 from werank.project p
    where p.id = prompt.project_id and p.account_id = werank.current_account()));

-- Select and insert only: the absence of update and delete policies is what
-- makes a run append-only for ordinary roles.
create policy run_select on werank.run
  for select using (exists (
    select 1 from werank.prompt pr
      join werank.project p on p.id = pr.project_id
    where pr.id = run.prompt_id and p.account_id = werank.current_account()));
create policy run_insert on werank.run
  for insert with check (exists (
    select 1 from werank.prompt pr
      join werank.project p on p.id = pr.project_id
    where pr.id = run.prompt_id and p.account_id = werank.current_account()));

create policy retrieved_page_select on werank.retrieved_page
  for select using (exists (
    select 1 from werank.run r
      join werank.prompt pr on pr.id = r.prompt_id
      join werank.project p on p.id = pr.project_id
    where r.id = retrieved_page.run_id and p.account_id = werank.current_account()));
create policy retrieved_page_insert on werank.retrieved_page
  for insert with check (exists (
    select 1 from werank.run r
      join werank.prompt pr on pr.id = r.prompt_id
      join werank.project p on p.id = pr.project_id
    where r.id = retrieved_page.run_id and p.account_id = werank.current_account()));

create policy citation_select on werank.citation
  for select using (exists (
    select 1 from werank.run r
      join werank.prompt pr on pr.id = r.prompt_id
      join werank.project p on p.id = pr.project_id
    where r.id = citation.run_id and p.account_id = werank.current_account()));
create policy citation_insert on werank.citation
  for insert with check (exists (
    select 1 from werank.run r
      join werank.prompt pr on pr.id = r.prompt_id
      join werank.project p on p.id = pr.project_id
    where r.id = citation.run_id and p.account_id = werank.current_account()));

create policy action_all on werank.action
  using (exists (
    select 1 from werank.project p
    where p.id = action.project_id and p.account_id = werank.current_account()))
  with check (exists (
    select 1 from werank.project p
    where p.id = action.project_id and p.account_id = werank.current_account()));

-- ------------------------------------------------------------------- views

/*
  Retrieved but not cited: the pages an assistant read and then chose not to
  use. This is the thing a rank tracker cannot tell you, so it is a view rather
  than something each caller re-derives.
*/
create view werank.retrieved_not_cited
  with (security_invoker = true)
as
  select rp.run_id, rp.url, rp.position
  from werank.retrieved_page rp
  where not exists (
    select 1 from werank.citation c
    where c.run_id = rp.run_id and c.url = rp.url);

comment on view werank.retrieved_not_cited is
  'security_invoker is on: without it the view runs as its owner and reads past row-level security.';

-- ------------------------------------------------------------------ grants

/*
  Privileges, so that row-level security is the only thing deciding visibility.

  Note what is withheld: no UPDATE or DELETE on run, retrieved_page or citation.
  That is what turns a tampering attempt into a loud permission error instead of
  the silent "UPDATE 0" that row-level security alone produces -- the policies
  make the rows invisible to an update, which reports success while changing
  nothing. A caller must be told it was refused.

  Foreign-key cascades are unaffected by these privileges, so deleting a project
  still removes its history.

  Roles are not created here: which roles exist is a property of the deployment,
  not of the schema. Supabase provides "authenticated"; a self-hosted deployment
  is expected to create "werank_app". Whichever exists is granted.
*/
do $$
declare
  target text;
begin
  foreach target in array array['authenticated', 'werank_app'] loop
    if exists (select 1 from pg_roles where rolname = target) then
      execute format('grant usage on schema werank to %I', target);
      execute format('grant select, insert on all tables in schema werank to %I', target);
      execute format(
        'grant update, delete on werank.project, werank.prompt, werank.action to %I', target);
      execute format('revoke update, delete on werank.run from %I', target);
      execute format('revoke update, delete on werank.retrieved_page from %I', target);
      execute format('revoke update, delete on werank.citation from %I', target);
    end if;
  end loop;
end;
$$;

