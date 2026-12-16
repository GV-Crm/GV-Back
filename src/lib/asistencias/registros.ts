import { createAdminClient } from '@/lib/supabase/admin'
import {
  fechaDeJornada,
  filtroAsistenciasDelRango,
  ventanaUtc,
  type Asistencia,
  type ChecadaManual,
  type MarcaChecador,
  type PeriodoIncapacidad,
  type PeriodoVacaciones,
  type PermisoSalida,
} from './calendario'
import type { HorarioDia, VersionHorario } from './jornada'

const TAMANO_PAGINA = 1000

type Pagina<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** PostgREST devuelve como máximo 1000 filas por consulta: pide páginas hasta traerlas todas. */
async function todasLasFilas<T>(pedirPagina: (desde: number, hasta: number) => Pagina<T>): Promise<T[]> {
  const filas: T[] = []
  for (let inicio = 0; ; inicio += TAMANO_PAGINA) {
    const { data, error } = await pedirPagina(inicio, inicio + TAMANO_PAGINA - 1)
    if (error) throw new Error(error.message)
    filas.push(...(data ?? []))
    if (!data || data.length < TAMANO_PAGINA) return filas
  }
}

/** Registros de Asistencias del rango (con su Estado). `idEmpleado` limita a un trabajador. */
export function cargarAsistencias(desde: string, hasta: string, idEmpleado?: number): Promise<Asistencia[]> {
  return todasLasFilas<Asistencia>((inicio, fin) => {
    let consulta = createAdminClient()
      .from('Asistencias')
      .select('*, Estado:EstadosAsistencia(id, Motivo)')
      .or(filtroAsistenciasDelRango(desde, hasta))
    if (idEmpleado !== undefined) consulta = consulta.eq('id_empleados', idEmpleado)
    return consulta.order('id').range(inicio, fin)
  })
}

/** Periodos de vacaciones que tocan el rango. `idEmpleado` limita a un trabajador. */
export function cargarVacaciones(desde: string, hasta: string, idEmpleado?: number): Promise<PeriodoVacaciones[]> {
  return todasLasFilas<PeriodoVacaciones>((inicio, fin) => {
    let consulta = createAdminClient()
      .from('Vacaciones')
      .select('id, id_empleados, Desde, Hasta, Fechas, Dias, Nota, Documento')
      .lte('Desde', hasta)
      .gte('Hasta', desde)
    if (idEmpleado !== undefined) consulta = consulta.eq('id_empleados', idEmpleado)
    return consulta.order('Desde').range(inicio, fin)
  })
}

/** Incapacidades que tocan el rango. `idEmpleado` limita a un trabajador. */
export async function cargarIncapacidades(desde: string, hasta: string, idEmpleado?: number): Promise<PeriodoIncapacidad[]> {
  try {
    return await todasLasFilas<PeriodoIncapacidad>((inicio, fin) => {
      let consulta = createAdminClient()
        .from('Incapacidades')
        .select('id, id_empleados, Desde, Hasta, Fechas, Dias, Nota, Documento')
        .lte('Desde', hasta)
        .gte('Hasta', desde)
      if (idEmpleado !== undefined) consulta = consulta.eq('id_empleados', idEmpleado)
      return consulta.order('Desde').range(inicio, fin)
    })
  } catch (error) {
    // Si todavía no se corre la migración 2026-12-03_incapacidades.sql, el calendario funciona igual, sin incapacidades.
    if (error instanceof Error && error.message.includes("'public.Incapacidades'")) {
      console.warn('Falta la tabla Incapacidades: corre supabase/migraciones/2026-12-03_incapacidades.sql')
      return []
    }
    throw error
  }
}

/** Periodos (de vacaciones o de incapacidad) agrupados por trabajador. */
export function agruparPorEmpleado<T extends { id_empleados: number }>(periodos: T[]): Map<number, T[]> {
  const grupos = new Map<number, T[]>()
  for (const p of periodos) grupos.set(p.id_empleados, [...(grupos.get(p.id_empleados) ?? []), p])
  return grupos
}

/** Periodos de vacaciones agrupados por trabajador. */
export const agruparVacacionesPorEmpleado = agruparPorEmpleado<PeriodoVacaciones>

/** Permisos de salida del rango. `idEmpleado` limita a un trabajador. */
export async function cargarPermisosSalida(desde: string, hasta: string, idEmpleado?: number): Promise<PermisoSalida[]> {
  try {
    return await todasLasFilas<PermisoSalida>((inicio, fin) => {
      let consulta = createAdminClient()
        .from('PermisosSalida')
        .select('id, id_empleados, Fecha, AutorizadoEn, VenceEn, Motivo, AutorizadoPor')
        .gte('Fecha', desde)
        .lte('Fecha', hasta)
      if (idEmpleado !== undefined) consulta = consulta.eq('id_empleados', idEmpleado)
      return consulta.order('id').range(inicio, fin)
    })
  } catch (error) {
    // Si todavía no se corre la migración 2026-10-22_permisos_salida.sql, el calendario funciona igual, sin permisos.
    if (error instanceof Error && error.message.includes("'public.PermisosSalida'")) {
      console.warn('Falta la tabla PermisosSalida: corre supabase/migraciones/2026-10-22_permisos_salida.sql')
      return []
    }
    throw error
  }
}

