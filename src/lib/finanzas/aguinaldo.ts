import type { SupabaseClient } from '@supabase/supabase-js'

/*
 * Aguinaldo (art. 87 LFT): al menos 15 días de salario, a pagar antes del 20 de diciembre.
 * Quien no ha trabajado el año completo recibe la parte proporcional a los días trabajados.
 */

export const DIAS_AGUINALDO = 15
/** Días promedio de un mes (365 / 12): salario diario = sueldo mensual ÷ 30.4. */
const DIAS_POR_MES = 30.4

export type AguinaldoEmpleado = {
  Uuid: string
  Nombre: string
  /** Salario diario usado (de sus datos personales, o su sueldo mensual ÷ 30.4). null si no tiene ninguno. */
  salarioDiario: number | null
  /** De dónde salió el salario diario. */
  origen: 'datos' | 'sueldo' | null
  /** Días del año que le tocan (365 si trabajó todo el año). */
  diasTrabajados: number
  monto: number
}

const redondear = (n: number) => Math.round(n * 100) / 100

/** Cuánto aguinaldo le toca a cada trabajador activo en el año dado, y el total. */
export async function calcularAguinaldo(supabase: SupabaseClient, anio: number) {
  const [empleados, datos, sueldos] = await Promise.all([
    supabase.from('Empleados').select('id, Uuid, Nombre, Ingreso').eq('Activo', true).order('Nombre'),
    supabase.from('DatosPersonales').select('id_empleados, SalarioDiario'),
    supabase.from('Sueldos').select('id_empleados, SueldoMensual'),
  ])
  if (empleados.error) throw new Error(empleados.error.message)
  const salarioDatos = new Map((datos.data ?? []).map((d) => [d.id_empleados, d.SalarioDiario === null ? null : Number(d.SalarioDiario)]))
  const mensual = new Map((sueldos.data ?? []).map((s) => [s.id_empleados, Number(s.SueldoMensual)]))

  const inicioAnio = Date.UTC(anio, 0, 1)
  const finAnio = Date.UTC(anio, 11, 31)
  const diasAnio = Math.round((finAnio - inicioAnio) / 86_400_000) + 1

  const detalle: AguinaldoEmpleado[] = empleados.data.map((e) => {
    const deDatos = salarioDatos.get(e.id) ?? null
    const deSueldo = mensual.has(e.id) ? redondear((mensual.get(e.id) as number) / DIAS_POR_MES) : null
    const salarioDiario = deDatos ?? deSueldo
    const ingreso = e.Ingreso ? Date.parse(`${e.Ingreso}T00:00:00Z`) : inicioAnio
    const desde = Math.max(ingreso, inicioAnio)
    const diasTrabajados = desde > finAnio ? 0 : Math.round((finAnio - desde) / 86_400_000) + 1
    const monto = salarioDiario ? redondear((DIAS_AGUINALDO * salarioDiario * diasTrabajados) / diasAnio) : 0
    return {
      Uuid: e.Uuid,
      Nombre: e.Nombre,
      salarioDiario,
      origen: deDatos !== null ? 'datos' : deSueldo !== null ? 'sueldo' : null,
      diasTrabajados,
      monto,
    }
  })
  return {
    anio,
    total: redondear(detalle.reduce((s, d) => s + d.monto, 0)),
    sinSalario: detalle.filter((d) => d.salarioDiario === null).length,
    detalle,
  }
}
