-- bitrecipe connections: let an outside AI (Grok, Muse, Claude…) add recipes.
-- Safe to run again. Used by the Edge Function supabase/functions/bitrecipe-connect.
--
-- Each connection has its own secret key (only a hash is stored). A key can:
--   read this person's recipes, pantry and grocery list; ADD recipes; leave
--   things in the inbox (dish ideas, grocery items, prices, a cart, orders) for the app to pick up.
-- It can't change or delete anything, and never touches other 128bit apps.
create table if not exists public.bitrecipe_connections (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default public.account_sub(),
  name text not null check (length(name) between 1 and 40),
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used timestamptz,
  day date not null default (now() at time zone 'utc')::date,
  calls int not null default 0,   -- requests today
  added int not null default 0    -- things added today
);
create index if not exists bitrecipe_connections_user on public.bitrecipe_connections (user_id);

create table if not exists public.bitrecipe_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  kind text not null check (kind in ('idea', 'grocery', 'price', 'cart', 'order')),
  data jsonb not null,
  via text not null default '',
  created_at timestamptz not null default now(),
  constraint bitrecipe_inbox_size check (pg_column_size(data) < 20000)
);
alter table public.bitrecipe_inbox drop constraint if exists bitrecipe_inbox_kind_check; -- older installs only knew idea and grocery
alter table public.bitrecipe_inbox add constraint bitrecipe_inbox_kind_check check (kind in ('idea', 'grocery', 'price', 'cart', 'order'));
create index if not exists bitrecipe_inbox_user on public.bitrecipe_inbox (user_id, created_at);

-- Sign-in style connecting (OAuth): the app shows a short code, the person types
-- it on the approval page (docs: connect.html), the AI swaps the result for a key.
create table if not exists public.bitrecipe_connect_codes (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  name text not null,
  pair_hash text unique,          -- short code from the app, until it's typed in
  auth_hash text unique,          -- one-time code the AI swaps for its key
  challenge text, redirect_uri text, client_id text,
  expires_at timestamptz not null
);
alter table public.bitrecipe_connect_codes enable row level security; -- no policies: only the functions below
revoke all on table public.bitrecipe_connect_codes from anon, authenticated;

alter table public.bitrecipe_connections enable row level security;
alter table public.bitrecipe_inbox enable row level security;
-- The app sees and removes its own connections and inbox; nobody can write them directly.
drop policy if exists own_read on public.bitrecipe_connections;
create policy own_read on public.bitrecipe_connections for select to authenticated using (user_id = (select public.account_sub()));
drop policy if exists own_delete on public.bitrecipe_connections;
create policy own_delete on public.bitrecipe_connections for delete to authenticated using (user_id = (select public.account_sub()));
drop policy if exists own_read on public.bitrecipe_inbox;
create policy own_read on public.bitrecipe_inbox for select to authenticated using (user_id = (select public.account_sub()));
drop policy if exists own_delete on public.bitrecipe_inbox;
create policy own_delete on public.bitrecipe_inbox for delete to authenticated using (user_id = (select public.account_sub()));
revoke all on table public.bitrecipe_connections, public.bitrecipe_inbox from anon, authenticated;
grant select (id, user_id, name, created_at, last_used), delete on table public.bitrecipe_connections to authenticated; -- never key_hash
grant select, delete on table public.bitrecipe_inbox to authenticated;

-- App: make a connection. Returns the key once; it can't be shown again.
create or replace function public.bitrecipe_connect_new(ai_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text := public.account_sub(); k text; row_id uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.bitrecipe_connections c where c.user_id = me) >= 10 then
    raise exception 'You have 10 connected AIs already. Disconnect one first.';
  end if;
  k := 'br_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.bitrecipe_connections (user_id, name, key_hash)
    values (me, left(coalesce(nullif(trim(ai_name), ''), 'AI'), 40), encode(sha256(convert_to(k, 'utf8')), 'hex'))
    returning id into row_id;
  return jsonb_build_object('id', row_id, 'key', k);
end $$;

