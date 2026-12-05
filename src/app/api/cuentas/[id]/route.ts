import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { motivoParaNoAsignarRol, motivoParaNoCambiarContrasena, motivoParaNoCambiarNombre } from '@/lib/permisos/limites'
import { listarRoles } from '@/lib/permisos/roles'

const MAX_ROL = 40
const MAX_NOMBRE = 80

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

/**
 * Cambia el nombre y/o el área (rol) de una cuenta. Body: `{ Nombre?, Rol? }` (al menos uno).
 * Igual que al crear una cuenta, si `Rol` no existe se crea (sin permisos).
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const acceso = await autorizar(req, 'gestionar', 'Permiso')
  if (acceso.respuesta) return acceso.respuesta

  const { id } = await params
  const body = await req.json().catch(() => null)
  const nombre = typeof body?.Nombre === 'string' ? body.Nombre.trim().replace(/\s+/g, ' ') : undefined
  const rolPedido = typeof body?.Rol === 'string' ? body.Rol.trim().replace(/\s+/g, ' ') : undefined
  if (nombre === undefined && rolPedido === undefined) return errorRespuesta('No hay nada que cambiar', 400)
  if (nombre !== undefined && !nombre) return errorRespuesta('El nombre es obligatorio', 400)
  if (nombre && nombre.length > MAX_NOMBRE) return errorRespuesta(`El nombre puede tener máximo ${MAX_NOMBRE} caracteres`, 400)

  const supabase = createAdminClient()
  const { data: cuenta, error: errorCuenta } = await supabase
    .from('Roles')
    .select('id, Nombre, Correo, Rol')
    .eq('id', id)
    .not('Correo', 'is', null)
    .maybeSingle()
  if (errorCuenta) return errorRespuesta(errorCuenta.message, 500)
  if (!cuenta) return errorRespuesta('No existe esa cuenta', 404)
  const actual = { Correo: cuenta.Correo, Rol: cuenta.Rol.trim() }

  const cambios: { Nombre?: string; Rol?: string } = {}

  if (nombre !== undefined && nombre !== (cuenta.Nombre ?? '').trim()) {
    const motivo = motivoParaNoCambiarNombre(acceso.perfil, actual)
    if (motivo) return errorRespuesta(motivo, 403)
    cambios.Nombre = nombre
  }

  if (rolPedido !== undefined) {
    // Un área que todavía no existe se crea, sin permisos: se le asignan en "Roles y permisos".
    const rolExistente = (await listarRoles()).find((r) => r.toLowerCase() === rolPedido.toLowerCase())
    const rol = rolExistente ?? rolPedido
    if (!rolExistente && (rol.length < 2 || rol.length > MAX_ROL)) {
      return errorRespuesta(`El nombre del área debe tener entre 2 y ${MAX_ROL} caracteres`, 400)
    }
    if (rol !== actual.Rol) {
      const motivo = motivoParaNoAsignarRol(acceso.perfil, actual, rol)
      if (motivo) return errorRespuesta(motivo, 403)
      cambios.Rol = rol
    }
  }

  // Sin cambios (mismo nombre y área) solo se vuelve a leer la cuenta.
  const { data, error } = await (Object.keys(cambios).length
    ? supabase.from('Roles').update(cambios).eq('id', id).select('id, Nombre, Correo, Rol, Avatar').single()
    : supabase.from('Roles').select('id, Nombre, Correo, Rol, Avatar').eq('id', id).single())
  if (error) return errorRespuesta(error.message, 500)

  const resultado = { ...data, Correo: data.Correo.trim(), Rol: data.Rol.trim() }
  return NextResponse.json({
    ...resultado,
    bloqueado: motivoParaNoAsignarRol(acceso.perfil, resultado, resultado.Rol),
    nombreBloqueado: motivoParaNoCambiarNombre(acceso.perfil, resultado),
    contrasenaBloqueada: acceso.ability.can('cambiar', 'Contrasena')
      ? motivoParaNoCambiarContrasena(acceso.perfil, resultado)
      : 'Tu rol no puede cambiar contraseñas',
  })
}
