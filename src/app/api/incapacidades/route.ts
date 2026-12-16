import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { registrarHistorial, usuarioDe } from '@/lib/documentos'
import { fechaCorta as corta, fechasOcupadas, leerFechasSolicitud } from '@/lib/asistencias/solicitud-fechas'
import { cargarHorarios } from '@/lib/asistencias/registros'

/** Una incapacidad larga (p. ej. por maternidad o un accidente) puede pasar de un mes: hasta un año de días laborables. */
const MAX_DIAS = 320
const MAX_NOTA = 500

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

/**
 * Registra una incapacidad. Requiere "gestionar Incapacidad".
 * Body: `{ uuid, fechas: ['YYYY-MM-DD', ...], nota? }` (días salteados) o `{ uuid, desde, hasta, nota? }`
 * (días seguidos: se toman los laborables del rango). `nota` es la leyenda de la incapacidad.
 * En el calendario esos días quedan como "incapacidad" en vez de falta. Pueden ser pasados o futuros.
 * No hay límite de días por saldo (a diferencia de las vacaciones), pero no pueden chocar con vacaciones
 * ni con otra incapacidad suya.
 */
export async function POST(req: NextRequest) {
  const acceso = await autorizar(req, 'gestionar', 'Incapacidad')
  if (acceso.respuesta) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (typeof body?.uuid !== 'string') return errorRespuesta('Falta el trabajador (uuid)', 400)

  const nota = typeof body.nota === 'string' ? body.nota.trim() : ''
  if (nota.length > MAX_NOTA) return errorRespuesta(`La leyenda puede tener máximo ${MAX_NOTA} caracteres`, 400)

  const supabase = createAdminClient()
  const { data: empleado, error } = await supabase.from('Empleados').select('id, Ingreso').eq('Uuid', body.uuid).maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  if (!empleado) return errorRespuesta('No existe ese trabajador', 404)

  // Los días laborables son los de su horario (sus días de descanso no cuentan).
  const horarios = (await cargarHorarios(empleado.id)).get(empleado.id) ?? []
  const leidas = leerFechasSolicitud(body, MAX_DIAS, horarios)
  if ('error' in leidas) return errorRespuesta(leidas.error, 400)
  const { fechas } = leidas
  const desde = fechas[0]
  const hasta = fechas[fechas.length - 1]
  if (empleado.Ingreso && desde < empleado.Ingreso) return errorRespuesta(`El ${corta(desde)} es antes de su fecha de ingreso`, 400)

  const [enIncapacidad, enVacaciones] = await Promise.all([
    fechasOcupadas(supabase, 'Incapacidades', empleado.id, fechas),
    fechasOcupadas(supabase, 'Vacaciones', empleado.id, fechas),
  ])
  if ('error' in enIncapacidad) return errorRespuesta(enIncapacidad.error, 500)
  if ('error' in enVacaciones) return errorRespuesta(enVacaciones.error, 500)
  if (enIncapacidad.repetidas.length > 0) {
    return errorRespuesta(`Ya tiene incapacidad registrada el ${enIncapacidad.repetidas.slice(0, 3).map(corta).join(', ')}`, 409)
  }
  if (enVacaciones.repetidas.length > 0) {
    return errorRespuesta(
      `Tiene vacaciones el ${enVacaciones.repetidas.slice(0, 3).map(corta).join(', ')}: quítalas primero desde la pestaña Vacaciones`,
      409,
    )
  }

  const { data, error: errorAlta } = await supabase
    .from('Incapacidades')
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
  if (errorAlta) {
    if (errorAlta.message.includes("'public.Incapacidades'")) {
      return errorRespuesta('Falta crear la tabla de incapacidades: corre supabase/migraciones/2026-12-03_incapacidades.sql', 500)
    }
    return errorRespuesta(errorAlta.message, 500)
  }

  await registrarHistorial({
    tipo: 'incapacidad',
    idEmpleado: empleado.id,
    referencia: data.id,
    accion: 'alta',
    despues: { desde: data.Desde, hasta: data.Hasta, dias: data.Dias, texto: data.Nota },
    usuario: usuarioDe(acceso),
  })
  return NextResponse.json(data, { status: 201 })
}
