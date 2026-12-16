import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida } from '@/lib/asistencias/calendario'
import {
  abonosPorCredito,
  acumuladoPorApartado,
  aplanar,
  autorizarEscritura,
  autorizarLectura,
  CAMPOS_MOVIMIENTO,
  CATEGORIAS,
  CONTRAPARTE_DE_CATEGORIA,
  errorRespuesta,
  faltaMigracion,
  MENSAJE_MIGRACION,
  textoOpcional,
  TIPO_DE_CATEGORIA,
  type Categoria,
  type FilaMovimiento,
} from '@/lib/finanzas/comun'

/**
 * Movimientos entre `desde` y `hasta` (YYYY-MM-DD, incluidos), del más reciente al más antiguo.
 * Filtros opcionales: `categoria` y `contraparte` (id).
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const p = req.nextUrl.searchParams
  const desde = p.get('desde') ?? ''
  const hasta = p.get('hasta') ?? ''
  if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta) return errorRespuesta('desde y hasta deben ser fechas YYYY-MM-DD', 400)

  let consulta = createAdminClient()
    .from('Movimientos')
    .select(CAMPOS_MOVIMIENTO)
    .gte('Fecha', desde)
    .lte('Fecha', hasta)
    .order('Fecha', { ascending: false })
    .order('id', { ascending: false })
  const categoria = p.get('categoria')
  if (categoria) {
    if (!CATEGORIAS.includes(categoria as Categoria)) return errorRespuesta('Categoría inválida', 400)
    consulta = consulta.eq('Categoria', categoria)
  }
  const contraparte = p.get('contraparte')
  if (contraparte) consulta = consulta.eq('id_contrapartes', Number(contraparte))

  const { data, error } = await consulta
  if (error) return errorRespuesta(faltaMigracion(error.message) ? MENSAJE_MIGRACION : error.message, 500)
  return NextResponse.json((data as unknown as FilaMovimiento[]).map(aplanar))
}

/**
 * Registra un movimiento. Body: `{ categoria, fecha, monto, concepto?, contraparte?, estado?, tipo?, credito?, apartado? }`.
 * `credito`: es un abono (categoría cliente, del mismo cliente, sin pasar de lo que se debe).
 * `apartado`: aportación (tipo salida) o retiro (tipo entrada, sin pasar de lo juntado).
 * El tipo (entrada/salida) sale de la categoría; solo en "apartado" y "otro" se dice en `tipo`.
 * Proveedor, cliente y nómina externa llevan la contraparte de su tipo.
 */
export async function POST(req: NextRequest) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (!body) return errorRespuesta('Body inválido', 400)
  const categoria = body.categoria as Categoria
  if (!CATEGORIAS.includes(categoria)) return errorRespuesta('Categoría inválida', 400)
  const tipo = TIPO_DE_CATEGORIA[categoria] ?? body.tipo
  if (tipo !== 'entrada' && tipo !== 'salida') return errorRespuesta('tipo debe ser entrada o salida', 400)
  if (typeof body.fecha !== 'string' || !esFechaValida(body.fecha)) return errorRespuesta('La fecha debe tener formato YYYY-MM-DD', 400)
  const monto = Number(body.monto)
  if (!Number.isFinite(monto) || monto <= 0) return errorRespuesta('El monto debe ser mayor a 0', 400)
  if (monto > 999_999_999) return errorRespuesta('El monto es demasiado grande', 400)
  const estado = body.estado ?? 'pagado'
  if (estado !== 'pagado' && estado !== 'pendiente') return errorRespuesta('estado debe ser pagado o pendiente', 400)
  const concepto = textoOpcional(body.concepto, 200, 'El concepto')
  if ('error' in concepto) return errorRespuesta(concepto.error, 400)

  const supabase = createAdminClient()
  const tipoContraparte = CONTRAPARTE_DE_CATEGORIA[categoria]
  let idContraparte: number | null = null
  if (tipoContraparte) {
    idContraparte = Number(body.contraparte)
    if (!Number.isInteger(idContraparte)) return errorRespuesta('Elige a quién corresponde', 400)
    const { data: c, error } = await supabase.from('Contrapartes').select('Tipo').eq('id', idContraparte).maybeSingle()
    if (error) return errorRespuesta(error.message, 500)
    if (!c || c.Tipo !== tipoContraparte) return errorRespuesta('No existe ese registro', 404)
  }

  let idCredito: number | null = null
  if (body.credito !== undefined && body.credito !== null) {
    idCredito = Number(body.credito)
    if (categoria !== 'cliente' || !Number.isInteger(idCredito)) return errorRespuesta('Un abono va en la categoría de clientes', 400)
    const { data: cr, error } = await supabase.from('Creditos').select('id_contrapartes, Monto').eq('id', idCredito).maybeSingle()
    if (error) return errorRespuesta(error.message, 500)
    if (!cr || cr.id_contrapartes !== idContraparte) return errorRespuesta('Ese crédito no es de este cliente', 404)
    if (estado !== 'pagado') return errorRespuesta('Un abono siempre va como cobrado', 400)
    let abonos: Map<number, number>
    try {
      abonos = await abonosPorCredito(supabase, [idCredito])
    } catch (e) {
      return errorRespuesta((e as Error).message, 500)
    }
    const saldo = Number(cr.Monto) - (abonos.get(idCredito) ?? 0)
    if (monto > saldo + 0.001) return errorRespuesta(`El abono pasa de lo que se debe (${saldo.toFixed(2)})`, 400)
  }

  let idApartado: number | null = null
  if (categoria === 'apartado') {
    idApartado = Number(body.apartado)
    if (!Number.isInteger(idApartado)) return errorRespuesta('Elige el apartado', 400)
    const { data: ap, error } = await supabase.from('Apartados').select('id').eq('id', idApartado).maybeSingle()
    if (error) return errorRespuesta(error.message, 500)
    if (!ap) return errorRespuesta('No existe ese apartado', 404)
    if (tipo === 'entrada') {
      let acumulado: Map<number, number>
      try {
        acumulado = await acumuladoPorApartado(supabase, [idApartado])
      } catch (e) {
        return errorRespuesta((e as Error).message, 500)
      }
      const juntado = acumulado.get(idApartado) ?? 0
      if (monto > juntado + 0.001) return errorRespuesta(`No se puede retirar más de lo juntado (${juntado.toFixed(2)})`, 400)
    }
  }

  const { data, error } = await supabase
    .from('Movimientos')
    .insert({
      Tipo: tipo,
      Categoria: categoria,
      Fecha: body.fecha,
      Monto: Math.round(monto * 100) / 100,
      Concepto: concepto.valor,
      id_contrapartes: idContraparte,
      id_creditos: idCredito,
      id_apartados: idApartado,
      Estado: estado,
      RegistradoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
    })
    .select(CAMPOS_MOVIMIENTO)
    .single()
  if (error) return errorRespuesta(faltaMigracion(error.message) ? MENSAJE_MIGRACION : error.message, 500)
  return NextResponse.json(aplanar(data as unknown as FilaMovimiento), { status: 201 })
}
