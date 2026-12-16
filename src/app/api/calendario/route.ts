import { NextResponse, type NextRequest } from 'next/server'
import { autorizar } from '@/lib/supabase/auth'
import { hoy } from '@/lib/asistencias/calendario'
import { calcularCalendario } from '@/lib/asistencias/calendario-rango'

/**
 * Estado de cada día (máx. 31) de los trabajadores, con las reglas de jornada.ts: entrada, salida,
 * retardo y horas extra. Toma en cuenta los registros de Asistencias y las marcas del checador.
 * También los permisos de salida (la checada dentro de los 10 min de un permiso es su salida) y las checadas a mano
 * (cuando falló el checador): cuentan igual que las del checador y cada día trae las suyas en `checadasManuales`.
 * Cada trabajador trae sus `totales` del rango (asistencias, retardos, faltas, vacaciones, incapacidades, permisos y
 * minutos extra) y sus periodos de `vacaciones` e `incapacidades` que tocan el rango pedido, aunque sean futuros
 * (así se ven los programados).
 * Cada día se califica con el horario que tenía el trabajador ese día y lo trae en `horario` ({ entrada, salida } o null
 * si era descanso). Cada trabajador trae también su `horarioSemanal` de hoy (7 días, 0 = domingo).
 * Los días futuros no se evalúan: un rango que empieza después de hoy regresa `dias` vacío.
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizar(req, 'ver', 'Asistencia')
  if (acceso.respuesta) return acceso.respuesta

  const params = req.nextUrl.searchParams
  const desde = params.get('desde') ?? hoy()
  const resultado = await calcularCalendario(desde, params.get('hasta') ?? desde, params.get('uuid'))
  if (resultado.error !== undefined) return NextResponse.json({ error: resultado.error }, { status: resultado.status ?? 500 })
  return NextResponse.json(resultado)
}
