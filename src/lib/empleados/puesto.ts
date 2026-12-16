/** El puesto del trabajador (p. ej. "Gerente general", "Encargado"): texto libre de hasta 80 caracteres, opcional. */
export function leerPuesto(valor: unknown): { valor: string | null | undefined } | { error: string } {
  if (valor === undefined) return { valor: undefined }
  if (valor === null) return { valor: null }
  if (typeof valor !== 'string') return { error: 'El puesto debe ser texto' }
  const limpio = valor.trim().replace(/\s+/g, ' ')
  if (limpio.length > 80) return { error: 'El puesto puede tener máximo 80 caracteres' }
  return { valor: limpio || null }
}
