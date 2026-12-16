/*
 * Días de descanso obligatorio de la Ley Federal del Trabajo (art. 74). No cuentan como días de vacaciones.
 * Fechas en formato YYYY-MM-DD. La jornada electoral (fracción IX) no tiene fecha fija y no se incluye.
 * El front tiene una copia de este archivo (GV-Front-End/src/modules/asistencias/festivos.ts): cámbialos juntos.
 */

/** Día del mes del `n`-ésimo lunes (n = 1, 2, 3...) de ese mes. */
function enesimoLunes(anio: number, mes: number, n: number): number {
  const diaSemanaDel1 = new Date(Date.UTC(anio, mes - 1, 1)).getUTCDay()
  const primerLunes = 1 + ((8 - diaSemanaDel1) % 7)
  return primerLunes + 7 * (n - 1)
}

/** El nombre del día festivo oficial de esa fecha, o null si no es festivo. */
export function festivo(fecha: string): string | null {
  const [anio, mes, dia] = fecha.split('-').map(Number)
  if (mes === 1 && dia === 1) return 'Año Nuevo'
  if (mes === 2 && dia === enesimoLunes(anio, 2, 1)) return 'Día de la Constitución'
  if (mes === 3 && dia === enesimoLunes(anio, 3, 3)) return 'Natalicio de Benito Juárez'
  if (mes === 5 && dia === 1) return 'Día del Trabajo'
  if (mes === 9 && dia === 16) return 'Día de la Independencia'
  // Cada seis años, cuando toma posesión el nuevo Presidente (2024, 2030...).
  if (mes === 10 && dia === 1 && anio >= 2024 && (anio - 2024) % 6 === 0) return 'Transmisión del Poder Ejecutivo'
  if (mes === 11 && dia === enesimoLunes(anio, 11, 3)) return 'Día de la Revolución'
  if (mes === 12 && dia === 25) return 'Navidad'
  return null
}
