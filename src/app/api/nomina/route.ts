import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida, rangoDeFechas } from '@/lib/asistencias/calendario'
import { calcularCalendario } from '@/lib/asistencias/calendario-rango'
import { autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'

/*
 * Nómina de un periodo (normalmente una semana, de lunes a domingo) de los trabajadores activos: su sueldo y las
 * faltas del periodo, para calcular cuánto se le paga. Las faltas salen del calendario de Asistencias (las mismas
 * reglas: retardos de más de 30 min, checadas, vacaciones, incapacidades…). Las faltas justificadas no se descuentan.
 * Ver: cualquier permiso de Finanzas.
 */

type FilaSueldo = { id_empleados: number; SueldoMensual: number | string; SueldoSemanal: number | string }

/** `?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` (máx. 31 días). */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const desde = req.nextUrl.searchParams.get('desde') ?? ''
  const hasta = req.nextUrl.searchParams.get('hasta') ?? ''
  if (!esFechaValida(desde) || !esFechaValida(hasta)) return errorRespuesta('Las fechas deben tener formato YYYY-MM-DD', 400)

  const supabase = createAdminClient()
  const [calendario, empleados, sueldos, empresa] = await Promise.all([
    calcularCalendario(desde, hasta),
    supabase.from('Empleados').select('id, Uuid, Puesto, Activo').eq('Activo', true),
    supabase.from('Sueldos').select('id_empleados, SueldoMensual, SueldoSemanal'),
    supabase.from('Empresa').select('RazonSocial, NombreComercial').eq('id', 1).maybeSingle(),
  ])
  if (calendario.error !== undefined) return errorRespuesta(calendario.error, calendario.status ?? 500)
  if (empleados.error) return errorRespuesta(empleados.error.message, 500)
  if (sueldos.error) return errorRespuesta(sueldos.error.message, 500)

  const idPorUuid = new Map(empleados.data.map((e) => [String(e.Uuid), e]))
  const sueldoPorId = new Map((sueldos.data as FilaSueldo[]).map((s) => [s.id_empleados, s]))
  const diasDelPeriodo = rangoDeFechas(desde, hasta)

  const trabajadores = calendario.empleados.map((e) => {
    const fila = idPorUuid.get(String(e.Uuid))
    const sueldo = fila ? sueldoPorId.get(fila.id) : undefined
    const contar = (estado: string) => e.dias.filter((d) => d.estado === estado).length
    // Días del periodo en los que ya trabajaba (los de antes de su ingreso no se pagan).
    const dias = diasDelPeriodo.filter((f) => !e.Ingreso || f >= e.Ingreso).length
    return {
      Uuid: e.Uuid,
      Nombre: e.Nombre,
      Area: e.Area,
      Puesto: fila?.Puesto ?? null,
      Foto: e.Foto,
      Ingreso: e.Ingreso,
      SueldoSemanal: sueldo ? Number(sueldo.SueldoSemanal) : null,
      SueldoMensual: sueldo ? Number(sueldo.SueldoMensual) : null,
      dias,
      faltas: contar('falta'),
      justificadas: contar('justificada'),
      vacaciones: contar('vacaciones'),
      incapacidades: contar('incapacidad'),
      retardos: e.totales.retardos,
    }
  })

  return NextResponse.json({
    empresa: empresa.data?.RazonSocial || empresa.data?.NombreComercial || null,
    hoy: calendario.hoy,
    desde,
    hasta,
    trabajadores,
  })
}
