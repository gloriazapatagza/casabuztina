-- ============================================================
-- Casa Buztina · Espacio de alumnas · Etapa 1
-- Pegar completo en Supabase → SQL Editor → Run.
-- Se puede volver a correr: no borra datos.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- Fecha de hoy en Monterrey ----------
create or replace function public.hoy() returns date
language sql stable as $$ select (now() at time zone 'America/Monterrey')::date $$;

-- ---------- Ajustes (una sola fila) ----------
create table if not exists public.ajustes (
  id int primary key default 1 check (id = 1),
  dias_gracia int not null default 30,          -- días de acceso después de que vence el paquete
  borrar_fotos_meses int,                        -- null = nunca borrar fotos
  actualizado_en timestamptz default now()
);
insert into public.ajustes (id) values (1) on conflict do nothing;

-- ---------- Administradoras ----------
create table if not exists public.admins (
  correo text primary key,
  user_id uuid unique references auth.users on delete set null
);
insert into public.admins (correo) values ('gloria@gzceramica.com') on conflict do nothing;

-- ---------- Horarios y cupos ----------
create table if not exists public.horarios (
  id uuid primary key default gen_random_uuid(),
  taller text not null check (taller in ('torno','manual')),
  dia_semana int not null check (dia_semana between 1 and 7),   -- 1 = lunes … 7 = domingo
  hora_inicio time not null,
  hora_fin time not null,
  cupo int not null default 6,
  activo boolean not null default true
);

-- ---------- Alumnas (la lista de quién puede entrar) ----------
create table if not exists public.alumnas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users on delete set null,
  correo text not null unique check (correo = lower(correo)),
  nombre text not null,
  telefono text,
  taller text check (taller in ('torno','manual')),
  horario_id uuid references public.horarios on delete set null,   -- su día fijo
  acceso boolean not null default true,      -- Gloria puede quitar el acceso a mano
  notas text,                                -- notas privadas de Gloria
  creada_en timestamptz not null default now(),
  ultima_entrada timestamptz
);

-- ---------- Paquetes pagados ----------
create table if not exists public.paquetes (
  id uuid primary key default gen_random_uuid(),
  alumna_id uuid not null references public.alumnas on delete cascade,
  taller text not null check (taller in ('torno','manual')),
  clases int not null check (clases > 0),          -- 4, 8, 12 o 1 (clase suelta)
  semanas int not null check (semanas > 0),        -- vigencia
  inicio date not null,
  fin date generated always as (inicio + semanas * 7 - 1) stored,
  monto numeric(10,2) not null default 0,
  metodo text not null check (metodo in ('efectivo','transferencia','mercadopago','otro')),
  referencia text,                                 -- folio de Mercado Pago, etc.
  notas text,
  creado_en timestamptz not null default now()
);
create index if not exists paquetes_alumna on public.paquetes (alumna_id, inicio desc);

-- ---------- Días cerrados ----------
create table if not exists public.dias_cerrados (
  fecha date primary key,
  motivo text
);

-- ---------- Asistencia y reposiciones ----------
create table if not exists public.asistencias (
  id uuid primary key default gen_random_uuid(),
  alumna_id uuid not null references public.alumnas on delete cascade,
  paquete_id uuid references public.paquetes on delete set null,
  horario_id uuid references public.horarios on delete set null,
  fecha date not null,
  tipo text not null default 'regular' check (tipo in ('regular','reposicion')),
  estado text not null check (estado in ('asistio','falta','apartada')),
  creado_en timestamptz not null default now(),
  unique (alumna_id, fecha, horario_id)
);
create index if not exists asistencias_fecha on public.asistencias (fecha, horario_id);

-- ---------- Bitácora de piezas ----------
create table if not exists public.piezas (
  id uuid primary key default gen_random_uuid(),
  alumna_id uuid not null references public.alumnas on delete cascade,
  nombre text not null,
  etapa text not null default 'modelado'
    check (etapa in ('modelado','secando','bizcocho','esmaltada','final')),
  tecnica text check (tecnica in ('torno','manual')),
  pasta text,
  cono text,
  notas text,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);
create index if not exists piezas_alumna on public.piezas (alumna_id, actualizada_en desc);

