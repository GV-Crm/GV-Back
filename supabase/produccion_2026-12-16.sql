-- =====================================================================================
-- Cambios de base de datos para pasar la rama finanzas-y-mejoras a PRODUCCIÓN.
-- Pégalo completo en el SQL Editor del Supabase de producción y córrelo una sola vez.
--
-- Es la unión, en el orden correcto, de estos archivos de supabase/migraciones:
--   0. 2026-12-03_incapacidades.sql, 2026-12-03_horarios_empleado.sql,
--      2026-12-03_checadas_manuales.sql y 2026-12-03_sueldos.sql (producción no las tenía)
--   1. 2026-12-08_finanzas_movimientos.sql
--   2. 2026-12-08_finanzas_creditos_apartados.sql
--   3. 2026-12-12_contratos_documentos.sql
--   4. 2026-12-12_finanzas_pago_fijo.sql
--   5. 2026-12-14_apartados_semanal_firmas.sql
--   6. 2026-12-15_pin_checador_6_digitos.sql
--   7. 2026-12-15_empleados_puesto.sql
--   8. 2026-12-16_historial_registros.sql
--   9. 2026-12-17_datos_personales_cifrado_bitacora.sql
--
-- Va dentro de una transacción: si algo falla, no se aplica nada.
-- Todo usa "if not exists", así que es seguro aunque alguna parte ya estuviera.
--
-- No borra ni vacía ninguna tabla ni columna con información. Lo único que cambia de datos que ya
-- existen es el PIN de checador, y el valor anterior siempre queda guardado:
--   * Empleados: el PIN viejo pasa a "PinAnterior".
--   * MarcasChecador: el PIN con el que llegó cada marca pasa a "PINOriginal".
--
-- Antes de correrlo, corre respaldo_produccion_2026-12-16.sql (copia todas las tablas).
--
-- OJO: la parte del PIN cambia el PIN de checador de los trabajadores que no tengan uno válido de
-- 6 dígitos. Las marcas que lleguen con el PIN viejo se traducen solas al nuevo, pero hay que
-- volver a dar de alta a cada trabajador en el checador con su PIN nuevo.
-- =====================================================================================

begin;

-- Revisión previa: estas tablas deben existir (vienen de migraciones anteriores).
do $$
declare
  t text;
begin
  foreach t in array array['Empleados', 'Asistencias', 'Vacaciones', 'DatosPersonales', 'MarcasChecador', 'Empresa'] loop
    if to_regclass('public."' || t || '"') is null then
      raise exception 'Falta la tabla %: corre antes las migraciones anteriores de supabase/migraciones', t;
    end if;
  end loop;
end;
$$;

-- ------------------------------------------------------------------
-- 2026-12-03_incapacidades.sql
-- ------------------------------------------------------------------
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

-- ------------------------------------------------------------------
-- 2026-12-03_horarios_empleado.sql
-- ------------------------------------------------------------------
-- =====================================================================================================
-- Horario de cada trabajador. Correr UNA VEZ en un proyecto que ya tiene schema.sql (SQL Editor → Run).
-- Los proyectos nuevos no lo necesitan: schema.sql ya lo incluye.
-- CREA una tabla nueva y le asigna a cada trabajador el horario general (el que se usaba para todos):
-- no cambia ni borra ninguna de las tablas que ya existen.
-- =====================================================================================================

-- Una fila por trabajador, por fecha desde la que aplica y por día de la semana (0 = domingo … 6 = sábado).
-- Un día sin Entrada ni Salida es de descanso. Cambiar el horario agrega otra "versión" (otra VigenteDesde):
-- así los días anteriores se siguen calificando con el horario que tenían.
create table if not exists public."HorariosEmpleado" (
  id_empleados bigint not null references public."Empleados"(id) on delete cascade,
  "VigenteDesde" date not null,
  "DiaSemana" smallint not null check ("DiaSemana" between 0 and 6),
  "Entrada" time,
  "Salida" time,
  "RegistradoPor" text,
  "RegistradoEn" timestamptz not null default now(),
  primary key (id_empleados, "VigenteDesde", "DiaSemana"),
  constraint "HorariosEmpleado_entrada_y_salida" check (("Entrada" is null) = ("Salida" is null)),
  constraint "HorariosEmpleado_salida_despues" check ("Entrada" is null or "Salida" > "Entrada")
);

