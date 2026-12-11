-- =============================================================================
-- Frame Ops · base de datos en Supabase
--
-- Pegá TODO este archivo en Supabase → SQL Editor → New query → Run.
-- Se puede correr más de una vez: no borra datos.
--
-- Las tablas son las mismas pestañas que tenía la planilla. Todas las columnas
-- son texto, igual que en la planilla: la lógica vive en la función «frame-ops».
-- Nadie puede leer ni escribir estas tablas desde el navegador (RLS activado y
-- sin políticas): solo la función, que usa la clave secreta del servidor.
-- =============================================================================

create table if not exists users (
  id text primary key, email text not null default '', name text not null default '', role text not null default '',
  active text not null default '', salt text not null default '', hash text not null default '',
  whatsapp text not null default '', telegram text not null default '', created_at text not null default ''
);

create table if not exists sessions (
  token text primary key, user_id text not null default '', expires_at text not null default '', created_at text not null default ''
);

create table if not exists clients (
  id text primary key, name text not null default '', brand text not null default '', socials text not null default '',
  drive_root_url text not null default '', notes text not null default '', editor_ids text not null default '',
  archived_at text not null default '', created_at text not null default ''
);

create table if not exists projects (
  id text primary key, client_id text not null default '', name text not null default '', description text not null default '',
  period_start text not null default '', period_end text not null default '', contracted text not null default '',
  status text not null default '', created_at text not null default ''
);

create table if not exists videos (
  id text primary key, project_id text not null default '', client_id text not null default '', number text not null default '',
  title text not null default '', brief text not null default '', editor_id text not null default '', status text not null default '',
  priority text not null default '', platforms text not null default '', assigned_at text not null default '',
  due_date text not null default '', source_url text not null default '', edited_url text not null default '',
  drive_url text not null default '', editor_notes text not null default '', position text not null default '',
  checklist text not null default '', started_at text not null default '', first_submitted_at text not null default '',
  submitted_at text not null default '', approved_at text not null default '', delivered_at text not null default '',
  rejected_at text not null default '', revision_count text not null default '', overdue_notified_at text not null default '',
  created_by text not null default '', created_at text not null default '', updated_at text not null default ''
);

create table if not exists reviews (
  id text primary key, video_id text not null default '', round text not null default '', submitted_by text not null default '',
  submitted_at text not null default '', drive_url text not null default '', editor_notes text not null default '',
  checked_by text not null default '', checked_at text not null default '', decision text not null default '',
  decision_stage text not null default '', feedback text not null default '', decided_by text not null default '',
  decided_at text not null default ''
);

create table if not exists comments (
  id text primary key, video_id text not null default '', author_id text not null default '', body text not null default '',
  created_at text not null default ''
);

create table if not exists activity (
  id text primary key, video_id text not null default '', actor_id text not null default '', action text not null default '',
  from_status text not null default '', to_status text not null default '', meta text not null default '',
  created_at text not null default ''
);

create table if not exists notifications (
  id text primary key, user_id text not null default '', type text not null default '', video_id text not null default '',
  title text not null default '', body text not null default '', read_at text not null default '',
  created_at text not null default '', whatsapp text not null default '', telegram text not null default '',
  external_sent_at text not null default ''
);

create table if not exists settings (
  key text primary key, value text not null default ''
);

-- Ajustes internos de la función (versión de los datos, intentos de login, etc.)
create table if not exists kv (
  key text primary key, value text not null default '', expires_at timestamptz
);

-- Orden de llegada (como las filas de la planilla).
alter table users add column if not exists seq bigserial;
alter table sessions add column if not exists seq bigserial;
alter table clients add column if not exists seq bigserial;
alter table projects add column if not exists seq bigserial;
alter table videos add column if not exists seq bigserial;
alter table reviews add column if not exists seq bigserial;
alter table comments add column if not exists seq bigserial;
alter table activity add column if not exists seq bigserial;
alter table notifications add column if not exists seq bigserial;
alter table settings add column if not exists seq bigserial;

create index if not exists activity_seq_idx on activity (seq);
create index if not exists notifications_seq_idx on notifications (seq);
create index if not exists videos_project_idx on videos (project_id);
create index if not exists videos_created_idx on videos (created_at);
create index if not exists reviews_video_idx on reviews (video_id);
create index if not exists comments_video_idx on comments (video_id);
create index if not exists activity_created_idx on activity (created_at);
create index if not exists activity_video_idx on activity (video_id);
create index if not exists notifications_created_idx on notifications (created_at);
create index if not exists notifications_user_idx on notifications (user_id);
create index if not exists sessions_user_idx on sessions (user_id);

