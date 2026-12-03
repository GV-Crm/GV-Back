import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'

/**
 * Quita una checada registrada a mano (p. ej. se capturó mal la hora). Requiere "registrar Checada".
 * El día se vuelve a evaluar sin ella.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const acceso = await autorizar(req, 'registrar', 'Checada')
  if (acceso.respuesta) return acceso.respuesta

  const { id } = await params
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: 'Id inválido' }, { status: 400 })

  const { data, error } = await createAdminClient().from('ChecadasManuales').delete().eq('id', id).select('id').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'No existe esa checada' }, { status: 404 })
  return NextResponse.json({ id: data.id })
}