create table if not exists public.pieza_esmaltes (
  id uuid primary key default gen_random_uuid(),
  pieza_id uuid not null references public.piezas on delete cascade,
  orden int not null default 1,
  esmalte text not null,
  aplicacion text check (aplicacion in ('inmersion','brocha','pincel','vertido','aspersion')),
  capas int,
  zona text
);

create table if not exists public.pieza_fotos (
  id uuid primary key default gen_random_uuid(),
  pieza_id uuid not null references public.piezas on delete cascade,
  etapa text not null,
  ruta text not null,                -- ruta en el bucket "fotos"
  creada_en timestamptz not null default now()
);

-- ============================================================
-- Funciones de apoyo
-- ============================================================

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid())
$$;

create or replace function public.mi_alumna_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from alumnas where user_id = auth.uid()
$$;

-- ¿Tiene acceso? Acceso activado + un paquete que no haya vencido hace más de los días de gracia.
create or replace function public.tiene_acceso(a uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select acceso from alumnas where id = a), false)
     and exists (
       select 1 from paquetes p
       where p.alumna_id = a
         and p.inicio <= hoy() + 30
         and p.fin + (select dias_gracia from ajustes where id = 1) >= hoy()
     )
$$;

create or replace function public.yo_con_acceso() returns boolean
language sql stable security definer set search_path = public as $$ select public.tiene_acceso(public.mi_alumna_id()) $$;

-- Solo pueden crear cuenta los correos que Gloria dio de alta.
create or replace function public.al_crear_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare correo_ text := lower(new.email);
begin
  if exists (select 1 from admins where correo = correo_) then
    update admins set user_id = new.id where correo = correo_;
  elsif exists (select 1 from alumnas where correo = correo_) then
    update alumnas set user_id = new.id where correo = correo_;
  else
    raise exception 'Este correo no está dado de alta en Casa Buztina';
  end if;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.al_crear_usuario();

-- Si Gloria da de alta un correo que ya tenía cuenta, se enlaza solo.
create or replace function public.enlazar_alumna() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  new.correo := lower(trim(new.correo));
  if new.user_id is null then
    select id into new.user_id from auth.users where lower(email) = new.correo;
  end if;
  return new;
end $$;

drop trigger if exists enlazar_alumna on public.alumnas;
create trigger enlazar_alumna before insert or update of correo on public.alumnas
  for each row execute function public.enlazar_alumna();

-- Registrar la última entrada (lo llama la página al abrir).
create or replace function public.registrar_entrada() returns void
language sql security definer set search_path = public as $$
  update alumnas set ultima_entrada = now() where user_id = auth.uid()
$$;

-- Fechas regulares de una alumna entre dos días (su día fijo, sin días cerrados).
create or replace function public.fechas_regulares(a uuid, desde date, hasta date)
returns setof date language sql stable security definer set search_path = public as $$
  select d::date
  from alumnas al
  join horarios h on h.id = al.horario_id
  cross join generate_series(desde, hasta, interval '1 day') d
  where al.id = a
    and extract(isodow from d) = h.dia_semana
    and not exists (select 1 from dias_cerrados c where c.fecha = d::date)
$$;

