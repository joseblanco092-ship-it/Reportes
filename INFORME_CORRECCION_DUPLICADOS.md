# Corrección de eliminación de duplicados — Electromedicina CHET

## Causa encontrada
La limpieza de duplicados quitaba filas únicamente del arreglo local `records`. No creaba marcas de eliminación en `deletedRecords`, por lo que durante la siguiente sincronización el inventario remoto podía volver a incorporar esas filas. Además, la combinación de inventarios utilizaba serial/bien nacional como identidad, aunque esos campos son precisamente los que pueden repetirse en los registros duplicados.

## Cambios
- La sincronización ahora identifica cada registro por su `_id` estable.
- La limpieza conserva el registro con más campos completos y combina los datos faltantes como antes.
- Cada registro descartado se conserva como marca de eliminación (`_deleted: true`) con fecha de sincronización.
- Las marcas se envían a GitHub y se distribuyen a los demás dispositivos.
- Se incrementó la caché de la PWA a `v17` para solicitar los archivos actualizados.

## Precaución
Actualizar todos los dispositivos antes de ejecutar de nuevo la limpieza. Hacer una copia de seguridad del inventario. La corrección debe probarse primero con un grupo duplicado de prueba; no ejecutar una limpieza masiva hasta verificar que los registros eliminados no reaparecen tras sincronizar y abrir la aplicación en otro teléfono.
