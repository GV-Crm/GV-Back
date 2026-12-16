import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizarEscritura, CAMPOS_CONTRAPARTE, conPagoNumerico, errorRespuesta, leerContraparte } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string }> }

/** Cambia los datos de una contraparte. Body: los mismos campos del alta y, opcional, `activo`. */
export async function PATCH(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const body = await req.json().catch(() => null)
  if (!body) return errorRespuesta('Body inválido', 400)
  const leido = leerContraparte(body)
  if ('error' in leido) return errorRespuesta(leido.error as string, 400)
  const cambios: Record<string, unknown> = { ...leido.campos }
  if (typeof body.activo === 'boolean') cambios.Activo = body.activo

  const { data, error } = await createAdminClient()
    .from('Contrapartes')
    .update(cambios)
    .eq('id', id)
    .select(CAMPOS_CONTRAPARTE)
    .maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  if (!data) return errorRespuesta('No existe', 404)
  return NextResponse.json(conPagoNumerico(data))
}

/** Quita una contraparte. Solo si no tiene movimientos; si los tiene, se puede desactivar (PATCH activo: false). */
export async function DELETE(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const supabase = createAdminClient()
  const { count, error: errorCuenta } = await supabase
    .from('Movimientos')
    .select('id', { count: 'exact', head: true })
    .eq('id_contrapartes', id)
  if (errorCuenta) return errorRespuesta(errorCuenta.message, 500)
  if (count) return errorRespuesta('Tiene movimientos registrados: quítalos primero o desactívalo', 409)

  const { error } = await supabase.from('Contrapartes').delete().eq('id', id)
  if (error) return errorRespuesta(error.message, 500)
  return new NextResponse(null, { status: 204 })
}