comment on table public."HorariosEmpleado" is 'Horario de entrada y salida de cada trabajador por día de la semana, desde VigenteDesde hasta la siguiente versión. Sin filas se usa el general (L-V 8 a 18, S 8 a 14).';
comment on column public."HorariosEmpleado"."VigenteDesde" is 'Primer día en que aplica este horario.';
comment on column public."HorariosEmpleado"."DiaSemana" is '0 = domingo, 1 = lunes … 6 = sábado.';
comment on column public."HorariosEmpleado"."Entrada" is 'Hora de entrada (hora de México). Sin entrada ni salida = día de descanso.';
comment on column public."HorariosEmpleado"."Salida" is 'Hora de salida (hora de México). Debe ser después de la entrada.';
comment on column public."HorariosEmpleado"."RegistradoPor" is 'Nombre (o correo) de la cuenta que lo asignó.';

alter table public."HorariosEmpleado" enable row level security;

-- A cada trabajador se le asigna el horario general desde su ingreso.
insert into public."HorariosEmpleado" (id_empleados, "VigenteDesde", "DiaSemana", "Entrada", "Salida", "RegistradoPor")
select e.id, coalesce(e."Ingreso", date '2000-01-01'), d.dia, d.entrada, d.salida, 'Horario general'
from public."Empleados" e
cross join (values
  (0, null::time, null::time),
  (1, time '08:00', time '18:00'),
  (2, time '08:00', time '18:00'),
  (3, time '08:00', time '18:00'),
  (4, time '08:00', time '18:00'),
  (5, time '08:00', time '18:00'),
  (6, time '08:00', time '14:00')
) as d(dia, entrada, salida)
on conflict do nothing;

-- ------------------------------------------------------------------
-- 2026-12-03_checadas_manuales.sql
-- ------------------------------------------------------------------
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

-- ------------------------------------------------------------------
-- 2026-12-03_sueldos.sql
-- ------------------------------------------------------------------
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


-- ------------------------------------------------------------------
-- 2026-12-08_finanzas_movimientos.sql
-- ------------------------------------------------------------------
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

-- ------------------------------------------------------------------
-- 2026-12-08_finanzas_creditos_apartados.sql
-- ------------------------------------------------------------------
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

-- ------------------------------------------------------------------
-- 2026-12-12_contratos_documentos.sql
-- ------------------------------------------------------------------
-- =====================================================================================================
-- Tipo de contrato de cada trabajador y archivos de respaldo (incapacidades, vacaciones y justificaciones).
-- Correr UNA VEZ en un proyecto que ya tiene schema.sql (SQL Editor → Run).
-- Solo agrega columnas opcionales y un bucket privado: no cambia ni borra datos.
-- =====================================================================================================

-- Tipo de contrato (LFT arts. 35-39): por tiempo indefinido, por obra determinada o por tiempo determinado (temporal).
alter table public."Empleados" add column if not exists "TipoContrato" text
  check ("TipoContrato" is null or "TipoContrato" in ('indefinido', 'obra', 'temporal'));
comment on column public."Empleados"."TipoContrato" is 'indefinido: por tiempo indefinido · obra: por obra determinada · temporal: por tiempo determinado. null = sin registrar.';

