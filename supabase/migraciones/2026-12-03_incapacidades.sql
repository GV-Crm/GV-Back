-- =====================================================================================================
-- Incapacidades. Correr UNA VEZ en un proyecto que ya tiene schema.sql (SQL Editor → Run).
-- Los proyectos nuevos no lo necesitan: schema.sql ya lo incluye.
-- =====================================================================================================

-- Igual que Vacaciones: días seguidos o salteados (laborables). Esos días el trabajador no cuenta con falta.
create table if not exists public."Incapacidades" (
  id bigint generated always as identity primary key,
  id_empleados bigint not null references public."Empleados"(id) on delete cascade,
  "Desde" date not null,
  "Hasta" date not null,
  "Dias" smallint not null check ("Dias" > 0),
  "Nota" text,
  "RegistradoPor" text,
  "RegistradoEn" timestamptz not null default now(),
  "Fechas" date[] not null,
  constraint "Incapacidades_check" check ("Hasta" >= "Desde"),
  constraint "Incapacidades_Dias_igual_a_Fechas" check ("Dias" = cardinality("Fechas"))
);
create index if not exists "Incapacidades_empleado_fechas" on public."Incapacidades" (id_empleados, "Desde", "Hasta");

comment on table public."Incapacidades" is 'Incapacidades (días seguidos o salteados). En el calendario esos días son "incapacidad", no falta.';
comment on column public."Incapacidades"."Desde" is 'Primer día de "Fechas".';
comment on column public."Incapacidades"."Hasta" is 'Último día de "Fechas".';
comment on column public."Incapacidades"."Dias" is 'Cuántos días tiene "Fechas".';
comment on column public."Incapacidades"."Nota" is 'Leyenda de la incapacidad: motivo, folio del IMSS, etc.';
comment on column public."Incapacidades"."RegistradoPor" is 'Nombre (o correo) de la cuenta que la registró.';
comment on column public."Incapacidades"."Fechas" is 'Días exactos de incapacidad (laborables, sin repetir, en orden). Pueden ser salteados.';

alter table public."Incapacidades" enable row level security;
