-- Igualar desarrollo con producción: producción ya lo tiene (va en produccion_2026-12-16.sql).
-- Cada marca guarda el PIN con el que llegó si después se pasa al PIN nuevo de 6 dígitos,
-- y un PIN nuevo no puede coincidir con uno que ya aparezca en las marcas. Solo agrega: no borra nada.

alter table public."MarcasChecador" add column if not exists "PINOriginal" text;
comment on column public."MarcasChecador"."PINOriginal" is 'PIN con el que llegó la marca, si después se pasó al PIN nuevo de 6 dígitos. null = no se cambió.';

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
