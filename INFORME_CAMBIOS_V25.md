# Electromedicina CHET — Versión 25

## Cambios incluidos

### 1. Catálogo único de estatus
El formulario de equipos y el filtro de estatus utilizan únicamente:
- OPERATIVO
- INOPERATIVO
- DESINCORPORADO

Los valores anteriores se normalizan al cargar, al sincronizar y al guardar. Las variantes reconocibles de "fuera de servicio", "pendiente por repuestos", "pendiente por evaluación técnica" y observaciones que indican falla se agrupan como INOPERATIVO. Las variantes de desincorporación se agrupan como DESINCORPORADO.

Los valores vacíos o ambiguos que no permiten determinar el estatus con seguridad permanecen sin asignar; no se inventa un estado para esos equipos. Al editar uno de esos registros, se debe seleccionar uno de los tres estatus permitidos.

### 2. Exportación de inventario en Excel
El botón Exportar Excel permite generar:
- El inventario completo.
- El inventario de un servicio específico.

El archivo XLSX tiene encabezado institucional, servicio seleccionado, fecha y hora de emisión, total de equipos, resumen de estatus, tabla con encabezados, filtros, anchos de columna, colores sobrios, filas congeladas y configuración de impresión horizontal ajustada al ancho de página.

### 3. Conservación de la aplicación
Se mantienen los datos de inventario, el historial, los servicios, el sistema de sincronización y el respaldo de recuperación incluidos en la versión de origen. No se requiere modificar Cloudflare Worker.

## Validaciones realizadas
- Sintaxis JavaScript verificada con Node.js.
- Pruebas existentes de migración, recuperación y persistencia del historial ejecutadas.
- Archivo XLSX de prueba generado y abierto con openpyxl; se verificó su estructura, encabezados y contenido.
