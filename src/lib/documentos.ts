import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { esFechaValida } from '@/lib/asistencias/calendario'
import { createAdminClient } from '@/lib/supabase/admin'
import type { AppAbility } from '@/lib/permisos/ability'
import type { Accion, Recurso } from '@/lib/permisos/catalogo'

/*
 * Archivos de respaldo (PDF o foto) en el bucket privado "documentos":
 *   - incapacidad: el comprobante de la incapacidad (tabla Incapacidades, por id).
 *   - vacaciones:  el oficio de vacaciones (tabla Vacaciones, por id).
 *   - falta:       lo que justifica una falta (filas de Asistencias de ese trabajador y esa fecha).
 * El archivo se sube directo del navegador a Storage con una liga firmada (no pasa por Vercel, que limita el tamaño)
 * y después se guarda su ruta en la columna "Documento" del registro.
 * Los archivos anteriores no se borran: cada cambio queda en HistorialRegistros con la ruta del archivo de ese momento.
 *
 * Permisos (por rol):
 *   - Adjuntar un archivo a un registro que no tiene: el de darlo de alta (gestionar/justificar) o el de editarlo.
 *   - Cambiar o quitar el archivo, o editar el texto (nota, leyenda o motivo): "editar" Incapacidad/Vacaciones/Falta.
 */

export const BUCKET_DOCUMENTOS = 'documentos'
export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024
export const TIPOS_ARCHIVO: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

export type TipoDocumento = 'incapacidad' | 'vacaciones' | 'falta'

/** Permiso con el que se da de alta cada tipo de registro (por rol, como el resto). */
const PERMISO_ALTA: Record<TipoDocumento, [Accion, Recurso]> = {
  incapacidad: ['gestionar', 'Incapacidad'],
  vacaciones: ['gestionar', 'Vacaciones'],
  falta: ['justificar', 'Falta'],
}
const RECURSO: Record<TipoDocumento, Recurso> = { incapacidad: 'Incapacidad', vacaciones: 'Vacaciones', falta: 'Falta' }

/** Cambiar o quitar el archivo y editar el texto de un registro ya guardado. */
export function puedeEditar(acceso: { ability: AppAbility }, tipo: TipoDocumento) {
  return acceso.ability.can('editar', RECURSO[tipo])
}

export const errorRespuesta = (mensaje: string, status: number) => NextResponse.json({ error: mensaje }, { status })

/** Adjuntar un archivo (el registro todavía no tiene). */
export function puedeEscribir(acceso: { ability: AppAbility }, tipo: TipoDocumento) {
  const [accion, recurso] = PERMISO_ALTA[tipo]
  return acceso.ability.can(accion, recurso) || puedeEditar(acceso, tipo)
}

/** El registro al que va el archivo: `{ tipo, id }` para incapacidad/vacaciones o `{ tipo: 'falta', uuid, fecha }`. */
export type Referencia = { tipo: 'incapacidad' | 'vacaciones'; id: number } | { tipo: 'falta'; uuid: string; fecha: string }

export function leerReferencia(datos: Record<string, unknown> | null): Referencia | { error: string } {
  const tipo = datos?.tipo
  if (tipo === 'incapacidad' || tipo === 'vacaciones') {
    const id = Number(datos?.id)
    if (!Number.isInteger(id) || id <= 0) return { error: 'Falta el id del registro' }
    return { tipo, id }
  }
  if (tipo === 'falta') {
    const uuid = typeof datos?.uuid === 'string' ? datos.uuid : ''
    const fecha = typeof datos?.fecha === 'string' ? datos.fecha : ''
    if (!uuid || !esFechaValida(fecha)) return { error: 'Falta el trabajador o la fecha' }
    return { tipo, uuid, fecha }
  }
  return { error: 'El tipo debe ser incapacidad, vacaciones o falta' }
}

/**
 * Busca el registro y su archivo actual. Para una falta son las filas de Asistencias de ese día con la falta
 * justificada (sin justificación no hay a qué adjuntarlo).
 */
export type Registro = {
  carpeta: string
  documento: string | null
  /** Para el historial. */
  idEmpleado: number
  referencia: string
  /** Nota (vacaciones), leyenda (incapacidad) o motivo (falta). */
  texto: string | null
  guardar: (ruta: string | null) => Promise<string | null>
  guardarTexto: (texto: string) => Promise<string | null>
}