-- Archivo (PDF o foto) que respalda el registro. Es la ruta dentro del bucket privado "documentos".
alter table public."Incapacidades" add column if not exists "Documento" text;
alter table public."Vacaciones" add column if not exists "Documento" text;
alter table public."Asistencias" add column if not exists "Documento" text;
comment on column public."Incapacidades"."Documento" is 'Ruta en el bucket documentos del comprobante de la incapacidad (PDF o foto). Opcional.';
comment on column public."Vacaciones"."Documento" is 'Ruta en el bucket documentos del oficio de vacaciones (PDF o foto). Opcional.';
comment on column public."Asistencias"."Documento" is 'Ruta en el bucket documentos del archivo que justifica la falta (PDF o foto). Opcional.';

-- Bucket privado: solo el backend (service_role) sube y genera ligas temporales para verlos. Máximo 10 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

-- ------------------------------------------------------------------
-- 2026-12-12_finanzas_pago_fijo.sql
-- ------------------------------------------------------------------
-- =====================================================================================================
-- Pago fijo (semanal y mensual) de nómina externa y proveedores, como el sueldo de Nómina general.
-- Correr UNA VEZ después de 2026-12-08_finanzas_movimientos.sql. Solo agrega columnas opcionales.
-- =====================================================================================================

alter table public."Contrapartes"
  add column if not exists "PagoSemanal" numeric(12,2) check ("PagoSemanal" is null or "PagoSemanal" >= 0),
  add column if not exists "PagoMensual" numeric(12,2) check ("PagoMensual" is null or "PagoMensual" >= 0),
  add column if not exists "PagoActualizadoEn" timestamptz,
  add column if not exists "PagoActualizadoPor" text;
comment on column public."Contrapartes"."PagoSemanal" is 'Pago fijo a la semana (nómina externa y proveedores), como el sueldo de Nómina general. null = sin registrar.';
comment on column public."Contrapartes"."PagoMensual" is 'Pago fijo al mes. null = sin registrar.';

-- ------------------------------------------------------------------
-- 2026-12-14_apartados_semanal_firmas.sql
-- ------------------------------------------------------------------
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

-- ------------------------------------------------------------------
-- 2026-12-15_pin_checador_6_digitos.sql
-- ------------------------------------------------------------------
-- PIN del checador de 6 dígitos para cada trabajador.
--   - 6 dígitos, el primero no es 0 (la columna es numérica).
--   - Sin dígitos repetidos y sin dos dígitos seguidos consecutivos (ni 12…, ni 98…).
--   - Único: no se repite con el de otro trabajador ni con uno anterior.
-- A los que ya tenían un PIN que no cumple se les genera uno nuevo; el viejo queda en "PinAnterior" y:
--   - las marcas ya guardadas se pasan al PIN nuevo (para no perder el historial);
--   - si el checador sigue mandando el PIN viejo (mientras se dan de alta con el nuevo), se traduce al nuevo.

create or replace function public.pin_checador_valido(pin integer) returns boolean
language plpgsql immutable as $$
declare
  texto text := pin::text;
  i int;
begin
  if pin is null or pin < 100000 or pin > 999999 then
    return false;
  end if;
  for i in 1..6 loop
    -- Sin dígitos repetidos.
    if position(substr(texto, i, 1) in substr(texto, i + 1)) > 0 then
      return false;
    end if;
    -- Sin dos dígitos seguidos consecutivos (subiendo o bajando).
    if i < 6 and abs(substr(texto, i, 1)::int - substr(texto, i + 1, 1)::int) = 1 then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

alter table public."Empleados" add column if not exists "PinAnterior" integer unique;
comment on column public."Empleados"."PinAnterior" is 'PIN que tenía antes del de 6 dígitos. Las marcas que lleguen con él se pasan al nuevo.';

create or replace function public.generar_pin_checador() returns integer
language plpgsql volatile as $$
declare
  pin integer;
