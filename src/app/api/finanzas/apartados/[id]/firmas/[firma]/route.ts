import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { borrarDocumento, ligaDeArchivo } from '@/lib/documentos'
import { autorizarEscritura, autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string; firma: string }> }

async function buscar(params: Contexto['params']) {
  const { id, firma } = await params
  const idApartado = Number(id)
  const idFirma = Number(firma)
  if (!Number.isInteger(idApartado) || !Number.isInteger(idFirma)) return null
  const { data } = await createAdminClient()
    .from('ApartadosFirmas')
    .select('id, Ruta')
    .eq('id', idFirma)
    .eq('id_apartados', idApartado)
    .maybeSingle()
  return data
}

/** Liga temporal (10 min) para ver el documento firmado; con `?descargar=<nombre>`, para descargarlo con ese nombre. */
export async function GET(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const firma = await buscar(params)
  if (!firma) return errorRespuesta('No existe ese documento', 404)
  const liga = await ligaDeArchivo(firma.Ruta, req.nextUrl.searchParams.get('descargar'))
  if ('error' in liga) return errorRespuesta(liga.error ?? 'No se pudo crear la liga', 500)
  return NextResponse.json({ url: liga.url })
}

/** Quita un documento firmado del archivo (y su archivo). */
export async function DELETE(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const firma = await buscar(params)
  if (!firma) return errorRespuesta('No existe ese documento', 404)
  const { error } = await createAdminClient().from('ApartadosFirmas').delete().eq('id', firma.id)
  if (error) return errorRespuesta(error.message, 500)
  await borrarDocumento(firma.Ruta)
  return new NextResponse(null, { status: 204 })
}
