import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'

/** Tope para evitar errores de dedo (un cero de más). */
const MAXIMO = 10_000_000

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

function leerMonto(valor: unknown, nombre: string): number | { error: string } {
  const texto = typeof valor === 'number' ? String(valor) : typeof valor === 'string' ? valor.replace(/[$,\s]/g, '') : ''
  if (!texto) return { error: `Escribe el sueldo ${nombre}` }
  const monto = Number(texto)
  if (!Number.isFinite(monto) || monto < 0) return { error: `El sueldo ${nombre} debe ser un número de 0 en adelante` }
  if (monto > MAXIMO) return { error: `El sueldo ${nombre} es demasiado alto; revisa la cantidad` }
  return Math.round(monto * 100) / 100
}

async function idDelEmpleado(uuid: string) {
  const { data, error } = await createAdminClient().from('Empleados').select('id').eq('Uuid', uuid).maybeSingle()
  if (error) throw new Error(error.message)
  return data?.id as number | undefined
}

/**
 * Guarda cuánto se le paga a un trabajador. Requiere "editar Finanzas".
 * Body: `{ SueldoMensual, SueldoSemanal }` en pesos.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req, 'editar', 'Finanzas')
  if (acceso.respuesta) return acceso.respuesta
  const { uuid } = await params

  const body = await req.json().catch(() => null)
  const mensual = leerMonto(body?.SueldoMensual, 'mensual')
  if (typeof mensual !== 'number') return errorRespuesta(mensual.error, 400)
  const semanal = leerMonto(body?.SueldoSemanal, 'semanal')
  if (typeof semanal !== 'number') return errorRespuesta(semanal.error, 400)

  const id = await idDelEmpleado(uuid).catch((e: Error) => e)
  if (id instanceof Error) return errorRespuesta(id.message, 500)
  if (!id) return errorRespuesta('No existe ese trabajador', 404)

  const { data, error } = await createAdminClient()
    .from('Sueldos')
    .upsert({
      id_empleados: id,
      SueldoMensual: mensual,
      SueldoSemanal: semanal,
      ActualizadoEn: new Date().toISOString(),
      ActualizadoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
    })
    .select('SueldoMensual, SueldoSemanal, ActualizadoEn, ActualizadoPor')
    .single()
  if (error) {
    const mensaje = error.message.includes('public.Sueldos')
      ? 'Falta crear la tabla Sueldos en la base de datos (migración 2026-12-03_sueldos.sql)'
      : error.message
    return errorRespuesta(mensaje, 500)
  }
  return NextResponse.json({ ...data, SueldoMensual: Number(data.SueldoMensual), SueldoSemanal: Number(data.SueldoSemanal) })
}

/** Quita el sueldo registrado de un trabajador. Requiere "editar Finanzas". */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req, 'editar', 'Finanzas')
  if (acceso.respuesta) return acceso.respuesta
  const { uuid } = await params

  const id = await idDelEmpleado(uuid).catch((e: Error) => e)
  if (id instanceof Error) return errorRespuesta(id.message, 500)
  if (!id) return errorRespuesta('No existe ese trabajador', 404)

  const { error } = await createAdminClient().from('Sueldos').delete().eq('id_empleados', id)
  if (error) return errorRespuesta(error.message, 500)
  return new NextResponse(null, { status: 204 })
}
