import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { BUCKET_DOCUMENTOS, MAX_BYTES_DOCUMENTO, rutaNueva, TIPOS_ARCHIVO } from '@/lib/documentos'
import { autorizarEscritura, errorRespuesta } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string }> }

/**
 * Paso 1 de archivar un documento firmado: liga firmada para subirlo directo a Storage (carpeta apartados/<id>).
 * Body: `{ mime, tamano }`. Responde `{ ruta, token }`; después se confirma con POST .../firmas.
 */
export async function POST(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const body = await req.json().catch(() => null)
  const mime = typeof body?.mime === 'string' ? body.mime : ''
  if (!TIPOS_ARCHIVO[mime]) return errorRespuesta('El archivo debe ser PDF o foto (JPG, PNG, WebP o HEIC)', 400)
  const tamano = Number(body?.tamano)
  if (!(tamano > 0) || tamano > MAX_BYTES_DOCUMENTO) return errorRespuesta('El archivo pesa demasiado (máximo 10 MB)', 400)

  const supabase = createAdminClient()
  const { data: apartado } = await supabase.from('Apartados').select('id').eq('id', id).maybeSingle()
  if (!apartado) return errorRespuesta('No existe ese apartado', 404)

  const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTOS).createSignedUploadUrl(rutaNueva(`apartados/${id}`, mime))
  if (error) return errorRespuesta(error.message, 500)
  return NextResponse.json({ ruta: data.path, token: data.token })
}