-- Bloqueo total desde el navegador: RLS activado y ninguna política.
alter table users enable row level security;
alter table sessions enable row level security;
alter table clients enable row level security;
alter table projects enable row level security;
alter table videos enable row level security;
alter table reviews enable row level security;
alter table comments enable row level security;
alter table activity enable row level security;
alter table notifications enable row level security;
alter table settings enable row level security;
alter table kv enable row level security;

revoke all on users, sessions, clients, projects, videos, reviews, comments, activity, notifications, settings, kv
  from anon, authenticated;

-- La función del servidor (service_role) sí necesita leer. Los proyectos nuevos de Supabase
-- ya no dan este permiso solos, así que se da acá.
grant usage on schema public to service_role;
grant select, insert, update, delete on users, sessions, clients, projects, videos, reviews, comments, activity, notifications, settings, kv
  to service_role;
grant usage, select on all sequences in schema public to service_role;

-- =============================================================================
-- frame_apply: guarda de una sola vez (en una transacción) todos los cambios
-- de un pedido. Formato:
--   { "inserts": { "videos": [ {fila}, ... ] },
--     "updates": { "videos": [ { "key": "id-del-video", "set": { "status": "..." } } ] },
--     "deletes": { "videos": [ "id", ... ] },
--     "kv_set":  [ { "key": "...", "value": "...", "expires_at": "ISO o null" } ],
--     "kv_del":  [ "clave", ... ] }
-- =============================================================================
create or replace function frame_apply(changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed constant text[] := array['users','sessions','clients','projects','videos','reviews','comments','activity','notifications','settings'];
  t text;
  pk text;
  item jsonb;
  col text;
  sets text;
  deleted_videos text[] := '{}';
  collist text;
  n int := 0;
begin
  -- Un pedido a la vez: evita que dos cambios simultáneos se pisen.
  perform pg_advisory_xact_lock(4242);

  for t in select jsonb_object_keys(coalesce(changes->'deletes', '{}'::jsonb)) loop
    if not t = any(allowed) then raise exception 'tabla no permitida: %', t; end if;
    pk := case t when 'sessions' then 'token' when 'settings' then 'key' else 'id' end;
    execute format('delete from %I where %I = any(select jsonb_array_elements_text($1))', t, pk)
      using changes->'deletes'->t;
    if t = 'videos' then
      deleted_videos := array(select jsonb_array_elements_text(changes->'deletes'->'videos'));
    end if;
  end loop;

  -- Al borrar un video se va todo lo suyo (aunque no se haya cargado en el pedido).
  if array_length(deleted_videos, 1) > 0 then
    delete from reviews where video_id = any(deleted_videos);
    delete from comments where video_id = any(deleted_videos);
    delete from activity where video_id = any(deleted_videos);
    delete from notifications where video_id = any(deleted_videos);
  end if;

  for t in select jsonb_object_keys(coalesce(changes->'inserts', '{}'::jsonb)) loop
    if not t = any(allowed) then raise exception 'tabla no permitida: %', t; end if;
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into collist
      from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name <> 'seq';
    execute format('insert into %I (%s) select %s from jsonb_populate_recordset(null::%I, $1)', t, collist, collist, t)
      using changes->'inserts'->t;
    n := n + jsonb_array_length(changes->'inserts'->t);
  end loop;

  for t in select jsonb_object_keys(coalesce(changes->'updates', '{}'::jsonb)) loop
    if not t = any(allowed) then raise exception 'tabla no permitida: %', t; end if;
    pk := case t when 'sessions' then 'token' when 'settings' then 'key' else 'id' end;
    for item in select * from jsonb_array_elements(changes->'updates'->t) loop
      select string_agg(format('%I = $2->>%L', k, k), ', ') into sets
        from jsonb_object_keys(item->'set') as k;
      if sets is not null then
        execute format('update %I set %s where %I = $1', t, sets, pk) using item->>'key', item->'set';
      end if;
    end loop;
  end loop;

  delete from kv where key = any(select jsonb_array_elements_text(coalesce(changes->'kv_del', '[]'::jsonb)));
  insert into kv (key, value, expires_at)
    select e->>'key', coalesce(e->>'value', ''), nullif(e->>'expires_at', '')::timestamptz
    from jsonb_array_elements(coalesce(changes->'kv_set', '[]'::jsonb)) as e
  on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at;
  delete from kv where expires_at is not null and expires_at < now();

  return jsonb_build_object('ok', true, 'inserted', n);
end;
$$;

revoke all on function frame_apply(jsonb) from public, anon, authenticated;
grant execute on function frame_apply(jsonb) to service_role;
