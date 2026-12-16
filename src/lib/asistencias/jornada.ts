import {
  esFaltaRegistrada,
  instanteLocal,
  ID_ESTADO_FALTA,
  ID_ESTADO_FALTA_JUSTIFICADA,
  rangoDeFechas,
  ZONA_HORARIA,
  type Asistencia,
  type EstadoDia,
  type PeriodoIncapacidad,
  type PeriodoVacaciones,
  type PermisoSalida,
} from './calendario'

/** Minutos que tiene para checar su salida después de que se le da el permiso. */
export const MINUTOS_PERMISO_SALIDA = 10

/*
 * Reglas del horario de trabajo.
 *
 * Cada trabajador tiene su horario por día de la semana (tabla HorariosEmpleado, con la fecha desde la que aplica).
 * Si no tiene uno, se usa el horario general:
 *
 *   Lunes a viernes: 8:00 a 18:00.   Sábado: 8:00 a 14:00.   Domingo: descanso.
 *
 * Todo se cuenta desde SU hora de entrada y de salida (con el general: 8:00 y 18:00):
 *   - Entrada:   se registra desde 1 h antes de su hora de entrada. Las checadas de antes no cuentan (quedan en
 *                `ignoradas`): la entrada es la primera a partir de 1 h antes.
 *   - Retardo:   la entrada es más de 15 min después de su hora de entrada.
 *   - Falta:     la entrada es más de 30 min después de su hora de entrada (aunque haya trabajado), o un día
 *                laboral sin registros.
 *   - Checadas de más: el reconocimiento facial a veces marca varias veces. No se cuenta por posición, sino por hora:
 *       · Entrada: la PRIMERA del día (las que siguen en los 10 min siguientes son la misma).
 *       · Salida: la ÚLTIMA de su jornada normal. Si no checó a partir de su hora de salida, su última checada.
 *         Si checó a partir de su hora, la primera de esas (o una hasta 10 min antes, si después abrió y cerró el extra).
 *       · Las de en medio no cuentan (quedan en `ignoradas`).
 *   - Horas extra: después de su salida, una checada (a partir de su hora de salida, sin tolerancia) lo abre y la
 *     ÚLTIMA del día lo cierra. Se cuenta DESDE SU HORA DE SALIDA hasta esa última, en minutos exactos. Se puede
 *     registrar hasta que termina el día (23:59). Abierto sin cerrar = 0 min.
 *     Si ese día cuenta como falta o salió con permiso, no genera horas extra.
 *     En la semana solo cuentan las horas completas de cada día (eso lo suma el frontend; aquí van los minutos).
 *   - Vacaciones: un día laboral dentro de un periodo de vacaciones y sin checadas no es falta.
 *   - Incapacidad: igual, un día laboral dentro de una incapacidad y sin checadas no es falta.
 *   - Permiso de salida: al autorizarlo se abren 10 min; la checada que haga en ese tiempo es su salida
 *     y el día queda como "permiso" (salió antes con permiso).
 *
 * Las checadas del día salen de dos lados: los registros de Asistencias (entrada y salida) y las
 * marcas del checador. No se registra comida: las checadas de en medio no cuentan. Se ordenan por hora: la primera es la entrada y la última, la salida.
 */

/** Entrada y salida de un día, en minutos desde la medianoche. null = día de descanso. */
export type HorarioDia = { entrada: number; salida: number } | null
/** Horario de una semana: 7 días, el índice es el día de la semana (0 = domingo, 6 = sábado). */
export type HorarioSemanal = HorarioDia[]
/** Un horario de un trabajador y la fecha desde la que aplica. Aplica hasta que empieza el siguiente. */
export type VersionHorario = { vigenteDesde: string; dias: HorarioSemanal }

const ENTRE_SEMANA: HorarioDia = { entrada: 8 * 60, salida: 18 * 60 }
/** Horario de quien no tiene uno propio: lunes a viernes 8 a 18, sábado 8 a 14, domingo descanso. */
export const HORARIO_GENERAL: HorarioSemanal = [
  null,
  ENTRE_SEMANA,
  ENTRE_SEMANA,
  ENTRE_SEMANA,
  ENTRE_SEMANA,
  ENTRE_SEMANA,
  { entrada: 8 * 60, salida: 14 * 60 },
]

export const MINUTOS_TOLERANCIA_RETARDO = 15
export const MINUTOS_PARA_FALTA = 30
/** Desde cuánto antes de su hora de entrada se puede registrar la entrada (y se le cuenta el tiempo trabajado). */
export const MINUTOS_ENTRADA_ANTICIPADA = 60

