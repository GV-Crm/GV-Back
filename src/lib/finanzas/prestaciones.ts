import type { SupabaseClient } from '@supabase/supabase-js'
import { calcularVacaciones, diasGanados, diasDeVacaciones, PRIMA_VACACIONAL_MINIMA } from '@/lib/empleados/vacaciones'
import { DIAS_AGUINALDO } from '@/lib/finanzas/aguinaldo'

/*
 * Prestaciones de ley (LFT): PTU, finiquito y liquidación.
 * Los montos son brutos: no se descuenta ISR ni cuotas. Sirven para planear y revisar, no sustituyen
 * el recibo timbrado (CFDI) ni la asesoría del contador o abogado.
 */

/**
 * Salario mínimo general diario 2026 (fuera de la zona libre de la frontera norte). Solo se usa para el tope
 * de la prima de antigüedad (2 salarios mínimos). Actualízalo cada enero.
 */
export const SALARIO_MINIMO = 315.04
/** Días promedio de un mes (365 / 12): salario diario = sueldo mensual ÷ 30.4 (igual que el aguinaldo). */
const DIAS_POR_MES = 30.4
const UN_DIA_MS = 86_400_000

const redondear = (n: number) => Math.round(n * 100) / 100
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / UN_DIA_MS) + 1

export type OrigenSalario = 'datos' | 'sueldo' | null

/** Salario diario de cada trabajador: el de sus datos personales o, si no hay, su sueldo mensual ÷ 30.4. */
async function salariosDiarios(supabase: SupabaseClient) {
  const [datos, sueldos] = await Promise.all([
    supabase.from('DatosPersonales').select('id_empleados, SalarioDiario'),
    supabase.from('Sueldos').select('id_empleados, SueldoMensual'),
  ])
  if (datos.error) throw new Error(datos.error.message)
  if (sueldos.error) throw new Error(sueldos.error.message)
  const deDatos = new Map(
    datos.data.filter((d) => d.SalarioDiario !== null).map((d) => [d.id_empleados, Number(d.SalarioDiario)]),
  )
  const deSueldo = new Map(sueldos.data.map((s) => [s.id_empleados, redondear(Number(s.SueldoMensual) / DIAS_POR_MES)]))
  return (id: number): { salario: number | null; origen: OrigenSalario } =>
    deDatos.has(id)
      ? { salario: deDatos.get(id) as number, origen: 'datos' }
      : deSueldo.has(id)
        ? { salario: deSueldo.get(id) as number, origen: 'sueldo' }
        : { salario: null, origen: null }
}

async function datosEmpresa(supabase: SupabaseClient) {
  const { data, error } = await supabase.from('Empresa').select('PrimaVacacional').eq('id', 1).maybeSingle()
  if (error) throw new Error(error.message)
  return {
    prima: Number(data?.PrimaVacacional ?? PRIMA_VACACIONAL_MINIMA),
    salarioMinimo: SALARIO_MINIMO,
  }
}

// ---------------------------------------------------------------------------------------------------------
// PTU: reparto de utilidades (arts. 117 a 131 LFT, con la reforma de 2021).
//   - Se reparte el 10% de la utilidad fiscal: la mitad por días trabajados y la mitad por salarios del año.
//   - No participan quienes trabajaron menos de 60 días en el año (art. 127 VII) ni el director o gerente
//     general (art. 127 I): esos se quitan con `excluir`.
//   - Tope (art. 127 VIII): 3 meses de salario o el promedio de la PTU de los últimos 3 años, lo que le
//     convenga más al trabajador. Aquí se aplica el de 3 meses (90 días); el sobrante se reporta aparte.
//   - Las faltas injustificadas no cuentan como días trabajados; incapacidades, vacaciones y faltas
//     justificadas sí.
// ---------------------------------------------------------------------------------------------------------

export const DIAS_MINIMOS_PTU = 60
const DIAS_TOPE_PTU = 90

export type PtuTrabajador = {
  Uuid: string
  Nombre: string
  Area: string | null
  salarioDiario: number | null
  origen: OrigenSalario
  diasTrabajados: number
  faltas: number
  /** Por qué no participa (null si sí). */
  excluido: 'menos_de_60_dias' | 'sin_salario' | 'excluido' | null
  porDias: number
  porSalario: number
  /** Lo que le toca antes del tope. */
  calculado: number
  tope: number | null
  monto: number
}

