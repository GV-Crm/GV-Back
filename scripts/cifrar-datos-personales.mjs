// Cifra los datos personales que todavía están en texto plano (CURP, RFC, NSS y domicilio) y
// llena sus huellas. Se puede correr varias veces: lo que ya está cifrado se deja igual.
//
//   node --env-file=.env scripts/cifrar-datos-personales.mjs
//
// Usa la misma lógica que src/lib/cifrado.ts (no se importa porque ese archivo es TypeScript).
import { createCipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const base = process.env.DATOS_PERSONALES_KEY
if (!base || Buffer.from(base, 'base64').length !== 32) {
  console.error('Falta DATOS_PERSONALES_KEY (32 bytes en base64) en el entorno')
  process.exit(1)
}
const maestra = Buffer.from(base, 'base64')
const derivar = (uso) => Buffer.from(hkdfSync('sha256', maestra, Buffer.alloc(0), `gv-one/${uso}`, 32))
const llaveCifrado = derivar('cifrado')
const llaveHuella = derivar('huella')

const cifrar = (texto) => {
  if (!texto) return null
  if (texto.startsWith('v1:')) return texto
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', llaveCifrado, iv)
  const cuerpo = Buffer.concat([c.update(texto, 'utf8'), c.final()])
  return 'v1:' + Buffer.concat([iv, c.getAuthTag(), cuerpo]).toString('base64')
}
const huella = (texto) => (texto ? createHmac('sha256', llaveHuella).update(texto).digest('hex') : null)

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
const { data, error } = await supabase.from('DatosPersonales').select('id_empleados, CURP, RFC, NSS, Domicilio')
if (error) throw new Error(error.message)

let cifrados = 0
for (const fila of data) {
  const pendientes = ['CURP', 'RFC', 'NSS', 'Domicilio'].filter((c) => fila[c] && !fila[c].startsWith('v1:'))
  if (pendientes.length === 0) continue
  const cambios = {}
  for (const campo of pendientes) cambios[campo] = cifrar(fila[campo])
  for (const campo of ['CURP', 'RFC', 'NSS']) if (pendientes.includes(campo)) cambios[`${campo}Huella`] = huella(fila[campo])
  const { error: e } = await supabase.from('DatosPersonales').update(cambios).eq('id_empleados', fila.id_empleados)
  if (e) throw new Error(`Trabajador ${fila.id_empleados}: ${e.message}`)
  cifrados++
}
console.log(`Listo: ${cifrados} de ${data.length} trabajadores cifrados (los demás ya estaban cifrados o vacíos).`)
