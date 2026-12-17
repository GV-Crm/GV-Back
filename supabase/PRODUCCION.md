# Qué hay en producción

Producción no se puede consultar desde aquí (Supabase y Vercel están en la cuenta de GV). Este archivo
registra qué versión tiene, para saber qué falta pasarle cada vez.

## Estado actual: 2026-12-16

| | Commit en producción | Tag |
|---|---|---|
| Back (GV-Crm/GV-Back) | `b23183b` | `produccion-2026-12-16` |
| Front (GV-Crm/GV-Front) | `6c888bb` | `produccion-2026-12-16` |

**Base de datos:** igual que desarrollo y que `schema.sql`. Tiene todas las migraciones de
`supabase/migraciones` hasta `2026-12-17_datos_personales_cifrado_bitacora.sql`, más
`2026-12-16_marcas_pin_original.sql` (en producción se aplicó con `produccion_2026-12-16.sql`; en
desarrollo, después, para igualarlas).

**Configuración:**
- Plan free de Supabase: no hay respaldos automáticos.
- `DATOS_PERSONALES_KEY` está en el back de producción en Vercel (llave distinta a la de desarrollo).
- No había CURP, RFC, NSS ni domicilios capturados, así que no se corrió el script de cifrado.
- Quedó un respaldo en el esquema `respaldo_2026_12_16` hasta que el usuario confirme y lo borre.

## Cómo saber qué falta pasar a producción

Lo que hay en `main` después del tag:

```bash
git log --oneline produccion-2026-12-16..origin/main          # commits nuevos
git diff --stat produccion-2026-12-16..origin/main -- supabase/migraciones   # migraciones nuevas
```

Hazlo en los dos repos (back y front).

## Cómo pasar una versión nueva

1. **Toda modificación a la base va en un archivo nuevo de `supabase/migraciones`** (y también en
   `schema.sql`). Nunca cambios directos en Supabase sin archivo.
2. **Sin borrar información:** nada de `drop table`, `delete`, `truncate` ni quitar columnas con datos.
   Si un dato se transforma, el valor anterior se guarda en otra columna.
3. Antes de correr nada en producción:
   - Pedir la lista de tablas y columnas de producción y compararla con desarrollo.
   - Juntar las migraciones pendientes en un solo `produccion_<fecha>.sql`, en una transacción.
   - Probarlo en desarrollo dentro de una transacción que se deshace al final.
   - Respaldar producción con `respaldo_produccion_<fecha>.sql` (copia las tablas a otro esquema).
4. Correr el SQL en producción, pasar las ramas a `main` y sincronizar los forks de GV.
5. Actualizar este archivo y crear el tag `produccion-<fecha>` en los dos repos.
