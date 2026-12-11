# Electromedicina CHET · Informe de correcciones v18

## Problema de sincronización corregido
La versión anterior mezclaba automáticamente los registros locales y remotos usando `_id`. Como cada teléfono podía generar IDs distintos para el mismo equipo importado desde la semilla, la fusión podía crear copias repetidas.

En v18:
- GitHub es la fuente principal al iniciar una instalación con un inventario central existente.
- La copia local antigua se conserva aparte en localStorage antes de adoptar GitHub.
- Los datos locales pendientes se incorporan mediante una migración explícita desde JSON.
- Si GitHub está vacío, la primera instalación carga el inventario local inicial y lo publica como base central.
- Una vez adoptada la base central, se mantiene la sincronización por ID y marcas de tiempo, con control SHA/409.

## Catálogo de servicios
- Campo Servicio convertido en selector.
- Catálogo editable: agregar, editar y eliminar.
- No permite eliminar un servicio que todavía tenga equipos asignados.
- El catálogo se sincroniza en GitHub como un registro de metadatos dentro del arreglo `equipos`, compatible con el contrato actual del Worker que guarda dicho arreglo.
- Se actualizan los nombres de servicio conocidos del inventario inicial de 416 registros. Las variantes de Oftalmología se unifican. Los nombres ambiguos se mantienen identificados sin asignarlos a un servicio adulto o pediátrico por suposición.

## Validaciones realizadas
- `node --check inventario-app.js`: correcto.
- Se verificó que todos los IDs de elementos HTML referenciados por el JavaScript existen.
- El inventario semilla incluido contiene 416 registros y 35 variantes originales de servicio.

## Limitación de validación
No se pudo ejecutar una prueba de extremo a extremo contra la cuenta GitHub/Cloudflare del usuario ni inspeccionar el estado real del archivo remoto. La sincronización real debe comprobarse tras publicar en GitHub Pages con los pasos de LEEME-INVENTARIO.txt.
