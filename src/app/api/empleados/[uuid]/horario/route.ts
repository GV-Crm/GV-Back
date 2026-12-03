import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar, sinPermiso } from '@/lib/supabase/auth'
import { esFechaValida, hoy } from '@/lib/asistencias/calendario'
import { HORARIO_GENERAL, horarioSemanalEn, textoHora, type HorarioSemanal } from '@/lib/asistencias/jornada'
import { cargarHorarios } from '@/lib/asistencias/registros'

/*
 * Horario de entrada y salida de un trabajador (tabla HorariosEmpleado).
 * Cada cambio es una versión que aplica desde una fecha: los días anteriores se siguen calificando con el horario
 * que tenían. Ver: "ver Asistencia", "editar Empleado" o "editar Horario". Cambiar: "editar Horario".
 */

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/
const NOMBRES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
/** Una jornada de menos de esto casi seguro es un error de dedo. */
const MINUTOS_MINIMOS = 60

type DiaTexto = { entrada: string; salida: string } | null

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

const aTexto = (semana: HorarioSemanal): DiaTexto[] =>
  semana.map((d) => (d ? { entrada: textoHora(d.entrada), salida: textoHora(d.salida) } : null))

const aMinutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5))

async function empleadoDe(uuid: string) {
  const { data, error } = await createAdminClient().from('Empleados').select('id, Ingreso').eq('Uuid', uuid).maybeSingle()
  if (error) throw new Error(error.message)
  return data as { id: number; Ingreso: string | null } | null
}

/** Los 7 días que vienen en el body, o el motivo por el que no sirven. */
function leerDias(dias: unknown): { semana: DiaTexto[] } | { error: string } {
  if (!Array.isArray(dias) || dias.length !== 7) return { error: 'Se esperan los 7 días de la semana (de domingo a sábado)' }
  const semana: DiaTexto[] = []
  for (const [i, dia] of dias.entries()) {
    if (dia === null) {
      semana.push(null)
      continue
    }
    const { entrada, salida } = (dia ?? {}) as Record<string, unknown>
    if (typeof entrada !== 'string' || typeof salida !== 'string' || !HORA.test(entrada) || !HORA.test(salida)) {
      return { error: `El ${NOMBRES[i]}: escribe la hora de entrada y de salida (HH:MM)` }
    }
    if (aMinutos(salida) - aMinutos(entrada) < MINUTOS_MINIMOS) {
      return { error: `El ${NOMBRES[i]}: la salida debe ser al menos 1 hora después de la entrada (no se manejan turnos que pasan de medianoche)` }
    }
    semana.push({ entrada, salida })
  }
  if (semana.every((d) => d === null)) return { error: 'Elige al menos un día de trabajo' }
  return { semana }
}

/**
 * `{ general, actual, versiones }`: el horario general, el que aplica hoy y todas sus versiones (de la más vieja a la
 * más nueva; las de fecha futura son cambios programados). Cada día es `{ entrada, salida }` ("HH:MM") o null (descanso).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta
  const { ability } = acceso
  if (ability.cannot('ver', 'Asistencia') && ability.cannot('editar', 'Empleado') && ability.cannot('editar', 'Horario')) {
    return sinPermiso()
  }
  const { uuid } = await params

  const empleado = await empleadoDe(uuid).catch((e: Error) => e)
  if (empleado instanceof Error) return errorRespuesta(empleado.message, 500)
  if (!empleado) return errorRespuesta('No existe ese trabajador', 404)

  const versiones = (await cargarHorarios(empleado.id)).get(empleado.id) ?? []
  return NextResponse.json({
    hoy: hoy(),
    general: aTexto(HORARIO_GENERAL),
    actual: aTexto(horarioSemanalEn(hoy(), versiones)),
    versiones: versiones.map((v) => ({ vigenteDesde: v.vigenteDesde, dias: aTexto(v.dias) })),
  })
}

/**
 * Asigna un horario. Requiere "editar Horario".
 * Body: `{ vigenteDesde: 'YYYY-MM-DD', dias: [domingo, lunes, …, sábado] }`, cada día `{ entrada, salida }` o null.
 * Aplica desde esa fecha hasta el siguiente cambio. Si ya había uno que empezaba ese mismo día, se reemplaza.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req, 'editar', 'Horario')
  if (acceso.respuesta) return acceso.respuesta
  const { uuid } = await params

  const body = await req.json().catch(() => null)
  const vigenteDesde = body?.vigenteDesde
  if (typeof vigenteDesde !== 'string' || !esFechaValida(vigenteDesde)) {
    return errorRespuesta('Elige desde qué fecha aplica el horario (YYYY-MM-DD)', 400)
  }
  const leidos = leerDias(body?.dias)
  if ('error' in leidos) return errorRespuesta(leidos.error, 400)

  const empleado = await empleadoDe(uuid).catch((e: Error) => e)
  if (empleado instanceof Error) return errorRespuesta(empleado.message, 500)
  if (!empleado) return errorRespuesta('No existe ese trabajador', 404)
  if (empleado.Ingreso && vigenteDesde < empleado.Ingreso) {
    return errorRespuesta('La fecha es anterior a su ingreso: elige su fecha de ingreso o una posterior', 400)
  }

  const registradoPor = acceso.perfil.nombre ?? acceso.perfil.correo
  // Una sola instrucción con los 7 días: se guardan todos o ninguno.
  const { error } = await createAdminClient()
    .from('HorariosEmpleado')
    .upsert(
      leidos.semana.map((dia, i) => ({
        id_empleados: empleado.id,
        VigenteDesde: vigenteDesde,
        DiaSemana: i,
        Entrada: dia?.entrada ?? null,
        Salida: dia?.salida ?? null,
        RegistradoPor: registradoPor,
        RegistradoEn: new Date().toISOString(),
      })),
      { onConflict: 'id_empleados,VigenteDesde,DiaSemana' },
    )
  if (error) {
    const mensaje = error.message.includes('public.HorariosEmpleado')
      ? 'Falta crear la tabla HorariosEmpleado en la base de datos (migración 2026-12-03_horarios_empleado.sql)'
      : error.message
    return errorRespuesta(mensaje, 500)
  }
  return NextResponse.json({ vigenteDesde, dias: leidos.semana })
}

/**
 * Quita un cambio de horario (`?vigenteDesde=YYYY-MM-DD`). Requiere "editar Horario".
 * Desde esa fecha vuelve a aplicar el horario anterior (o el general, si no hay otro).
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req, 'editar', 'Horario')
  if (acceso.respuesta) return acceso.respuesta
  const { uuid } = await params

  const vigenteDesde = req.nextUrl.searchParams.get('vigenteDesde') ?? ''
  if (!esFechaValida(vigenteDesde)) return errorRespuesta('Falta la fecha del horario a quitar (vigenteDesde)', 400)

  const empleado = await empleadoDe(uuid).catch((e: Error) => e)
  if (empleado instanceof Error) return errorRespuesta(empleado.message, 500)
  if (!empleado) return errorRespuesta('No existe ese trabajador', 404)

  const { error } = await createAdminClient()
    .from('HorariosEmpleado')
    .delete()
    .eq('id_empleados', empleado.id)
    .eq('VigenteDesde', vigenteDesde)
  if (error) return errorRespuesta(error.message, 500)
  return new NextResponse(null, { status: 204 })
}
