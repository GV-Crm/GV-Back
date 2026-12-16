import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar } from '@/lib/supabase/auth'
import { registrarAcceso } from '@/lib/empleados/bitacora'
import { LlaveFaltanteError } from '@/lib/cifrado'
import {
  camposCambiados,
  DATOS_VACIOS,
  DuplicadoError,
  guardarDatosPersonales,
  leerDatosGuardados,
  leerDatosPersonales,
  motivoDeDuplicado,
} from '@/lib/empleados/datos-personales'

type Contexto = { params: Promise<{ uuid: string }> }

function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

async function idDelEmpleado(uuid: string): Promise<number | null> {
  const { data, error } = await createAdminClient().from('Empleados').select('id').eq('Uuid', uuid).maybeSingle()
  if (error) throw new Error(error.message)
  return data?.id ?? null
}

/** Datos personales de un trabajador (descifrados). Si todavía no se capturan, regresa todo vacío. Queda en la bitácora. */
export async function GET(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizar(req, 'gestionar', 'DatosPersonales')
  if (acceso.respuesta) return acceso.respuesta

  const id = await idDelEmpleado((await params).uuid)
  if (id === null) return errorRespuesta('No existe ese trabajador', 404)

  try {
    const datos = await leerDatosGuardados(id)
    await registrarAcceso(req, acceso.perfil, id, 'consulta')
    return NextResponse.json(datos ?? { ...DATOS_VACIOS, ActualizadoEn: null, ActualizadoPor: null })
  } catch (err) {
    if (err instanceof LlaveFaltanteError) return errorRespuesta(err.message, 500)
    throw err
  }
}

/** Guarda los datos personales completos (lo que no venga se borra). */
export async function PUT(req: NextRequest, { params }: Contexto) {
  const acceso = await autorizar(req, 'gestionar', 'DatosPersonales')
  if (acceso.respuesta) return acceso.respuesta

  const id = await idDelEmpleado((await params).uuid)
  if (id === null) return errorRespuesta('No existe ese trabajador', 404)

  const leido = leerDatosPersonales(await req.json().catch(() => null))
  if ('error' in leido) return errorRespuesta(leido.error, 400)

  const duplicado = await motivoDeDuplicado(leido.datos, id)
  if (duplicado) return errorRespuesta(duplicado, 409)

  try {
    const antes = await leerDatosGuardados(id)
    const guardado = await guardarDatosPersonales(id, leido.datos, acceso.perfil.correo)
    const campos = camposCambiados(antes, leido.datos)
    if (campos.length > 0) await registrarAcceso(req, acceso.perfil, id, antes ? 'cambio' : 'alta', { campos })
    return NextResponse.json(guardado)
  } catch (err) {
    if (err instanceof DuplicadoError) return errorRespuesta(err.message, 409)
    if (err instanceof LlaveFaltanteError) return errorRespuesta(err.message, 500)
    throw err
  }
}
