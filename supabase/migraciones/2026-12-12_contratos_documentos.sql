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
