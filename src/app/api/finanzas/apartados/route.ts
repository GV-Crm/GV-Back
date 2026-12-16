import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida } from '@/lib/asistencias/calendario'
import { calcularAguinaldo } from '@/lib/finanzas/aguinaldo'
import { CAMPOS_APARTADO, conNumeros, leerCamposExtra } from '@/lib/finanzas/apartados'
import { acumuladoPorApartado, autorizarEscritura, autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'

/*
 * Apartados: dinero que se separa para una meta. Las aportaciones y retiros son movimientos (categoría "apartado").
 * El de tipo "aguinaldo" no guarda meta: se calcula con el salario de los trabajadores activos (art. 87 LFT).
 */

type Fila = {
  id: number
  Tipo: 'libre' | 'aguinaldo'
  Meta: number | string | null
  AporteSemanal: number | string | null
  FechaLimite: string | null
} & Record<string, unknown>

/** Todos los apartados con lo juntado (`acumulado`) y su meta; el de aguinaldo trae además `aguinaldo` (detalle por trabajador). */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('Apartados')
    .select(CAMPOS_APARTADO)
    .order('Activo', { ascending: false })
    .order('id')
  if (error) {
    const falta = error.message.includes("'public.Apartados'")
      ? '2026-12-08_finanzas_creditos_apartados.sql'
      : error.message.includes('Responsables') || error.message.includes('AporteSemanal')
        ? '2026-12-14_apartados_semanal_firmas.sql'
        : null
    return errorRespuesta(falta ? `Falta correr la migración ${falta}` : error.message, 500)
  }
  try {
    const filas = data as Fila[]
    const acumulado = await acumuladoPorApartado(
      supabase,
      filas.map((a) => a.id),
    )
    const respuesta = await Promise.all(
      filas.map(async (a) => {
        const base = { ...conNumeros(a), acumulado: acumulado.get(a.id) ?? 0 }
        if (a.Tipo !== 'aguinaldo') return base
        const anio = a.FechaLimite ? Number(a.FechaLimite.slice(0, 4)) : new Date().getFullYear()
        const aguinaldo = await calcularAguinaldo(supabase, anio)
        return { ...base, Meta: aguinaldo.total, aguinaldo }
      }),
    )
    return NextResponse.json(respuesta)
  } catch (e) {
    return errorRespuesta((e as Error).message, 500)
  }
}

/**
 * Crea un apartado. Body: `{ nombre, meta?, fechaLimite?, tipo?, beneficiario?, descripcion?, aporteSemanal?, fechaInicio?,
 * responsables? }`.
 * Con `tipo: 'aguinaldo'` la meta se calcula sola y la fecha límite es el 20 de diciembre del año (o la que se mande).
 */
export async function POST(req: NextRequest) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (!body) return errorRespuesta('Body inválido', 400)
  const tipo = body.tipo === 'aguinaldo' ? 'aguinaldo' : 'libre'
  let fechaLimite: string | null = body.fechaLimite || null
  if (tipo === 'aguinaldo' && !fechaLimite) fechaLimite = `${new Date().getFullYear()}-12-20`
  if (fechaLimite !== null && (typeof fechaLimite !== 'string' || !esFechaValida(fechaLimite)))
    return errorRespuesta('La fecha límite no es válida', 400)
  const nombre =
    typeof body.nombre === 'string' && body.nombre.trim()
      ? body.nombre.trim()
      : tipo === 'aguinaldo'
        ? `Aguinaldo ${fechaLimite?.slice(0, 4)}`
        : ''
  if (!nombre) return errorRespuesta('Escribe el nombre', 400)
  if (nombre.length > 80) return errorRespuesta('El nombre puede tener máximo 80 caracteres', 400)
  let meta: number | null = null
  if (tipo === 'libre') {
    meta = Number(body.meta)
    if (!Number.isFinite(meta) || meta <= 0 || meta > 999_999_999) return errorRespuesta('La meta debe ser mayor a 0', 400)
    meta = Math.round(meta * 100) / 100
  }
  const extra = leerCamposExtra(body)
  if ('error' in extra) return errorRespuesta(extra.error, 400)

  const supabase = createAdminClient()
  if (tipo === 'aguinaldo') {
    const anio = fechaLimite!.slice(0, 4)
    const { count } = await supabase
      .from('Apartados')
      .select('id', { count: 'exact', head: true })
      .eq('Tipo', 'aguinaldo')
      .gte('FechaLimite', `${anio}-01-01`)
      .lte('FechaLimite', `${anio}-12-31`)
    if (count) return errorRespuesta(`Ya existe el apartado de aguinaldo de ${anio}`, 409)
  }

  const { data, error } = await supabase
    .from('Apartados')
    .insert({
      FechaInicio: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()),
      ...extra.cambios,
      Nombre: nombre,
      Tipo: tipo,
      Meta: meta,
      FechaLimite: fechaLimite,
      CreadoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
    })
    .select(CAMPOS_APARTADO)
    .single()
  if (error) return errorRespuesta(error.message, 500)
  return NextResponse.json({ ...conNumeros(data), acumulado: 0 }, { status: 201 })
}
