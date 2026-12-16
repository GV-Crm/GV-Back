import { createAdminClient } from '@/lib/supabase/admin'
import {
  agruparMarcasPorPinYDia,
  agruparPorEmpleadoYDia,
  checadasComoRegistros,
  esFechaValida,
  hoy,
  incapacidadDelDia,
  rangoDeFechas,
  vacacionesDelDia,
} from '@/lib/asistencias/calendario'
import { evaluarDia, horarioDelDia, horarioSemanalEn, textoHora, type HorarioDia } from '@/lib/asistencias/jornada'
import {
  agruparChecadasPorEmpleadoYDia,
  agruparPermisosPorEmpleadoYDia,
  agruparPorEmpleado,
  agruparVacacionesPorEmpleado,
  cargarAsistencias,
  cargarChecadasManuales,
  cargarHorarios,
  cargarIncapacidades,
  cargarMarcas,
  cargarPermisosSalida,
  cargarVacaciones,
} from '@/lib/asistencias/registros'

export const MAX_DIAS_CALENDARIO = 31

/** { entrada: '08:00', salida: '18:00' } o null (descanso). */
const horarioTexto = (h: HorarioDia) => (h ? { entrada: textoHora(h.entrada), salida: textoHora(h.salida) } : null)

/**
 * El calendario de un rango (máx. 31 días): el estado de cada día de los trabajadores activos (o de uno, con `uuid`),
 * con sus totales. Lo usan /api/calendario (Asistencias) y /api/nomina (Finanzas). Ver la descripción en /api/calendario.
 */
export async function calcularCalendario(desde: string, hastaPedido: string, uuid: string | null = null) {
  const ahora = new Date()
  const fechaHoy = hoy()
  if (!esFechaValida(desde) || !esFechaValida(hastaPedido)) {
    return { error: 'Las fechas deben tener formato YYYY-MM-DD', status: 400 } as const
  }

  if (desde > hastaPedido) return { error: '"desde" debe ser anterior o igual a "hasta"', status: 400 } as const
  if (rangoDeFechas(desde, hastaPedido).length > MAX_DIAS_CALENDARIO) {
    return { error: `El rango máximo es de ${MAX_DIAS_CALENDARIO} días`, status: 400 } as const
  }

  // Los días futuros no pueden ser falta todavía: se evalúa solo hasta hoy.
  const hasta = hastaPedido > fechaHoy ? fechaHoy : hastaPedido
  const dias = desde <= hasta ? rangoDeFechas(desde, hasta) : []

  let empleadosQuery = createAdminClient()
    .from('Empleados')
    .select('id, Uuid, Nombre, Area, Ingreso, Foto, PinChecador')
    .or(`Ingreso.is.null,Ingreso.lte.${hastaPedido}`)
    .order('Nombre')
  // Un empleado concreto se consulta aunque esté inactivo, para poder ver su historial.
  empleadosQuery = uuid ? empleadosQuery.eq('Uuid', uuid) : empleadosQuery.eq('Activo', true)

  const empleadosRes = await empleadosQuery
  if (empleadosRes.error) return { error: empleadosRes.error.message, status: 500 } as const
  if (uuid && empleadosRes.data.length === 0) return { hoy: fechaHoy, desde, hasta, empleados: [] }

  const idEmpleado = uuid ? empleadosRes.data[0].id : undefined
  const [asistencias, marcas, vacaciones, permisos, incapacidades, manuales, horarios] = await Promise.all([
    dias.length ? cargarAsistencias(desde, hasta, idEmpleado) : [],
    dias.length ? cargarMarcas(desde, hasta, empleadosRes.data.map((e) => e.PinChecador)) : [],
    cargarVacaciones(desde, hastaPedido, idEmpleado),
    dias.length ? cargarPermisosSalida(desde, hasta, idEmpleado) : [],
    cargarIncapacidades(desde, hastaPedido, idEmpleado),
    dias.length ? cargarChecadasManuales(desde, hasta, idEmpleado) : [],
    cargarHorarios(idEmpleado),
  ])
  const registrosPorDia = agruparPorEmpleadoYDia(asistencias)
  const marcasPorDia = agruparMarcasPorPinYDia(marcas)
  const vacacionesPorEmpleado = agruparVacacionesPorEmpleado(vacaciones)
  const permisosPorDia = agruparPermisosPorEmpleadoYDia(permisos)
  const incapacidadesPorEmpleado = agruparPorEmpleado(incapacidades)
  const manualesPorDia = agruparChecadasPorEmpleadoYDia(manuales)

  const empleados = empleadosRes.data.map((empleado) => {
    const totales = { asistencias: 0, retardos: 0, faltas: 0, vacaciones: 0, incapacidades: 0, permisos: 0, minutosExtra: 0 }
    const susVacaciones = vacacionesPorEmpleado.get(empleado.id) ?? []
    const susIncapacidades = incapacidadesPorEmpleado.get(empleado.id) ?? []
    const susHorarios = horarios.get(empleado.id) ?? []
    // Antes de su ingreso el empleado no podía asistir, así que esos días no se evalúan.
    const diasDelEmpleado = dias
      .filter((fecha) => !empleado.Ingreso || fecha >= empleado.Ingreso)
      .map((fecha) => {
        const registros = registrosPorDia.get(`${empleado.id}|${fecha}`) ?? []
        const marcasDelDia = marcasPorDia.get(`${empleado.PinChecador}|${fecha}`) ?? []
        const permisosDelDia = permisosPorDia.get(`${empleado.id}|${fecha}`) ?? []
        const checadasManuales = manualesPorDia.get(`${empleado.id}|${fecha}`) ?? []
        const horario = horarioDelDia(fecha, susHorarios)
        const dia = evaluarDia(
          fecha,
          fechaHoy,
          [...registros, ...checadasComoRegistros(checadasManuales)],
          marcasDelDia,
          ahora,
          vacacionesDelDia(susVacaciones, fecha),
          permisosDelDia,
          incapacidadDelDia(susIncapacidades, fecha),
          horario,
        )
        if (['asistio', 'retardo', 'permiso', 'sin_salida', 'sin_entrada'].includes(dia.estado)) totales.asistencias++
        if (dia.estado === 'permiso') totales.permisos++
        if (dia.retardo && dia.estado !== 'falta' && dia.estado !== 'justificada') totales.retardos++
        if (dia.estado === 'falta') totales.faltas++
        if (dia.estado === 'vacaciones') totales.vacaciones++
        if (dia.estado === 'incapacidad') totales.incapacidades++
        totales.minutosExtra += dia.minutosExtra
        return { fecha, ...dia, horario: horarioTexto(horario), registros, checadasManuales }
      })
    const horarioSemanal = horarioSemanalEn(fechaHoy, susHorarios).map(horarioTexto)
    return { ...empleado, totales, horarioSemanal, vacaciones: susVacaciones, incapacidades: susIncapacidades, dias: diasDelEmpleado }
  })

  return { hoy: fechaHoy, desde, hasta, empleados }
}