/** Permisos de salida agrupados por "idEmpleado|fecha". */
export function agruparPermisosPorEmpleadoYDia(permisos: PermisoSalida[]): Map<string, PermisoSalida[]> {
  const grupos = new Map<string, PermisoSalida[]>()
  for (const p of permisos) {
    const clave = `${p.id_empleados}|${p.Fecha}`
    grupos.set(clave, [...(grupos.get(clave) ?? []), p])
  }
  return grupos
}

/** Checadas a mano del rango (por día de México). `idEmpleado` limita a un trabajador. */
export async function cargarChecadasManuales(desde: string, hasta: string, idEmpleado?: number): Promise<ChecadaManual[]> {
  const { inicio, fin } = ventanaUtc(desde, hasta)
  try {
    const filas = await todasLasFilas<ChecadaManual>((desdeFila, hastaFila) => {
      let consulta = createAdminClient()
        .from('ChecadasManuales')
        .select('id, id_empleados, FechaHora, Tipo, Motivo, RegistradoPor, RegistradoEn')
        .gte('FechaHora', inicio)
        .lt('FechaHora', fin)
      if (idEmpleado !== undefined) consulta = consulta.eq('id_empleados', idEmpleado)
      return consulta.order('FechaHora').range(desdeFila, hastaFila)
    })
    // La ventana UTC es holgada: se dejan solo las del rango (por día de trabajo: las de madrugada van al día anterior).
    return filas.filter((c) => {
      const fecha = fechaDeJornada(c.FechaHora)
      return fecha >= desde && fecha <= hasta
    })
  } catch (error) {
    // Si todavía no se corre la migración 2026-12-03_checadas_manuales.sql, el calendario funciona igual, sin ellas.
    if (error instanceof Error && error.message.includes("'public.ChecadasManuales'")) {
      console.warn('Falta la tabla ChecadasManuales: corre supabase/migraciones/2026-12-03_checadas_manuales.sql')
      return []
    }
    throw error
  }
}

/** Checadas a mano agrupadas por "idEmpleado|día de trabajo" (las de madrugada van al día anterior). */
export function agruparChecadasPorEmpleadoYDia(checadas: ChecadaManual[]): Map<string, ChecadaManual[]> {
  const grupos = new Map<string, ChecadaManual[]>()
  for (const c of checadas) {
    const clave = `${c.id_empleados}|${fechaDeJornada(c.FechaHora)}`
    grupos.set(clave, [...(grupos.get(clave) ?? []), c])
  }
  return grupos
}

/** Marcas del checador del rango de los trabajadores con esos PinChecador. */
export function cargarMarcas(desde: string, hasta: string, pines: number[]): Promise<MarcaChecador[]> {
  if (pines.length === 0) return Promise.resolve([])
  const { inicio, fin } = ventanaUtc(desde, hasta)
  return todasLasFilas<MarcaChecador>((desdeFila, hastaFila) =>
    createAdminClient()
      .from('MarcasChecador')
      .select('PIN, FechaHora')
      .in('PIN', pines.map(String))
      .gte('FechaHora', inicio)
      .lt('FechaHora', fin)
      .order('id')
      .range(desdeFila, hastaFila),
  )
}

type FilaHorario = { id_empleados: number; VigenteDesde: string; DiaSemana: number; Entrada: string | null; Salida: string | null }

/** "08:00:00" → 480 */
const minutosDeHora = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5))

/**
 * Las versiones de horario de cada trabajador (ordenadas por fecha), por id de empleado.
 * `idEmpleado` limita a uno. Si la tabla todavía no existe (falta su migración), todos usan el horario general.
 */
export async function cargarHorarios(idEmpleado?: number): Promise<Map<number, VersionHorario[]>> {
  let filas: FilaHorario[]
  try {
    filas = await todasLasFilas<FilaHorario>((inicio, fin) => {
      let consulta = createAdminClient()
        .from('HorariosEmpleado')
        .select('id_empleados, VigenteDesde, DiaSemana, Entrada, Salida')
      if (idEmpleado !== undefined) consulta = consulta.eq('id_empleados', idEmpleado)
      return consulta.order('id_empleados').order('VigenteDesde').order('DiaSemana').range(inicio, fin)
    })
  } catch (err) {
    if (err instanceof Error && err.message.includes('public.HorariosEmpleado')) return new Map()
    throw err
  }

  const porEmpleado = new Map<number, VersionHorario[]>()
  for (const f of filas) {
    const versiones = porEmpleado.get(f.id_empleados) ?? []
    let version = versiones.at(-1)
    if (!version || version.vigenteDesde !== f.VigenteDesde) {
      version = { vigenteDesde: f.VigenteDesde, dias: Array<HorarioDia>(7).fill(null) }
      versiones.push(version)
      porEmpleado.set(f.id_empleados, versiones)
    }
    version.dias[f.DiaSemana] = f.Entrada && f.Salida ? { entrada: minutosDeHora(f.Entrada), salida: minutosDeHora(f.Salida) } : null
  }
  return porEmpleado
}
