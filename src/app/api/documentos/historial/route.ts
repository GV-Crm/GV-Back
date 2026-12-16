import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autorizar, sinPermiso } from '@/lib/supabase/auth'
import {
  buscarRegistro,
  errorRespuesta,
  leerReferencia,
  MAX_TEXTO,
  puedeEditar,
  registrarHistorial,
  usuarioDe,
} from '@/lib/documentos'

/*
 * Historial de un registro con archivo (incapacidad, vacaciones o falta justificada) y edición de su texto.
 * Referencia: `?tipo=&id=` o `?tipo=falta&uuid=&fecha=` (en PATCH, en el body).
 */

/** Los cambios del registro, del más reciente al más antiguo. Ver: "ver Asistencia". */
export async function GET(req: NextRequest) {
  const acceso = await autorizar(req, 'ver', 'Asistencia')
  if (acceso.respuesta) return acceso.respuesta

  const ref = leerReferencia(Object.fromEntries(req.nextUrl.searchParams.entries()))
  if ('error' in ref) return errorRespuesta(ref.error, 400)

  const supabase = createAdminClient()
  let idEmpleado: number
  let referencia: string
  if (ref.tipo === 'falta') {
    // La falta pudo dejar de estar justificada: el historial se busca por trabajador y fecha aunque ya no exista.
    const { data: empleado } = await supabase.from('Empleados').select('id').eq('Uuid', ref.uuid).maybeSingle()
    if (!empleado) return errorRespuesta('No existe ese trabajador', 404)
    idEmpleado = empleado.id
    referencia = ref.fecha
  } else {
    const tabla = ref.tipo === 'incapacidad' ? 'Incapacidades' : 'Vacaciones'
    const { data } = await supabase.from(tabla).select('id_empleados').eq('id', ref.id).maybeSingle()
    if (!data) return errorRespuesta('No existe ese registro', 404)
    idEmpleado = data.id_empleados
    referencia = String(ref.id)
  }

  const { data, error } = await supabase
    .from('HistorialRegistros')
    .select('id, Accion, Antes, Despues, Documento, Usuario, Fecha')
    .eq('Tipo', ref.tipo)
    .eq('id_empleados', idEmpleado)
    .eq('Referencia', referencia)
    .order('Fecha', { ascending: false })
    .order('id', { ascending: false })
  if (error) {
    if (error.message.includes('HistorialRegistros')) {
      return errorRespuesta('Falta crear el historial: corre supabase/migraciones/2026-12-16_historial_registros.sql', 500)
    }
    return errorRespuesta(error.message, 500)
  }
  return NextResponse.json(data)
}

/**
 * Edita el texto del registro: la nota de las vacaciones, la leyenda de la incapacidad o el motivo de la falta.
 * Body: la referencia más `{ texto }`. Requiere "editar" Vacaciones/Incapacidad/Falta. El motivo de una falta no puede
 * quedar vacío. Queda en el historial con el texto anterior.
 */
export async function PATCH(req: NextRequest) {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return acceso.respuesta

  const body = await req.json().catch(() => null)
  const ref = leerReferencia(body)
  if ('error' in ref) return errorRespuesta(ref.error, 400)
  if (!puedeEditar(acceso, ref.tipo)) return sinPermiso()

  const texto = typeof body?.texto === 'string' ? body.texto.trim() : ''
  if (ref.tipo === 'falta' && !texto) return errorRespuesta('Escribe el motivo de la justificación', 400)
  if (texto.length > MAX_TEXTO[ref.tipo]) return errorRespuesta(`Máximo ${MAX_TEXTO[ref.tipo]} caracteres`, 400)

  const registro = await buscarRegistro(ref)
  if ('error' in registro) return errorRespuesta(registro.error, registro.status)
  if ((registro.texto ?? '') === texto) return NextResponse.json({ texto: texto || null })

  const error = await registro.guardarTexto(texto)
  if (error) return errorRespuesta(error, 500)
  await registrarHistorial({
    tipo: ref.tipo,
    idEmpleado: registro.idEmpleado,
    referencia: registro.referencia,
    accion: 'edicion',
    antes: { texto: registro.texto },
    despues: { texto: texto || null },
    documento: registro.documento,
    usuario: usuarioDe(acceso),
  })
  return NextResponse.json({ texto: texto || null })
}
