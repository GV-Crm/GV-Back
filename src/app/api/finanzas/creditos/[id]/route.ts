import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizarEscritura, errorRespuesta } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string }> }

/** Quita un crédito. Solo si no tiene abonos (si los tiene, quítalos primero). */
export async function DELETE(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const supabase = createAdminClient()
  const { count, error: errorCuenta } = await supabase.from('Movimientos').select('id', { count: 'exact', head: true }).eq('id_creditos', id)
  if (errorCuenta) return errorRespuesta(errorCuenta.message, 500)
  if (count) return errorRespuesta('Tiene abonos registrados: quítalos primero', 409)

  const { error } = await supabase.from('Creditos').delete().eq('id', id)
  if (error) return errorRespuesta(error.message, 500)
  return new NextResponse(null, { status: 204 })
}
