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
    if public.pin_checador_valido(pin)
      and not exists (select 1 from public."Empleados" where "PinChecador" = pin or "PinAnterior" = pin) then
      return pin;
    end if;
  end loop;
end;
$$;

-- Los que no cumplen: PIN nuevo, el viejo a PinAnterior y sus marcas al PIN nuevo.
do $$
declare
  e record;
  nuevo integer;
begin
  for e in select id, "PinChecador" from public."Empleados" where not public.pin_checador_valido("PinChecador") order by id loop
    nuevo := public.generar_pin_checador();
    update public."Empleados" set "PinAnterior" = e."PinChecador", "PinChecador" = nuevo where id = e.id;
    update public."MarcasChecador" set "PIN" = nuevo::text where "PIN" = e."PinChecador"::text;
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
      NEW."PIN" := nuevo::text;
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists marcas_pin_anterior on public."MarcasChecador";
create trigger marcas_pin_anterior before insert on public."MarcasChecador"
  for each row execute function public.traducir_pin_anterior();