/**
 * Dos checadas con menos de esto de diferencia cuentan como una (la persona checó dos veces seguidas).
 * Es corto a propósito: en las marcas reales las dobles por error están a 2-12 s, y la de inicio del extra
 * puede llegar a 30-60 s después de la de salida.
 */
const SEGUNDOS_CHECADA_REPETIDA = 30
/** Las checadas a menos de esto después de la entrada son la misma entrada (el checador la reconoció otra vez). */
const MINUTOS_REPETIDA_ENTRADA = 10
/** Una checada hasta esto antes de su hora de salida puede ser su salida (si después abre y cierra el extra). */
const MINUTOS_SALIDA_ANTICIPADA = 10

/** El horario semanal que aplica en una fecha: la última versión que empezó en o antes de ese día (o el general). */
export function horarioSemanalEn(fecha: string, versiones: VersionHorario[] = []): HorarioSemanal {
  let semana = HORARIO_GENERAL
  for (const v of versiones) if (v.vigenteDesde <= fecha) semana = v.dias
  return semana
}

/**
 * Hora de entrada y de salida de un día, en minutos desde la medianoche. null = día de descanso.
 * `versiones` son los horarios del trabajador, ordenados por `vigenteDesde`; sin ellas se usa el general.
 */
export function horarioDelDia(fecha: string, versiones: VersionHorario[] = []): HorarioDia {
  const diaSemana = new Date(`${fecha}T00:00:00Z`).getUTCDay()
  return horarioSemanalEn(fecha, versiones)[diaSemana] ?? null
}

/** Días laborables (los que tienen horario) entre dos fechas, incluidas. */
export function diasLaborablesEntre(desde: string, hasta: string, versiones: VersionHorario[] = []): string[] {
  return rangoDeFechas(desde, hasta).filter((fecha) => horarioDelDia(fecha, versiones) !== null)
}

/** 480 → "08:00" */
export const textoHora = (minutos: number) =>
  `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`

const formatoHora = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONA_HORARIA,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Minutos desde la medianoche (con fracción por los segundos) de un instante, en hora de México. */
export function minutosDelDia(instante: Date | string): number {
  const partes = Object.fromEntries(formatoHora.formatToParts(new Date(instante)).map((p) => [p.type, p.value]))
  return Number(partes.hour) * 60 + Number(partes.minute) + Number(partes.second) / 60
}

type Checada = { hora: string; ms: number; tipo: 'entrada' | 'salida' | 'checador' }

/** Todas las checadas del día en orden, sin las repetidas (las que caen a menos de 30 s de la anterior). */
function checadasDelDia(registros: Asistencia[], marcas: string[]): Checada[] {
  const todas: Checada[] = []
  const agregar = (hora: string | null, tipo: Checada['tipo']) => {
    if (hora) todas.push({ hora, ms: Date.parse(hora), tipo })
  }
  for (const r of registros) {
    agregar(r.HoraEntrada, 'entrada')
    agregar(r.HoraSalida, 'salida')
  }
  for (const marca of marcas) agregar(marca, 'checador')

  todas.sort((a, b) => a.ms - b.ms)
  return todas.filter((c, i) => i === 0 || c.ms - todas[i - 1].ms >= SEGUNDOS_CHECADA_REPETIDA * 1000)
}

export type ResultadoDia = {
  estado: EstadoDia
  /** Primera y última checada de la jornada normal (sin el tiempo extra). */
  entrada: string | null
  salida: string | null
  /** Todas las checadas del día en orden (registros y checador), sin repetidas. */
  checadas: string[]
  /**
   * Checadas que no cuentan: el checador marcó de más (reconocimiento facial) entre la entrada y la salida, o
   * durante el extra. Solo cuentan la primera (entrada), la última de su jornada (salida), y la que abre y la
   * que cierra el extra.
   */
  ignoradas: string[]
  /** Minutos después de la hora de entrada (0 si llegó a tiempo o antes). */
  minutosTarde: number
  retardo: boolean
  /**
   * Tiempo extra del día. `inicio` es la 3.ª checada (la que lo abre) y `fin` la última (null = sin cerrar).
   * `cuentaDesde` es su hora de salida de ese día: los minutos se cuentan desde ahí.
   */
  extra: { inicio: string; fin: string | null; cuentaDesde: string } | null
  minutosExtra: number
  /** Periodo de vacaciones que incluye este día (aunque haya checado), o null. */
  vacaciones: PeriodoVacaciones | null
  /** Incapacidad que incluye este día (aunque haya checado), o null. */
  incapacidad: PeriodoIncapacidad | null
  /** Permiso de salida del día: el que usó, o el último que se le dio. null si no pidió. */
  permisoSalida: PermisoDelDia | null
}

