import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar, sinPermiso } from '@/lib/supabase/auth'

/*
 * Sueldos de los trabajadores (tabla Sueldos), para el módulo de Finanzas.
 * Ver: permiso "ver Finanzas" o "editar Finanzas". El Admin puede todo.
 */

type FilaSueldo = { id_empleados: number; SueldoMensual: number | string; SueldoSemanal: number | string; ActualizadoEn: string; ActualizadoPor: string | null }

/** Todos los trabajadores (activos y de baja) con lo que se le paga a cada uno (`Sueldo` es null si no tiene). */
export async function GET(req: NextRequest) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta
  if (acceso.ability.cannot('ver', 'Finanzas') && acceso.ability.cannot('editar', 'Finanzas')) return sinPermiso()

  const supabase = createAdminClient()
  const [empleados, sueldos] = await Promise.all([
    supabase.from('Empleados').select('id, Uuid, Nombre, Area, Foto, Activo').order('Nombre'),
    supabase.from('Sueldos').select('id_empleados, SueldoMensual, SueldoSemanal, ActualizadoEn, ActualizadoPor'),
  ])
  if (empleados.error) return NextResponse.json({ error: empleados.error.message }, { status: 500 })
  // Si todavía no se corre la migración de Sueldos, la lista sale sin sueldos en vez de fallar.
  if (sueldos.error && !sueldos.error.message.includes('public.Sueldos')) {
    return NextResponse.json({ error: sueldos.error.message }, { status: 500 })
  }

  const porEmpleado = new Map(((sueldos.data ?? []) as FilaSueldo[]).map((s) => [s.id_empleados, s]))
  return NextResponse.json(
    empleados.data.map(({ id, ...empleado }) => {
      const s = porEmpleado.get(id)
      return {
        ...empleado,
        Sueldo: s
          ? {
              SueldoMensual: Number(s.SueldoMensual),
              SueldoSemanal: Number(s.SueldoSemanal),
              ActualizadoEn: s.ActualizadoEn,
              ActualizadoPor: s.ActualizadoPor,
            }
          : null,
      }
    }),
  )
}
