import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esFechaValida } from '@/lib/asistencias/calendario'
import { autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'
import { calcularFiniquito, MOTIVOS_BAJA, type MotivoBaja } from '@/lib/finanzas/prestaciones'

/**
 * Cálculo de finiquito (y liquidación si es despido injustificado) de un trabajador.
 * GET ?uuid&fecha=YYYY-MM-DD&motivo=renuncia|despido_justificado|despido_injustificado&pendientes=0&veinte=1
 * Solo calcula: no da de baja al trabajador. Ver: cualquier permiso de Finanzas.
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const params = req.nextUrl.searchParams
  const uuid = params.get('uuid') ?? ''
  const fechaBaja = params.get('fecha') ?? ''
  const motivo = params.get('motivo') as MotivoBaja
  const diasPendientes = Number(params.get('pendientes') ?? 0)
  if (!uuid) return errorRespuesta('Elige al trabajador', 400)
  if (!esFechaValida(fechaBaja)) return errorRespuesta('La fecha de baja debe tener formato YYYY-MM-DD', 400)
  if (!MOTIVOS_BAJA.includes(motivo)) return errorRespuesta('Elige el motivo de la baja', 400)
  if (!Number.isInteger(diasPendientes) || diasPendientes < 0 || diasPendientes > 31) {
    return errorRespuesta('Los días pendientes de pago deben ser de 0 a 31', 400)
  }

  try {
    const resultado = await calcularFiniquito(createAdminClient(), {
      uuid,
      fechaBaja,
      motivo,
      diasPendientes,
      veinteDiasPorAnio: params.get('veinte') === '1',
    })
    if ('error' in resultado) return errorRespuesta(resultado.error as string, resultado.status as number)
    return NextResponse.json(resultado)
  } catch (e) {
    return errorRespuesta((e as Error).message, 500)
  }
}
