import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { CAMPOS_CONTRAPARTE, conPagoNumerico, errorRespuesta } from '@/lib/finanzas/comun'

/** Tope para evitar errores de dedo (un cero de más). Igual que en los sueldos. */
const MAXIMO = 10_000_000

type Contexto = { params: Promise<{ id: string }> }

function leerMonto(valor: unknown, nombre: string): number | { error: string } {
  const texto = typeof valor === 'number' ? String(valor) : typeof valor === 'string' ? valor.replace(/[$,\s]/g, '') : ''
  if (!texto) return { error: `Escribe el pago ${nombre}` }
  const monto = Number(texto)
  if (!Number.isFinite(monto) || monto < 0) return { error: `El pago ${nombre} debe ser un número de 0 en adelante` }
  if (monto > MAXIMO) return { error: `El pago ${nombre} es demasiado alto; revisa la cantidad` }
  return Math.round(monto * 100) / 100
}

/** Solo nómina externa y proveedores tienen pago fijo (los clientes no). */
async function guardar(id: number, cambios: Record<string, unknown>) {
  return createAdminClient()
    .from('Contrapartes')
    .update(cambios)
    .eq('id', id)
    .in('Tipo', ['externo', 'proveedor'])
    .select(CAMPOS_CONTRAPARTE)
    .maybeSingle()
}

/**
 * Guarda el pago fijo de una persona externa o un proveedor, como el sueldo en Nómina general.
 * Requiere "editar Finanzas" (el mismo permiso que los sueldos). Body: `{ PagoSemanal, PagoMensual }` en pesos.
 */
export async function PUT(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizar(req, 'editar', 'Finanzas')
  if (acceso.respuesta) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const body = await req.json().catch(() => null)
  const semanal = leerMonto(body?.PagoSemanal, 'semanal')
  if (typeof semanal !== 'number') return errorRespuesta(semanal.error, 400)
  const mensual = leerMonto(body?.PagoMensual, 'mensual')
  if (typeof mensual !== 'number') return errorRespuesta(mensual.error, 400)

  const { data, error } = await guardar(id, {
    PagoSemanal: semanal,
    PagoMensual: mensual,
    PagoActualizadoEn: new Date().toISOString(),
    PagoActualizadoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
  })
  if (error) return errorRespuesta(error.message, 500)
  if (!data) return errorRespuesta('No existe (o es un cliente, que no tiene pago fijo)', 404)
  return NextResponse.json(conPagoNumerico(data))
}

/** Quita el pago fijo registrado. Requiere "editar Finanzas". */
export async function DELETE(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizar(req, 'editar', 'Finanzas')
  if (acceso.respuesta) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const { data, error } = await guardar(id, {
    PagoSemanal: null,
    PagoMensual: null,
    PagoActualizadoEn: new Date().toISOString(),
    PagoActualizadoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
  })
  if (error) return errorRespuesta(error.message, 500)
  if (!data) return errorRespuesta('No existe', 404)
  return NextResponse.json(conPagoNumerico(data))
}
