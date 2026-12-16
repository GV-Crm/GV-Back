import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  autorizarEscritura,
  autorizarLectura,
  CAMPOS_CONTRAPARTE,
  conPagoNumerico,
  leerContraparte,
  errorRespuesta,
  faltaMigracion,
  MENSAJE_MIGRACION,
  TIPOS_CONTRAPARTE,
  type TipoContraparte,
} from '@/lib/finanzas/comun'

/**
 * Proveedores, clientes o personal externo (`?tipo=proveedor|cliente|externo`), con lo que se les ha pagado o cobrado:
 * `pagado` (ya pagado/cobrado), `pendiente` (por pagar/cobrar) y la fecha de su último movimiento.
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const tipo = req.nextUrl.searchParams.get('tipo')
  if (!TIPOS_CONTRAPARTE.includes(tipo as TipoContraparte))
    return errorRespuesta('tipo debe ser proveedor, cliente o externo', 400)

  const supabase = createAdminClient()
  const { data, error } = await supabase.from('Contrapartes').select(CAMPOS_CONTRAPARTE).eq('Tipo', tipo).order('Nombre')
  if (error) return errorRespuesta(faltaMigracion(error.message) ? MENSAJE_MIGRACION : error.message, 500)

  const ids = data.map((c) => c.id)
  const { data: movs, error: errorMovs } = ids.length
    ? await supabase.from('Movimientos').select('id_contrapartes, Monto, Estado, Fecha').in('id_contrapartes', ids)
    : { data: [], error: null }
  if (errorMovs) return errorRespuesta(errorMovs.message, 500)

  const totales = new Map<number, { pagado: number; pendiente: number; ultimo: string | null }>()
  for (const m of movs ?? []) {
    const t = totales.get(m.id_contrapartes) ?? { pagado: 0, pendiente: 0, ultimo: null }
    t[m.Estado === 'pendiente' ? 'pendiente' : 'pagado'] += Number(m.Monto)
    if (!t.ultimo || m.Fecha > t.ultimo) t.ultimo = m.Fecha
    totales.set(m.id_contrapartes, t)
  }
  return NextResponse.json(
    data.map((c) => ({ ...conPagoNumerico(c), ...(totales.get(c.id) ?? { pagado: 0, pendiente: 0, ultimo: null }) })),
  )
}

/** Da de alta un proveedor, cliente o externo. Body: `{ tipo, nombre, oficio?, telefono?, correo?, rfc?, nota? }`. */
export async function POST(req: NextRequest) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (!body || !TIPOS_CONTRAPARTE.includes(body.tipo)) return errorRespuesta('tipo debe ser proveedor, cliente o externo', 400)
  const leido = leerContraparte(body)
  if ('error' in leido) return errorRespuesta(leido.error as string, 400)

  const { data, error } = await createAdminClient()
    .from('Contrapartes')
    .insert({ Tipo: body.tipo, ...leido.campos, CreadoPor: acceso.perfil.nombre ?? acceso.perfil.correo })
    .select(CAMPOS_CONTRAPARTE)
    .single()
  if (error) return errorRespuesta(faltaMigracion(error.message) ? MENSAJE_MIGRACION : error.message, 500)
  return NextResponse.json({ ...conPagoNumerico(data), pagado: 0, pendiente: 0, ultimo: null }, { status: 201 })
}