-- Estado del paquete actual: clases tomadas, faltas, reposiciones disponibles.
create or replace function public.estado_paquete(a uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  al uuid := coalesce(a, mi_alumna_id());
  p paquetes;
  tomadas int; faltas int; apartadas int; regulares int; disponibles int;
begin
  if al is null or (al <> coalesce(mi_alumna_id(), '00000000-0000-0000-0000-000000000000') and not es_admin()) then
    raise exception 'Sin permiso';
  end if;

  select * into p from paquetes
   where alumna_id = al and inicio <= hoy()
   order by inicio desc, creado_en desc limit 1;
  if not found then
    select * into p from paquetes where alumna_id = al order by inicio asc limit 1;  -- paquete que aún no empieza
  end if;
  if p.id is null then
    return json_build_object('paquete', null, 'acceso', tiene_acceso(al));
  end if;

  select count(*) filter (where estado = 'asistio'),
         count(*) filter (where estado = 'falta'),
         count(*) filter (where estado = 'apartada' and fecha >= hoy())
    into tomadas, faltas, apartadas
    from asistencias where alumna_id = al and fecha between p.inicio and p.fin;

  -- clases regulares que aún le tocan (sin contar las que ya tienen lista)
  select count(*) into regulares
    from fechas_regulares(al, greatest(hoy(), p.inicio), p.fin) f
   where not exists (select 1 from asistencias s where s.alumna_id = al and s.fecha = f);

  disponibles := greatest(p.clases - tomadas - apartadas - regulares, 0);

  return json_build_object(
    'paquete', row_to_json(p),
    'tomadas', tomadas,
    'faltas', faltas,
    'apartadas', apartadas,
    'regulares_restantes', regulares,
    'restantes', greatest(p.clases - tomadas, 0),
    'reposiciones_disponibles', disponibles,
    'acceso', tiene_acceso(al),
    'acceso_hasta', p.fin + (select dias_gracia from ajustes where id = 1)
  );
end $$;

-- Lugares ocupados en un horario y fecha.
create or replace function public.ocupados(h uuid, f date) returns int
language sql stable security definer set search_path = public as $$
  select (
    select count(*) from alumnas al
     where al.horario_id = h and al.acceso
       and exists (select 1 from paquetes p where p.alumna_id = al.id and f between p.inicio and p.fin)
       and not exists (select 1 from asistencias s where s.alumna_id = al.id and s.fecha = f and s.estado = 'falta')
  ) + (
    select count(*) from asistencias s
     where s.horario_id = h and s.fecha = f and s.tipo = 'reposicion' and s.estado in ('apartada','asistio')
  )::int
$$;

-- Lugares para reponer en las próximas semanas (lo ve la alumna).
create or replace function public.lugares_reposicion(semanas int default 4)
returns table (horario_id uuid, fecha date, hora_inicio time, hora_fin time, libres int)
language sql stable security definer set search_path = public as $$
  select h.id, d::date, h.hora_inicio, h.hora_fin, greatest(h.cupo - ocupados(h.id, d::date), 0)
  from alumnas al
  join horarios h on h.taller = al.taller and h.activo
  cross join generate_series(hoy() + 1, hoy() + semanas * 7, interval '1 day') d
  where al.id = mi_alumna_id()
    and extract(isodow from d) = h.dia_semana
    and not exists (select 1 from dias_cerrados c where c.fecha = d::date)
    and not (h.id = al.horario_id)
  order by d, h.hora_inicio
$$;

-- Apartar una reposición.
create or replace function public.apartar_reposicion(h uuid, f date) returns void
language plpgsql security definer set search_path = public as $$
declare
  al uuid := mi_alumna_id();
  e json; hor horarios;
begin
  if al is null or not tiene_acceso(al) then raise exception 'No tienes acceso activo'; end if;
  select * into hor from horarios where id = h and activo;
  if not found then raise exception 'Ese horario no existe'; end if;
  if f <= hoy() then raise exception 'Solo puedes apartar a partir de mañana'; end if;
  if extract(isodow from f) <> hor.dia_semana then raise exception 'La fecha no coincide con el horario'; end if;
  if exists (select 1 from dias_cerrados where fecha = f) then raise exception 'Ese día el taller está cerrado'; end if;
  e := estado_paquete(al);
  if (e->'paquete') is null or f > (e->'paquete'->>'fin')::date then
    raise exception 'La fecha es después de que vence tu paquete';
  end if;
  if (e->>'reposiciones_disponibles')::int < 1 then raise exception 'No tienes clases por reponer'; end if;
  if ocupados(h, f) >= hor.cupo then raise exception 'Ya no hay lugar en ese horario'; end if;
  insert into asistencias (alumna_id, paquete_id, horario_id, fecha, tipo, estado)
  values (al, (e->'paquete'->>'id')::uuid, h, f, 'reposicion', 'apartada');
end $$;

create or replace function public.cancelar_reposicion(id_ uuid) returns void
language sql security definer set search_path = public as $$
  delete from asistencias
   where id = id_ and alumna_id = mi_alumna_id()
     and tipo = 'reposicion' and estado = 'apartada' and fecha > hoy()
$$;

-- ============================================================
-- Seguridad: cada quien ve solo lo suyo; Gloria ve todo.
-- ============================================================
alter table public.ajustes        enable row level security;
alter table public.admins         enable row level security;
alter table public.horarios       enable row level security;
alter table public.alumnas        enable row level security;
alter table public.paquetes       enable row level security;
alter table public.dias_cerrados  enable row level security;
alter table public.asistencias    enable row level security;
alter table public.piezas         enable row level security;
alter table public.pieza_esmaltes enable row level security;
alter table public.pieza_fotos    enable row level security;

do $$
declare t text;
begin
  foreach t in array array['ajustes','admins','horarios','alumnas','paquetes','dias_cerrados',
                           'asistencias','piezas','pieza_esmaltes','pieza_fotos'] loop
    execute format('drop policy if exists admin_todo on public.%I', t);
    execute format('create policy admin_todo on public.%I for all to authenticated
                    using (public.es_admin()) with check (public.es_admin())', t);
  end loop;
end $$;

-- Lo que la alumna puede leer
drop policy if exists yo_leo on public.ajustes;
create policy yo_leo on public.ajustes for select to authenticated using (true);
drop policy if exists yo_leo on public.horarios;
create policy yo_leo on public.horarios for select to authenticated using (public.yo_con_acceso());
drop policy if exists yo_leo on public.dias_cerrados;
create policy yo_leo on public.dias_cerrados for select to authenticated using (public.yo_con_acceso());
drop policy if exists yo_leo on public.alumnas;
create policy yo_leo on public.alumnas for select to authenticated using (user_id = auth.uid());
drop policy if exists yo_leo on public.paquetes;
create policy yo_leo on public.paquetes for select to authenticated using (alumna_id = public.mi_alumna_id());
drop policy if exists yo_leo on public.asistencias;
create policy yo_leo on public.asistencias for select to authenticated using (alumna_id = public.mi_alumna_id());

-- Su bitácora: la alumna la escribe mientras tenga acceso; la maestra la ve.
drop policy if exists mis_piezas on public.piezas;
create policy mis_piezas on public.piezas for all to authenticated
  using (alumna_id = public.mi_alumna_id())
  with check (alumna_id = public.mi_alumna_id() and public.yo_con_acceso());

drop policy if exists mis_esmaltes on public.pieza_esmaltes;
create policy mis_esmaltes on public.pieza_esmaltes for all to authenticated
  using (exists (select 1 from public.piezas p where p.id = pieza_id and p.alumna_id = public.mi_alumna_id()))
  with check (public.yo_con_acceso() and exists (select 1 from public.piezas p where p.id = pieza_id and p.alumna_id = public.mi_alumna_id()));

drop policy if exists mis_fotos on public.pieza_fotos;
create policy mis_fotos on public.pieza_fotos for all to authenticated
  using (exists (select 1 from public.piezas p where p.id = pieza_id and p.alumna_id = public.mi_alumna_id()))
  with check (public.yo_con_acceso() and exists (select 1 from public.piezas p where p.id = pieza_id and p.alumna_id = public.mi_alumna_id()));

-- Acceso a las tablas solo para personas con sesión (las reglas de arriba deciden qué ve cada quien)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.ajustes, public.admins, public.horarios, public.alumnas,
  public.paquetes, public.dias_cerrados, public.asistencias, public.piezas, public.pieza_esmaltes,
  public.pieza_fotos to authenticated;
revoke all on public.ajustes, public.admins, public.horarios, public.alumnas, public.paquetes,
  public.dias_cerrados, public.asistencias, public.piezas, public.pieza_esmaltes, public.pieza_fotos from anon;

-- Funciones que puede llamar la página
revoke execute on function public.fechas_regulares(uuid, date, date) from public, anon;
revoke execute on function public.tiene_acceso(uuid) from public, anon;
grant execute on function public.estado_paquete(uuid), public.lugares_reposicion(int),
  public.apartar_reposicion(uuid, date), public.cancelar_reposicion(uuid),
  public.registrar_entrada(), public.es_admin(), public.ocupados(uuid, date) to authenticated;

-- ============================================================
-- Fotos (privadas): carpeta por alumna → fotos/<alumna_id>/<pieza_id>/<archivo>.jpg
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 2097152, array['image/jpeg','image/webp','image/png'])
on conflict (id) do nothing;

drop policy if exists fotos_ver on storage.objects;
create policy fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (public.es_admin()
         or (storage.foldername(name))[1] = public.mi_alumna_id()::text));

drop policy if exists fotos_subir on storage.objects;
create policy fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (public.es_admin()
         or ((storage.foldername(name))[1] = public.mi_alumna_id()::text and public.yo_con_acceso())));

drop policy if exists fotos_borrar on storage.objects;
create policy fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (public.es_admin()
         or (storage.foldername(name))[1] = public.mi_alumna_id()::text));
