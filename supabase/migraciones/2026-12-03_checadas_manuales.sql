-- =====================================================================================================
-- Checadas a mano. Correr UNA VEZ en un proyecto que ya tiene schema.sql (SQL Editor → Run).
-- Los proyectos nuevos no lo necesitan: schema.sql ya lo incluye.
-- Solo CREA una tabla nueva: no cambia ni borra ninguna de las que ya existen.
-- =====================================================================================================

-- Cuando el checador falla, alguien con permiso registra desde GV One la entrada, la salida o el tiempo extra.
-- Cada fila es una checada; el sistema las cuenta igual que las del checador.
create table if not exists public."ChecadasManuales" (
  id bigint generated always as identity primary key,
  id_empleados bigint not null references public."Empleados"(id) on delete cascade,
  "FechaHora" timestamptz not null,
  "Tipo" text not null check ("Tipo" in ('entrada', 'salida', 'inicio_extra', 'fin_extra')),
  "Motivo" text not null,
  "RegistradoPor" text,
  "RegistradoEn" timestamptz not null default now()
);
create index if not exists "ChecadasManuales_empleado_fecha" on public."ChecadasManuales" (id_empleados, "FechaHora");

comment on table public."ChecadasManuales" is 'Checadas registradas a mano desde GV One cuando el checador falló. Cuentan igual que las del checador.';
comment on column public."ChecadasManuales"."Tipo" is 'entrada, salida, inicio_extra o fin_extra (inicio y fin del tiempo extra).';
comment on column public."ChecadasManuales"."Motivo" is 'Por qué se registró a mano (p. ej. el checador no reconoció su huella).';
comment on column public."ChecadasManuales"."RegistradoPor" is 'Nombre (o correo) de la cuenta que la registró.';

alter table public."ChecadasManuales" enable row level security;
