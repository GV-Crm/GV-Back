import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida } from '@/lib/asistencias/calendario'
import { leerCamposExtra } from '@/lib/finanzas/apartados'
import { autorizarEscritura, autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'

type Contexto = { params: Promise<{ id: string }> }

/**
 * Lo que se necesita para verlo por semana: sus aportaciones y retiros (solo pagados, en orden) y los documentos
 * firmados que se han subido (del más reciente al más viejo).
 */
export async function GET(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const supabase = createAdminClient()
  const [movimientos, firmas] = await Promise.all([
    supabase
      .from('Movimientos')
      .select('id, Tipo, Fecha, Monto, Concepto, RegistradoPor')
      .eq('id_apartados', id)
      .eq('Estado', 'pagado')
      .order('Fecha')
      .order('id'),
    supabase
      .from('ApartadosFirmas')
      .select('id, Ruta, Corte, Nota, Firmantes, SubidoEn, SubidoPor')
      .eq('id_apartados', id)
      .order('Corte', { ascending: false })
      .order('id', { ascending: false }),
  ])
  if (movimientos.error) return errorRespuesta(movimientos.error.message, 500)
  if (firmas.error) {
    const falta = firmas.error.message.includes("'public.ApartadosFirmas'")
    return errorRespuesta(falta ? 'Falta correr la migración 2026-12-14_apartados_semanal_firmas.sql' : firmas.error.message, 500)
  }
  return NextResponse.json({
    movimientos: movimientos.data.map((m) => ({ ...m, Monto: Number(m.Monto) })),
    firmas: firmas.data,
  })
}

/**
 * Cambia nombre, meta (solo los libres), fecha límite, si está activo y los datos del documento.
 * Body: `{ nombre?, meta?, fechaLimite?, activo?, beneficiario?, descripcion?, aporteSemanal?, fechaInicio?, responsables? }`.
 */
export async function PATCH(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const body = await req.json().catch(() => null)
  if (!body) return errorRespuesta('Body inválido', 400)
  const supabase = createAdminClient()
  const { data: actual, error: errorActual } = await supabase.from('Apartados').select('Tipo').eq('id', id).maybeSingle()
  if (errorActual) return errorRespuesta(errorActual.message, 500)
  if (!actual) return errorRespuesta('No existe', 404)

  const cambios: Record<string, unknown> = {}
  if (body.nombre !== undefined) {
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : ''
    if (!nombre || nombre.length > 80) return errorRespuesta('El nombre debe tener de 1 a 80 caracteres', 400)
    cambios.Nombre = nombre
  }
  if (body.meta !== undefined && actual.Tipo === 'libre') {
    const meta = Number(body.meta)
    if (!Number.isFinite(meta) || meta <= 0 || meta > 999_999_999) return errorRespuesta('La meta debe ser mayor a 0', 400)
    cambios.Meta = Math.round(meta * 100) / 100
  }
  if (body.fechaLimite !== undefined) {
    if (body.fechaLimite !== null && !esFechaValida(String(body.fechaLimite)))
      return errorRespuesta('La fecha límite no es válida', 400)
    cambios.FechaLimite = body.fechaLimite
  }
  if (typeof body.activo === 'boolean') cambios.Activo = body.activo
  const extra = leerCamposExtra(body)
  if ('error' in extra) return errorRespuesta(extra.error, 400)
  Object.assign(cambios, extra.cambios)
  if (!Object.keys(cambios).length) return NextResponse.json({ ok: true })

  const { data, error } = await supabase.from('Apartados').update(cambios).eq('id', id).select('id').maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  if (!data) return errorRespuesta('No existe', 404)
  return NextResponse.json({ ok: true })
}

/** Quita un apartado. Solo si no tiene aportaciones ni documentos firmados (si los tiene, se puede archivar). */
export async function DELETE(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return errorRespuesta('id inválido', 400)

  const supabase = createAdminClient()
  const { count, error: errorCuenta } = await supabase
    .from('Movimientos')
    .select('id', { count: 'exact', head: true })
    .eq('id_apartados', id)
  if (errorCuenta) return errorRespuesta(errorCuenta.message, 500)
  if (count) return errorRespuesta('Tiene aportaciones registradas: quítalas primero o archívalo', 409)
  const { count: firmados } = await supabase
    .from('ApartadosFirmas')
    .select('id', { count: 'exact', head: true })
    .eq('id_apartados', id)
  if (firmados) return errorRespuesta('Tiene documentos firmados archivados: mejor archívalo', 409)

  const { error } = await supabase.from('Apartados').delete().eq('id', id)
  if (error) return errorRespuesta(error.message, 500)
  return new NextResponse(null, { status: 204 })
}
