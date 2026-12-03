import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar, sinPermiso } from '@/lib/supabase/auth'
import { claveDeArea, limpiarNombreArea, listarAreas, MAX_NOMBRE_AREA } from '@/lib/empleados/areas'

/**
 * Cambia el nombre de un área. Body: `{ Nombre }`. Los trabajadores que la tienen (activos y de baja) pasan al nombre nuevo.
 * Requiere "gestionar Empleado" o "editar Empleado".
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta
  if (acceso.ability.cannot('gestionar', 'Empleado') && acceso.ability.cannot('editar', 'Empleado')) return sinPermiso()

  const { id } = await params
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: 'Id inválido' }, { status: 400 })

  const body = await req.json().catch(() => null)
  const nombre = limpiarNombreArea(body?.Nombre)
  if (!nombre || nombre.length > MAX_NOMBRE_AREA) {
    return NextResponse.json({ error: `Escribe el nombre del área (máximo ${MAX_NOMBRE_AREA} caracteres)` }, { status: 400 })
  }

  const supabase = createAdminClient()
  const { data: area, error } = await supabase.from('Areas').select('id, Nombre').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!area) return NextResponse.json({ error: 'No existe esa área' }, { status: 404 })

  const otra = (await listarAreas()).find((a) => a.id !== area.id && claveDeArea(a.Nombre) === claveDeArea(nombre))
  if (otra) return NextResponse.json({ error: `El área "${otra.Nombre}" ya existe` }, { status: 409 })

  if (area.Nombre !== nombre) {
    const { data: empleados, error: errorEmpleados } = await supabase.from('Empleados').select('id, Area')
    if (errorEmpleados) return NextResponse.json({ error: errorEmpleados.message }, { status: 500 })
    const ids = empleados.filter((e) => claveDeArea(e.Area ?? '') === claveDeArea(area.Nombre)).map((e) => e.id)

    const { error: errorArea } = await supabase.from('Areas').update({ Nombre: nombre }).eq('id', area.id)
    if (errorArea) return NextResponse.json({ error: errorArea.message }, { status: 500 })
    if (ids.length) {
      const { error: errorCambio } = await supabase.from('Empleados').update({ Area: nombre }).in('id', ids)
      if (errorCambio) return NextResponse.json({ error: errorCambio.message }, { status: 500 })
    }
  }
  return NextResponse.json({ id: area.id, Nombre: nombre, anterior: area.Nombre })
}

/** Quita un área del catálogo, solo si ningún trabajador (activo o de baja) la tiene. Requiere "gestionar Empleado". */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const acceso = await autorizar(req, 'gestionar', 'Empleado')
  if (acceso.respuesta) return acceso.respuesta

  const { id } = await params
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: 'Id inválido' }, { status: 400 })

  const supabase = createAdminClient()
  const { data: area, error } = await supabase.from('Areas').select('id, Nombre').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!area) return NextResponse.json({ error: 'No existe esa área' }, { status: 404 })

  const { data: empleados, error: errorEmpleados } = await supabase.from('Empleados').select('Area')
  if (errorEmpleados) return NextResponse.json({ error: errorEmpleados.message }, { status: 500 })
  const count = empleados.filter((e) => claveDeArea(e.Area ?? '') === claveDeArea(area.Nombre)).length
  if (count) {
    const quien = count === 1 ? '1 trabajador la tiene' : `${count} trabajadores la tienen`
    return NextResponse.json({ error: `No se puede quitar "${area.Nombre}": ${quien}. Cámbialos de área primero.` }, { status: 409 })
  }

  const { error: errorBorrado } = await supabase.from('Areas').delete().eq('id', id)
  if (errorBorrado) return NextResponse.json({ error: errorBorrado.message }, { status: 500 })
  return NextResponse.json({ id: area.id })
}