export async function buscarRegistro(ref: Referencia): Promise<Registro | { error: string; status: number }> {
  const supabase = createAdminClient()
  if (ref.tipo === 'falta') {
    const { data: empleado } = await supabase.from('Empleados').select('id').eq('Uuid', ref.uuid).maybeSingle()
    if (!empleado) return { error: 'No existe ese trabajador', status: 404 }
    const { data: filas, error } = await supabase
      .from('Asistencias')
      .select('id, Documento, Justificacion')
      .eq('id_empleados', empleado.id)
      .eq('Fecha', ref.fecha)
      .not('Justificacion', 'is', null)
    if (error) return { error: error.message, status: 500 }
    if (!filas?.length) return { error: 'Primero justifica la falta de ese día', status: 409 }
    return {
      carpeta: `falta/${empleado.id}/${ref.fecha}`,
      documento: filas.find((f) => f.Documento)?.Documento ?? null,
      idEmpleado: empleado.id,
      referencia: ref.fecha,
      texto: filas.find((f) => f.Justificacion)?.Justificacion ?? null,
      guardarTexto: async (texto) => {
        const { error: e } = await supabase
          .from('Asistencias')
          .update({ Justificacion: texto })
          .in(
            'id',
            filas.map((f) => f.id),
          )
        return e?.message ?? null
      },
      guardar: async (ruta) => {
        const { error: e } = await supabase
          .from('Asistencias')
          .update({ Documento: ruta })
          .in(
            'id',
            filas.map((f) => f.id),
          )
        return e?.message ?? null
      },
    }
  }
  const tabla = ref.tipo === 'incapacidad' ? 'Incapacidades' : 'Vacaciones'
  const { data, error } = await supabase.from(tabla).select('id, id_empleados, Documento, Nota').eq('id', ref.id).maybeSingle()
  if (error) return { error: error.message, status: 500 }
  if (!data) return { error: 'No existe ese registro', status: 404 }
  return {
    carpeta: `${ref.tipo}/${data.id_empleados}/${data.id}`,
    documento: data.Documento,
    idEmpleado: data.id_empleados,
    referencia: String(data.id),
    texto: data.Nota,
    guardarTexto: async (texto) => {
      const { error: e } = await supabase
        .from(tabla)
        .update({ Nota: texto || null })
        .eq('id', ref.id)
      return e?.message ?? null
    },
    guardar: async (ruta) => {
      const { error: e } = await supabase.from(tabla).update({ Documento: ruta }).eq('id', ref.id)
      return e?.message ?? null
    },
  }
}

/** Ruta nueva (única) para un archivo de ese registro. */
export const rutaNueva = (carpeta: string, mime: string) => `${carpeta}/${randomUUID()}.${TIPOS_ARCHIVO[mime]}`

/**
 * Liga temporal (10 min) a un archivo del bucket. Con `descargar` (el nombre que se quiere, sin extensión) el navegador
 * lo descarga con ese nombre en vez de abrirlo; la extensión sale de la ruta guardada.
 */
export async function ligaDeArchivo(ruta: string, descargar: string | null) {
  const extension = ruta.split('.').pop() ?? ''
  const nombre = descargar
    ?.normalize('NFC')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
  const { data, error } = await createAdminClient()
    .storage.from(BUCKET_DOCUMENTOS)
    .createSignedUrl(ruta, 600, descargar !== null ? { download: nombre ? `${nombre}.${extension}` : true } : undefined)
  return error ? { error: error.message } : { url: data.signedUrl }
}

export async function borrarDocumento(ruta: string | null) {
  if (ruta) await createAdminClient().storage.from(BUCKET_DOCUMENTOS).remove([ruta])
}

/** Máximo de caracteres del texto de cada tipo (los mismos que al darlo de alta). */
export const MAX_TEXTO: Record<TipoDocumento, number> = { incapacidad: 500, vacaciones: 300, falta: 300 }

export type AccionHistorial = 'alta' | 'edicion' | 'archivo' | 'archivo_quitado' | 'baja'

/**
 * Guarda un cambio en HistorialRegistros. Si falla (p. ej. falta la migración) no detiene la operación: solo lo avisa
 * en el log.
 */
export async function registrarHistorial(cambio: {
  tipo: TipoDocumento
  idEmpleado: number
  referencia: string | number
  accion: AccionHistorial
  antes?: Record<string, unknown> | null
  despues?: Record<string, unknown> | null
  documento?: string | null
  usuario: string | null
}) {
  const { error } = await createAdminClient()
    .from('HistorialRegistros')
    .insert({
      Tipo: cambio.tipo,
      id_empleados: cambio.idEmpleado,
      Referencia: String(cambio.referencia),
      Accion: cambio.accion,
      Antes: cambio.antes ?? null,
      Despues: cambio.despues ?? null,
      Documento: cambio.documento ?? null,
      Usuario: cambio.usuario,
    })
  if (error) console.error('No se pudo guardar el historial:', error.message)
}

/** Quién hizo el cambio, como se guarda en el historial. */
export const usuarioDe = (acceso: { perfil: { nombre?: string | null; correo: string } }) => acceso.perfil.nombre ?? acceso.perfil.correo
