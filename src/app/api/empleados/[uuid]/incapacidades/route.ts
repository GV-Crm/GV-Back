import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { hoy } from '@/lib/asistencias/calendario'

/**
 * Incapacidades de un trabajador, de la más reciente a la más antigua, con el total de días. Requiere "ver Asistencia".
 * `ocupadas` son los días que ya tiene de vacaciones (no se puede registrar incapacidad encima).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req, 'ver', 'Asistencia')
  if (acceso.respuesta) return acceso.respuesta

  const supabase = createAdminClient()
  const { data: empleado, error } = await supabase
    .from('Empleados')
    .select('id, Ingreso')
    .eq('Uuid', (await params).uuid)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!empleado) return NextResponse.json({ error: 'No existe ese trabajador' }, { status: 404 })

  const [incapacidades, vacaciones] = await Promise.all([
    supabase
      .from('Incapacidades')
      .select('id, Desde, Hasta, Fechas, Dias, Nota, Documento, RegistradoPor, RegistradoEn')
      .eq('id_empleados', empleado.id)
      .order('Desde', { ascending: false }),
    supabase.from('Vacaciones').select('Fechas').eq('id_empleados', empleado.id),
  ])
  if (incapacidades.error) {
    if (incapacidades.error.message.includes("'public.Incapacidades'")) {
      return NextResponse.json(
        { error: 'Falta crear la tabla de incapacidades: corre supabase/migraciones/2026-12-03_incapacidades.sql' },
        { status: 500 },
      )
    }
    return NextResponse.json({ error: incapacidades.error.message }, { status: 500 })
  }
  if (vacaciones.error) return NextResponse.json({ error: vacaciones.error.message }, { status: 500 })

  const periodos = incapacidades.data
  return NextResponse.json({
    ingreso: empleado.Ingreso,
    hoy: hoy(),
    totalDias: periodos.reduce((total, p) => total + p.Dias, 0),
    periodos,
    diasDeVacaciones: vacaciones.data.flatMap((v) => v.Fechas as string[]),
  })
}