begin
  loop
    pin := 100000 + floor(random() * 900000)::int;
    -- Que no lo tenga nadie, ni aparezca ya en marcas del checador (de alguien no registrado).
    if public.pin_checador_valido(pin)
      and not exists (select 1 from public."Empleados" where "PinChecador" = pin or "PinAnterior" = pin)
      and not exists (select 1 from public."MarcasChecador" where "PIN" = pin::text) then
      return pin;
    end if;
  end loop;
end;
$$;

-- Para no perder información: cada marca guarda el PIN con el que llegó originalmente.
alter table public."MarcasChecador" add column if not exists "PINOriginal" text;
comment on column public."MarcasChecador"."PINOriginal" is 'PIN con el que llegó la marca, si después se pasó al PIN nuevo de 6 dígitos. null = no se cambió.';

-- Los que no cumplen: PIN nuevo, el viejo a PinAnterior y sus marcas al PIN nuevo
-- (el PIN viejo de cada marca queda en PINOriginal).
do $$
declare
  e record;
  nuevo integer;
begin
  for e in select id, "PinChecador" from public."Empleados" where not public.pin_checador_valido("PinChecador") order by id loop
    nuevo := public.generar_pin_checador();
    update public."Empleados" set "PinAnterior" = e."PinChecador", "PinChecador" = nuevo where id = e.id;
    update public."MarcasChecador"
       set "PINOriginal" = coalesce("PINOriginal", "PIN"), "PIN" = nuevo::text
     where "PIN" = e."PinChecador"::text;
  end loop;
end;
$$;

alter table public."Empleados" alter column "PinChecador" set default public.generar_pin_checador();
alter table public."Empleados" drop constraint if exists "Empleados_PinChecador_valido";
alter table public."Empleados" add constraint "Empleados_PinChecador_valido" check (public.pin_checador_valido("PinChecador"));
comment on column public."Empleados"."PinChecador" is 'PIN del trabajador en el checador: 6 dígitos sin repetir ni consecutivos, único (lo genera la base). Las marcas traen este número como PIN.';

-- Si llega una marca con un PIN viejo, se guarda con el nuevo.
create or replace function public.traducir_pin_anterior() returns trigger
language plpgsql as $$
declare
  nuevo integer;
begin
  if NEW."PIN" ~ '^\d+$' and not exists (select 1 from public."Empleados" where "PinChecador"::text = NEW."PIN") then
    select "PinChecador" into nuevo from public."Empleados" where "PinAnterior"::text = NEW."PIN";
    if nuevo is not null then
      NEW."PINOriginal" := NEW."PIN";
      NEW."PIN" := nuevo::text;
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists marcas_pin_anterior on public."MarcasChecador";
create trigger marcas_pin_anterior before insert on public."MarcasChecador"
  for each row execute function public.traducir_pin_anterior();

-- ------------------------------------------------------------------
-- 2026-12-15_empleados_puesto.sql
-- ------------------------------------------------------------------
-- Puesto del trabajador (sale en la nómina semanal).
-- Ya está aplicada en desarrollo (versión 20261215030427); faltaba el archivo en el repo.
alter table public."Empleados" add column if not exists "Puesto" text check ("Puesto" is null or char_length("Puesto") <= 80);
comment on column public."Empleados"."Puesto" is 'Puesto del trabajador (sale en la nómina semanal).';

-- ------------------------------------------------------------------
-- 2026-12-16_historial_registros.sql
-- ------------------------------------------------------------------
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

-- ------------------------------------------------------------------
-- 2026-12-17_datos_personales_cifrado_bitacora.sql
-- ------------------------------------------------------------------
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
-- Solo se quita la regla de "no repetir"; los datos no se tocan. Por si en producción se crearon como
-- constraint y no como índice, se quitan de las dos formas.
alter table public."DatosPersonales" drop constraint if exists "DatosPersonales_CURP_key";
alter table public."DatosPersonales" drop constraint if exists "DatosPersonales_RFC_key";
alter table public."DatosPersonales" drop constraint if exists "DatosPersonales_NSS_key";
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

commit;
