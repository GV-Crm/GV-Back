/** Tipos de contrato (LFT arts. 35-39). null = sin registrar. */
export const TIPOS_CONTRATO = ['indefinido', 'obra', 'temporal'] as const
export type TipoContrato = (typeof TIPOS_CONTRATO)[number]

/** Lee el tipo de contrato del body: undefined si no viene (no se cambia), null para quitarlo, o error. */
export function leerTipoContrato(valor: unknown): { valor: TipoContrato | null | undefined } | { error: string } {
  if (valor === undefined) return { valor: undefined }
  if (valor === null || valor === '') return { valor: null }
  if (TIPOS_CONTRATO.includes(valor as TipoContrato)) return { valor: valor as TipoContrato }
  return { error: 'El tipo de contrato debe ser indefinido, obra o temporal' }
}
