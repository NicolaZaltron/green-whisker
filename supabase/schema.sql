-- Supabase sync schema. Single source of truth for the database.
-- Ogni modifica allo schema va fatta qui e il file va rieseguito. Vedi docs/plan-sync-supabase.md.
--
-- Come si usa: incollare tutto il file nel SQL Editor della dashboard ed eseguire.
-- È idempotente: si può rieseguire sul progetto esistente. Non cancella dati.
-- Nota: il file non contiene DROP delle tabelle. Per ripartire da zero serve un progetto vuoto
-- (o cancellare le tabelle a mano prima).
--
-- Email e password non sono qui: Supabase Auth le tiene nello schema auth.
-- Ogni tabella dati ha PK (household_id, id): gli id locali non sono univoci tra famiglie.
-- Cancellazioni logiche (deleted_at). Nessuna policy di delete: un client non cancella mai.
-- Una famiglia per utente (v1): nessun vincolo lo impone, lo fa l'app.

-- =========================================================================
-- Tabelle
-- La vecchia tabella profiles non è più usata e non viene ricreata. Se è rimasta in un progetto
-- precedente, questo schema la lascia intatta per non cancellare dati durante una riesecuzione.

-- =========================================================================

create table if not exists public.household (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.household_member (
  household_id uuid not null references public.household (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index if not exists household_member_user_idx on public.household_member (user_id);

-- Inviti: multi-uso fino alla scadenza. Creati e usati solo tramite funzioni.
create table if not exists public.household_invite (
  code text primary key,
  household_id uuid not null references public.household (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null
);

-- Lista della spesa. updated_at lo imposta il trigger, mai il client.
create table if not exists public.shopping_item (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  recipe_id text,
  recipe_title text,
  ingredient_text text not null,
  name text not null,
  amount double precision,
  unit text,
  checked boolean not null default false,
  category text not null default 'CAT_SHOPPING_VARIE',
  created_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists shopping_item_pull_idx on public.shopping_item (household_id, updated_at, id);

-- Product state, stock and household frequency metrics. The row is retained when the stock reaches zero.
create table if not exists public.household_product (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  product_key text not null,
  ingredient_id text,
  name text not null,
  category text not null default 'CAT_SHOPPING_VARIE',
  in_pantry boolean not null default false,
  quantity double precision check (quantity is null or quantity >= 0),
  unit text not null default '',
  threshold_amount double precision check (threshold_amount is null or threshold_amount >= 0),
  threshold_unit text not null default '',
  shopping_add_count integer not null default 0 check (shopping_add_count >= 0),
  pantry_add_count integer not null default 0 check (pantry_add_count >= 0),
  last_shopping_added_at bigint,
  last_pantry_added_at bigint,
  created_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id),
  unique (household_id, product_key)
);
create index if not exists household_product_pull_idx on public.household_product (household_id, updated_at, id);
create index if not exists household_product_pantry_idx on public.household_product (household_id, in_pantry, name);

-- Planner. Riferimenti a recipe, ingredient e ready_meal: solo testo, senza foreign key.
-- Gli id del seed esistono su ogni dispositivo; quelli creati dall'utente arrivano in fase 5.
create table if not exists public.meal_plan (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  date text not null,
  slot text not null,
  kind text not null check (kind in ('recipe', 'ingredient', 'ready', 'out')),
  recipe_id text,
  ingredient_id text,
  ready_meal_id text,
  label text,
  amount double precision,
  unit text not null default '',
  count integer not null default 1,
  servings integer not null default 2,
  recipe_source text check (recipe_source is null or recipe_source in ('prepare', 'ready')),
  notes text,
  created_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists meal_plan_pull_idx on public.meal_plan (household_id, updated_at, id);

-- =========================================================================
-- Trigger: updated_at dal server, divieto di cambiare famiglia a una riga
-- =========================================================================

-- clock_timestamp() (ora reale della riga, non inizio transazione): evita di perdere righe nel pull
create or replace function public.sync_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.household_id is distinct from old.household_id then
    raise exception 'household_id cannot change';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists shopping_item_before_write on public.shopping_item;
create trigger shopping_item_before_write
  before insert or update on public.shopping_item
  for each row execute function public.sync_before_write();

drop trigger if exists household_product_before_write on public.household_product;
create trigger household_product_before_write
  before insert or update on public.household_product
  for each row execute function public.sync_before_write();

drop trigger if exists meal_plan_before_write on public.meal_plan;
create trigger meal_plan_before_write
  before insert or update on public.meal_plan
  for each row execute function public.sync_before_write();

-- =========================================================================
-- Appartenenza
-- =========================================================================

-- security definer: legge household_member senza passare dalla sua RLS (niente ricorsione)
create or replace function public.is_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_member m
    where m.household_id = hid
      and m.user_id = (select auth.uid())
  );
$$;

-- =========================================================================
-- Funzioni chiamate dal client
-- Il client non scrive direttamente in household, household_member e household_invite: passa da qui.
-- =========================================================================

create or replace function public.create_household(household_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  hid uuid;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  insert into public.household (name, created_by) values (household_name, uid)
    returning id into hid;
  insert into public.household_member (household_id, user_id, role) values (hid, uid, 'owner');
  return hid;
end;
$$;

create or replace function public.create_invite(hid uuid, ttl_hours integer default 48)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text;
begin
  if not public.is_member(hid) then
    raise exception 'not_a_member';
  end if;
  if ttl_hours < 1 or ttl_hours > 168 then
    raise exception 'invalid_ttl';
  end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  -- Un solo invito valido per famiglia: il nuovo sostituisce tutti quelli precedenti
  delete from public.household_invite where household_id = hid;
  insert into public.household_invite (code, household_id, created_by, expires_at)
    values (code, hid, (select auth.uid()), now() + make_interval(hours => ttl_hours));
  return code;
end;
$$;

create or replace function public.join_household(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.household_invite%rowtype;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into inv from public.household_invite where code = upper(invite_code);
  if not found or inv.expires_at < now() then
    raise exception 'invalid_invite';
  end if;
  insert into public.household_member (household_id, user_id, role)
    values (inv.household_id, uid, 'member')
    on conflict (household_id, user_id) do nothing;
  return inv.household_id;
end;
$$;

-- Elenca gli altri membri della famiglia. L'email è visibile solo ai membri autenticati della famiglia.
create or replace function public.list_household_members(hid uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_member(hid) then
    raise exception 'not_a_member';
  end if;

  return query
    select m.user_id, u.email::text, m.role, m.joined_at
    from public.household_member m
    join auth.users u on u.id = m.user_id
    where m.household_id = hid and m.user_id <> uid
    order by m.joined_at, m.user_id;
end;
$$;

-- Rinomina la famiglia. Solo il proprietario può cambiarne il nome.
create or replace function public.rename_household(hid uuid, household_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean_name text := btrim(household_name);
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_member(hid) then
    raise exception 'not_a_member';
  end if;
  if not exists (
    select 1 from public.household_member
    where household_id = hid and user_id = uid and role = 'owner'
  ) then
    raise exception 'not_owner';
  end if;
  if clean_name is null or char_length(clean_name) not between 1 and 80 then
    raise exception 'invalid_household_name';
  end if;

  update public.household set name = clean_name where id = hid;
end;
$$;

-- Trasferisce la proprietà in modo atomico: il richiedente diventa membro e il destinatario proprietario.
create or replace function public.transfer_household_owner(hid uuid, new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  changed_rows integer;
  owners_before integer;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  -- Serialize ownership changes for this family and avoid concurrent leave/transfer races.
  perform 1 from public.household where id = hid for update;
  if not found then
    raise exception 'not_a_member';
  end if;
  perform 1 from public.household_member
    where household_id = hid and user_id = uid and role = 'owner'
    for update;
  if not found then
    raise exception 'not_owner';
  end if;
  if new_owner_id = uid then
    raise exception 'invalid_member';
  end if;
  perform 1 from public.household_member
    where household_id = hid and user_id = new_owner_id and role = 'member'
    for update;
  if not found then
    raise exception 'invalid_member';
  end if;

  select count(*) into owners_before
    from public.household_member where household_id = hid and role = 'owner';
  if owners_before <> 1 then
    raise exception 'owner_state_invalid';
  end if;

  -- One statement updates both roles. A missed row raises and rolls the statement back.
  update public.household_member
    set role = case when user_id = uid then 'member' else 'owner' end
    where household_id = hid and user_id in (uid, new_owner_id);
  get diagnostics changed_rows = row_count;
  if changed_rows <> 2 then
    raise exception 'invalid_member';
  end if;

  select count(*) into owners_before
    from public.household_member where household_id = hid and role = 'owner';
  if owners_before <> 1 or not exists (
    select 1 from public.household_member
    where household_id = hid and user_id = new_owner_id and role = 'owner'
  ) then
    raise exception 'owner_state_invalid';
  end if;
end;
$$;

-- Recupero sicuro di una famiglia rimasta senza proprietario.
-- Tra richieste concorrenti, il lock sulla famiglia fa vincere un solo membro.
create or replace function public.claim_household_owner(hid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  changed_rows integer;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  perform 1 from public.household where id = hid for update;
  if not found then
    raise exception 'not_a_member';
  end if;
  perform 1 from public.household_member
    where household_id = hid and user_id = uid and role = 'member'
    for update;
  if not found then
    raise exception 'not_a_member';
  end if;
  perform 1 from public.household_member
    where household_id = hid and role = 'owner'
    for update;
  if found then
    raise exception 'owner_already_exists';
  end if;

  update public.household_member set role = 'owner'
    where household_id = hid and user_id = uid and role = 'member';
  get diagnostics changed_rows = row_count;
  if changed_rows <> 1 then
    raise exception 'not_a_member';
  end if;
end;
$$;

-- Rimuove un altro membro. La famiglia e il proprietario che esegue l'operazione restano intatti.
create or replace function public.remove_household_member(hid uuid, member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  perform 1 from public.household_member
    where household_id = hid and user_id = uid and role = 'owner'
    for update;
  if not found then
    raise exception 'not_owner';
  end if;
  if member_id = uid then
    raise exception 'invalid_member';
  end if;

  delete from public.household_member
    where household_id = hid and user_id = member_id and role = 'member';
  if not found then
    raise exception 'invalid_member';
  end if;
end;
$$;

-- Esce dalla famiglia. Ultimo membro: la famiglia viene cancellata. Unico proprietario: passa il più vecchio.
create or replace function public.leave_household(hid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  heir uuid;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  perform 1 from public.household where id = hid for update;
  if not found then
    raise exception 'not_a_member';
  end if;
  if not public.is_member(hid) then
    raise exception 'not_a_member';
  end if;

  delete from public.household_member where household_id = hid and user_id = uid;

  if not exists (select 1 from public.household_member where household_id = hid) then
    delete from public.household where id = hid;
    return;
  end if;

  if not exists (select 1 from public.household_member where household_id = hid and role = 'owner') then
    select user_id into heir
    from public.household_member
    where household_id = hid
    order by joined_at, user_id
    limit 1;
    update public.household_member set role = 'owner'
      where household_id = hid and user_id = heir;
  end if;
end;
$$;

-- Cancella la famiglia per tutti. Solo il proprietario. Righe collegate cancellate a cascata.
create or replace function public.delete_household(hid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (
    select 1 from public.household_member
    where household_id = hid and user_id = uid and role = 'owner'
  ) then
    raise exception 'not_owner';
  end if;
  delete from public.household where id = hid;
end;
$$;

-- Permessi: solo utenti autenticati; anon e public non eseguono nulla
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.create_household(text) from public, anon;
revoke execute on function public.create_invite(uuid, integer) from public, anon;
revoke execute on function public.join_household(text) from public, anon;
revoke execute on function public.list_household_members(uuid) from public, anon;
revoke execute on function public.rename_household(uuid, text) from public, anon;
revoke execute on function public.transfer_household_owner(uuid, uuid) from public, anon;
revoke execute on function public.claim_household_owner(uuid) from public, anon;
revoke execute on function public.remove_household_member(uuid, uuid) from public, anon;
revoke execute on function public.leave_household(uuid) from public, anon;
revoke execute on function public.delete_household(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.create_household(text) to authenticated;
grant execute on function public.create_invite(uuid, integer) to authenticated;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.list_household_members(uuid) to authenticated;
grant execute on function public.rename_household(uuid, text) to authenticated;
grant execute on function public.transfer_household_owner(uuid, uuid) to authenticated;
grant execute on function public.claim_household_owner(uuid) to authenticated;
grant execute on function public.remove_household_member(uuid, uuid) to authenticated;
grant execute on function public.leave_household(uuid) to authenticated;
grant execute on function public.delete_household(uuid) to authenticated;

-- =========================================================================
-- Privilegi di tabella. La RLS filtra le righe, non concede l'accesso alla tabella:
-- senza questi grant PostgREST risponde 403 (42501). Nessun delete, nessun accesso anon.
-- =========================================================================

grant select on public.household to authenticated;
grant select on public.household_member to authenticated;
grant select on public.household_invite to authenticated;
grant select, insert, update on public.shopping_item to authenticated;
grant select, insert, update on public.household_product to authenticated;
grant select, insert, update on public.meal_plan to authenticated;

-- =========================================================================
-- RLS: attiva su ogni tabella, una policy per operazione. Le policy si ricreano ad ogni esecuzione.
-- =========================================================================

alter table public.household enable row level security;
alter table public.household_member enable row level security;
alter table public.household_invite enable row level security;
alter table public.shopping_item enable row level security;
alter table public.household_product enable row level security;
alter table public.meal_plan enable row level security;

drop policy if exists household_select on public.household;
create policy household_select on public.household for select to authenticated
  using (public.is_member(id));

drop policy if exists household_member_select on public.household_member;
create policy household_member_select on public.household_member for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(household_id));

drop policy if exists household_invite_select on public.household_invite;
create policy household_invite_select on public.household_invite for select to authenticated
  using (public.is_member(household_id));

drop policy if exists shopping_item_select on public.shopping_item;
create policy shopping_item_select on public.shopping_item for select to authenticated
  using (public.is_member(household_id));
drop policy if exists shopping_item_insert on public.shopping_item;
create policy shopping_item_insert on public.shopping_item for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists shopping_item_update on public.shopping_item;
create policy shopping_item_update on public.shopping_item for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

drop policy if exists household_product_select on public.household_product;
create policy household_product_select on public.household_product for select to authenticated
  using (public.is_member(household_id));
drop policy if exists household_product_insert on public.household_product;
create policy household_product_insert on public.household_product for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists household_product_update on public.household_product;
create policy household_product_update on public.household_product for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

drop policy if exists meal_plan_select on public.meal_plan;
create policy meal_plan_select on public.meal_plan for select to authenticated
  using (public.is_member(household_id));
drop policy if exists meal_plan_insert on public.meal_plan;
create policy meal_plan_insert on public.meal_plan for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists meal_plan_update on public.meal_plan;
create policy meal_plan_update on public.meal_plan for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

-- =========================================================================
-- Ingredienti creati dall'utente (fase 5). Solo source = 'user' viene sincronizzato: il seed non passa dal server.
-- Nutrienti e alias sono colonne JSON: una riga per ingrediente.
-- =========================================================================

create table if not exists public.ingredient (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  name text not null,
  name_key text not null,
  type text not null,
  tags jsonb not null default '[]',
  edible_alone boolean not null default true,
  default_amount double precision,
  default_unit text not null default '',
  purchase_amount double precision,
  purchase_unit text not null default '',
  density_g_per_ml double precision,
  nutrients jsonb not null default '{}',
  aliases jsonb not null default '[]',
  created_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists ingredient_pull_idx on public.ingredient (household_id, updated_at, id);

drop trigger if exists ingredient_before_write on public.ingredient;
create trigger ingredient_before_write
  before insert or update on public.ingredient
  for each row execute function public.sync_before_write();

alter table public.ingredient enable row level security;

drop policy if exists ingredient_select on public.ingredient;
create policy ingredient_select on public.ingredient for select to authenticated
  using (public.is_member(household_id));
drop policy if exists ingredient_insert on public.ingredient;
create policy ingredient_insert on public.ingredient for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists ingredient_update on public.ingredient;
create policy ingredient_update on public.ingredient for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

grant select, insert, update on public.ingredient to authenticated;

-- =========================================================================
-- Piatti pronti creati dall'utente (fase 5). Solo i pronti che non sono del seed passano dal server.
-- =========================================================================

create table if not exists public.ready_meal (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  name text not null,
  category text not null,
  tags jsonb not null default '[]',
  slots jsonb not null default '[]',
  default_count integer not null default 1,
  nutrients jsonb not null default '{}',
  created_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists ready_meal_pull_idx on public.ready_meal (household_id, updated_at, id);

drop trigger if exists ready_meal_before_write on public.ready_meal;
create trigger ready_meal_before_write
  before insert or update on public.ready_meal
  for each row execute function public.sync_before_write();

alter table public.ready_meal enable row level security;

drop policy if exists ready_meal_select on public.ready_meal;
create policy ready_meal_select on public.ready_meal for select to authenticated
  using (public.is_member(household_id));
drop policy if exists ready_meal_insert on public.ready_meal;
create policy ready_meal_insert on public.ready_meal for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists ready_meal_update on public.ready_meal;
create policy ready_meal_update on public.ready_meal for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

grant select, insert, update on public.ready_meal to authenticated;

-- =========================================================================
-- Ricette create con il magic importer (origin = 'ai') (fase 5). Un documento JSON per ricetta: recipe_doc. Le ricette del seed ('bundled') e quelle
-- importate da file ('file') non passano dal server. Una riga per ricetta: summary, body e righe ingredienti sono JSON.
-- =========================================================================

create table if not exists public.recipe_doc (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  schema_version integer not null,
  doc jsonb not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists recipe_doc_pull_idx on public.recipe_doc (household_id, updated_at, id);

drop trigger if exists recipe_doc_before_write on public.recipe_doc;
create trigger recipe_doc_before_write
  before insert or update on public.recipe_doc
  for each row execute function public.sync_before_write();

alter table public.recipe_doc enable row level security;

drop policy if exists recipe_doc_select on public.recipe_doc;
create policy recipe_doc_select on public.recipe_doc for select to authenticated
  using (public.is_member(household_id));
drop policy if exists recipe_doc_insert on public.recipe_doc;
create policy recipe_doc_insert on public.recipe_doc for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists recipe_doc_update on public.recipe_doc;
create policy recipe_doc_update on public.recipe_doc for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

grant select, insert, update on public.recipe_doc to authenticated;

-- =========================================================================
-- Favoriti e note (fase 5). Condivisi con la famiglia: una riga per ricetta. Note: vince l'ultima modifica.
-- =========================================================================

create table if not exists public.favorite (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  created_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists favorite_pull_idx on public.favorite (household_id, updated_at, id);

drop trigger if exists favorite_before_write on public.favorite;
create trigger favorite_before_write
  before insert or update on public.favorite
  for each row execute function public.sync_before_write();

create table if not exists public.recipe_note (
  household_id uuid not null references public.household (id) on delete cascade,
  id text not null,
  notes text not null default '',
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (household_id, id)
);
create index if not exists recipe_note_pull_idx on public.recipe_note (household_id, updated_at, id);

drop trigger if exists recipe_note_before_write on public.recipe_note;
create trigger recipe_note_before_write
  before insert or update on public.recipe_note
  for each row execute function public.sync_before_write();

alter table public.favorite enable row level security;
alter table public.recipe_note enable row level security;

drop policy if exists favorite_select on public.favorite;
create policy favorite_select on public.favorite for select to authenticated
  using (public.is_member(household_id));
drop policy if exists favorite_insert on public.favorite;
create policy favorite_insert on public.favorite for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists favorite_update on public.favorite;
create policy favorite_update on public.favorite for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

drop policy if exists recipe_note_select on public.recipe_note;
create policy recipe_note_select on public.recipe_note for select to authenticated
  using (public.is_member(household_id));
drop policy if exists recipe_note_insert on public.recipe_note;
create policy recipe_note_insert on public.recipe_note for insert to authenticated
  with check (public.is_member(household_id));
drop policy if exists recipe_note_update on public.recipe_note;
create policy recipe_note_update on public.recipe_note for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

grant select, insert, update on public.favorite to authenticated;
grant select, insert, update on public.recipe_note to authenticated;

-- Limiti di dimensione (anti abuso)
-- Prima di applicare, controllare i massimi attuali con:
--   select max(pg_column_size(doc)) from public.recipe_doc;
-- (e analoghi) e alzare un limite se un dato reale lo supera.
do $$
declare
  c record;
begin
  for c in select * from (values
    ('recipe_doc',    'recipe_doc_doc_size',        'pg_column_size(doc) <= 262144'),
    ('recipe_note',   'recipe_note_notes_len',      'char_length(notes) <= 10000'),
    ('shopping_item', 'shopping_item_text_len',     'char_length(ingredient_text) <= 1000 and char_length(name) <= 500'),
    ('household_product', 'household_product_text_len', 'char_length(product_key) <= 1200 and char_length(name) <= 500 and char_length(unit) <= 40 and char_length(threshold_unit) <= 40'),
    ('meal_plan',     'meal_plan_text_len',         'coalesce(char_length(notes), 0) <= 2000 and coalesce(char_length(label), 0) <= 500'),
    ('ingredient',    'ingredient_json_size',       'pg_column_size(nutrients) + pg_column_size(aliases) + pg_column_size(tags) <= 32768'),
    ('ready_meal',    'ready_meal_json_size',       'pg_column_size(nutrients) + pg_column_size(tags) + pg_column_size(slots) <= 32768')
  ) as t(tbl, name, expr)
  loop
    if not exists (select 1 from pg_constraint where conname = c.name) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', c.tbl, c.name, c.expr);
    end if;
  end loop;
end $$;

-- Pulizia periodica delle righe soft-deleted oltre 180 giorni
-- Eseguibile manualmente: select public.cleanup_deleted_rows(180);
create or replace function public.cleanup_deleted_rows(days_old integer default 180)
returns void
language plpgsql
security definer
as $$
declare
  cutoff timestamptz := now() - make_interval(days => days_old);
begin
  delete from public.recipe_doc    where deleted_at is not null and deleted_at < cutoff;
  delete from public.recipe_note   where deleted_at is not null and deleted_at < cutoff;
  delete from public.shopping_item where deleted_at is not null and deleted_at < cutoff;
  delete from public.household_product where deleted_at is not null and deleted_at < cutoff;
  delete from public.meal_plan     where deleted_at is not null and deleted_at < cutoff;
  delete from public.ingredient    where deleted_at is not null and deleted_at < cutoff;
  delete from public.ready_meal    where deleted_at is not null and deleted_at < cutoff;
end;
$$;
