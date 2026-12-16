-- Protección de datos personales de los trabajadores (LFPDPPP 2025):
--   1. CURP, RFC, NSS y domicilio se guardan cifrados desde el backend (AES-256-GCM, lib/cifrado.ts).
--      Para encontrar duplicados sin descifrar se guarda una huella (HMAC) de CURP, RFC y NSS.
--   2. Bitácora de quién consulta o cambia esos datos.
--
-- Después de correr esta migración hay que cifrar los datos que ya existen:
--   cd gv-one && node --env-file=.env scripts/cifrar-datos-personales.mjs
-- (necesita DATOS_PERSONALES_KEY en el .env; en producción, la misma llave que se ponga en Vercel).

-- ---------- 1. Huellas para duplicados ----------
alter table public."DatosPersonales"
  add column if not exists "CURPHuella" text,
  add column if not exists "RFCHuella" text,
  add column if not exists "NSSHuella" text;

-- Los índices únicos sobre el valor ya no sirven (el valor cifrado cambia cada vez): pasan a la huella.
drop index if exists public."DatosPersonales_CURP_key";
drop index if exists public."DatosPersonales_RFC_key";
drop index if exists public."DatosPersonales_NSS_key";
create unique index if not exists "DatosPersonales_CURPHuella_key" on public."DatosPersonales" ("CURPHuella") where "CURPHuella" is not null;
create unique index if not exists "DatosPersonales_RFCHuella_key" on public."DatosPersonales" ("RFCHuella") where "RFCHuella" is not null;
create unique index if not exists "DatosPersonales_NSSHuella_key" on public."DatosPersonales" ("NSSHuella") where "NSSHuella" is not null;

comment on column public."DatosPersonales"."CURP" is 'Cifrada (v1:...). Se descifra en el backend.';
comment on column public."DatosPersonales"."RFC" is 'Cifrado (v1:...). Se descifra en el backend.';
comment on column public."DatosPersonales"."NSS" is 'Cifrado (v1:...). Se descifra en el backend.';
comment on column public."DatosPersonales"."Domicilio" is 'Cifrado (v1:...). Se descifra en el backend.';
comment on column public."DatosPersonales"."CURPHuella" is 'HMAC-SHA256 de la CURP, para detectar duplicados sin descifrar.';

-- ---------- 2. Bitácora ----------
create table if not exists public."BitacoraDatosPersonales" (
  id bigint generated always as identity primary key,
  id_empleados bigint not null references public."Empleados"(id) on delete cascade,
  "Accion" text not null check ("Accion" in ('consulta', 'alta', 'cambio')),
  "Campos" text[],
  "Nota" text check ("Nota" is null or char_length("Nota") <= 200),
  "Usuario" text not null,
  "Correo" text not null,
  "IP" text,
  "Fecha" timestamptz not null default now()
);
create index if not exists "BitacoraDatosPersonales_empleado" on public."BitacoraDatosPersonales" (id_empleados, "Fecha" desc);
alter table public."BitacoraDatosPersonales" enable row level security;

comment on table public."BitacoraDatosPersonales" is 'Quién consultó o cambió los datos personales de cada trabajador. Nunca guarda los valores.';
comment on column public."BitacoraDatosPersonales"."Campos" is 'Nombres de los campos que cambiaron (solo en alta y cambio).';
