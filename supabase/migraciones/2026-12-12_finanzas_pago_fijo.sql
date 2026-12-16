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
