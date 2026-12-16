-- =====================================================================================================
-- Finanzas: contrapartes y movimientos. Correr UNA VEZ en un proyecto que ya tiene schema.sql (SQL Editor → Run).
-- Los proyectos nuevos no lo necesitan: schema.sql ya lo incluye.
-- Solo CREA tablas nuevas: no cambia ni borra ninguna de las que ya existen.
-- =====================================================================================================

-- Proveedores, clientes y personal externo (otros servicios) con los que hay movimientos de dinero.
create table if not exists public."Contrapartes" (
  id bigint generated always as identity primary key,
  "Tipo" text not null check ("Tipo" in ('proveedor', 'cliente', 'externo')),
  "Nombre" text not null check (char_length(btrim("Nombre")) between 1 and 120),
  "Oficio" text check ("Oficio" is null or char_length("Oficio") <= 80),
  "Telefono" text check ("Telefono" is null or char_length("Telefono") <= 30),
  "Correo" text check ("Correo" is null or char_length("Correo") <= 120),
  "RFC" text check ("RFC" is null or char_length("RFC") <= 13),
  "Nota" text check ("Nota" is null or char_length("Nota") <= 300),
  "Activo" boolean not null default true,
  "CreadoEn" timestamptz not null default now(),
  "CreadoPor" text
);

comment on table public."Contrapartes" is 'Proveedores, clientes y personal externo (otros servicios) de Finanzas.';
comment on column public."Contrapartes"."Oficio" is 'Profesión u oficio (para el personal externo).';

-- Cada peso que entra o sale. De aquí salen los totales por semana y por mes.
create table if not exists public."Movimientos" (
  id bigint generated always as identity primary key,
  "Tipo" text not null check ("Tipo" in ('entrada', 'salida')),
  "Categoria" text not null check ("Categoria" in ('nomina', 'nomina_externa', 'proveedor', 'cliente', 'apartado', 'otro')),
  "Fecha" date not null,
  "Monto" numeric(14, 2) not null check ("Monto" > 0),
  "Concepto" text check ("Concepto" is null or char_length("Concepto") <= 200),
  id_contrapartes bigint references public."Contrapartes"(id) on delete restrict,
  "Estado" text not null default 'pagado' check ("Estado" in ('pagado', 'pendiente')),
  "RegistradoEn" timestamptz not null default now(),
  "RegistradoPor" text
);

create index if not exists "Movimientos_fecha" on public."Movimientos" ("Fecha");
create index if not exists "Movimientos_contraparte" on public."Movimientos" (id_contrapartes);

comment on table public."Movimientos" is 'Entradas y salidas de dinero (pesos MXN): pagos a proveedores y externos, cobros a clientes, etc.';
comment on column public."Movimientos"."Estado" is 'pagado: ya se pagó o cobró. pendiente: por pagar o por cobrar.';

alter table public."Contrapartes" enable row level security;
alter table public."Movimientos" enable row level security;
