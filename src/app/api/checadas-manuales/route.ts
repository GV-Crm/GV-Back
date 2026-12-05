import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { esFechaValida, HORA_FIN_MADRUGADA, hoy, instanteLocal, type TipoChecadaManual } from '@/lib/asistencias/calendario'
import { horarioDelDia } from '@/lib/asistencias/jornada'
import { cargarChecadasManuales, cargarHorarios } from '@/lib/asistencias/registros'

const MAX_MOTIVO = 200
/** El reloj del servidor y el de quien captura pueden ir un poco desfasados. */
const MS_TOLERANCIA_FUTURO = 2 * 60_000

/** Los campos del body, en el orden en que deben ir sus horas. */
const CAMPOS: { campo: string; tipo: TipoChecadaManual; nombre: string }[] = [
  { campo: 'entrada', tipo: 'entrada', nombre: 'la entrada' },
  { campo: 'salida', tipo: 'salida', nombre: 'la salida' },
  { campo: 'inicioExtra', tipo: 'inicio_extra', nombre: 'el inicio del tiempo extra' },
  { campo: 'finExtra', tipo: 'fin_extra', nombre: 'el fin del tiempo extra' },
]

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

const aMinutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5))
/** El fin del extra de madrugada (antes de las 5:00) es del día siguiente: para ordenarlo va después de las 23:59. */
const deMadrugada = (h: { tipo: TipoChecadaManual; hora: string }) => h.tipo === 'fin_extra' && aMinutos(h.hora) < HORA_FIN_MADRUGADA * 60
const minutosDeOrden = (h: { tipo: TipoChecadaManual; hora: string }) => aMinutos(h.hora) + (deMadrugada(h) ? 24 * 60 : 0)
const diaSiguiente = (fecha: string) => new Date(Date.parse(fecha) + 86_400_000).toISOString().slice(0, 10)
const formatoHora = (minutos: number) => `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, '0')}`

/**
 * Registra a mano las checadas de un día cuando el checador falló. Requiere "registrar Checada".
 * Body: `{ uuid, fecha: 'YYYY-MM-DD', entrada?, salida?, inicioExtra?, finExtra?: 'HH:MM', motivo }` (hora de México).
 * Se guarda una fila por cada hora que venga, y cuentan igual que las del checador: con eso el día se vuelve a
 * evaluar (asistencia, retardo, falta y tiempo extra) con las reglas de jornada.ts.
 * - Las horas deben ir en orden: entrada < salida < inicio del extra < fin del extra.
 * - El inicio del tiempo extra es a partir de su hora de salida (desde ahí se cuenta). En su día de descanso no hay.
 * - El fin del tiempo extra puede ser de madrugada (antes de las 5:00): se guarda en el día siguiente y cuenta para este.
 * - No puede ser un día futuro, ni antes de su ingreso, ni una hora que todavía no llega.
 * - Si ese día ya tiene una checada a mano del mismo tipo, hay que quitarla primero.
 */
export async function POST(req: NextRequest) {
  const acceso = await autorizar(req, 'registrar', 'Checada')
  if (acceso.respuesta) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (typeof body?.uuid !== 'string') return errorRespuesta('Falta el trabajador (uuid)', 400)
  const fecha = body.fecha
  if (typeof fecha !== 'string' || !esFechaValida(fecha)) return errorRespuesta('La fecha debe tener formato YYYY-MM-DD', 400)
  const fechaHoy = hoy()
  if (fecha > fechaHoy) return errorRespuesta('No se puede registrar un día que todavía no llega', 400)

  const motivo = typeof body.motivo === 'string' ? body.motivo.trim() : ''
  if (!motivo) return errorRespuesta('Escribe el motivo (por qué se registra a mano)', 400)
  if (motivo.length > MAX_MOTIVO) return errorRespuesta(`El motivo puede tener máximo ${MAX_MOTIVO} caracteres`, 400)

  // Las horas que vinieron, en orden.
  const horas: { tipo: TipoChecadaManual; nombre: string; hora: string }[] = []
  for (const { campo, tipo, nombre } of CAMPOS) {
    const valor = body[campo]
    if (valor === undefined || valor === null || valor === '') continue
    if (typeof valor !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(valor)) {
      return errorRespuesta(`La hora de ${nombre} debe tener formato HH:MM`, 400)
    }
    horas.push({ tipo, nombre, hora: valor })
  }
  if (horas.length === 0) return errorRespuesta('Escribe al menos una hora', 400)

  for (let i = 1; i < horas.length; i++) {
    if (minutosDeOrden(horas[i]) <= minutosDeOrden(horas[i - 1])) {
      return errorRespuesta(`La hora de ${horas[i].nombre} debe ser después de la de ${horas[i - 1].nombre}`, 400)
    }
  }

  const ahora = Date.now()
  const filas = horas.map((h) => ({ ...h, fechaHora: instanteLocal(deMadrugada(h) ? diaSiguiente(fecha) : fecha, h.hora) }))
  const futura = filas.find((f) => Date.parse(f.fechaHora) > ahora + MS_TOLERANCIA_FUTURO)
  if (futura) return errorRespuesta(`La hora de ${futura.nombre} todavía no llega`, 400)

  const supabase = createAdminClient()
  const { data: empleado, error } = await supabase.from('Empleados').select('id, Ingreso').eq('Uuid', body.uuid).maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  if (!empleado) return errorRespuesta('No existe ese trabajador', 404)
  if (empleado.Ingreso && fecha < empleado.Ingreso) return errorRespuesta('La fecha es anterior a su ingreso', 400)

  // El tiempo extra se cuenta desde su hora de salida de ese día (según su horario); su inicio no puede ser antes.
  const horario = horarioDelDia(fecha, (await cargarHorarios(empleado.id)).get(empleado.id))
  const inicioExtra = horas.find((h) => h.tipo === 'inicio_extra')
  if (horas.some((h) => h.tipo === 'inicio_extra' || h.tipo === 'fin_extra')) {
    if (!horario) return errorRespuesta('Es su día de descanso: no hay tiempo extra, registra solo la entrada y la salida', 400)
    if (inicioExtra && aMinutos(inicioExtra.hora) < horario.salida) {
      return errorRespuesta(`El tiempo extra empieza a partir de su hora de salida, las ${formatoHora(horario.salida)}`, 400)
    }
  }

  const yaRegistradas = await cargarChecadasManuales(fecha, fecha, empleado.id)
  const repetida = filas.find((f) => yaRegistradas.some((r) => r.Tipo === f.tipo))
  if (repetida) {
    return errorRespuesta(`Ese día ya tiene ${repetida.nombre} registrada a mano: quítala primero para cambiarla`, 409)
  }

  const registradoPor = acceso.perfil.nombre ?? acceso.perfil.correo
  const { data, error: errorAlta } = await supabase
    .from('ChecadasManuales')
    .insert(
      filas.map((f) => ({
        id_empleados: empleado.id,
        FechaHora: f.fechaHora,
        Tipo: f.tipo,
        Motivo: motivo,
        RegistradoPor: registradoPor,
      })),
    )
    .select('id, FechaHora, Tipo, Motivo, RegistradoPor, RegistradoEn')
  if (errorAlta) {
    if (errorAlta.message.includes("'public.ChecadasManuales'")) {
      return errorRespuesta('Falta crear la tabla de checadas a mano: corre supabase/migraciones/2026-12-03_checadas_manuales.sql', 500)
    }
    return errorRespuesta(errorAlta.message, 500)
  }

  return NextResponse.json(data, { status: 201 })
}
