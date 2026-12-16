import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizarLectura, errorRespuesta } from '@/lib/finanzas/comun'

/**
 * Solo el nombre de la empresa (razón social o nombre comercial), para el encabezado de los reportes de Finanzas.
 * Ver: cualquier permiso de Finanzas (los demás datos de la empresa piden "ver Empresa").
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizarLectura(req)
  if ('respuesta' in acceso) return acceso.respuesta

  const { data, error } = await createAdminClient()
    .from('Empresa')
    .select('RazonSocial, NombreComercial')
    .eq('id', 1)
    .maybeSingle()
  if (error) return errorRespuesta(error.message, 500)
  return NextResponse.json({ nombre: data?.RazonSocial || data?.NombreComercial || null })
}
