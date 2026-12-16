import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { registrarHistorial, usuarioDe } from '@/lib/documentos'
import { hoy } from '@/lib/asistencias/calendario'
import { fechaCorta as corta, fechasOcupadas, leerFechasSolicitud } from '@/lib/asistencias/solicitud-fechas'
import { cargarHorarios } from '@/lib/asistencias/registros'
import { calcularVacaciones, diasGanados } from '@/lib/empleados/vacaciones'

const MAX_DIAS = 40
const MAX_NOTA = 300

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

/**
 * Registra una solicitud de vacaciones. Requiere "gestionar Vacaciones".
 * Body: `{ uuid, fechas: ['YYYY-MM-DD', ...], nota? }` (días salteados) o `{ uuid, desde, hasta, nota? }`
 * (días seguidos: se toman los laborables del rango). En el calendario esos días quedan como "vacaciones".
 * Pueden ser pasados (para justificar faltas) o futuros (vacaciones programadas).
 * No se pueden pedir más días de los disponibles: los ganados por sus años cumplidos menos los ya pedidos.
 */
export async function POST(req: NextRequest) {
  const acceso = await autorizar(req, 'gestionar', 'Vacaciones')
  if (acceso.respuesta) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (typeof body?.uuid !== 'string') return errorRespuesta('Falta el trabajador (uuid)', 400)

  const nota = typeof body.nota === 'string' ? body.nota.trim() : ''
  if (nota.length > MAX_NOTA) return errorRespuesta(`La nota puede tener máximo ${MAX_NOTA} caracteres`, 400)

  const supabase = createAdminClient()
  const { data: empleado, error } = await supabase.from('Empleados').select('id, Ingreso').eq('Uuid', body.uuid).maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  if (!empleado) return errorRespuesta('No existe ese trabajador', 404)

  // Solo cuentan los días laborables de su horario: ni sus días de descanso ni los festivos oficiales (arts. 74 y 76 LFT).
  const horarios = (await cargarHorarios(empleado.id)).get(empleado.id) ?? []
  const leidas = leerFechasSolicitud(body, MAX_DIAS, horarios, { sinFestivos: true })
  if ('error' in leidas) return errorRespuesta(leidas.error, 400)
  const { fechas } = leidas
  const desde = fechas[0]
  const hasta = fechas[fechas.length - 1]
  if (empleado.Ingreso && desde < empleado.Ingreso) return errorRespuesta(`El ${corta(desde)} es antes de su fecha de ingreso`, 400)

  // Ningún día puede estar ya en otra solicitud suya, ni en una incapacidad.
  const [enVacaciones, enIncapacidad] = await Promise.all([
    fechasOcupadas(supabase, 'Vacaciones', empleado.id, fechas),
    fechasOcupadas(supabase, 'Incapacidades', empleado.id, fechas),
  ])
  if ('error' in enVacaciones) return errorRespuesta(enVacaciones.error, 500)
  if ('error' in enIncapacidad) return errorRespuesta(enIncapacidad.error, 500)
  if (enVacaciones.repetidas.length > 0) {
    return errorRespuesta(`Ya tiene vacaciones registradas el ${enVacaciones.repetidas.slice(0, 3).map(corta).join(', ')}`, 409)
  }
  if (enIncapacidad.repetidas.length > 0) {
    return errorRespuesta(`Tiene incapacidad el ${enIncapacidad.repetidas.slice(0, 3).map(corta).join(', ')}`, 409)
  }

  // No puede pedir más días de los que tiene disponibles (ganados por sus años cumplidos menos los ya pedidos).
  if (!empleado.Ingreso) return errorRespuesta('El trabajador no tiene fecha de ingreso: agrégala en Trabajadores', 409)
  const fechaHoy = hoy()
  const { antiguedad, siguiente } = calcularVacaciones(empleado.Ingreso, fechaHoy > empleado.Ingreso ? fechaHoy : empleado.Ingreso)
  const { data: todas, error: errorTodas } = await supabase.from('Vacaciones').select('Dias').eq('id_empleados', empleado.id)
  if (errorTodas) return errorRespuesta(errorTodas.message, 500)
  const disponibles = diasGanados(antiguedad.anios) - todas.reduce((total, v) => total + v.Dias, 0)
  if (disponibles <= 0) {
    const motivo =
      antiguedad.anios === 0
        ? `todavía no cumple 1 año; gana sus primeros ${siguiente.dias} días el ${corta(siguiente.aniversario)}`
        : 'ya pidió todos los días que ha ganado'
    return errorRespuesta(`No tiene días de vacaciones disponibles: ${motivo}`, 409)
  }
  if (fechas.length > disponibles) {
    return errorRespuesta(`Solo le quedan ${disponibles} ${disponibles === 1 ? 'día' : 'días'} de vacaciones y pediste ${fechas.length}`, 409)
  }

  const { data, error: errorAlta } = await supabase
    .from('Vacaciones')
    .insert({
      id_empleados: empleado.id,
      Desde: desde,
      Hasta: hasta,
      Fechas: fechas,
      Dias: fechas.length,
      Nota: nota || null,
      RegistradoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
    })
    .select('id, Desde, Hasta, Fechas, Dias, Nota, Documento, RegistradoPor, RegistradoEn')
    .single()
  if (errorAlta) return errorRespuesta(errorAlta.message, 500)

  await registrarHistorial({
    tipo: 'vacaciones',
    idEmpleado: empleado.id,
    referencia: data.id,
    accion: 'alta',
    despues: { desde: data.Desde, hasta: data.Hasta, dias: data.Dias, texto: data.Nota },
    usuario: usuarioDe(acceso),
  })
  return NextResponse.json(data, { status: 201 })
}
