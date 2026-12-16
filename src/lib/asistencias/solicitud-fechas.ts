import { esFechaValida } from './calendario'
import { festivo } from './festivos'
import { diasLaborablesEntre, horarioDelDia, type VersionHorario } from './jornada'

/** "lun 21 oct" para los mensajes de error. */
export const fechaCorta = (fecha: string) =>
  new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Las fechas de una solicitud (vacaciones o incapacidad): días sueltos (`fechas`) o un rango (`desde`/`hasta`,
 * se toman sus días laborables según su horario, `versiones`). Devuelve las fechas en orden y sin repetir, o el motivo
 * por el que no sirven. Con `sinFestivos` (vacaciones) los días festivos oficiales (art. 74 LFT) no cuentan: en un
 * rango se saltan y elegidos uno por uno se rechazan.
 */
export function leerFechasSolicitud(
  body: Record<string, unknown>,
  maxDias: number,
  versiones: VersionHorario[] = [],
  { sinFestivos = false }: { sinFestivos?: boolean } = {},
): { fechas: string[] } | { error: string } {
  let fechas: string[]
  if (Array.isArray(body.fechas)) {
    if (!body.fechas.every((f) => typeof f === 'string' && esFechaValida(f))) {
      return { error: 'Las fechas deben tener formato YYYY-MM-DD' }
    }
    fechas = [...new Set(body.fechas as string[])].sort()
    const descanso = fechas.find((f) => horarioDelDia(f, versiones) === null)
    if (descanso) return { error: `El ${fechaCorta(descanso)} es su día de descanso: no es día laborable` }
    const conFestivo = sinFestivos ? fechas.find((f) => festivo(f)) : undefined
    if (conFestivo) return { error: `El ${fechaCorta(conFestivo)} es día festivo (${festivo(conFestivo)}): no cuenta como vacaciones` }
  } else if (typeof body.desde === 'string' && typeof body.hasta === 'string') {
    if (!esFechaValida(body.desde) || !esFechaValida(body.hasta)) return { error: 'Las fechas deben tener formato YYYY-MM-DD' }
    if (body.desde > body.hasta) return { error: 'La fecha de inicio debe ser anterior o igual a la de fin' }
    if (Date.parse(body.hasta) - Date.parse(body.desde) > 366 * 86_400_000) return { error: 'El rango no puede pasar de un año' }
    fechas = diasLaborablesEntre(body.desde, body.hasta, versiones)
    if (sinFestivos) fechas = fechas.filter((f) => !festivo(f))
  } else {
    return { error: 'Se espera { uuid, fechas: [...] } o { uuid, desde, hasta }' }
  }

  if (fechas.length === 0) return { error: 'Elige al menos un día laborable (según su horario)' }
  if (fechas.length > maxDias) return { error: `Una solicitud puede tener máximo ${maxDias} días` }
  return { fechas }
}

/**
 * Las fechas que ya están en otro registro del trabajador en esa tabla (Vacaciones o Incapacidades).
 * Si la tabla todavía no existe (falta correr su migración), no hay choques.
 */
export async function fechasOcupadas(
  supabase: ReturnType<typeof import('@/lib/supabase/admin').createAdminClient>,
  tabla: 'Vacaciones' | 'Incapacidades',
  idEmpleado: number,
  fechas: string[],
): Promise<{ repetidas: string[] } | { error: string }> {
  const { data, error } = await supabase
    .from(tabla)
    .select('Fechas')
    .eq('id_empleados', idEmpleado)
    .lte('Desde', fechas[fechas.length - 1])
    .gte('Hasta', fechas[0])
  if (error) {
    if (error.message.includes(`'public.${tabla}'`)) return { repetidas: [] }
    return { error: error.message }
  }
  const ocupadas = new Set(data.flatMap((p) => p.Fechas as string[]))
  return { repetidas: fechas.filter((f) => ocupadas.has(f)) }
}
