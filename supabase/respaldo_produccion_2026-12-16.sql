-- =====================================================================================
-- Respaldo de producción ANTES de correr produccion_2026-12-16.sql (plan free: sin respaldos automáticos).
-- Pégalo completo en el SQL Editor del Supabase de producción y córrelo una vez.
--
-- Copia TODAS las tablas de "public" (estructura de columnas y filas) a un esquema aparte,
-- respaldo_2026_12_16. No modifica ni borra nada de las tablas originales.
-- Ese esquema no se expone por la API (solo el backend con service_role o el SQL Editor lo ven).
--
-- Al final muestra cuántas filas tiene cada tabla original y su copia: deben coincidir.
--
-- Para restaurar una tabla si algo saliera mal, por ejemplo Empleados:
--   select * from respaldo_2026_12_16."Empleados" where id = 5;   -- consultar
--   update public."Empleados" e set "PinChecador" = r."PinChecador"
--     from respaldo_2026_12_16."Empleados" r where r.id = e.id;   -- regresar un dato
--
-- Cuando ya esté todo en producción y revisado, se puede quitar con:
--   drop schema respaldo_2026_12_16 cascade;
-- (Ojo: la copia de DatosPersonales guarda CURP, RFC, NSS y domicilio SIN cifrar.
--  Conviene quitarla en cuanto confirmes que el cifrado quedó bien.)
-- =====================================================================================

begin;

create schema if not exists respaldo_2026_12_16;
revoke all on schema respaldo_2026_12_16 from public, anon, authenticated;

do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' order by tablename loop
    if to_regclass(format('respaldo_2026_12_16.%I', t)) is not null then
      raise exception 'Ya existe el respaldo de %: este archivo ya se corrió antes', t;
    end if;
    execute format('create table respaldo_2026_12_16.%I as table public.%I', t, t);
    execute format('revoke all on respaldo_2026_12_16.%I from public, anon, authenticated', t);
  end loop;
end;
$$;

commit;

-- Comparación de filas: original vs copia (deben salir todas en OK).
select t.tablename as tabla, n.original, n.copia,
       case when n.original = n.copia then 'OK' else 'REVISAR' end as estado
from pg_tables t
cross join lateral (
  select
    (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t.tablename), false, true, '')))[1]::text::bigint as original,
    (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from respaldo_2026_12_16.%I', t.tablename), false, true, '')))[1]::text::bigint as copia
) n
where t.schemaname = 'public'
order by t.tablename;
