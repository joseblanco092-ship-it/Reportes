# Electromedicina CHET v19

- Se incorpora migración automática por dispositivo al inventario central.
- Recupera datos locales actuales y el respaldo pendiente que pudo crear v18.
- Los equipos se emparejan por serial o bien nacional; si hay una coincidencia única, solo se completan campos vacíos del registro central.
- Si no existe identificador fiable, el registro se conserva como equipo separado en lugar de asociarlo por aproximación.
- Las eliminaciones locales antiguas no se aplican durante la migración inicial para evitar borrar equipos vigentes en GitHub.
- El catálogo de servicios se combina con el catálogo central y se conservan los servicios iniciales.
- La migración solo se marca completada después de que GitHub confirma el guardado.
- Se actualiza la caché PWA a v19.

La sincronización real con GitHub requiere conexión y que cada dispositivo abra la versión publicada al menos una vez. No se puede recuperar el localStorage de teléfonos que no hayan abierto la app.
