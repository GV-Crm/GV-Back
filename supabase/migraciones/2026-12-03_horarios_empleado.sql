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
