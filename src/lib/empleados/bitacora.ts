import type { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Perfil } from '@/lib/supabase/auth'

/*
 * Bitácora de datos personales (tabla BitacoraDatosPersonales): quién vio o cambió los datos
 * personales de cada trabajador, cuándo y desde qué IP. Nunca guarda los valores, solo qué campos cambiaron.
 * Se consulta con el permiso "ver Bitacora".
 */

export type AccionBitacora = 'consulta' | 'alta' | 'cambio'

export function ipDe(req: NextRequest): string | null {
  const reenviada = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return (reenviada || req.headers.get('x-real-ip') || null)?.slice(0, 64) ?? null
}

/** Registra un acceso. Si falla, no detiene la operación: solo se avisa en el log del servidor. */
export async function registrarAcceso(
  req: NextRequest,
  perfil: Perfil,
  idEmpleado: number,
  accion: AccionBitacora,
  detalle: { campos?: string[]; nota?: string } = {},
) {
  const { error } = await createAdminClient()
    .from('BitacoraDatosPersonales')
    .insert({
      id_empleados: idEmpleado,
      Accion: accion,
      Campos: detalle.campos?.length ? detalle.campos : null,
      Nota: detalle.nota?.slice(0, 200) ?? null,
      Usuario: perfil.nombre?.trim() || perfil.correo,
      Correo: perfil.correo,
      IP: ipDe(req),
    })
  if (error) console.error('No se pudo registrar en la bitácora de datos personales:', error.message)
}