export type PermisoDelDia = {
  id: number
  autorizadoEn: string
  venceEn: string
  motivo: string | null
  autorizadoPor: string | null
  /** usado: checó dentro de la ventana · activo: todavía puede checar · vencido: pasaron los 10 min sin checar. */
  situacion: 'usado' | 'activo' | 'vencido'
}

/** El checador y el servidor pueden tener el reloj un poco desfasado: se acepta la checada con este margen. */
const MS_TOLERANCIA_RELOJ = 2 * 60_000

/**
 * Evalúa un día de un trabajador. `ahora` sirve para el día de hoy: 30 min después de su hora de entrada sin
 * registros ya es falta. `vacaciones` es el periodo de vacaciones que incluye el día, si hay. `permisos` son sus
 * permisos de salida del día. `incapacidad` es la incapacidad que incluye el día, si hay.
 * `horario` es su horario de ese día (ver horarioDelDia); si no se pasa, se usa el general.
 */
export function evaluarDia(
  fecha: string,
  fechaHoy: string,
  registros: Asistencia[],
  marcas: string[],
  ahora: Date = new Date(),
  vacaciones: PeriodoVacaciones | null = null,
  permisos: PermisoSalida[] = [],
  incapacidad: PeriodoIncapacidad | null = null,
  horario: HorarioDia = horarioDelDia(fecha),
): ResultadoDia {
  const todas = checadasDelDia(registros.filter((r) => !esFaltaRegistrada(r)), marcas)
  // La entrada se registra desde 1 h antes de su hora: lo que checó antes no cuenta.
  const desdeMs = horario ? Date.parse(instanteLocal(fecha, textoHora(Math.max(horario.entrada - MINUTOS_ENTRADA_ANTICIPADA, 0)))) : -Infinity
  const tempranas = todas.filter((c) => c.ms < desdeMs)
  const checadas = todas.filter((c) => !tempranas.includes(c))
  const justificada = registros.some((r) => r.id_estado === ID_ESTADO_FALTA_JUSTIFICADA)
  const resultado: ResultadoDia = {
    estado: 'descanso',
    entrada: null,
    salida: null,
    checadas: todas.map((c) => c.hora),
    ignoradas: tempranas.map((c) => c.hora),
    minutosTarde: 0,
    retardo: false,
    extra: null,
    minutosExtra: 0,
    vacaciones,
    incapacidad,
    permisoSalida: null,
  }

  // Salida con permiso: la primera checada (que no sea la entrada) dentro de la ventana de algún permiso.
  const conPermiso = permisos
    .map((permiso) => {
      const desde = Date.parse(permiso.AutorizadoEn) - MS_TOLERANCIA_RELOJ
      const hasta = Date.parse(permiso.VenceEn) + MS_TOLERANCIA_RELOJ
      return { permiso, indice: checadas.findIndex((c, i) => i >= 1 && c.ms >= desde && c.ms <= hasta) }
    })
    .find((p) => p.indice !== -1)
  const ultimoPermiso = permisos.reduce<PermisoSalida | null>((u, p) => (!u || p.AutorizadoEn > u.AutorizadoEn ? p : u), null)
  const permisoDelDia = conPermiso?.permiso ?? ultimoPermiso
  if (permisoDelDia) {
    resultado.permisoSalida = {
      id: permisoDelDia.id,
      autorizadoEn: permisoDelDia.AutorizadoEn,
      venceEn: permisoDelDia.VenceEn,
      motivo: permisoDelDia.Motivo,
      autorizadoPor: permisoDelDia.AutorizadoPor,
      situacion: conPermiso ? 'usado' : ahora.getTime() <= Date.parse(permisoDelDia.VenceEn) ? 'activo' : 'vencido',
    }
  }

  if (checadas.length === 0) {
    // La incapacidad y las vacaciones mandan sobre una falta guardada antes de registrarlas.
    if (horario && incapacidad) resultado.estado = 'incapacidad'
    else if (horario && vacaciones) resultado.estado = 'vacaciones'
    else if (justificada) resultado.estado = 'justificada'
    else if (!horario) resultado.estado = 'descanso'
    else if (fecha !== fechaHoy) resultado.estado = 'falta'
    else resultado.estado = minutosDelDia(ahora) > horario.entrada + MINUTOS_PARA_FALTA ? 'falta' : 'pendiente'
    return resultado
  }

  // Un solo registro que es una salida capturada a mano: falta la entrada.
  if (checadas.length === 1 && checadas[0].tipo === 'salida') {
    resultado.salida = checadas[0].hora
    resultado.estado = justificada ? 'justificada' : 'sin_entrada'
    return resultado
  }

  const entrada = checadas[0]
  resultado.entrada = entrada.hora

  // El reconocimiento facial a veces marca de más (al pasar frente al checador). Por eso no se cuenta por posición:
  // la entrada es la primera checada; la salida, la última de su jornada normal; y el extra, lo que sigue después.
  // Las que caen a menos de 10 min de la entrada son la misma entrada.
  const resto = checadas
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => i > 0 && c.ms - entrada.ms >= MINUTOS_REPETIDA_ENTRADA * 60_000)
  let indiceSalida: number | null = null
  const cuentan = new Set([0])

  if (conPermiso) {
    indiceSalida = conPermiso.indice
  } else if (!horario) {
    indiceSalida = resto.at(-1)?.i ?? null
  } else {
    const cuentaDesde = instanteLocal(fecha, textoHora(horario.salida))
    const salidaMs = Date.parse(cuentaDesde)
    const despues = resto.filter((x) => x.c.ms >= salidaMs)
    const justoAntes = resto.filter((x) => x.c.ms < salidaMs && x.c.ms >= salidaMs - MINUTOS_SALIDA_ANTICIPADA * 60_000)

    if (despues.length === 0) {
      // Salió antes de su hora: su salida es su última checada. Hoy, mientras no llega su hora, todavía no hay salida.
      const enCurso = fecha === fechaHoy && ahora.getTime() < salidaMs
      indiceSalida = enCurso ? null : (resto.at(-1)?.i ?? null)
    } else {
      // Si checó justo antes de su hora (hasta 10 min) y después todavía checó dos veces, esa fue su salida y lo de
      // después es el extra. Si no, su salida es la primera a partir de su hora, la siguiente abre el extra y la
      // última lo cierra (las de en medio no cuentan).
      const salidaAntes = justoAntes.length > 0 && despues.length >= 2
      indiceSalida = salidaAntes ? justoAntes[justoAntes.length - 1].i : despues[0].i
      const delExtra = salidaAntes ? despues : despues.slice(1)
      if (delExtra.length > 0) {
        const inicio = delExtra[0]
        const fin = delExtra.length > 1 ? delExtra[delExtra.length - 1] : null
        resultado.extra = { inicio: inicio.c.hora, fin: fin?.c.hora ?? null, cuentaDesde }
        if (fin) resultado.minutosExtra = Math.floor((fin.c.ms - salidaMs) / 60_000)
        cuentan.add(inicio.i)
        if (fin) cuentan.add(fin.i)
      }
    }
  }
  if (indiceSalida !== null) cuentan.add(indiceSalida)
  resultado.salida = indiceSalida !== null ? checadas[indiceSalida].hora : null
  resultado.ignoradas = [...tempranas.map((c) => c.hora), ...checadas.filter((c, i) => !cuentan.has(i)).map((c) => c.hora)]

  if (horario) {
    const tarde = minutosDelDia(entrada.hora) - horario.entrada
    resultado.minutosTarde = Math.max(0, Math.floor(tarde))
    resultado.retardo = tarde > MINUTOS_TOLERANCIA_RETARDO

    if (tarde > MINUTOS_PARA_FALTA) {
      // Llegó más de 30 min después de su hora de entrada: cuenta como falta y no genera horas extra.
      resultado.estado = justificada ? 'justificada' : 'falta'
      resultado.extra = null
      resultado.minutosExtra = 0
      return resultado
    }
  }

  if (justificada) resultado.estado = 'justificada'
  else if (conPermiso) resultado.estado = 'permiso'
  else if (!resultado.salida) resultado.estado = 'sin_salida'
  else resultado.estado = resultado.retardo ? 'retardo' : 'asistio'
  return resultado
}

export type FaltaNueva = Pick<Asistencia, 'id_empleados' | 'id_estado'> & { Fecha: string }

/**
 * Días laborales (según el horario de cada quien) sin ningún registro (ni asistencia, ni marca del checador, ni falta
 * ya guardada) desde el ingreso de cada empleado hasta `hasta`. `diasConRegistro` tiene claves "idEmpleado|fecha".
 * `horarios` tiene las versiones de horario de cada empleado; el que no tenga usa el general.
 */
export function planificarFaltas(
  empleados: { id: number; Ingreso: string }[],
  diasConRegistro: Set<string>,
  hasta: string,
  horarios: Map<number, VersionHorario[]> = new Map(),
): FaltaNueva[] {
  return empleados.flatMap((empleado) =>
    rangoDeFechas(empleado.Ingreso, hasta)
      .filter(
        (fecha) =>
          horarioDelDia(fecha, horarios.get(empleado.id)) !== null && !diasConRegistro.has(`${empleado.id}|${fecha}`),
      )
      .map((fecha) => ({ id_empleados: empleado.id, id_estado: ID_ESTADO_FALTA, Fecha: fecha })),
  )
}