export async function calcularPtu(supabase: SupabaseClient, anio: number, montoTotal: number, excluir: Set<string>, hoy: string) {
  const inicio = `${anio}-01-01`
  const fin = `${anio}-12-31` < hoy ? `${anio}-12-31` : hoy
  const [empleados, faltas, salarioDe] = await Promise.all([
    supabase.from('Empleados').select('id, Uuid, Nombre, Area, Ingreso').eq('Activo', true).order('Nombre'),
    supabase
      .from('Asistencias')
      .select('id_empleados')
      .is('HoraEntrada', null)
      .is('Justificacion', null)
      .gte('Fecha', inicio)
      .lte('Fecha', fin),
    salariosDiarios(supabase),
  ])
  if (empleados.error) throw new Error(empleados.error.message)
  if (faltas.error) throw new Error(faltas.error.message)
  const faltasPor = new Map<number, number>()
  for (const f of faltas.data) faltasPor.set(f.id_empleados, (faltasPor.get(f.id_empleados) ?? 0) + 1)

  const base = empleados.data.map((e) => {
    const desde = e.Ingreso && e.Ingreso > inicio ? e.Ingreso : inicio
    const calendario = desde > fin ? 0 : diasEntre(desde, fin)
    const numFaltas = faltasPor.get(e.id) ?? 0
    const diasTrabajados = Math.max(0, calendario - numFaltas)
    const { salario, origen } = salarioDe(e.id)
    const excluido: PtuTrabajador['excluido'] = excluir.has(e.Uuid)
      ? 'excluido'
      : diasTrabajados < DIAS_MINIMOS_PTU
        ? 'menos_de_60_dias'
        : salario === null
          ? 'sin_salario'
          : null
    return { e, diasTrabajados, numFaltas, salario, origen, excluido }
  })

  const participan = base.filter((b) => b.excluido === null)
  const sumaDias = participan.reduce((s, b) => s + b.diasTrabajados, 0)
  const sumaSalarios = participan.reduce((s, b) => s + (b.salario as number) * b.diasTrabajados, 0)
  const mitad = montoTotal / 2

  const detalle: PtuTrabajador[] = base.map(({ e, diasTrabajados, numFaltas, salario, origen, excluido }) => {
    const porDias = excluido || !sumaDias ? 0 : redondear((mitad * diasTrabajados) / sumaDias)
    const porSalario = excluido || !sumaSalarios ? 0 : redondear((mitad * (salario as number) * diasTrabajados) / sumaSalarios)
    const calculado = redondear(porDias + porSalario)
    const tope = salario === null ? null : redondear(salario * DIAS_TOPE_PTU)
    return {
      Uuid: e.Uuid,
      Nombre: e.Nombre,
      Area: e.Area,
      salarioDiario: salario,
      origen,
      diasTrabajados,
      faltas: numFaltas,
      excluido,
      porDias,
      porSalario,
      calculado,
      tope,
      monto: tope === null ? calculado : Math.min(calculado, tope),
    }
  })

  const repartido = redondear(detalle.reduce((s, d) => s + d.monto, 0))
  return {
    anio,
    desde: inicio,
    hasta: fin,
    montoTotal: redondear(montoTotal),
    repartido,
    sobrantePorTope: redondear(Math.max(0, montoTotal - repartido)),
    participantes: participan.length,
    detalle,
  }
}

// ---------------------------------------------------------------------------------------------------------
// Finiquito y liquidación.
//   Finiquito (siempre): salarios pendientes, aguinaldo proporcional (art. 87), vacaciones no tomadas y
//   proporcionales (arts. 76 y 79) con su prima vacacional (art. 80), y prima de antigüedad cuando aplica.
//   Prima de antigüedad (art. 162): 12 días por año con salario topado a 2 salarios mínimos (arts. 485 y 486).
//   Se paga si lo despiden (con o sin causa) o si renuncia con 15 años o más.
//   Liquidación (despido injustificado, art. 48 y 50): 3 meses (90 días) de salario integrado y, si se
//   pide, 20 días por año (art. 50 II, cuando el patrón no reinstala). Salarios caídos no se calculan.
// ---------------------------------------------------------------------------------------------------------

export type MotivoBaja = 'renuncia' | 'despido_justificado' | 'despido_injustificado'
export const MOTIVOS_BAJA: MotivoBaja[] = ['renuncia', 'despido_justificado', 'despido_injustificado']

export type ConceptoFiniquito = { concepto: string; detalle: string; monto: number; tipo: 'finiquito' | 'liquidacion' }

