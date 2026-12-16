import { NextResponse, type NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { autorizar, sinPermiso, type Perfil } from '@/lib/supabase/auth'

/*
 * Lo que comparten las rutas de Finanzas (contrapartes y movimientos).
 * Ver: "ver Finanzas", "editar Finanzas" o "registrar Finanzas". Registrar y cambiar: "registrar Finanzas".
 */

export const TIPOS_CONTRAPARTE = ['proveedor', 'cliente', 'externo'] as const
export type TipoContraparte = (typeof TIPOS_CONTRAPARTE)[number]

export const CATEGORIAS = ['nomina', 'nomina_externa', 'proveedor', 'cliente', 'apartado', 'otro'] as const
export type Categoria = (typeof CATEGORIAS)[number]

/** Si el dinero entra o sale según la categoría (null: se dice en cada movimiento). */
export const TIPO_DE_CATEGORIA: Record<Categoria, 'entrada' | 'salida' | null> = {
  nomina: 'salida',
  nomina_externa: 'salida',
  proveedor: 'salida',
  cliente: 'entrada',
  apartado: null,
  otro: null,
}

/** Qué tipo de contraparte lleva cada categoría (null: ninguna en particular). */
export const CONTRAPARTE_DE_CATEGORIA: Record<Categoria, TipoContraparte | null> = {
  nomina: null,
  nomina_externa: 'externo',
  proveedor: 'proveedor',
  cliente: 'cliente',
  apartado: null,
  otro: null,
}

export function errorRespuesta(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status })
}

/** Para leer: cualquiera de los permisos de Finanzas. */
export async function autorizarLectura(req: NextRequest): Promise<{ respuesta: NextResponse } | { perfil: Perfil }> {
  const acceso = await autorizar(req)
  if (acceso.respuesta) return { respuesta: acceso.respuesta }
  const { ability } = acceso
  if (ability.cannot('ver', 'Finanzas') && ability.cannot('editar', 'Finanzas') && ability.cannot('registrar', 'Finanzas')) {
    return { respuesta: sinPermiso() }
  }
  return { perfil: acceso.perfil }
}

/** Para registrar, cambiar o quitar: "registrar Finanzas". */
export async function autorizarEscritura(req: NextRequest): Promise<{ respuesta: NextResponse } | { perfil: Perfil }> {
  const acceso = await autorizar(req, 'registrar', 'Finanzas')
  if (acceso.respuesta) return { respuesta: acceso.respuesta }
  return { perfil: acceso.perfil }
}

/** Texto opcional recortado; null si viene vacío. Devuelve error si pasa del máximo. */
export function textoOpcional(valor: unknown, maximo: number, nombre: string): { valor: string | null } | { error: string } {
  if (valor === undefined || valor === null) return { valor: null }
  if (typeof valor !== 'string') return { error: `${nombre} debe ser texto` }
  const limpio = valor.trim()
  if (limpio.length > maximo) return { error: `${nombre} puede tener máximo ${maximo} caracteres` }
  return { valor: limpio || null }
}

/** Si la tabla todavía no existe (falta correr la migración de Finanzas). */
export const faltaMigracion = (mensaje: string) =>
  mensaje.includes("'public.Movimientos'") || mensaje.includes("'public.Contrapartes'")
export const MENSAJE_MIGRACION =
  'Falta correr la migración de Finanzas (supabase/migraciones/2026-12-08_finanzas_movimientos.sql)'

export const CAMPOS_CONTRAPARTE =
  'id, Tipo, Nombre, Oficio, Telefono, Correo, RFC, Nota, PagoSemanal, PagoMensual, PagoActualizadoEn, PagoActualizadoPor, Activo, CreadoEn, CreadoPor'

/** Los montos numeric pueden llegar como texto: se pasan a número (null si no hay). */
export const conPagoNumerico = <T extends { PagoSemanal: unknown; PagoMensual: unknown }>(c: T) => ({
  ...c,
  PagoSemanal: c.PagoSemanal === null ? null : Number(c.PagoSemanal),
  PagoMensual: c.PagoMensual === null ? null : Number(c.PagoMensual),
})

/** Lee y valida los campos de una contraparte (para alta y edición). */
export function leerContraparte(body: Record<string, unknown>) {
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : ''
  if (!nombre) return { error: 'Escribe el nombre' }
  if (nombre.length > 120) return { error: 'El nombre puede tener máximo 120 caracteres' }
  const campos: Record<string, string | null> = { Nombre: nombre }
  for (const [clave, columna, maximo, etiqueta] of [
    ['oficio', 'Oficio', 80, 'La profesión u oficio'],
    ['telefono', 'Telefono', 30, 'El teléfono'],
    ['correo', 'Correo', 120, 'El correo'],
    ['rfc', 'RFC', 13, 'El RFC'],
    ['nota', 'Nota', 300, 'La nota'],
  ] as const) {
    const leido = textoOpcional(body[clave], maximo, etiqueta)
    if ('error' in leido) return { error: leido.error }
    campos[columna] = columna === 'RFC' ? (leido.valor?.toUpperCase() ?? null) : leido.valor
  }
  return { campos }
}

export const CAMPOS_MOVIMIENTO =
  'id, Tipo, Categoria, Fecha, Monto, Concepto, Estado, RegistradoEn, RegistradoPor, id_contrapartes, id_creditos, id_apartados, Contrapartes(Nombre, Oficio)'

export type FilaMovimiento = Record<string, unknown> & {
  Monto: number | string
  Contrapartes: { Nombre: string; Oficio: string | null } | null
}

/** Monto como número y el nombre de la contraparte aplanado. */
export const aplanar = ({ Contrapartes, Monto, ...m }: FilaMovimiento) => ({
  ...m,
  Monto: Number(Monto),
  Contraparte: Contrapartes?.Nombre ?? null,
  Oficio: Contrapartes?.Oficio ?? null,
})

const redondear = (n: number) => Math.round(n * 100) / 100

/** Suma de los abonos (movimientos pagados) de cada crédito. */
export async function abonosPorCredito(supabase: SupabaseClient, ids: number[]) {
  const total = new Map<number, number>()
  if (!ids.length) return total
  const { data, error } = await supabase
    .from('Movimientos')
    .select('id_creditos, Monto')
    .in('id_creditos', ids)
    .eq('Estado', 'pagado')
  if (error) throw new Error(error.message)
  for (const m of data) total.set(m.id_creditos, redondear((total.get(m.id_creditos) ?? 0) + Number(m.Monto)))
  return total
}

/** Lo juntado en cada apartado: aportaciones (salidas) menos retiros (entradas). */
export async function acumuladoPorApartado(supabase: SupabaseClient, ids: number[]) {
  const total = new Map<number, number>()
  if (!ids.length) return total
  const { data, error } = await supabase
    .from('Movimientos')
    .select('id_apartados, Monto, Tipo')
    .in('id_apartados', ids)
    .eq('Estado', 'pagado')
  if (error) throw new Error(error.message)
  for (const m of data) {
    const signo = m.Tipo === 'salida' ? 1 : -1
    total.set(m.id_apartados, redondear((total.get(m.id_apartados) ?? 0) + signo * Number(m.Monto)))
  }
  return total
}
