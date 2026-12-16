/**
 * Lista de todo lo que se puede permitir en el sistema.
 * Cada permiso es una ACCIÓN sobre un RECURSO, por ejemplo: "justificar" + "Falta".
 *
 * Para agregar un permiso nuevo:
 *   1. Agrégalo aquí.
 *   2. Agrégalo también en el frontend (GV-Front-End: src/auth/permisos.ts).
 *   3. Protege la ruta del API con: autorizar(req, 'accion', 'Recurso').
 */
export const CATALOGO = [
  {
    accion: 'ver',
    recurso: 'Asistencia',
    modulo: 'Asistencias',
    descripcion: 'Ver empleados, su calendario de asistencias y descargar reportes',
  },
  {
    accion: 'justificar',
    recurso: 'Falta',
    modulo: 'Asistencias',
    descripcion: 'Marcar o quitar faltas justificadas',
  },
  {
    accion: 'autorizar',
    recurso: 'Salida',
    modulo: 'Asistencias',
    descripcion: 'Dar permiso a un trabajador para salir antes de su hora (tiene 10 minutos para checar)',
  },
  {
    accion: 'registrar',
    recurso: 'Checada',
    modulo: 'Asistencias',
    descripcion: 'Registrar a mano la entrada, la salida y el tiempo extra cuando el checador falló',
  },
  {
    accion: 'editar',
    recurso: 'Horario',
    modulo: 'Asistencias',
    descripcion: 'Asignar y cambiar el horario de entrada y salida de cada trabajador',
  },
  {
    accion: 'gestionar',
    recurso: 'Vacaciones',
    modulo: 'Asistencias',
    descripcion: 'Registrar y quitar los periodos de vacaciones de los trabajadores',
  },
  {
    accion: 'gestionar',
    recurso: 'Incapacidad',
    modulo: 'Asistencias',
    descripcion: 'Registrar y quitar las incapacidades de los trabajadores (fechas y leyenda)',
  },
  {
    accion: 'editar',
    recurso: 'Falta',
    modulo: 'Asistencias',
    descripcion: 'Editar el motivo de una falta justificada y cambiar o quitar su archivo (queda en el historial)',
  },
  {
    accion: 'editar',
    recurso: 'Vacaciones',
    modulo: 'Asistencias',
    descripcion: 'Editar la nota de unas vacaciones y cambiar o quitar su oficio (queda en el historial)',
  },
  {
    accion: 'editar',
    recurso: 'Incapacidad',
    modulo: 'Asistencias',
    descripcion: 'Editar la leyenda de una incapacidad y cambiar o quitar su comprobante (queda en el historial)',
  },
  {
    accion: 'gestionar',
    recurso: 'Empleado',
    modulo: 'Trabajadores',
    descripcion: 'Dar de alta, dar de baja o reactivar trabajadores',
  },
  {
    accion: 'editar',
    recurso: 'Empleado',
    modulo: 'Trabajadores',
    descripcion: 'Cambiar la foto, el nombre, el área y la fecha de ingreso de los trabajadores',
  },
  {
    accion: 'gestionar',
    recurso: 'DatosPersonales',
    modulo: 'Trabajadores',
    descripcion:
      'Ver y editar los datos personales de los trabajadores (CURP, RFC, NSS, contacto, domicilio y contactos de emergencia)',
  },
  {
    accion: 'ver',
    recurso: 'Bitacora',
    modulo: 'Trabajadores',
    descripcion: 'Ver quién consultó o cambió los datos personales de cada trabajador',
  },
  {
    accion: 'gestionar',
    recurso: 'Permiso',
    modulo: 'Permisos',
    descripcion: 'Asignar roles a las cuentas y cambiar lo que puede hacer cada rol',
  },
  {
    accion: 'cambiar',
    recurso: 'Contrasena',
    modulo: 'Permisos',
    descripcion: 'Cambiar la contraseña de las cuentas (la de una cuenta Admin solo la cambia el Admin)',
  },
  {
    accion: 'gestionar',
    recurso: 'Checador',
    modulo: 'Checador',
    descripcion: 'Ver si el checador está conectado, autorizarlo y ver las marcas que manda',
  },
  {
    accion: 'ver',
    recurso: 'Empresa',
    modulo: 'Empresa',
    descripcion: 'Ver los datos de la empresa: razón social, RFC, registro patronal, domicilio fiscal y contacto',
  },
  {
    accion: 'editar',
    recurso: 'Empresa',
    modulo: 'Empresa',
    descripcion: 'Cambiar los datos de la empresa',
  },
  {
    accion: 'ver',
    recurso: 'Inventario',
    modulo: 'Inventario',
    descripcion: 'Ver el módulo de inventario',
  },
  {
    accion: 'ver',
    recurso: 'Finanzas',
    modulo: 'Finanzas',
    descripcion: 'Ver el módulo de finanzas',
  },
  {
    accion: 'editar',
    recurso: 'Finanzas',
    modulo: 'Finanzas',
    descripcion: 'Registrar y cambiar cuánto se le paga (mensual y semanal) a cada trabajador, externo y proveedor',
  },
  {
    accion: 'registrar',
    recurso: 'Finanzas',
    modulo: 'Finanzas',
    descripcion: 'Registrar pagos a proveedores y externos, y cobros a clientes',
  },
] as const

export type Accion = (typeof CATALOGO)[number]['accion']
export type Recurso = (typeof CATALOGO)[number]['recurso']

/** El rol Admin siempre puede hacer todo y nadie puede quitarle permisos. */
export const ROL_ADMIN = 'Admin'

export function existeEnCatalogo(accion: string, recurso: string): boolean {
  return CATALOGO.some((p) => p.accion === accion && p.recurso === recurso)
}