export async function calcularFiniquito(
  supabase: SupabaseClient,
  opciones: { uuid: string; fechaBaja: string; motivo: MotivoBaja; diasPendientes: number; veinteDiasPorAnio: boolean },
) {
  const { data: empleado, error } = await supabase
    .from('Empleados')
    .select('id, Uuid, Nombre, Area, Puesto, Ingreso')
    .eq('Uuid', opciones.uuid)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!empleado) return { error: 'No existe ese trabajador', status: 404 } as const
  if (!empleado.Ingreso)
    return { error: 'El trabajador no tiene fecha de ingreso: agrégala en Trabajadores', status: 409 } as const
  if (opciones.fechaBaja < empleado.Ingreso) {
    return { error: 'La fecha de baja no puede ser antes de su ingreso', status: 400 } as const
  }

  const [salarioDe, empresa, tomadas] = await Promise.all([
    salariosDiarios(supabase),
    datosEmpresa(supabase),
    supabase.from('Vacaciones').select('Dias, Desde').eq('id_empleados', empleado.id).lte('Desde', opciones.fechaBaja),
  ])
  if (tomadas.error) throw new Error(tomadas.error.message)
  const { salario, origen } = salarioDe(empleado.id)
  if (salario === null) {
    return {
      error: 'El trabajador no tiene salario: regístralo en Nómina general o en sus datos personales',
      status: 409,
    } as const
  }

  const vacaciones = calcularVacaciones(empleado.Ingreso, opciones.fechaBaja, empresa.prima)
  const { anios, meses, dias } = vacaciones.antiguedad
  const aniosDecimales = redondear(anios + meses / 12 + dias / 365)

  // Vacaciones: lo ganado por años cumplidos menos lo tomado, más lo proporcional del año en curso.
  const diasTomados = tomadas.data.reduce((s, v) => s + v.Dias, 0)
  const pendientesGanadas = Math.max(0, diasGanados(anios) - diasTomados)
  const diasVacaciones = redondear(pendientesGanadas + vacaciones.proporcionales)

  // Aguinaldo proporcional del año de la baja.
  const inicioAnio = `${opciones.fechaBaja.slice(0, 4)}-01-01`
  const diasDelAnio = diasEntre(empleado.Ingreso > inicioAnio ? empleado.Ingreso : inicioAnio, opciones.fechaBaja)
  const diasAguinaldo = redondear((DIAS_AGUINALDO * diasDelAnio) / 365)

  // Salario diario integrado (art. 84): salario + parte diaria de aguinaldo y prima vacacional.
  const factor = 1 + (DIAS_AGUINALDO + diasDeVacaciones(Math.max(1, anios + 1)) * (empresa.prima / 100)) / 365
  const integrado = redondear(salario * factor)

  const conceptos: ConceptoFiniquito[] = []
  const agregar = (concepto: string, detalle: string, monto: number, tipo: ConceptoFiniquito['tipo'] = 'finiquito') => {
    if (monto > 0) conceptos.push({ concepto, detalle, monto: redondear(monto), tipo })
  }
  const pesos = (n: number) => `$${n.toFixed(2)}`

  agregar('Salarios pendientes', `${opciones.diasPendientes} días × ${pesos(salario)}`, opciones.diasPendientes * salario)
  agregar('Aguinaldo proporcional', `${diasAguinaldo} días (${diasDelAnio} días trabajados en el año)`, diasAguinaldo * salario)
  agregar(
    'Vacaciones',
    `${diasVacaciones} días (${pendientesGanadas} pendientes + ${vacaciones.proporcionales} proporcionales)`,
    diasVacaciones * salario,
  )
  agregar('Prima vacacional', `${empresa.prima}% de las vacaciones`, diasVacaciones * salario * (empresa.prima / 100))

  const aplicaPrimaAntiguedad = opciones.motivo !== 'renuncia' || anios >= 15
  const salarioTopado = Math.min(salario, empresa.salarioMinimo * 2)
  if (aplicaPrimaAntiguedad) {
    agregar(
      'Prima de antigüedad',
      `12 días × ${aniosDecimales} años × ${pesos(salarioTopado)}${salarioTopado < salario ? ' (tope de 2 salarios mínimos)' : ''}`,
      12 * aniosDecimales * salarioTopado,
    )
  }

  if (opciones.motivo === 'despido_injustificado') {
    agregar('Indemnización constitucional', `90 días × ${pesos(integrado)} (salario integrado)`, 90 * integrado, 'liquidacion')
    if (opciones.veinteDiasPorAnio) {
      agregar(
        '20 días por año',
        `20 días × ${aniosDecimales} años × ${pesos(integrado)}`,
        20 * aniosDecimales * integrado,
        'liquidacion',
      )
    }
  }

  const suma = (tipo: ConceptoFiniquito['tipo']) =>
    redondear(conceptos.filter((c) => c.tipo === tipo).reduce((s, c) => s + c.monto, 0))
  return {
    trabajador: {
      Uuid: empleado.Uuid,
      Nombre: empleado.Nombre,
      Area: empleado.Area,
      Puesto: empleado.Puesto,
      Ingreso: empleado.Ingreso,
    },
    fechaBaja: opciones.fechaBaja,
    motivo: opciones.motivo,
    antiguedad: { anios, meses, dias, decimal: aniosDecimales },
    salarioDiario: salario,
    origenSalario: origen,
    salarioIntegrado: integrado,
    primaVacacional: empresa.prima,
    salarioMinimo: empresa.salarioMinimo,
    aplicaPrimaAntiguedad,
    conceptos,
    totalFiniquito: suma('finiquito'),
    totalLiquidacion: suma('liquidacion'),
    total: redondear(suma('finiquito') + suma('liquidacion')),
  }
}
