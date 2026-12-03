-- =====================================================================================================
-- Sueldos. Correr UNA VEZ en un proyecto que ya tiene schema.sql (SQL Editor → Run).
-- Los proyectos nuevos no lo necesitan: schema.sql ya lo incluye.
-- Solo CREA una tabla nueva: no cambia ni borra ninguna de las que ya existen.
-- =====================================================================================================

-- Cuánto se le paga a cada trabajador (1 a 1 con Empleados). Se ve y se edita en Finanzas.
create table if not exists public."Sueldos" (
  id_empleados bigint primary key references public."Empleados"(id) on delete cascade,
  "SueldoMensual" numeric(12, 2) not null check ("SueldoMensual" >= 0),
  "SueldoSemanal" numeric(12, 2) not null check ("SueldoSemanal" >= 0),
  "ActualizadoEn" timestamptz not null default now(),
  "ActualizadoPor" text
);

comment on table public."Sueldos" is 'Cuánto se le paga a cada trabajador, al mes y a la semana (pesos MXN). Se edita en Finanzas.';
comment on column public."Sueldos"."SueldoMensual" is 'Pago mensual en pesos.';
comment on column public."Sueldos"."SueldoSemanal" is 'Pago semanal en pesos.';
comment on column public."Sueldos"."ActualizadoPor" is 'Nombre (o correo) de la cuenta que lo cambió por última vez.';

alter table public."Sueldos" enable row level security;
