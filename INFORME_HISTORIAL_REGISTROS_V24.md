# Electromedicina CHET – Versión 24: Historial de registros

## Función incorporada
- Nuevo apartado **Historial de registros**.
- Registra automáticamente altas hechas desde el formulario y equipos incorporados mediante importación de documentos.
- Guarda equipo, marca, modelo, servicio, serial, bien nacional, fecha/hora local convertida a ISO y origen del registro.
- Permite buscar y filtrar por servicio y rango de fechas.
- Los eventos se guardan como metadatos independientes del inventario, se sincronizan en el mismo archivo central y no se convierten en equipos.
- El historial no se elimina cuando se elimina un equipo del inventario.
- Las copias de seguridad incluyen el historial; la restauración lo recupera cuando el respaldo lo contiene.
- No incorpora usuarios, cuentas ni contraseñas.

## Alcance histórico
El historial comienza a registrar altas desde que esta versión se publique y cada dispositivo la utilice. No se inventan fechas para equipos antiguos porque la versión anterior no guardaba una fecha de alta verificable.

## Compatibilidad y validación
- Se conserva la estructura de registros de equipos y el endpoint de sincronización existente.
- Se mantiene el archivo `respaldo-recuperacion-v23.json` con sus 386 registros.
- Se incrementa la caché del service worker a v24 para distribuir los archivos actualizados.
- `node --check` de `inventario-app.js` y `sw.js`.
- Prueba automatizada de que los eventos sobreviven a la fusión y a la migración inicial sin contarse como equipos.
- No se realizó una escritura de prueba contra GitHub/Cloudflare real en esta sesión.
