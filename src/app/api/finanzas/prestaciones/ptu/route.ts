import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { hoy } from '@/lib/asistencias/calendario'
import { autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'
import { calcularPtu } from '@/lib/finanzas/prestaciones'

/**
 * Reparto de utilidades (PTU) de un año. GET ?anio=2026&monto=150000&excluir=uuid,uuid
 * `monto` es lo que se va a repartir (el 10% de la utilidad fiscal que calcula el contador).
 * Ver: cualquier permiso de Finanzas.
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const params = req.nextUrl.searchParams
  const anio = Number(params.get('anio'))
  const monto = Number((params.get('monto') ?? '').replace(/[$,\s]/g, ''))
  const fechaHoy = hoy()
  if (!Number.isInteger(anio) || anio < 2000 || anio > Number(fechaHoy.slice(0, 4))) {
    return errorRespuesta('Elige un año que ya haya empezado', 400)
  }
  if (!Number.isFinite(monto) || monto <= 0 || monto > 1_000_000_000) {
    return errorRespuesta('Escribe el monto a repartir (el 10% de la utilidad fiscal)', 400)
  }
  const excluir = new Set((params.get('excluir') ?? '').split(',').filter(Boolean))

  try {
    return NextResponse.json(await calcularPtu(createAdminClient(), anio, monto, excluir, fechaHoy))
  } catch (e) {
    return errorRespuesta((e as Error).message, 500)
  }
}
