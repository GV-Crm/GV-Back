import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar, sinPermiso } from '@/lib/supabase/auth'
import {
  BUCKET_DOCUMENTOS,
  buscarRegistro,
  errorRespuesta,
  leerReferencia,
  ligaDeArchivo,
  puedeEditar,
  puedeEscribir,
  registrarHistorial,
  usuarioDe,
} from '@/lib/documentos'

const parametros = (req: NextRequest) => Object.fromEntries(req.nextUrl.searchParams.entries())

/**
 * Liga temporal (10 min) para ver o descargar el archivo. `?tipo=&id=` o `?tipo=falta&uuid=&fecha=`.
 * Con `&ruta=` abre un archivo anterior del mismo registro (los que salen en su historial).
 * Con `&descargar=<nombre>` la liga descarga el archivo con ese nombre en vez de abrirlo.
 */
export async function GET(req: NextRequest) {
  const acceso = await autorizar(req, 'ver', 'Asistencia')
  if (acceso.respuesta) return acceso.respuesta

  const ref = leerReferencia(parametros(req))
  if ('error' in ref) return errorRespuesta(ref.error, 400)
  const registro = await buscarRegistro(ref)
  if ('error' in registro) return errorRespuesta(registro.error, registro.status)
  const pedida = req.nextUrl.searchParams.get('ruta')
  if (pedida && (!pedida.startsWith(`${registro.carpeta}/`) || pedida.includes('..'))) return errorRespuesta('Archivo no válido', 400)
  const ruta = pedida || registro.documento
  if (!ruta) return errorRespuesta('Ese registro no tiene archivo', 404)

  const liga = await ligaDeArchivo(ruta, req.nextUrl.searchParams.get('descargar'))
  if ('error' in liga) return errorRespuesta(liga.error ?? 'No se pudo crear la liga', 500)
  return NextResponse.json({ url: liga.url })
}

/**
 * Paso 2 de subir un archivo: lo asigna al registro. El que tenía antes no se borra: queda en el historial.
 * Body: la misma referencia que en /api/documentos/subida, más `{ ruta }` que devolvió ese paso.
 * Cambiar un archivo que ya existe requiere el permiso de editar ese tipo de registro.
 */
export async function PUT(req: NextRequest) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta

  const body = await req.json().catch(() => null)
  const ref = leerReferencia(body)
  if ('error' in ref) return errorRespuesta(ref.error, 400)
  if (!puedeEscribir(acceso, ref.tipo)) return sinPermiso()

  const registro = await buscarRegistro(ref)
  if ('error' in registro) return errorRespuesta(registro.error, registro.status)
  if (registro.documento && !puedeEditar(acceso, ref.tipo)) return sinPermiso()

  // La ruta tiene que ser de la carpeta de este registro y el archivo ya debe estar subido.
  const ruta = typeof body?.ruta === 'string' ? body.ruta : ''
  if (!ruta.startsWith(`${registro.carpeta}/`) || ruta.includes('..')) return errorRespuesta('Archivo no válido', 400)
  const nombre = ruta.slice(registro.carpeta.length + 1)
  const { data: existe } = await createAdminClient().storage.from(BUCKET_DOCUMENTOS).list(registro.carpeta, { search: nombre })
  if (!existe?.some((f) => f.name === nombre)) return errorRespuesta('El archivo no se terminó de subir', 400)

  const error = await registro.guardar(ruta)
  if (error) return errorRespuesta(error, 500)
  await registrarHistorial({
    tipo: ref.tipo,
    idEmpleado: registro.idEmpleado,
    referencia: registro.referencia,
    accion: 'archivo',
    antes: { documento: registro.documento },
    despues: { documento: ruta },
    documento: ruta,
    usuario: usuarioDe(acceso),
  })
  return NextResponse.json({ ruta })
}

/**
 * Quita el archivo del registro (no se borra: queda en el historial). `?tipo=&id=` o `?tipo=falta&uuid=&fecha=`.
 * Requiere el permiso de editar ese tipo de registro.
 */
export async function DELETE(req: NextRequest) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta

  const ref = leerReferencia(parametros(req))
  if ('error' in ref) return errorRespuesta(ref.error, 400)
  if (!puedeEditar(acceso, ref.tipo)) return sinPermiso()

  const registro = await buscarRegistro(ref)
  if ('error' in registro) return errorRespuesta(registro.error, registro.status)
  if (!registro.documento) return new NextResponse(null, { status: 204 })
  const error = await registro.guardar(null)
  if (error) return errorRespuesta(error, 500)
  await registrarHistorial({
    tipo: ref.tipo,
    idEmpleado: registro.idEmpleado,
    referencia: registro.referencia,
    accion: 'archivo_quitado',
    antes: { documento: registro.documento },
    despues: { documento: null },
    documento: registro.documento,
    usuario: usuarioDe(acceso),
  })
  return new NextResponse(null, { status: 204 })
}
