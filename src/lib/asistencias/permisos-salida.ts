import { createAdminClient } from '@/lib/supabase/admin'
import { checadasComoRegistros, fechaDeJornada, fechaDelRegistro, hoy, incapacidadDelDia, vacacionesDelDia } from './calendario'
import { evaluarDia, horarioDelDia, type HorarioDia, type ResultadoDia } from './jornada'
import {
  cargarAsistencias,
  cargarChecadasManuales,
  cargarHorarios,
  cargarIncapacidades,
  cargarMarcas,
  cargarPermisosSalida,
  cargarVacaciones,
} from './registros'

/** El trabajador (activo), su horario de hoy y cómo va su día, con sus permisos de salida. */
export async function diaDeHoyDe(
  uuid: string,
): Promise<{ empleado: { id: number }; dia: ResultadoDia; fecha: string; horario: HorarioDia } | null> {
  const { data: empleado, error } = await createAdminClient()
    .from('Empleados')
    .select('id, PinChecador, Activo')
    .eq('Uuid', uuid)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!empleado || !empleado.Activo) return null

  const fecha = hoy()
  const [asistencias, marcas, vacaciones, permisos, incapacidades, manuales, horarios] = await Promise.all([
    cargarAsistencias(fecha, fecha, empleado.id),
    cargarMarcas(fecha, fecha, [empleado.PinChecador]),
    cargarVacaciones(fecha, fecha, empleado.id),
    cargarPermisosSalida(fecha, fecha, empleado.id),
    cargarIncapacidades(fecha, fecha, empleado.id),
    cargarChecadasManuales(fecha, fecha, empleado.id),
    cargarHorarios(empleado.id),
  ])
  const horario = horarioDelDia(fecha, horarios.get(empleado.id))
  const dia = evaluarDia(
    fecha,
    fecha,
    [...asistencias.filter((a) => fechaDelRegistro(a) === fecha), ...checadasComoRegistros(manuales)],
    marcas.filter((m) => fechaDeJornada(m.FechaHora) === fecha).map((m) => m.FechaHora),
    new Date(),
    vacacionesDelDia(vacaciones, fecha),
    permisos,
    incapacidadDelDia(incapacidades, fecha),
    horario,
  )
  return { empleado, dia, fecha, horario }
}

/** "15:40" en hora de México. */
export const horaLocal = (instante: string) =>
  new Date(instante).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' })
