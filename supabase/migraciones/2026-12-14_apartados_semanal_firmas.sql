-- Apartados por semana y documentos firmados.
--   - La meta se reparte entre semanas: AporteSemanal fijo o, si no hay, la meta entre las semanas que van de
--     FechaInicio a FechaLimite.
--   - Beneficiario y Descripcion salen en el documento ("Luis David…", "Control interno de fondos para finiquito").
--   - Responsables: quiénes firman el documento ([{ "Nombre": "...", "Cargo": "..." }], máximo 4).
--   - ApartadosFirmas: cada documento firmado que se sube (PDF o foto) queda archivado; no se reemplaza.

alter table public."Apartados"
  add column if not exists "Beneficiario" text check ("Beneficiario" is null or char_length("Beneficiario") <= 120),
  add column if not exists "Descripcion" text check ("Descripcion" is null or char_length("Descripcion") <= 160),
  add column if not exists "AporteSemanal" numeric(14, 2) check ("AporteSemanal" is null or "AporteSemanal" > 0),
  add column if not exists "FechaInicio" date,
  add column if not exists "Responsables" jsonb not null default '[]'::jsonb
    check (jsonb_typeof("Responsables") = 'array' and jsonb_array_length("Responsables") <= 4);

comment on column public."Apartados"."AporteSemanal" is 'Cuánto se aparta cada semana. Vacío: la meta entre las semanas hasta la fecha límite.';
comment on column public."Apartados"."FechaInicio" is 'Desde qué semana se cuenta. Vacío: desde que se creó (o la primera aportación).';
comment on column public."Apartados"."Responsables" is 'Quiénes firman el documento: [{ "Nombre", "Cargo" }].';

create table if not exists public."ApartadosFirmas" (
  id bigint generated always as identity primary key,
  id_apartados bigint not null references public."Apartados"(id) on delete restrict,
  "Ruta" text not null,
  "Corte" date not null,
  "Nota" text check ("Nota" is null or char_length("Nota") <= 200),
  "Firmantes" jsonb not null default '[]'::jsonb,
  "SubidoEn" timestamptz not null default now(),
  "SubidoPor" text
);

comment on table public."ApartadosFirmas" is 'Documentos firmados de un apartado (en el bucket documentos, carpeta apartados/<id>). Se archivan todos.';
comment on column public."ApartadosFirmas"."Corte" is 'Fecha a la que corresponde el documento (acumulado a esa fecha).';

create index if not exists apartados_firmas_apartado_idx on public."ApartadosFirmas" (id_apartados, "Corte" desc);

alter table public."ApartadosFirmas" enable row level security;