-- App: a short code to type on the approval page. Works once, for 10 minutes.
create or replace function public.bitrecipe_connect_pair(ai_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare me text := public.account_sub(); abc text := 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; raw bytea; code text := '';
begin
  if me is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.bitrecipe_connections c where c.user_id = me) >= 10 then
    raise exception 'You have 10 connected AIs already. Disconnect one first.';
  end if;
  delete from public.bitrecipe_connect_codes c where c.user_id = me or c.expires_at < now();
  raw := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'utf8'));
  for i in 0..7 loop code := code || substr(abc, 1 + (get_byte(raw, i * 2) * 256 + get_byte(raw, i * 2 + 1)) % length(abc), 1); end loop;
  insert into public.bitrecipe_connect_codes (user_id, name, pair_hash, expires_at)
    values (me, left(coalesce(nullif(trim(ai_name), ''), 'AI'), 40), encode(sha256(convert_to(code, 'utf8')), 'hex'), now() + interval '10 minutes');
  return left(code, 4) || '-' || right(code, 4);
end $$;

-- Approval page: short code + where the AI wants the answer -> one-time code.
create or replace function public.bitrecipe_connect_approve(pair text, challenge text, redirect_uri text, client_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare a text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); hit uuid;
begin
  if coalesce(challenge, '') !~ '^[A-Za-z0-9_-]{43}$' or length(coalesce(redirect_uri, '')) not between 8 and 1000 or length(coalesce(client_id, '')) not between 1 and 3000 then raise exception 'BR_REQUEST'; end if;
  update public.bitrecipe_connect_codes c
     set pair_hash = null, auth_hash = encode(sha256(convert_to(a, 'utf8')), 'hex'), challenge = $2, redirect_uri = $3, client_id = $4, expires_at = now() + interval '5 minutes'
   where c.pair_hash = encode(sha256(convert_to(upper(regexp_replace(coalesce(pair, ''), '[^A-Za-z0-9]', '', 'g')), 'utf8')), 'hex') and c.expires_at > now()
   returning c.id into hit;
  if hit is null then raise exception 'BR_CODE'; end if;
  return a;
end $$;

