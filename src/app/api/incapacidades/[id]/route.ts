import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { registrarHistorial, usuarioDe } from '@/lib/documentos'

/**
 * Quita una incapacidad (p. ej. se registró por error). Requiere "gestionar Incapacidad".
 * Esos días vuelven a evaluarse normal: si no checó, cuentan como falta.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const acceso = await autorizar(req, 'gestionar', 'Incapacidad')
  if (acceso.respuesta) return acceso.respuesta

  const { id } = await params
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: 'Id inválido' }, { status: 400 })

  const { data, error } = await createAdminClient().from('Incapacidades').delete().eq('id', id).select('id, id_empleados, Desde, Hasta, Dias, Nota, Documento').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'No existe esa incapacidad' }, { status: 404 })
  // El archivo no se borra: queda en el historial.
  await registrarHistorial({
    tipo: 'incapacidad',
    idEmpleado: data.id_empleados,
    referencia: data.id,
    accion: 'baja',
    antes: { desde: data.Desde, hasta: data.Hasta, dias: data.Dias, texto: data.Nota, documento: data.Documento },
    documento: data.Documento,
    usuario: usuarioDe(acceso),
  })
  return NextResponse.json({ id: data.id })
}
