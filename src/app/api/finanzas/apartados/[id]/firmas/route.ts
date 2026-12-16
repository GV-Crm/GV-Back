import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida } from '@/lib/asistencias/calendario'
import { BUCKET_DOCUMENTOS } from '@/lib/documentos'
import { autorizarEscritura, errorRespuesta, textoOpcional } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string }> }

/**
 * Paso 2: archiva el documento firmado que ya se subió. Body: `{ ruta, corte, nota? }`.
 * `corte` es la fecha a la que corresponde (el acumulado a esa fecha). Guarda quiénes firmaban en ese momento.
 * No reemplaza los anteriores: todos quedan en el archivo del apartado.
 */
export async function POST(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const body = await req.json().catch(() => null)
  if (!body) return errorRespuesta('Body inválido', 400)
  const corte = typeof body.corte === 'string' ? body.corte : ''
  if (!esFechaValida(corte)) return errorRespuesta('Elige la fecha del documento', 400)
  const nota = textoOpcional(body.nota, 200, 'La nota')
  if ('error' in nota) return errorRespuesta(nota.error, 400)

  const supabase = createAdminClient()
  const { data: apartado } = await supabase.from('Apartados').select('id, Responsables').eq('id', id).maybeSingle()
  if (!apartado) return errorRespuesta('No existe ese apartado', 404)

  // La ruta tiene que ser de la carpeta del apartado y el archivo ya debe estar subido.
  const carpeta = `apartados/${id}`
  const ruta = typeof body.ruta === 'string' ? body.ruta : ''
  if (!ruta.startsWith(`${carpeta}/`) || ruta.includes('..')) return errorRespuesta('Archivo no válido', 400)
  const nombre = ruta.slice(carpeta.length + 1)
  const { data: existe } = await supabase.storage.from(BUCKET_DOCUMENTOS).list(carpeta, { search: nombre })
  if (!existe?.some((f) => f.name === nombre)) return errorRespuesta('El archivo no se terminó de subir', 400)

  const { data, error } = await supabase
    .from('ApartadosFirmas')
    .insert({
      id_apartados: id,
      Ruta: ruta,
      Corte: corte,
      Nota: nota.valor,
      Firmantes: apartado.Responsables ?? [],
      SubidoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
    })
    .select('id, Ruta, Corte, Nota, Firmantes, SubidoEn, SubidoPor')
    .single()
  if (error) return errorRespuesta(error.message, 500)
  return NextResponse.json(data, { status: 201 })
}
