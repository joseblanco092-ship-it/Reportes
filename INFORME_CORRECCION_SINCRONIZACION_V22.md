# Electromedicina CHET v22 — Corrección de sincronización

## Cambios
- La sincronización ya no depende únicamente del `_id` generado por cada teléfono.
- Compara equipos por serial o bien nacional, ignorando valores que son marcadores y no identificadores reales (por ejemplo `S/B`, `NV`, `No visible`).
- Antes de incorporar datos de un teléfono, depura duplicados centrales con identificadores coincidentes.
- Si dos filas coinciden en serial/bien pero tienen identificadores contradictorios, no las fusiona automáticamente.
- Para registros sin serial ni bien nacional, genera un ID determinista a partir de todos los campos de origen. Así, la misma fila local importada en distintos teléfonos no se vuelve a crear con un ID aleatorio distinto.
- La limpieza manual de duplicados ya no fusiona equipos sin serial/bien ni registros con identificadores contradictorios.
- Conserva marcas de eliminación para impedir que copias antiguas recuperen duplicados eliminados.
- Cambia la clave de migración a v4 y la caché PWA a v22.

## Pruebas locales
- Sintaxis de `inventario-app.js` y `sw.js`: correcta.
- Prueba de dos IDs distintos para un mismo serial: queda un equipo activo y una marca de eliminación para el duplicado.
- Prueba del respaldo aportado: 386 registros de origen; al simular una primera sincronización desde otro teléfono con IDs diferentes, el resultado queda en 386 activos, con 386 coincidencias, 0 nuevos y 0 ambiguos.

## Limitación
Las pruebas se hicieron localmente con el respaldo entregado. No se ejecutó una escritura real contra GitHub/Cloudflare. La sincronización real debe confirmarse después de publicar el ZIP.
