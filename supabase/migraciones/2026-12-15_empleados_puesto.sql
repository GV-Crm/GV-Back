-- Puesto del trabajador (sale en la nómina semanal).
-- Ya está aplicada en desarrollo (versión 20261215030427); faltaba el archivo en el repo.
alter table public."Empleados" add column if not exists "Puesto" text check ("Puesto" is null or char_length("Puesto") <= 80);
comment on column public."Empleados"."Puesto" is 'Puesto del trabajador (sale en la nómina semanal).';
