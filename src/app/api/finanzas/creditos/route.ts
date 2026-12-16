import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida } from '@/lib/asistencias/calendario'
import { abonosPorCredito, autorizarEscritura, autorizarLectura, errorRespuesta, textoOpcional } from '@/lib/finanzas/comun'

/*
 * Créditos: lo que los clientes le deben a la empresa. Se pagan con abonos (POST /api/finanzas/movimientos con `credito`).
 */

const CAMPOS = 'id, id_contrapartes, Concepto, Monto, Fecha, Vence, CreadoEn, CreadoPor, Contrapartes(Nombre)'

type Fila = {
  id: number
  id_contrapartes: number
  Concepto: string | null
  Monto: number | string
  Fecha: string
  Vence: string | null
  CreadoEn: string
  CreadoPor: string | null
  Contrapartes: { Nombre: string } | null
}

const conSaldo = ({ Contrapartes, Monto, ...c }: Fila, abonado: number) => ({
  ...c,
  Cliente: Contrapartes?.Nombre ?? '',
  Monto: Number(Monto),
  abonado,
  saldo: Math.round((Number(Monto) - abonado) * 100) / 100,
})

/** Todos los créditos con lo abonado y lo que falta (`saldo`), del más reciente al más antiguo. */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const supabase = createAdminClient()
  const { data, error } = await supabase.from('Creditos').select(CAMPOS).order('Fecha', { ascending: false }).order('id', { ascending: false })
  if (error) {
    const falta = error.message.includes("'public.Creditos'")
    return errorRespuesta(falta ? 'Falta correr la migración 2026-12-08_finanzas_creditos_apartados.sql' : error.message, 500)
  }
  const filas = data as unknown as Fila[]
  try {
    const abonos = await abonosPorCredito(supabase, filas.map((c) => c.id))
    return NextResponse.json(filas.map((c) => conSaldo(c, abonos.get(c.id) ?? 0)))
  } catch (e) {
    return errorRespuesta((e as Error).message, 500)
  }
}

/** Registra un crédito. Body: `{ cliente, monto, fecha, vence?, concepto? }`. */
export async function POST(req: NextRequest) {
  const acceso = await autorizarEscritura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const body = await req.json().catch(() => null)
  if (!body) return errorRespuesta('Body inválido', 400)
  const cliente = Number(body.cliente)
  if (!Number.isInteger(cliente)) return errorRespuesta('Elige el cliente', 400)
  const monto = Number(body.monto)
  if (!Number.isFinite(monto) || monto <= 0 || monto > 999_999_999) return errorRespuesta('El monto debe ser mayor a 0', 400)
  if (typeof body.fecha !== 'string' || !esFechaValida(body.fecha)) return errorRespuesta('La fecha debe tener formato YYYY-MM-DD', 400)
  const vence = body.vence || null
  if (vence !== null && (typeof vence !== 'string' || !esFechaValida(vence))) return errorRespuesta('La fecha de vencimiento no es válida', 400)
  if (vence && vence < body.fecha) return errorRespuesta('El vencimiento no puede ser antes de la fecha del crédito', 400)
  const concepto = textoOpcional(body.concepto, 200, 'El concepto')
  if ('error' in concepto) return errorRespuesta(concepto.error, 400)

  const supabase = createAdminClient()
  const { data: c, error: errorCliente } = await supabase.from('Contrapartes').select('Tipo').eq('id', cliente).maybeSingle()
  if (errorCliente) return errorRespuesta(errorCliente.message, 500)
  if (c?.Tipo !== 'cliente') return errorRespuesta('No existe ese cliente', 404)

  const { data, error } = await supabase
    .from('Creditos')
    .insert({
      id_contrapartes: cliente,
      Monto: Math.round(monto * 100) / 100,
      Fecha: body.fecha,
      Vence: vence,
      Concepto: concepto.valor,
      CreadoPor: acceso.perfil.nombre ?? acceso.perfil.correo,
    })
    .select(CAMPOS)
    .single()
  if (error) return errorRespuesta(error.message, 500)
  return NextResponse.json(conSaldo(data as unknown as Fila, 0), { status: 201 })
}
