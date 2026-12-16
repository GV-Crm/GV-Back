-- =====================================================================================================
-- Finanzas: créditos (lo que deben los clientes) y apartados (metas como el aguinaldo).
-- Correr UNA VEZ, después de 2026-12-08_finanzas_movimientos.sql (SQL Editor → Run).
-- Crea dos tablas y agrega dos columnas opcionales a Movimientos: no borra nada.
-- =====================================================================================================

-- Lo que un cliente le debe a la empresa. Los abonos son movimientos (entradas de cliente) ligados al crédito.
create table if not exists public."Creditos" (
  id bigint generated always as identity primary key,
  id_contrapartes bigint not null references public."Contrapartes"(id) on delete restrict,
  "Concepto" text check ("Concepto" is null or char_length("Concepto") <= 200),
  "Monto" numeric(14, 2) not null check ("Monto" > 0),
  "Fecha" date not null,
  "Vence" date,
  "CreadoEn" timestamptz not null default now(),
  "CreadoPor" text
);

comment on table public."Creditos" is 'Lo que los clientes le deben a la empresa. Se paga con abonos (Movimientos con id_creditos).';
comment on column public."Creditos"."Vence" is 'Fecha límite para que el cliente termine de pagar (opcional).';

-- Dinero que se aparta para una meta (p. ej. el aguinaldo). Las aportaciones y retiros son movimientos ligados al apartado.
create table if not exists public."Apartados" (
  id bigint generated always as identity primary key,
  "Nombre" text not null check (char_length(btrim("Nombre")) between 1 and 80),
  "Tipo" text not null default 'libre' check ("Tipo" in ('libre', 'aguinaldo')),
  "Meta" numeric(14, 2) check ("Meta" is null or "Meta" > 0),
  "FechaLimite" date,
  "Activo" boolean not null default true,
  "CreadoEn" timestamptz not null default now(),
  "CreadoPor" text
);

comment on table public."Apartados" is 'Metas de ahorro. Tipo aguinaldo: la meta se calcula con el salario de los trabajadores (art. 87 LFT).';
comment on column public."Apartados"."Meta" is 'Cuánto se quiere juntar. En el de aguinaldo se deja vacío: se calcula solo.';

alter table public."Movimientos" add column if not exists id_creditos bigint references public."Creditos"(id) on delete restrict;
alter table public."Movimientos" add column if not exists id_apartados bigint references public."Apartados"(id) on delete restrict;
create index if not exists "Movimientos_credito" on public."Movimientos" (id_creditos);
create index if not exists "Movimientos_apartado" on public."Movimientos" (id_apartados);

comment on column public."Movimientos".id_creditos is 'Si es un abono, el crédito que paga.';
comment on column public."Movimientos".id_apartados is 'Si es una aportación o retiro, el apartado al que corresponde.';

alter table public."Creditos" enable row level security;
alter table public."Apartados" enable row level security;