-- AI: one-time code + PKCE proof -> its key. The code is used up either way.
create or replace function public.bitrecipe_connect_token(code text, verifier text, redirect_uri text, client_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.bitrecipe_connect_codes; k text;
begin
  delete from public.bitrecipe_connect_codes t where t.auth_hash = encode(sha256(convert_to(coalesce(code, ''), 'utf8')), 'hex') returning t.* into c;
  if c.id is null or c.expires_at < now() or c.redirect_uri is distinct from $3 or c.client_id is distinct from $4
     or c.challenge is distinct from rtrim(translate(encode(sha256(convert_to(coalesce(verifier, ''), 'utf8')), 'base64'), '+/', '-_'), '=') then
    return null;
  end if;
  k := 'br_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.bitrecipe_connections (user_id, name, key_hash) values (c.user_id, c.name, encode(sha256(convert_to(k, 'utf8')), 'hex'));
  return k;
end $$;

-- Internal: key -> connection, counting the request. Not callable from outside.
create or replace function public.bitrecipe_connect_check(k text, adding int) returns public.bitrecipe_connections
language plpgsql security definer set search_path = '' as $$
declare c public.bitrecipe_connections; d date := (now() at time zone 'utc')::date;
begin
  update public.bitrecipe_connections t
     set last_used = now(), day = d,
         calls = case when t.day = d then t.calls else 0 end + 1,
         added = case when t.day = d then t.added else 0 end + greatest(adding, 0)
   where t.key_hash = encode(sha256(convert_to(coalesce(k, ''), 'utf8')), 'hex')
   returning t.* into c;
  if c.id is null then raise exception 'BR_KEY'; end if;
  if c.calls > 1000 or c.added > 100 then raise exception 'BR_LIMIT'; end if;
  return c;
end $$;

-- AI: does this key work?
create or replace function public.bitrecipe_connect_ping(k text) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.bitrecipe_connections;
begin c := public.bitrecipe_connect_check(k, 0); return c.name; end $$;

-- AI: recipes (without photos), pantry, grocery list and the current shopping request.
create or replace function public.bitrecipe_connect_read(k text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.bitrecipe_connections;
begin
  c := public.bitrecipe_connect_check(k, 0);
  return jsonb_build_object(
    'recipes', coalesce((select jsonb_agg(i.data - 'photo' - 'image' - 'importDebug' order by i.modified desc)
      from public.bitrecipe_items i where i.user_id = c.user_id and i.kind = 'recipe' and not i.deleted and i.data is not null), '[]'::jsonb),
    'profile', coalesce((select jsonb_build_object('pantryItems', i.data -> 'pantryItems', 'pantry', i.data -> 'pantry', 'fridge', i.data -> 'fridge', 'shopReq', i.data -> 'shopReq')
      from public.bitrecipe_items i where i.user_id = c.user_id and i.kind = 'profile' and i.id = 'me' and not i.deleted), '{}'::jsonb),
    'grocery', coalesce((select jsonb_build_object('entries', i.data -> 'entries', 'manual', i.data -> 'manual')
      from public.bitrecipe_items i where i.user_id = c.user_id and i.kind = 'grocery' and i.id = 'list' and not i.deleted), '{}'::jsonb));
end $$;

-- AI: add finished recipes. New ids only: an existing recipe is never replaced.
create or replace function public.bitrecipe_connect_add(k text, recipes jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.bitrecipe_connections; n int;
begin
  if jsonb_typeof(recipes) is distinct from 'array' or jsonb_array_length(recipes) not between 1 and 5 then raise exception 'Send 1 to 5 recipes'; end if;
  c := public.bitrecipe_connect_check(k, jsonb_array_length(recipes));
  if exists (select 1 from jsonb_array_elements(recipes) e where pg_column_size(e) > 60000 or coalesce(e ->> 'id', '') !~ '^r[a-z0-9]{8,40}$' or coalesce(e ->> 'title', '') = '') then
    raise exception 'That recipe is not in the right shape';
  end if;
  insert into public.bitrecipe_items (user_id, kind, id, data, deleted, modified)
    select c.user_id, 'recipe', e ->> 'id', e, false, (extract(epoch from clock_timestamp()) * 1000)::bigint
      from jsonb_array_elements(recipes) e
    on conflict (user_id, kind, id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- AI: leave dish ideas or grocery items for the app to pick up.
create or replace function public.bitrecipe_connect_inbox(k text, item_kind text, items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.bitrecipe_connections; n int;
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 40 then raise exception 'Send 1 to 40 items'; end if;
  if item_kind = 'idea' and jsonb_array_length(items) > 5 then raise exception 'Send at most 5 ideas'; end if;
  c := public.bitrecipe_connect_check(k, case when item_kind = 'idea' then jsonb_array_length(items) else 1 end);
  if (select count(*) from public.bitrecipe_inbox b where b.user_id = c.user_id) > 200 then raise exception 'BR_FULL'; end if;
  insert into public.bitrecipe_inbox (user_id, kind, data, via)
    select c.user_id, item_kind, e, c.name from jsonb_array_elements(items) e;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.bitrecipe_connect_new(text), public.bitrecipe_connect_pair(text), public.bitrecipe_connect_check(text, int),
  public.bitrecipe_connect_approve(text, text, text, text), public.bitrecipe_connect_token(text, text, text, text), public.bitrecipe_connect_ping(text),
  public.bitrecipe_connect_read(text), public.bitrecipe_connect_add(text, jsonb), public.bitrecipe_connect_inbox(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.bitrecipe_connect_new(text), public.bitrecipe_connect_pair(text) to authenticated;
-- These need a valid key or code to do anything; the Edge Function calls them as anon.
grant execute on function public.bitrecipe_connect_ping(text), public.bitrecipe_connect_read(text),
  public.bitrecipe_connect_add(text, jsonb), public.bitrecipe_connect_inbox(text, text, jsonb) to anon;
grant execute on function public.bitrecipe_connect_approve(text, text, text, text), public.bitrecipe_connect_token(text, text, text, text) to anon;
