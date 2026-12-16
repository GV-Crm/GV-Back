import { esFechaValida } from '@/lib/asistencias/calendario'
import { textoOpcional } from '@/lib/finanzas/comun'

/*
 * Datos de un apartado que se pueden escribir al crearlo o cambiarlo (además de nombre, meta y fecha límite):
 * a quién es, para qué es, cuánto se aparta por semana, desde cuándo y quiénes firman el documento.
 */

export const CAMPOS_APARTADO =
  'id, Nombre, Tipo, Meta, FechaLimite, Activo, CreadoEn, CreadoPor, Beneficiario, Descripcion, AporteSemanal, FechaInicio, Responsables'

export type Responsable = { Nombre: string; Cargo: string }

export const MAX_RESPONSABLES = 4

/** Los montos numeric pueden llegar como texto. */
export const conNumeros = <T extends { Meta: unknown; AporteSemanal: unknown }>(a: T) => ({
  ...a,
  Meta: a.Meta === null ? null : Number(a.Meta),
  AporteSemanal: a.AporteSemanal === null ? null : Number(a.AporteSemanal),
})

function leerResponsables(valor: unknown): { valor: Responsable[] } | { error: string } {
  if (!Array.isArray(valor)) return { error: 'Los responsables deben ser una lista' }
  if (valor.length > MAX_RESPONSABLES) return { error: `Máximo ${MAX_RESPONSABLES} responsables` }
  const lista: Responsable[] = []
  for (const r of valor) {
    const nombre = typeof r?.Nombre === 'string' ? r.Nombre.trim() : ''
    const cargo = typeof r?.Cargo === 'string' ? r.Cargo.trim() : ''
    if (!nombre && !cargo) continue
    if (!nombre) return { error: 'Escribe el nombre de cada responsable' }
    if (nombre.length > 120 || cargo.length > 80) return { error: 'El nombre o cargo del responsable es muy largo' }
    lista.push({ Nombre: nombre, Cargo: cargo })
  }
  return { valor: lista }
}

/**
 * Lee del body los campos extra: `{ beneficiario?, descripcion?, aporteSemanal?, fechaInicio?, responsables? }`.
 * Solo devuelve los que vienen (undefined = no se cambia; null o "" = se borra).
 */
export function leerCamposExtra(body: Record<string, unknown>): { cambios: Record<string, unknown> } | { error: string } {
  const cambios: Record<string, unknown> = {}
  if (body.beneficiario !== undefined) {
    const r = textoOpcional(body.beneficiario, 120, 'El beneficiario')
    if ('error' in r) return r
    cambios.Beneficiario = r.valor
  }
  if (body.descripcion !== undefined) {
    const r = textoOpcional(body.descripcion, 160, 'La descripción')
    if ('error' in r) return r
    cambios.Descripcion = r.valor
  }
  if (body.aporteSemanal !== undefined) {
    if (body.aporteSemanal === null || body.aporteSemanal === '') cambios.AporteSemanal = null
    else {
      const aporte = Number(body.aporteSemanal)
      if (!Number.isFinite(aporte) || aporte <= 0 || aporte > 999_999_999)
        return { error: 'El aporte por semana debe ser mayor a 0' }
      cambios.AporteSemanal = Math.round(aporte * 100) / 100
    }
  }
  if (body.fechaInicio !== undefined) {
    if (body.fechaInicio === null || body.fechaInicio === '') cambios.FechaInicio = null
    else if (!esFechaValida(String(body.fechaInicio))) return { error: 'La fecha de inicio no es válida' }
    else cambios.FechaInicio = body.fechaInicio
  }
  if (body.responsables !== undefined) {
    const r = leerResponsables(body.responsables)
    if ('error' in r) return r
    cambios.Responsables = r.valor
  }
  return { cambios }
}
