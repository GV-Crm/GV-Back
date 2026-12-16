import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'

/*
 * Cifrado de datos personales sensibles (CURP, RFC, NSS y domicilio) antes de guardarlos en la base.
 *
 * - Usa AES-256-GCM con la llave de la variable DATOS_PERSONALES_KEY (32 bytes en base64).
 *   Genera una con:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 * - El valor guardado se ve así: "v1:<base64 de iv + etiqueta + texto cifrado>".
 * - Los valores viejos sin cifrar (sin "v1:") se siguen leyendo tal cual, para poder migrar poco a poco.
 * - Para buscar duplicados sin descifrar se guarda una "huella" (HMAC-SHA256) de cada CURP, RFC y NSS.
 *
 * IMPORTANTE: si se pierde la llave, los datos cifrados ya no se pueden leer. Guárdala en un lugar seguro
 * (por ejemplo, el gestor de contraseñas de la empresa) además de en Vercel.
 */

const PREFIJO = 'v1:'
const LARGO_IV = 12
const LARGO_ETIQUETA = 16

export class LlaveFaltanteError extends Error {
  constructor() {
    super('Falta configurar la llave de cifrado (DATOS_PERSONALES_KEY) en el servidor')
  }
}

let llaves: { cifrado: Buffer; huella: Buffer } | null = null

function obtenerLlaves() {
  if (llaves) return llaves
  const base = process.env.DATOS_PERSONALES_KEY
  if (!base) throw new LlaveFaltanteError()
  const maestra = Buffer.from(base, 'base64')
  if (maestra.length !== 32) throw new Error('DATOS_PERSONALES_KEY debe tener 32 bytes en base64')
  // Dos llaves derivadas: una para cifrar y otra para las huellas, así una no revela nada de la otra.
  const derivar = (uso: string) => Buffer.from(hkdfSync('sha256', maestra, Buffer.alloc(0), `gv-one/${uso}`, 32))
  llaves = { cifrado: derivar('cifrado'), huella: derivar('huella') }
  return llaves
}

export const estaCifrado = (valor: string) => valor.startsWith(PREFIJO)

export function cifrar(texto: string | null): string | null {
  if (texto === null || texto === '') return null
  const iv = randomBytes(LARGO_IV)
  const cifrador = createCipheriv('aes-256-gcm', obtenerLlaves().cifrado, iv)
  const cuerpo = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()])
  return PREFIJO + Buffer.concat([iv, cifrador.getAuthTag(), cuerpo]).toString('base64')
}

export function descifrar(valor: string | null): string | null {
  if (valor === null || valor === '') return null
  if (!estaCifrado(valor)) return valor // Dato viejo, todavía sin cifrar.
  const datos = Buffer.from(valor.slice(PREFIJO.length), 'base64')
  const descifrador = createDecipheriv('aes-256-gcm', obtenerLlaves().cifrado, datos.subarray(0, LARGO_IV))
  descifrador.setAuthTag(datos.subarray(LARGO_IV, LARGO_IV + LARGO_ETIQUETA))
  return Buffer.concat([descifrador.update(datos.subarray(LARGO_IV + LARGO_ETIQUETA)), descifrador.final()]).toString('utf8')
}

/** Huella fija de un valor: la misma CURP siempre da la misma huella, pero de la huella no se saca la CURP. */
export function huella(valor: string | null): string | null {
  if (valor === null || valor === '') return null
  return createHmac('sha256', obtenerLlaves().huella).update(valor).digest('hex')
}
