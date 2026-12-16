import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { aplanar, autorizarEscritura, CAMPOS_MOVIMIENTO, errorRespuesta } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string }> }

/** Cambia el estado de un movimiento (p. ej. marcar como pagado). Body: `{ estado: 'pagado' | 'pendiente' }`. */
export async function PATCH(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const body = await req.json().catch(() => null)
  if (body?.estado !== 'pagado' && body?.estado !== 'pendiente') return errorRespuesta('estado debe ser pagado o pendiente', 400)

  const { data, error } = await createAdminClient()
    .from('Movimientos')
    .update({ Estado: body.estado })
    .eq('id', id)
    .select(CAMPOS_MOVIMIENTO)
    .maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  if (!data) return errorRespuesta('No existe', 404)
  return NextResponse.json(aplanar(data as never))
}

/** Quita un movimiento. */
export async function DELETE(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const { error } = await createAdminClient().from('Movimientos').delete().eq('id', id)
  if (error) return errorRespuesta(error.message, 500)
  return new NextResponse(null, { status: 204 })
}
