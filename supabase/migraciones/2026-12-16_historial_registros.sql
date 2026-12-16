-- Historial de los registros con archivo adjunto (incapacidades, vacaciones y faltas justificadas):
-- quién los dio de alta, editó, cambió o quitó el archivo, o los quitó, con lo que había antes y después.
-- Los archivos anteriores ya no se borran del bucket "documentos": el historial guarda su ruta para poder abrirlos.

create table if not exists public."HistorialRegistros" (
  id bigint generated always as identity primary key,
  "Tipo" text not null check ("Tipo" in ('incapacidad', 'vacaciones', 'falta')),
  id_empleados integer not null references public."Empleados"(id) on delete cascade,
  -- id de la incapacidad o de las vacaciones; para una falta, su fecha (YYYY-MM-DD).
  "Referencia" text not null check (char_length("Referencia") <= 20),
  "Accion" text not null check ("Accion" in ('alta', 'edicion', 'archivo', 'archivo_quitado', 'baja')),
  "Antes" jsonb,
  "Despues" jsonb,
  -- El archivo que tenía el registro después de este cambio (o el que se quitó).
  "Documento" text,
  "Usuario" text,
  "Fecha" timestamptz not null default now()
);

create index if not exists "HistorialRegistros_registro" on public."HistorialRegistros" ("Tipo", id_empleados, "Referencia", "Fecha" desc);

alter table public."HistorialRegistros" enable row level security;

comment on table public."HistorialRegistros" is 'Historial de cambios de incapacidades, vacaciones y faltas justificadas (texto y archivo adjunto).';
