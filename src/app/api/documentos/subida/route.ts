import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar, sinPermiso } from '@/lib/supabase/auth'
import {
  BUCKET_DOCUMENTOS,
  buscarRegistro,
  errorRespuesta,
  leerReferencia,
  MAX_BYTES_DOCUMENTO,
  puedeEscribir,
  rutaNueva,
  TIPOS_ARCHIVO,
} from '@/lib/documentos'

/**
 * Paso 1 de subir un archivo: da una liga firmada para subirlo directo a Storage.
 * Body: `{ tipo, id }` o `{ tipo: 'falta', uuid, fecha }`, más `{ mime, tamano }`.
 * Responde `{ ruta, token }`; el navegador sube con `uploadToSignedUrl(ruta, token, archivo)` y después confirma con
 * PUT /api/documentos.
 */
export async function POST(req: NextRequest) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta

  const body = await req.json().catch(() => null)
  const ref = leerReferencia(body)
  if ('error' in ref) return errorRespuesta(ref.error, 400)
  if (!puedeEscribir(acceso, ref.tipo)) return sinPermiso()

  const mime = typeof body?.mime === 'string' ? body.mime : ''
  if (!TIPOS_ARCHIVO[mime]) return errorRespuesta('El archivo debe ser PDF o foto (JPG, PNG, WebP o HEIC)', 400)
  const tamano = Number(body?.tamano)
  if (!(tamano > 0) || tamano > MAX_BYTES_DOCUMENTO) return errorRespuesta('El archivo pesa demasiado (máximo 10 MB)', 400)

  const registro = await buscarRegistro(ref)
  if ('error' in registro) return errorRespuesta(registro.error, registro.status)

  const ruta = rutaNueva(registro.carpeta, mime)
  const { data, error } = await createAdminClient().storage.from(BUCKET_DOCUMENTOS).createSignedUploadUrl(ruta)
  if (error) return errorRespuesta(error.message, 500)
  return NextResponse.json({ ruta: data.path, token: data.token })
}
