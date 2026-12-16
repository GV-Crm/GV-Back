import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'

/** Últimos 200 accesos a los datos personales de un trabajador. Requiere "ver Bitacora". */
export async function GET(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const acceso = await autorizar(req, 'ver', 'Bitacora')
  if (acceso.respuesta) return acceso.respuesta

  const supabase = createAdminClient()
  const { data: empleado, error } = await supabase
    .from('Empleados')
    .select('id')
    .eq('Uuid', (await params).uuid)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!empleado) return NextResponse.json({ error: 'No existe ese trabajador' }, { status: 404 })

  const { data, error: errorBitacora } = await supabase
    .from('BitacoraDatosPersonales')
    .select('id, Accion, Campos, Nota, Usuario, Correo, IP, Fecha')
    .eq('id_empleados', empleado.id)
    .order('Fecha', { ascending: false })
    .limit(200)
  if (errorBitacora) return NextResponse.json({ error: errorBitacora.message }, { status: 500 })
  return NextResponse.json(data)
}
