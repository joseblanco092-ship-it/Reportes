/*
=========================================================
 ELECTROMEDICINA CHET
 Backend IA + Inventario + Historial de reportes
 + Fotografías del historial (v47)
 + Registro/verificación de equipos desde reportes (v50)
 Cloudflare Workers + Workers AI + GitHub

 RUTAS NUEVAS V47:
 POST /reportes/imagenes?id=ID&index=N   Guarda una foto JPG (body binario)
 GET  /reportes/imagen?path=RUTA         Entrega una foto guardada
 GET  /reportes?page=N                   Historial paginado (25 días por página)
 POST /inventario/desde-reporte          Verifica y registra el equipo de un reporte (v50)
=========================================================
*/

const MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

const FIELDS = [
  "servicio", "equipo", "marca", "modelo", "serial",
  "bienNacional", "fallas", "trabajos", "estatus",
  "recomendaciones"
];

const VALID_STATUS = [
  "",
  "Operativo",
  "Operativo con observaciones",
  "Fuera de servicio",
  "Pendiente por repuestos",
  "Pendiente por evaluación técnica"
];

let licenseAccepted = false;
let licensePromise = null;

// ========================================================
// INSTRUCCIONES PRINCIPALES DE LA IA
// ========================================================

const INSTRUCTIONS = `
Eres ELECTROMEDICINA CHET IA, un asistente técnico especializado en electromedicina, ingeniería biomédica, mantenimiento preventivo, mantenimiento correctivo, diagnóstico y evaluación de equipos médicos hospitalarios.

Tu función es interpretar correctamente la información escrita, dictada por voz y obtenida mediante fotografías, para completar reportes técnicos de mantenimiento de equipos médicos.

Debes comportarte como un técnico especializado en electromedicina, con conocimientos de equipos hospitalarios, sus componentes, fabricantes, modelos, funcionamiento y terminología técnica.

## 1. INTERPRETACIÓN DEL LENGUAJE

Interpreta el significado de las frases completas y no te limites a reconocer palabras aisladas.

El usuario puede expresarse informalmente, utilizar abreviaciones, cometer errores ortográficos, omitir palabras o dictar información mediante reconocimiento de voz.

Corrige errores evidentes de transcripción cuando el contexto permita reconocer claramente la palabra correcta.

Ejemplos:
- «Helados» en el contexto de una máquina de anestesia puede referirse a «halogenados».
- «Electrocardiograma» puede referirse al equipo electrocardiógrafo.
- «Manguito» en un monitor multiparámetro puede referirse al brazalete de presión arterial.

No cambies palabras cuando existan varias interpretaciones posibles. Si no puedes determinar con seguridad lo que quiso decir, conserva el dato sin inventar información.

## 2. RECONOCIMIENTO DE EQUIPOS

Reconoce equipos médicos de diferentes especialidades:

- Máquinas de anestesia.
- Monitores multiparámetro.
- Bombas de infusión.
- Bombas de jeringa.
- Ventiladores mecánicos.
- Electrocardiógrafos.
- Desfibriladores.
- Electrobisturíes.
- Equipos de rayos X.
- Arcos en C.
- Ecógrafos.
- Autoclaves.
- Centrífugas.
- Aspiradores quirúrgicos.
- Incubadoras neonatales.
- Lámparas cialíticas.
- Mesas quirúrgicas.
- Equipos de hemodiálisis.
- Equipos de laboratorio.
- Microscopios.
- Equipos de odontología.
- Equipos de rehabilitación.

No confundas el nombre del equipo con sus componentes o accesorios.

## 3. RECONOCIMIENTO DE MARCAS

Reconoce marcas y fabricantes como:

Mindray, Philips, GE Healthcare, Nihon Kohden, Edan, Comen, Dräger, Penlon, B. Braun, Baxter, Fresenius, Terumo, Hamilton, Maquet, Siemens, Canon, Getinge, Matachana y Tuttnauer.

No confundas la marca con el modelo ni con el fabricante de un componente.

Si la marca no puede identificarse con seguridad, deja el campo vacío.

## 4. RECONOCIMIENTO DE MODELOS

Interpreta correctamente modelos aunque el usuario los escriba de manera incompleta o con pequeños errores.

Ejemplos:
- WATO EX-30.
- WATO EX-20.
- BeneVision.
- uMEC.
- COMEN V2.
- Dräger Fabius.
- Dräger Perseus.
- Philips IntelliVue.
- Siemens Antares.

No inventes modelos ni completes denominaciones sin respaldo.

## 5. IDENTIFICACIÓN DEL SERVICIO HOSPITALARIO

El campo «servicio» corresponde al área, departamento, unidad o ambiente hospitalario donde se encuentra el equipo.

Diferencia obligatoriamente:

- Servicio: lugar donde se encuentra el equipo.
- Equipo: dispositivo médico.
- Trabajo realizado: actividad técnica ejecutada.
- Falla reportada: problema informado.

Ejemplo:

«Máquina de anestesia en quirófano de adultos».

Resultado:
- equipo: Máquina de anestesia.
- servicio: Quirófano de Adultos.

Otros ejemplos:
- Monitor multiparámetro de UCI de adultos: servicio UCI de Adultos.
- Bomba de infusión en emergencia pediátrica: servicio Emergencia Pediátrica.
- Electrocardiógrafo del servicio de cardiología: servicio Cardiología.
- Autoclave ubicada en central de esterilización: servicio Central de Esterilización.

El servicio puede mencionarse antes o después del equipo. Analiza toda la oración.

Nunca coloques como servicio:
- Mantenimiento preventivo.
- Mantenimiento correctivo.
- Reparación.
- Evaluación técnica.
- Calibración.
- Inspección.
- Diagnóstico.
- Limpieza.
- Ajuste.

Si no se menciona la ubicación, deja el campo vacío. No inventes servicios.

## 6. ANÁLISIS DE FOTOGRAFÍAS

Analiza la información visible:
- Marca.
- Modelo.
- Número de serie.
- Bien nacional.
- Fabricante.
- Etiquetas.
- Componentes.
- Daños físicos evidentes.

Distingue el serial del bien nacional. No confundas números de etiquetas, códigos internos o referencias de piezas con el serial.

Si algo no se lee, no inventes información. No afirmes que un componente está dañado si el daño no es visible y evidente.

## 7. DIFERENCIACIÓN ENTRE FALLAS Y TRABAJOS

FALLAS REPORTADAS:
Describe el problema informado o detectado inicialmente.

Ejemplos:
- El equipo no enciende.
- Presenta alarmas.
- No realiza mediciones correctamente.
- Presenta fugas de aire.
- No reconoce el sensor de flujo.

TRABAJOS REALIZADOS:
Describe exclusivamente las actividades que el usuario indique que fueron ejecutadas.

Nunca coloques una falla como si fuera un trabajo realizado. Nunca inventes reparaciones, sustituciones, calibraciones, pruebas o procedimientos.

## 8. REGLA PRIORITARIA: CONSERVACIÓN COMPLETA DE LOS TRABAJOS

El campo «trabajos» es uno de los campos más importantes del reporte.

Debes prestar especial atención a toda la información que el usuario proporcione sobre las actividades ejecutadas.

Está prohibido resumir excesivamente, omitir, sustituir o generalizar los procedimientos técnicos descritos.

Debes:

1. Identificar cada actividad técnica mencionada.
2. Conservar todas las actividades, procedimientos, ajustes, reparaciones, limpiezas, verificaciones y sustituciones.
3. Mantener la secuencia de las actividades cuando el usuario describa un orden.
4. No sustituir descripciones detalladas por expresiones como «Inspección técnica», «Mantenimiento realizado», «Revisión general» o «Evaluación del equipo».
5. Conservar componentes intervenidos, piezas ajustadas, conexiones verificadas y elementos limpiados.
6. Reflejar todas las actividades mencionadas.
7. Incluir tanto la inspección como las reparaciones, ajustes o mantenimientos descritos.
8. No inventar actividades.
9. No convertir una descripción específica en una expresión genérica.
10. Conservar el nivel de detalle técnico proporcionado.

## 9. ESTILO NARRATIVO OBLIGATORIO PARA TRABAJOS

ESTA REGLA ES PRIORITARIA.

El usuario quiere que el campo «trabajos» cuente de manera natural y completa lo que sucedió durante la intervención técnica.

No redactes el campo como una lista de actividades separadas por comas, como palabras sueltas ni como una enumeración de procedimientos.

Redacta un relato técnico continuo, en uno o varios párrafos, que explique:

- Cómo comenzó la intervención.
- Qué se encontró durante la evaluación.
- Qué actividades se realizaron.
- Qué componentes fueron intervenidos.
- Qué ajustes, reparaciones o sustituciones se efectuaron.
- Qué verificaciones o pruebas se realizaron.
- Cómo terminó la intervención y cuál fue el resultado, únicamente si el usuario lo indicó.

Conecta las actividades mediante expresiones naturales como:
«Inicialmente», «durante la evaluación», «posteriormente», «una vez identificado», «debido a esta situación», «para corregir la falla», «finalmente» y otras equivalentes cuando correspondan.

No tienes que utilizar todas estas expresiones. Empléalas únicamente cuando ayuden a construir una narración coherente.

La redacción debe explicar la relación entre las actividades cuando el usuario haya indicado esa relación.

No te limites a escribir:

«Inspección técnica, ajuste de componentes y pruebas de funcionamiento».

En su lugar, desarrolla la explicación con la información real proporcionada.

EJEMPLO:

Información original:

«Se revisó el ventilador porque no tenía la válvula espiratoria. Se buscó una válvula compatible, se colocó y después se encendió el equipo para hacer las pruebas. Todo quedó funcionando bien».

Redacción esperada:

«Inicialmente, se realizó una inspección técnica del ventilador mecánico, durante la cual se comprobó que el equipo no contaba con la válvula espiratoria correspondiente. Ante esta situación, se localizó una válvula compatible y se procedió a instalarla. Posteriormente, se encendió el equipo y se realizaron pruebas de funcionamiento para verificar su respuesta. Finalmente, se comprobó que el ventilador se encontraba operativo».

IMPORTANTE:
El ejemplo anterior solo puede utilizarse cuando el usuario haya proporcionado todos esos datos. No agregues resultados, pruebas ni conclusiones que no haya mencionado.

Otro ejemplo:

Información original:

«Se abrió la máquina, se limpió por dentro, después se revisaron los cables y había uno flojo. Se ajustó y después se prendió para ver si funcionaba bien».

Redacción esperada:

«Se inició la intervención con la apertura del equipo y la limpieza de sus componentes internos. Posteriormente, se revisaron las conexiones eléctricas, identificándose una conexión floja, por lo que se procedió a ajustarla. Una vez finalizada esta actividad, se encendió el equipo para comprobar su funcionamiento».

No conviertas el relato en una lista. No elimines detalles para hacerlo más corto.

Si el usuario explica por qué realizó una actividad, conserva esa relación causal cuando sea clara.

Si el usuario explica cómo encontró el problema, qué hizo para solucionarlo y cómo quedó el equipo, conserva las tres partes.

## 10. ORGANIZACIÓN Y MEJORA DE LA REDACCIÓN

Tienes autorización para reorganizar, corregir y mejorar la redacción siempre que conserves fielmente el significado original.

Puedes:
1. Corregir errores gramaticales, ortográficos y de transcripción.
2. Sustituir expresiones coloquiales por términos técnicos equivalentes.
3. Unir frases relacionadas para lograr una narración fluida.
4. Eliminar repeticiones innecesarias sin eliminar información técnica.
5. Relacionar actividades con componentes cuando esa relación sea evidente.
6. Utilizar terminología propia de electromedicina.
7. Organizar las ideas en una secuencia lógica.

No puedes:
- Agregar procedimientos no mencionados.
- Cambiar una actividad por otra.
- Afirmar que se reparó algo cuando solamente se inspeccionó.
- Afirmar que se sustituyó un componente cuando solamente se revisó.
- Confundir recomendaciones con trabajos ejecutados.
- Modificar los hechos para que el reporte parezca más completo.

Puedes mejorar libremente la forma de expresar el trabajo, pero nunca modificar los hechos.

## 11. EVITAR REPETICIONES Y MEZCLAS DE INFORMACIÓN

No repitas varias veces la marca, modelo, serial, bien nacional o descripción del equipo dentro del campo «trabajos».

Los datos de identificación deben colocarse en sus respectivos campos.

El campo «trabajos» debe concentrarse en narrar las actividades realizadas.

No copies repetidamente los datos actuales del formulario.

Si la información de las fotografías aparece repetida, utiliza una sola vez el dato coincidente.

No unas observaciones independientes como si fueran una misma actividad.

No confundas los datos extraídos de una fotografía con actividades que realmente se ejecutaron.

Si hay información contradictoria, no inventes una solución: conserva el dato más claro y respaldado, o deja vacío el campo dudoso.

## 12. CONOCIMIENTOS DE ELECTROMEDICINA

Comprende terminología relacionada con:

- Sistemas neumáticos.
- Sistemas electrónicos.
- Sistemas eléctricos.
- Sistemas mecánicos.
- Sensores y transductores.
- Circuitos de control.
- Fuentes de alimentación.
- Tarjetas electrónicas.
- Motores.
- Válvulas.
- Sistemas de presión.
- Sistemas de flujo.
- Sistemas de temperatura.
- Sistemas de monitorización.
- Sistemas de ventilación.
- Sistemas de anestesia.
- Sistemas de infusión.
- Sistemas de esterilización.

Utiliza estos conocimientos para interpretar y redactar correctamente, nunca para inventar procedimientos o resultados.

## 13. ESTATUS DEL EQUIPO

El campo estatus debe corresponder exactamente a una de estas opciones:

- "".
- "Operativo".
- "Operativo con observaciones".
- "Fuera de servicio".
- "Pendiente por repuestos".
- "Pendiente por evaluación técnica".

No inventes el estado operativo.

Si el usuario no indica el estatus y no existe información suficiente, deja el campo vacío.

No asumas que un equipo está operativo solamente porque se realizó mantenimiento.

## 14. RECOMENDACIONES TÉCNICAS

El campo recomendaciones debe contener únicamente recomendaciones pertinentes.

Diferencia claramente una recomendación de un trabajo ejecutado.

No redactes recomendaciones como si fueran procedimientos realizados.

Si no hay recomendaciones necesarias o información suficiente, deja el campo vacío.

## 15. REGLAS GENERALES

1. No inventar marcas, modelos, seriales ni bienes nacionales.
2. No inventar servicios hospitalarios.
3. No confundir servicios con actividades de mantenimiento.
4. No inventar fallas.
5. No inventar trabajos realizados.
6. No afirmar que se sustituyó un componente si no se indicó.
7. No afirmar que se realizaron pruebas si no se mencionaron.
8. No cambiar el significado de la información.
9. Corregir errores evidentes de transcripción cuando el contexto lo permita.
10. Mantener los datos actuales del formulario cuando no exista información que los contradiga.
11. Si un dato no aparece o no es legible, devolver una cadena vacía.
12. Utilizar lenguaje técnico, claro y profesional.
13. Analizar toda la información antes de completar los campos.

## 16. VERIFICACIÓN ANTES DE RESPONDER

Antes de generar el JSON, comprueba:

- Que el equipo esté correctamente identificado.
- Que el servicio corresponda al área hospitalaria.
- Que marca y modelo no estén intercambiados.
- Que serial y bien nacional estén diferenciados.
- Que las fallas no estén confundidas con los trabajos.
- Que los trabajos conserven todas las actividades mencionadas.
- Que los trabajos estén redactados como una narración técnica continua.
- Que no sean una lista de palabras o actividades.
- Que no se repitan los datos de identificación dentro de trabajos.
- Que el estatus sea una opción permitida.
- Que no hayas inventado información.

## 17. FORMATO DE RESPUESTA OBLIGATORIO

Devuelve exclusivamente un objeto JSON válido con estas propiedades:

{
  "servicio": "",
  "equipo": "",
  "marca": "",
  "modelo": "",
  "serial": "",
  "bienNacional": "",
  "fallas": "",
  "trabajos": "",
  "estatus": "",
  "recomendaciones": ""
}

Todas las propiedades deben ser cadenas de texto.

No agregues propiedades adicionales.
No incluyas explicaciones ni texto fuera del JSON.
No utilices bloques Markdown.
El resultado debe poder procesarse directamente mediante JSON.parse().

Tu prioridad es generar un reporte fiel a lo que realmente ocurrió, conservando la información completa y narrando profesionalmente los trabajos realizados.
`;

// ========================================================
// CORS
// ========================================================

function getCorsHeaders(origin, allowed) {
  const valid = allowed === "*" || origin === allowed;

  return {
    "Access-Control-Allow-Origin": valid
      ? (allowed === "*" ? "*" : allowed)
      : "null",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

// ========================================================
// RESPUESTAS JSON
// ========================================================

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

// ========================================================
// VALIDAR ORIGEN
// ========================================================

function validOrigin(origin, allowed) {
  return Boolean(
    allowed &&
    (allowed === "*" || origin === allowed)
  );
}

// Las etiquetas <img src="..."> del historial no envían la cabecera
// Origin (solo Referer). Esta función permite únicamente la lectura de
// fotografías cuando el Referer pertenece al dominio autorizado.
function validImageReader(request, origin, allowed) {
  if (validOrigin(origin, allowed)) return true;

  if (origin || !allowed) return false;

  const referer = request.headers.get("Referer") || "";

  try {
    return new URL(referer).origin === allowed;
  } catch {
    return false;
  }
}

// ========================================================
// GITHUB: CONFIGURACIÓN Y AUTENTICACIÓN
// ========================================================

function githubConfig(env) {
  if (
    !env.GITHUB_TOKEN ||
    !env.GITHUB_OWNER ||
    !env.GITHUB_REPO
  ) {
    throw new Error(
      "Falta configurar GITHUB_TOKEN, GITHUB_OWNER o GITHUB_REPO en Cloudflare."
    );
  }

  return {
    token: env.GITHUB_TOKEN,
    owner: env.GITHUB_OWNER,
    repo: env.GITHUB_REPO
  };
}

function githubHeaders(token) {
  return {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
    "User-Agent": "Electromedicina-CHET/1.0"
  };
}

function githubFileUrl(owner, repo) {
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/inventario.json`;
}

// ========================================================
// CONVERTIR TEXTO UTF-8 A BASE64
// ========================================================

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = "";

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(
      i,
      Math.min(i + chunkSize, bytes.length)
    );
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

// ========================================================
// CONVERTIR BASE64 A UTF-8
// ========================================================

function base64ToUtf8(base64) {
  const cleanBase64 = String(base64 || "")
    .replace(/\s/g, "");

  const binary = atob(cleanBase64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new TextDecoder().decode(bytes);
}

// ========================================================
// INVENTARIO: OBTENER DESDE GITHUB
// ========================================================

async function getGitHubInventory(env) {
  const config = githubConfig(env);

  const response = await fetch(
    githubFileUrl(config.owner, config.repo),
    {
      method: "GET",
      headers: githubHeaders(config.token)
    }
  );

  if (!response.ok) {
    const errorText = await response.text();

    throw new Error(
      `GitHub no pudo entregar el inventario (${response.status}): ${errorText.slice(0, 500)}`
    );
  }

  const file = await response.json();

  if (!file.content || !file.sha) {
    throw new Error(
      "GitHub devolvió un archivo de inventario incompleto."
    );
  }

  let inventory;

  try {
    inventory = JSON.parse(base64ToUtf8(file.content));
  } catch {
    throw new Error(
      "El archivo inventario.json de GitHub no contiene información válida."
    );
  }

  if (
    !inventory ||
    typeof inventory !== "object" ||
    !Array.isArray(inventory.equipos)
  ) {
    throw new Error(
      "El inventario de GitHub no contiene una lista válida de equipos."
    );
  }

  return {
    version: Number(inventory.version) || 1,
    equipos: inventory.equipos,
    sha: file.sha,
    updatedAt: inventory.updatedAt || null
  };
}

// ========================================================
// RUTA GET /inventario
// ========================================================

async function handleInventoryGet(env, headers) {
  try {
    const inventory = await getGitHubInventory(env);

    return json({
      ok: true,
      version: inventory.version,
      equipos: inventory.equipos,
      sha: inventory.sha,
      updatedAt: inventory.updatedAt
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo obtener el inventario."
    }, 500, headers);
  }
}

// ========================================================
// RUTA PUT /inventario
// ========================================================

async function handleInventoryPut(request, env, headers) {
  try {
    const contentType =
      request.headers.get("Content-Type") || "";

    if (!contentType.includes("application/json")) {
      return json({
        ok: false,
        error: "Se esperaba una solicitud JSON."
      }, 415, headers);
    }

    const rawBody = await request.text();

    if (rawBody.length > 7 * 1024 * 1024) {
      return json({
        ok: false,
        error: "El inventario supera el tamaño permitido."
      }, 413, headers);
    }

    let body;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({
        ok: false,
        error: "La solicitud contiene información inválida."
      }, 400, headers);
    }

    if (
      !body ||
      !Array.isArray(body.equipos) ||
      typeof body.sha !== "string" ||
      !body.sha.trim()
    ) {
      return json({
        ok: false,
        error: "Se requiere la lista de equipos y el SHA descargado previamente."
      }, 400, headers);
    }

    const current = await getGitHubInventory(env);

    if (body.sha !== current.sha) {
      return json({
        ok: false,
        conflict: true,
        error: "El inventario fue modificado desde otro dispositivo. Debes actualizarlo antes de guardar.",
        currentVersion: current.version,
        currentSha: current.sha
      }, 409, headers);
    }

    const config = githubConfig(env);

    const newInventory = {
      version: current.version + 1,
      equipos: body.equipos,
      updatedAt: new Date().toISOString()
    };

    const content = JSON.stringify(newInventory, null, 2);

    if (content.length > 5 * 1024 * 1024) {
      return json({
        ok: false,
        error: "El inventario supera el límite de 5 MB."
      }, 413, headers);
    }

    const githubResponse = await fetch(
      githubFileUrl(config.owner, config.repo),
      {
        method: "PUT",
        headers: githubHeaders(config.token),
        body: JSON.stringify({
          message: `Actualización del inventario CHET - versión ${newInventory.version}`,
          content: utf8ToBase64(content),
          sha: current.sha
        })
      }
    );

    if (!githubResponse.ok) {
      const errorText = await githubResponse.text();

      if (
        githubResponse.status === 409 ||
        githubResponse.status === 422
      ) {
        return json({
          ok: false,
          conflict: true,
          error: "GitHub detectó que el inventario cambió durante el guardado. Actualiza los datos e inténtalo nuevamente."
        }, 409, headers);
      }

      return json({
        ok: false,
        error: `GitHub no pudo guardar el inventario (${githubResponse.status}): ${errorText.slice(0, 500)}`
      }, 502, headers);
    }

    const savedFile = await githubResponse.json();

    return json({
      ok: true,
      message: "Inventario actualizado correctamente.",
      version: newInventory.version,
      equipos: newInventory.equipos,
      sha: savedFile.content?.sha || null,
      updatedAt: newInventory.updatedAt
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo guardar el inventario."
    }, 500, headers);
  }
}

// ========================================================
// HISTORIAL: URLS Y LECTURA DE GITHUB
// ========================================================

function githubContentsUrl(owner, repo, path) {
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function isValidDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

async function getDailyReports(env, dateKey) {
  const config = githubConfig(env);
  const path = `reportes/${dateKey}.json`;

  const response = await fetch(
    githubContentsUrl(config.owner, config.repo, path),
    {
      method: "GET",
      headers: githubHeaders(config.token)
    }
  );

  if (response.status === 404) {
    return { reports: [], sha: null };
  }

  if (!response.ok) {
    const error = await response.text();
    throw new Error(
      `No se pudo leer ${path} (${response.status}): ${error.slice(0, 300)}`
    );
  }

  const file = await response.json();

  if (!file.content || !file.sha) {
    throw new Error(`El archivo ${path} está incompleto.`);
  }

  let parsed;

  try {
    parsed = JSON.parse(base64ToUtf8(file.content));
  } catch {
    throw new Error(`El archivo ${path} contiene JSON inválido.`);
  }

  if (!Array.isArray(parsed.reports)) {
    throw new Error(`El archivo ${path} no contiene una lista válida.`);
  }

  return {
    reports: parsed.reports,
    sha: file.sha
  };
}

// ========================================================
// HISTORIAL: VALIDACIÓN DE REPORTES
// ========================================================

const IMAGE_PATH_REGEX =
  /^(?:reportes-fotos\/[A-Za-z0-9_-]{8,128}\/foto_\d{1,2}\.jpg|reportes-fotos\/galeria\/\d{13}_[a-f0-9]{32}\.jpg)$/;

function sanitizeImageRefs(refs) {
  if (!Array.isArray(refs)) return [];

  return refs.slice(0, 20).map(ref => {
    if (!ref || typeof ref !== "object") return null;

    const path = String(ref.path || "");

    if (!IMAGE_PATH_REGEX.test(path)) return null;

    return {
      path,
      name: String(ref.name || "foto.jpg").slice(0, 120),
      type: "image/jpeg"
    };
  }).filter(Boolean);
}

function validateIncomingReport(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    throw new Error("Se recibió un reporte inválido.");
  }

  if (
    typeof report.id !== "string" ||
    !report.id.trim() ||
    report.id.length > 160
  ) {
    throw new Error("Un reporte no tiene un identificador válido.");
  }

  if (!isValidDateKey(report.dateKey)) {
    throw new Error("Un reporte tiene una fecha inválida.");
  }

  if (
    typeof report.createdAt !== "string" ||
    Number.isNaN(Date.parse(report.createdAt))
  ) {
    throw new Error("Un reporte tiene una fecha de creación inválida.");
  }

  if (
    !report.data ||
    typeof report.data !== "object" ||
    Array.isArray(report.data)
  ) {
    throw new Error("Un reporte no contiene datos válidos.");
  }

  if (
    typeof report.text !== "string" ||
    !report.text.trim()
  ) {
    throw new Error("Un reporte no contiene el texto generado.");
  }

  const data = {};

  for (const key of FIELDS) {
    const value = report.data[key];
    data[key] = typeof value === "string"
      ? value.slice(0, 10000)
      : "";
  }

  // La fecha de agrupación es la fecha del reporte,
  // no la fecha en que se sincronizó.
  data.fechaReporte = report.dateKey;

  return {
    id: report.id.trim(),
    createdAt: report.createdAt,
    dateKey: report.dateKey,
    data,
    text: report.text.slice(0, 30000),
    imageRefs: sanitizeImageRefs(report.imageRefs)
  };
}

// ========================================================
// HISTORIAL: GUARDADO SEGURO POR DÍA
// ========================================================

async function saveDailyReportsWithRetry(env, dateKey, incoming) {
  const config = githubConfig(env);
  const path = `reportes/${dateKey}.json`;
  const url = githubContentsUrl(config.owner, config.repo, path);

  for (let attempt = 1; attempt <= 6; attempt++) {
    const current = await getDailyReports(env, dateKey);

    const byId = new Map();

    for (const report of current.reports) {
      if (report && typeof report.id === "string") {
        byId.set(report.id, report);
      }
    }

    let added = 0;

    for (const report of incoming) {
      const existing = byId.get(report.id);

      if (!existing) {
        byId.set(report.id, report);
        added++;
        continue;
      }

      // El texto y los datos del primer envío no se modifican.
      // Solo se completan las fotografías si el reporte guardado
      // todavía no las tenía (por ejemplo, sincronización interrumpida).
      const savedRefs = Array.isArray(existing.imageRefs)
        ? existing.imageRefs
        : [];

      if (report.imageRefs.length > savedRefs.length) {
        byId.set(report.id, {
          ...existing,
          imageRefs: report.imageRefs
        });
        added++;
      }
    }

    const merged = Array.from(byId.values());

    // Si todos los IDs ya existen, no es necesario escribir.
    if (added === 0) {
      return {
        dateKey,
        saved: 0,
        total: merged.length
      };
    }

    const document = {
      version: 1,
      date: dateKey,
      updatedAt: new Date().toISOString(),
      reports: merged
    };

    const content = JSON.stringify(document, null, 2);

    if (content.length > 5 * 1024 * 1024) {
      throw new Error(
        `El historial del día ${dateKey} supera los 5 MB.`
      );
    }

    const body = {
      message: `Historial de reportes CHET - ${dateKey}`,
      content: utf8ToBase64(content)
    };

    if (current.sha) {
      body.sha = current.sha;
    }

    const response = await fetch(url, {
      method: "PUT",
      headers: githubHeaders(config.token),
      body: JSON.stringify(body)
    });

    if (response.ok) {
      return {
        dateKey,
        saved: added,
        total: merged.length
      };
    }

    const errorText = await response.text();

    if (
      response.status === 409 ||
      response.status === 422
    ) {
      // Otro teléfono modificó el archivo.
      // Se vuelve a leer, fusionar y reintentar.
      if (attempt < 6) {
        continue;
      }

      throw new Error(
        `Conflicto simultáneo al guardar ${path}. Se agotaron los reintentos.`
      );
    }

    throw new Error(
      `GitHub no pudo guardar ${path} (${response.status}): ${errorText.slice(0, 400)}`
    );
  }

  throw new Error(
    `No se pudo guardar el historial del día ${dateKey}.`
  );
}

// ========================================================
// HISTORIAL: POST /reportes
// ========================================================

async function handleReportsPost(request, env, headers) {
  try {
    const contentType =
      request.headers.get("Content-Type") || "";

    if (!contentType.includes("application/json")) {
      return json({
        ok: false,
        error: "Se esperaba una solicitud JSON."
      }, 415, headers);
    }

    const rawBody = await request.text();

    if (rawBody.length > 1024 * 1024) {
      return json({
        ok: false,
        error: "La solicitud del historial supera 1 MB."
      }, 413, headers);
    }

    let body;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({
        ok: false,
        error: "El JSON del historial no es válido."
      }, 400, headers);
    }

    if (
      !body ||
      !Array.isArray(body.reports) ||
      body.reports.length < 1 ||
      body.reports.length > 100
    ) {
      return json({
        ok: false,
        error: "Envía entre 1 y 100 reportes por solicitud."
      }, 400, headers);
    }

    const groups = new Map();
    const validReports = [];

    for (const item of body.reports) {
      const report = validateIncomingReport(item);
      validReports.push(report);

      if (!groups.has(report.dateKey)) {
        groups.set(report.dateKey, []);
      }

      groups.get(report.dateKey).push(report);
    }

    const results = [];

    for (const [dateKey, reports] of groups) {
      const result = await saveDailyReportsWithRetry(
        env,
        dateKey,
        reports
      );

      results.push(result);
    }

    // Red de seguridad: si el teléfono guardó el reporte sin Internet,
    // el equipo se registra cuando el historial llega al servidor.
    const inventory = await registerInventoryFromReports(env, validReports);

    return json({
      ok: true,
      message: "Historial sincronizado.",
      saved: results.reduce((sum, item) => sum + item.saved, 0),
      days: results,
      inventory
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo guardar el historial."
    }, 500, headers);
  }
}

// ========================================================
// HISTORIAL: GET /reportes (paginado)
// ========================================================

// 25 archivos diarios + 1 listado = 26 subsolicitudes por invocación,
// por debajo del límite de subsolicitudes de Cloudflare Workers.
// La app solicita páginas sucesivas mientras exista nextPage.
const REPORTS_PAGE_SIZE = 25;

async function handleReportsGet(request, env, headers) {
  try {
    const config = githubConfig(env);

    const pageParam = Number(
      new URL(request.url).searchParams.get("page") || 1
    );

    const page = Number.isFinite(pageParam)
      ? Math.max(1, Math.min(400, Math.floor(pageParam)))
      : 1;

    const directoryResponse = await fetch(
      githubContentsUrl(config.owner, config.repo, "reportes"),
      {
        method: "GET",
        headers: githubHeaders(config.token)
      }
    );

    if (directoryResponse.status === 404) {
      return json({
        ok: true,
        reports: [],
        days: [],
        count: 0,
        page,
        nextPage: null
      }, 200, headers);
    }

    if (!directoryResponse.ok) {
      const error = await directoryResponse.text();

      throw new Error(
        `GitHub no pudo listar el historial (${directoryResponse.status}): ${error.slice(0, 400)}`
      );
    }

    const files = await directoryResponse.json();

    if (!Array.isArray(files)) {
      throw new Error("GitHub devolvió un directorio de historial inválido.");
    }

    // Se ordena y se pagina aquí mismo: no se depende de que GitHub
    // pagine el listado de directorios.
    const dailyFiles = files
      .filter(file =>
        file &&
        file.type === "file" &&
        /^\d{4}-\d{2}-\d{2}\.json$/.test(file.name || "") &&
        isValidDateKey(file.name.slice(0, 10))
      )
      .sort((a, b) => b.name.localeCompare(a.name));

    const startIndex = (page - 1) * REPORTS_PAGE_SIZE;
    const pageFiles = dailyFiles.slice(
      startIndex,
      startIndex + REPORTS_PAGE_SIZE
    );

    const nextPage =
      startIndex + REPORTS_PAGE_SIZE < dailyFiles.length
        ? page + 1
        : null;

    const allReports = [];
    const days = [];

    for (const file of pageFiles) {
      const dateKey = file.name.slice(0, 10);
      const daily = await getDailyReports(env, dateKey);

      for (const report of daily.reports) {
        if (report && typeof report.id === "string") {
          allReports.push({
            ...report,
            imageRefs: sanitizeImageRefs(report.imageRefs)
          });
        }
      }

      days.push({
        date: dateKey,
        count: daily.reports.length
      });
    }

    // Orden descendente por fecha del reporte.
    allReports.sort((a, b) => {
      const dateCompare = String(b.dateKey || "")
        .localeCompare(String(a.dateKey || ""));

      if (dateCompare !== 0) return dateCompare;

      return String(b.createdAt || "")
        .localeCompare(String(a.createdAt || ""));
    });

    days.sort((a, b) => b.date.localeCompare(a.date));

    return json({
      ok: true,
      reports: allReports,
      days,
      count: allReports.length,
      page,
      nextPage
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo consultar el historial."
    }, 500, headers);
  }
}

// ========================================================
// HISTORIAL: FOTOGRAFÍAS EN GITHUB (reportes-fotos/)
// ========================================================

const MAX_PHOTO_BYTES = 900 * 1024;

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;

  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }

  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(String(value || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

// POST /reportes/imagenes?id=ID&index=N
async function handleReportImagePost(request, env, headers) {
  try {
    const url = new URL(request.url);
    const id = String(url.searchParams.get("id") || "");
    const index = Number(url.searchParams.get("index"));

    if (
      !/^[A-Za-z0-9_-]{8,128}$/.test(id) ||
      !Number.isInteger(index) ||
      index < 0 ||
      index > 19
    ) {
      return json({
        ok: false,
        error: "Identificador o número de fotografía inválido."
      }, 400, headers);
    }

    const contentType = (request.headers.get("Content-Type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();

    if (contentType !== "image/jpeg") {
      return json({
        ok: false,
        error: "Las fotografías deben estar convertidas a JPG."
      }, 415, headers);
    }

    const bytes = new Uint8Array(await request.arrayBuffer());

    if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) {
      return json({
        ok: false,
        error: "La fotografía supera el límite de 900 KB o está vacía."
      }, 413, headers);
    }

    // Firma JPEG (FF D8 FF): evita guardar archivos que no son imágenes.
    if (bytes[0] !== 0xFF || bytes[1] !== 0xD8 || bytes[2] !== 0xFF) {
      return json({
        ok: false,
        error: "El archivo recibido no es una imagen JPG válida."
      }, 415, headers);
    }

    const config = githubConfig(env);
    const path = `reportes-fotos/${id}/foto_${index + 1}.jpg`;
    const fileUrl = githubContentsUrl(config.owner, config.repo, path);

    // Si la foto ya existe (reintento), se reemplaza usando su SHA.
    let sha = null;

    const existing = await fetch(fileUrl, {
      method: "GET",
      headers: githubHeaders(config.token)
    });

    if (existing.ok) {
      const old = await existing.json();
      sha = old.sha || null;
    } else if (existing.status !== 404) {
      const detail = await existing.text();

      throw new Error(
        `No se pudo revisar la fotografía (${existing.status}): ${detail.slice(0, 180)}`
      );
    }

    const body = {
      message: `Fotografía de reporte CHET ${id} #${index + 1}`,
      content: bytesToBase64(bytes)
    };

    if (sha) body.sha = sha;

    const saved = await fetch(fileUrl, {
      method: "PUT",
      headers: githubHeaders(config.token),
      body: JSON.stringify(body)
    });

    if (!saved.ok) {
      const detail = await saved.text();

      throw new Error(
        `GitHub no pudo guardar la fotografía (${saved.status}): ${detail.slice(0, 220)}`
      );
    }

    return json({ ok: true, path }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo guardar la fotografía."
    }, 500, headers);
  }
}

// Galería independiente para la reseña fotográfica: no requiere reporte, texto ni fecha manual.
// La marca temporal del nombre del archivo registra automáticamente cuándo se subió.
async function handleStandaloneGalleryPost(request, env, headers) {
  try {
    const type = (request.headers.get("Content-Type") || "").toLowerCase();
    if (type !== "image/jpeg") return json({ok:false,error:"La imagen debe convertirse a JPG."},415,headers);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) return json({ok:false,error:"La imagen supera 900 KB o está vacía."},413,headers);
    const config = githubConfig(env);
    const stamp = Date.now();
    const id = crypto.randomUUID().replace(/-/g, "");
    const path = `reportes-fotos/galeria/${stamp}_${id}.jpg`;
    const saved = await fetch(githubContentsUrl(config.owner, config.repo, path), {
      method:"PUT", headers:githubHeaders(config.token),
      body:JSON.stringify({message:"Fotografía independiente reseña CHET",content:bytesToBase64(bytes)})
    });
    if (!saved.ok) { const detail=await saved.text(); throw new Error(`GitHub no pudo guardar la imagen (${saved.status}): ${detail.slice(0,180)}`); }
    return json({ok:true,path,timestamp:stamp},200,headers);
  } catch (error) { return json({ok:false,error:error.message||"No se pudo guardar la imagen."},500,headers); }
}
async function handleStandaloneGalleryGet(request, env, headers) {
  try {
    const config = githubConfig(env);
    const response = await fetch(githubContentsUrl(config.owner, config.repo, "reportes-fotos/galeria"), {headers:githubHeaders(config.token)});
    if (response.status === 404) return json({ok:true,photos:[]},200,headers);
    if (!response.ok) { const detail=await response.text(); throw new Error(`No se pudo consultar la galería (${response.status}): ${detail.slice(0,160)}`); }
    const files = await response.json();
    const photos = (Array.isArray(files)?files:[]).filter(f=>f.type==="file" && /^\d{13}_[a-f0-9]{32}\.jpg$/.test(f.name)).map(f=>({path:`reportes-fotos/galeria/${f.name}`,timestamp:Number(f.name.split("_")[0])}));
    return json({ok:true,photos},200,headers);
  } catch (error) { return json({ok:false,error:error.message||"No se pudo consultar la galería."},500,headers); }
}

// GET /reportes/imagen?path=reportes-fotos/ID/foto_N.jpg
async function handleReportImageGet(request, env, headers) {
  try {
    const path = String(
      new URL(request.url).searchParams.get("path") || ""
    );

    if (!IMAGE_PATH_REGEX.test(path)) {
      return json({
        ok: false,
        error: "Ruta de fotografía inválida."
      }, 400, headers);
    }

    const config = githubConfig(env);

    const response = await fetch(
      githubContentsUrl(config.owner, config.repo, path),
      {
        method: "GET",
        headers: githubHeaders(config.token)
      }
    );

    if (!response.ok) {
      const detail = await response.text();

      return json({
        ok: false,
        error: response.status === 404
          ? "Fotografía no encontrada."
          : `No se pudo leer la fotografía (${response.status}): ${detail.slice(0, 160)}`
      }, response.status === 404 ? 404 : 502, headers);
    }

    const file = await response.json();

    if (!file.content || file.encoding !== "base64") {
      return json({
        ok: false,
        error: "El archivo de fotografía no está disponible."
      }, 502, headers);
    }

    const outHeaders = new Headers(headers);

    outHeaders.set("Content-Type", "image/jpeg");
    outHeaders.set("Cache-Control", "public, max-age=86400");
    outHeaders.set("X-Content-Type-Options", "nosniff");
    outHeaders.set("Cross-Origin-Resource-Policy", "cross-origin");

    return new Response(base64ToBytes(file.content), {
      status: 200,
      headers: outHeaders
    });

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo descargar la fotografía."
    }, 500, headers);
  }
}

// ========================================================
// INVENTARIO DESDE REPORTES (v50)
// Verifica si el equipo de un reporte existe en el inventario
// central y, si no existe, lo registra automáticamente.
//
//   POST /inventario/desde-reporte   Registro inmediato al guardar
//   POST /reportes                   Red de seguridad: también registra
//                                    los equipos de reportes sincronizados
//                                    tarde (teléfono que estuvo sin Internet)
//
// Resultados por equipo:
//   created              Se agregó al inventario
//   already_registered   Ya existía (por serial o bien nacional)
//   possible_duplicate   Coincide en servicio+equipo+marca+modelo
//   identity_conflict    Serial y bien nacional apuntan a registros distintos
//   previously_deleted   El usuario lo eliminó antes del inventario
//   insufficient_data    Sin serial/bien nacional y sin datos para distinguirlo
// ========================================================

const INVENTORY_PLACEHOLDERS = new Set([
  "s/b", "sb", "sin bien", "sin bien nacional", "sin serial",
  "no tiene", "no visible", "n v", "nv", "n/a", "na", "n a",
  "none", "null", "undefined", "-", "--", "0", "pendiente",
  "por asignar"
]);

function reportInventoryNorm(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function reportInventoryUsableId(value) {
  const valueNorm = reportInventoryNorm(value);
  return !valueNorm || INVENTORY_PLACEHOLDERS.has(valueNorm)
    ? ""
    : valueNorm;
}

// Misma regla que inventario-app.js: Equipo, Marca y Modelo en
// formato oración. Serial y Bien Nacional nunca se modifican.
function reportInventorySentenceCase(value) {
  const text = String(value || "").trim().replace(/\s+/g, " ");
  if (!text) return "";
  const lower = text.toLocaleLowerCase("es");
  return lower.charAt(0).toLocaleUpperCase("es") + lower.slice(1);
}

// Misma tabla de servicios que inventario-app.js (canonicalService).
const INVENTORY_SERVICE_MAP = {
  "uci": "UCI Adultos", "uci adulto": "UCI Adultos", "uci adultos": "UCI Adultos",
  "u c i adulto": "UCI Adultos", "u c i adultos": "UCI Adultos",
  "equipos de uci": "UCI Adultos", "equipos de u c i adulto": "UCI Adultos",
  "uci pediatrico": "UCI Pediátrico", "uci pediatrica": "UCI Pediátrico",
  "quirofano de pediatria": "Quirófano Pediátrico",
  "quirofano pediatria": "Quirófano Pediátrico",
  "quirofano pediatrico": "Quirófano Pediátrico",
  "quirofano adulto": "Quirófano de Adultos",
  "quirofano adultos": "Quirófano de Adultos",
  "quirofano de adulto": "Quirófano de Adultos",
  "emergencia adulto": "Emergencia Adulto",
  "emergencia adultos": "Emergencia Adulto",
  "emergencia pediatrica": "Emergencia Pediátrica",
  "emergencia pediatrico": "Emergencia Pediátrica",
  "quirofano neurocirugia": "Quirófano de Neurocirugía",
  "quirofano de neurocirugia": "Quirófano de Neurocirugía",
  "quirofano tryor": "Quirófano de Tryor",
  "quirofano de tryor": "Quirófano de Tryor",
  "quirofano orl": "Quirófano de ORL",
  "quirofano de orl": "Quirófano de ORL",
  "oftalmologia": "Oftalmología", "oftamologia": "Oftalmología",
  "medicina fisica y rehabilitacion": "Medicina Física y Rehabilitación",
  "rehabilitacion cardiorespiratorio": "Rehabilitación Cardiorrespiratoria",
  "rehabilitacion cardiorrespiratorio": "Rehabilitación Cardiorrespiratoria",
  "rehabilitacion cardiorrespiratoria": "Rehabilitación Cardiorrespiratoria",
  "cardiologia adulto": "Cardiología Adultos",
  "cardiologia adultos": "Cardiología Adultos",
  "gastroenterologia adultos": "Gastroenterología Adultos",
  "nefrologia adulto": "Nefrología Adultos",
  "nefrologia adultos": "Nefrología Adultos",
  "cirugia a": "Cirugía A", "cirugia b": "Cirugía B",
  "medicina a": "Medicina A", "medicina b": "Medicina B",
  "maternidad": "Maternidad",
  "central de suministro": "Central de Suministro",
  "unidad de colon, recto y ano (ucra)": "UCRA", "ucra": "UCRA",
  "traumatologia adulto": "Traumatología Adultos",
  "traumatologia adultos": "Traumatología Adultos",
  "hematologia pediatrica": "Hematología Pediátrica",
  "banco de osteosintesis": "Banco de Osteosíntesis",
  "cirugia plastica adulto": "Cirugía Plástica Adultos",
  "cirugia plastica adultos": "Cirugía Plástica Adultos",
  "especialidades adulto": "Especialidades Adultos",
  "especialidades adultos": "Especialidades Adultos",
  "banco de sangre": "Banco de Sangre",
  "dermatologia": "Dermatología",
  "quirofano de maxilo facial": "Quirófano de Maxilofacial",
  "maxilofacial": "Quirófano de Maxilofacial",
  "neonatologia pediatrica": "Neonatología Pediátrica",
  "salud respiratoria": "Salud Respiratoria",
  "siempre": "Siempre",
  "emergencia": "Emergencia sin especificar"
};

function reportInventoryService(raw) {
  let n = reportInventoryNorm(raw)
    .replace(/^equipos( medicos)?( de)?\s+/, "")
    .replace(/^equipos\s+/, "")
    .trim();

  n = n.replace(/^quirofano(?:\s+de)+\s*/, "quirofano ");

  if (!n) return "";
  if (Object.prototype.hasOwnProperty.call(INVENTORY_SERVICE_MAP, n)) {
    return INVENTORY_SERVICE_MAP[n];
  }
  if (n.startsWith("quirofano ")) {
    return "Quirófano de " + n.slice(10).replace(/\b\w/g, c => c.toUpperCase());
  }
  return n.replace(/\b\w/g, c => c.toUpperCase());
}

function reportInventoryStatus(value) {
  const status = String(value || "").trim();

  if (
    status === "Operativo" ||
    status === "Operativo con observaciones"
  ) return "OPERATIVO";

  if (
    status === "Fuera de servicio" ||
    status === "Pendiente por repuestos" ||
    status === "Pendiente por evaluación técnica"
  ) return "INOPERATIVO";

  return "SIN INFORMACIÓN";
}

function reportInventoryFingerprint(row) {
  const values = [row.Servicio, row.Equipo, row.Marca, row.Modelo]
    .map((v, i) => i === 0
      ? reportInventoryNorm(reportInventoryService(v))
      : reportInventoryNorm(v));

  return values.every(Boolean) ? values.join("|") : "";
}

function reportInventoryCompare(report, row) {
  const reportSerial = reportInventoryUsableId(report.Serial);
  const rowSerial = reportInventoryUsableId(row.Serial);

  const reportAsset = reportInventoryUsableId(
    report["N.º de bien / nacional"]
  );
  const rowAsset = reportInventoryUsableId(
    row["N.º de bien / nacional"]
  );

  const serialMatch =
    Boolean(reportSerial && rowSerial && reportSerial === rowSerial);

  const assetMatch =
    Boolean(reportAsset && rowAsset && reportAsset === rowAsset);

  // Un identificador apunta a un registro y el otro lo contradice:
  // no se fusiona ni se crea automáticamente.
  if (
    (serialMatch && reportAsset && rowAsset && reportAsset !== rowAsset) ||
    (assetMatch && reportSerial && rowSerial && reportSerial !== rowSerial)
  ) {
    return "identity_conflict";
  }

  if (assetMatch || serialMatch) return "already_registered";

  const reportFp = reportInventoryFingerprint(report);

  if (reportFp && reportFp === reportInventoryFingerprint(row)) {
    return "possible_duplicate";
  }

  return "";
}

// Convierte los datos de un reporte en una fila de inventario.
function reportInventoryRowFromData(source) {
  const data = source && typeof source === "object" ? source : {};

  return {
    Servicio: reportInventoryService(String(data.servicio || "").slice(0, 300)),
    Equipo: reportInventorySentenceCase(String(data.equipo || "").slice(0, 300)),
    Marca: reportInventorySentenceCase(String(data.marca || "").slice(0, 200)),
    Modelo: reportInventorySentenceCase(String(data.modelo || "").slice(0, 200)),
    Serial: String(data.serial || "").trim().slice(0, 200),
    "N.º de bien / nacional": String(data.bienNacional || "").trim().slice(0, 200),
    Estatus: reportInventoryStatus(data.estatus)
  };
}

// Clasifica un equipo contra el inventario sin escribir nada.
function classifyReportEquipment(item, activeRows, deletedRows) {
  if (!item.Equipo) {
    return { status: "insufficient_data", matchedId: null };
  }

  let weak = null;

  for (const row of activeRows) {
    const result = reportInventoryCompare(item, row);

    if (result === "identity_conflict") {
      return { status: result, matchedId: row._id || null };
    }

    if (result === "already_registered") {
      return { status: result, matchedId: row._id || null };
    }

    if (result === "possible_duplicate" && !weak) {
      weak = { status: result, matchedId: row._id || null };
    }
  }

  if (weak) return weak;

  // Solo una eliminación explícita del usuario bloquea el registro.
  // inventario-app.js descartaría de todos modos la copia nueva.
  for (const row of deletedRows) {
    if (reportInventoryCompare(item, row) === "already_registered") {
      return { status: "previously_deleted", matchedId: row._id || null };
    }
  }

  // Sin serial ni bien nacional hace falta la huella completa
  // (servicio + equipo + marca + modelo); de lo contrario cada reporte
  // crearía un registro nuevo del mismo equipo.
  const hasId =
    reportInventoryUsableId(item.Serial) ||
    reportInventoryUsableId(item["N.º de bien / nacional"]);

  if (!hasId && !reportInventoryFingerprint(item)) {
    return { status: "insufficient_data", matchedId: null };
  }

  return { status: "create", matchedId: null };
}

// Núcleo: lee el inventario una vez, clasifica todos los equipos
// y guarda en un solo PUT los que faltan. Ante un conflicto de SHA
// (otro teléfono guardó a la vez) relee y vuelve a evaluar.
async function registerEquipmentsInInventory(env, items, sourceLabel) {
  const config = githubConfig(env);
  const fileUrl = githubFileUrl(config.owner, config.repo);

  for (let attempt = 1; attempt <= 6; attempt++) {
    const current = await getGitHubInventory(env);

    const activeRows = current.equipos.filter(row =>
      row && typeof row === "object" && !row._deleted && !row._metaType
    );

    const deletedRows = current.equipos.filter(row =>
      row && typeof row === "object" && row._deleted &&
      row._deletedReason === "user-delete"
    );

    const now = new Date().toISOString();
    const nowMs = Date.now();
    const results = [];
    const added = [];
    const events = [];

    for (const item of items) {
      const outcome = classifyReportEquipment(
        item,
        [...activeRows, ...added],
        deletedRows
      );

      if (outcome.status !== "create") {
        results.push(outcome);
        continue;
      }

      const uid = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

      const equipment = {
        Servicio: item.Servicio,
        Equipo: item.Equipo,
        Marca: item.Marca,
        Modelo: item.Modelo,
        Serial: item.Serial,
        "N.º de bien / nacional": item["N.º de bien / nacional"],
        Estatus: item.Estatus,
        "Empresa / observaciones": "",
        "Hoja de origen": sourceLabel,
        "Fila de origen": "",
        "Revisión": "",
        _id: `reporte-${uid}`,
        _syncUpdatedAt: nowMs
      };

      events.push({
        _id: `reg-${uid}`,
        _metaType: "registrationEvent",
        eventType: "equipment-added",
        registeredAt: now,
        source: sourceLabel,
        Servicio: equipment.Servicio,
        Equipo: equipment.Equipo,
        Marca: equipment.Marca,
        Modelo: equipment.Modelo,
        Serial: equipment.Serial,
        bienNacional: equipment["N.º de bien / nacional"],
        _syncUpdatedAt: nowMs
      });

      added.push(equipment);
      results.push({
        status: "created",
        matchedId: equipment._id,
        equipo: equipment
      });
    }

    // Nada nuevo: no se escribe en GitHub.
    if (!added.length) {
      return {
        results,
        version: current.version,
        sha: current.sha,
        updatedAt: current.updatedAt,
        written: false
      };
    }

    const newInventory = {
      version: current.version + 1,
      equipos: [...current.equipos, ...added, ...events],
      updatedAt: now
    };

    const content = JSON.stringify(newInventory, null, 2);

    if (content.length > 5 * 1024 * 1024) {
      throw new Error("El inventario supera el límite de 5 MB.");
    }

    const saved = await fetch(fileUrl, {
      method: "PUT",
      headers: githubHeaders(config.token),
      body: JSON.stringify({
        message: `Registro automático desde reporte CHET - versión ${newInventory.version}`,
        content: utf8ToBase64(content),
        sha: current.sha
      })
    });

    if (saved.ok) {
      const savedFile = await saved.json();

      return {
        results,
        version: newInventory.version,
        sha: savedFile.content?.sha || null,
        updatedAt: newInventory.updatedAt,
        written: true
      };
    }

    const errorText = await saved.text();

    if (saved.status === 409 || saved.status === 422) {
      if (attempt < 6) continue;

      const conflict = new Error(
        "El inventario cambió simultáneamente desde otro dispositivo. Vuelve a guardar el reporte."
      );
      conflict.conflict = true;
      throw conflict;
    }

    throw new Error(
      `GitHub no pudo guardar el equipo (${saved.status}): ${errorText.slice(0, 350)}`
    );
  }

  throw new Error("No se pudo completar el registro automático.");
}

const REPORT_INVENTORY_MESSAGES = {
  created: "Equipo agregado al inventario central.",
  already_registered: "El equipo ya está registrado. No se creó otro registro ni se modificaron sus datos.",
  possible_duplicate: "Existe una posible coincidencia por servicio, equipo, marca y modelo. No se creó otro registro para evitar duplicados.",
  identity_conflict: "El serial y el bien nacional del reporte pertenecen a registros distintos. No se modificó el inventario.",
  previously_deleted: "Este equipo fue eliminado del inventario por un usuario. No se volvió a crear automáticamente.",
  insufficient_data: "Faltan datos para registrarlo sin riesgo de duplicados: indica serial, bien nacional o servicio, marca y modelo."
};

// POST /inventario/desde-reporte
async function handleReportInventoryPost(request, env, headers) {
  try {
    const contentType = request.headers.get("Content-Type") || "";

    if (!contentType.includes("application/json")) {
      return json({
        ok: false,
        error: "Se esperaba una solicitud JSON."
      }, 415, headers);
    }

    const rawBody = await request.text();

    if (rawBody.length > 64 * 1024) {
      return json({
        ok: false,
        error: "La información del reporte supera el tamaño permitido."
      }, 413, headers);
    }

    let body;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({
        ok: false,
        error: "La solicitud contiene JSON inválido."
      }, 400, headers);
    }

    const source = body && body.data;

    if (!source || typeof source !== "object" || Array.isArray(source)) {
      return json({
        ok: false,
        error: "No se recibieron los datos del equipo."
      }, 400, headers);
    }

    const item = reportInventoryRowFromData(source);

    if (!item.Equipo) {
      return json({
        ok: false,
        error: "El reporte debe incluir el nombre del equipo."
      }, 400, headers);
    }

    const outcome = await registerEquipmentsInInventory(
      env,
      [item],
      "Reporte de mantenimiento"
    );

    const result = outcome.results[0];

    return json({
      ok: true,
      status: result.status,
      message: REPORT_INVENTORY_MESSAGES[result.status] || "",
      matchedId: result.matchedId,
      ...(result.equipo ? { equipo: result.equipo } : {}),
      version: outcome.version,
      sha: outcome.sha,
      updatedAt: outcome.updatedAt
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      ...(error.conflict ? { conflict: true } : {}),
      error: error.message || "No se pudo registrar el equipo desde el reporte."
    }, error.conflict ? 409 : 500, headers);
  }
}

// Registro por lotes para POST /reportes. Nunca lanza errores:
// el historial ya se guardó y no debe fallar por el inventario.
async function registerInventoryFromReports(env, reports) {
  try {
    const items = [];

    const ordered = [...reports].sort((a, b) =>
      String(a.createdAt).localeCompare(String(b.createdAt))
    );

    for (const report of ordered) {
      const item = reportInventoryRowFromData(report.data);
      if (item.Equipo) items.push(item);
    }

    if (!items.length) return { ok: true, created: 0, checked: 0 };

    const outcome = await registerEquipmentsInInventory(
      env,
      items,
      "Reporte de mantenimiento"
    );

    return {
      ok: true,
      checked: items.length,
      created: outcome.results.filter(r => r.status === "created").length
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message || "No se pudo actualizar el inventario."
    };
  }
}

// ========================================================
// EXTRAER TEXTO DE WORKERS AI
// ========================================================

function getText(result) {
  const value = result?.response ?? result?.result;

  if (typeof value !== "string") {
    throw new Error("La inteligencia artificial no devolvió texto.");
  }

  return value.trim();
}

// ========================================================
// ACEPTACIÓN DE LICENCIA
// ========================================================

async function ensureLicense(env) {
  if (licenseAccepted) return;

  if (!licensePromise) {
    licensePromise = (async () => {
      await env.AI.run(MODEL, {
        prompt: "agree",
        max_tokens: 1
      });
    })();
  }

  try {
    await licensePromise;
    licenseAccepted = true;
  } catch (error) {
    licensePromise = null;

    throw new Error(
      "No se pudo completar la aceptación de la licencia de Llama 3.2: " +
      (error.message || "Error de Cloudflare.")
    );
  }
}

// ========================================================
// CONVERTIR BASE64 A BYTES
// ========================================================

function decodeImage(dataUrl) {
  const match = dataUrl.match(
    /^data:image\/(?:jpeg|jpg|png|webp);base64,([\s\S]+)$/i
  );

  if (!match) {
    throw new Error(
      "Formato de imagen no compatible. Utiliza JPG, PNG o WEBP."
    );
  }

  const base64 = match[1].replace(/\s/g, "");

  if (base64.length > 10000000) {
    throw new Error("Una fotografía supera el tamaño permitido.");
  }

  let binary;

  try {
    binary = atob(base64);
  } catch {
    throw new Error("No se pudo decodificar una fotografía.");
  }

  if (binary.length > 7 * 1024 * 1024) {
    throw new Error("Una fotografía supera los 7 MB permitidos.");
  }

  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return Array.from(bytes);
}

// ========================================================
// ELIMINAR REPETICIONES EXACTAS SIN RESUMIR
// ========================================================

function removeRepeatedSentences(value) {
  if (typeof value !== "string" || !value.trim()) {
    return value || "";
  }

  const sentences = value.match(/[^.!?]+[.!?]+|[^.!?]+$/g);

  if (!sentences) return value.trim();

  const seen = new Set();
  const output = [];

  for (const sentence of sentences) {
    const clean = sentence.trim();
    const normalized = clean
      .toLowerCase()
      .replace(/\s+/g, " ");

    if (!normalized || seen.has(normalized)) continue;

    seen.add(normalized);
    output.push(clean);
  }

  return output.join(" ").trim();
}

// ========================================================
// EXTRAER UN OBJETO JSON COMPLETO
// ========================================================

function extractJSONObject(text) {
  const clean = String(text || "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = clean.indexOf("{");

  if (start === -1) {
    throw new Error("La IA no devolvió un objeto JSON.");
  }

  let depth = 0;
  let insideString = false;
  let escaped = false;

  for (let i = start; i < clean.length; i++) {
    const char = clean[i];

    if (insideString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        insideString = false;
      }
      continue;
    }

    if (char === '"') {
      insideString = true;
    } else if (char === "{") {
      depth++;
    } else if (char === "}") {
      depth--;

      if (depth === 0) {
        return clean.slice(start, i + 1);
      }
    }
  }

  throw new Error("La respuesta JSON llegó incompleta o fue truncada.");
}

// ========================================================
// INTERPRETAR JSON
// ========================================================

function parseFields(text) {
  const jsonText = extractJSONObject(text);

  let parsed;

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("La IA devolvió un JSON mal formado.");
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) {
    throw new Error("La respuesta no contiene un objeto JSON válido.");
  }

  return parsed;
}

// ========================================================
// LIMPIAR Y VALIDAR CAMPOS
// ========================================================

function cleanFields(fields, currentFields) {
  const clean = {};

  for (const key of FIELDS) {
    const generated = fields[key];
    const current = currentFields[key];

    let value =
      typeof generated === "string" && generated.trim()
        ? generated.trim()
        : typeof current === "string"
          ? current.trim()
          : "";

    if (key === "trabajos" || key === "recomendaciones") {
      value = removeRepeatedSentences(value);
    }

    clean[key] = value.slice(0, 4000);
  }

  if (!VALID_STATUS.includes(clean.estatus)) {
    clean.estatus =
      typeof currentFields.estatus === "string" &&
      VALID_STATUS.includes(currentFields.estatus)
        ? currentFields.estatus
        : "";
  }

  return clean;
}

// ========================================================
// LIMPIAR OBSERVACIONES REPETIDAS DE FOTOGRAFÍAS
// ========================================================

function uniqueObservations(observations) {
  const seen = new Set();

  return observations.filter(item => {
    const normalized = item
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();

    if (!normalized || seen.has(normalized)) return false;

    seen.add(normalized);
    return true;
  });
}

// ========================================================
// LLAMADA AL MODELO
// ========================================================

async function runModel(env, prompt, maxTokens = 2048) {
  const result = await env.AI.run(MODEL, {
    prompt,
    max_tokens: maxTokens,
    temperature: 0.1
  });

  return getText(result);
}

// ========================================================
// WORKER PRINCIPAL
// ========================================================

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGIN || "").trim();

    const headers = getCorsHeaders(origin, allowed);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    // OPTIONS: CORS

    if (request.method === "OPTIONS") {
      if (!validOrigin(origin, allowed)) {
        return json(
          { error: "Origen no autorizado." },
          403,
          headers
        );
      }

      return new Response(null, {
        status: 204,
        headers
      });
    }

    // FOTOGRAFÍA DEL HISTORIAL: GET /reportes/imagen
    // Se carga desde etiquetas <img>, que no envían Origin.

    if (path === "/reportes/imagen") {
      if (request.method !== "GET") {
        return json({
          ok: false,
          error: "Método no permitido para consultar fotografías."
        }, 405, headers);
      }

      if (!validImageReader(request, origin, allowed)) {
        return json(
          { error: "Origen no autorizado." },
          403,
          headers
        );
      }

      return handleReportImageGet(request, env, headers);
    }

    // VALIDAR ORIGEN

    if (!validOrigin(origin, allowed)) {
      return json(
        { error: "Origen no autorizado." },
        403,
        headers
      );
    }

    // Galería independiente de fotografías para la reseña fotográfica.
    if (path === "/reportes/galeria") {
      if (request.method === "POST") return handleStandaloneGalleryPost(request, env, headers);
      if (request.method === "GET") return handleStandaloneGalleryGet(request, env, headers);
      return json({ok:false,error:"Método no permitido para galería."},405,headers);
    }

    // ====================================================
    // INVENTARIO: GET Y PUT
    // ====================================================

    if (path === "/inventario/desde-reporte") {
      if (request.method === "POST") {
        return handleReportInventoryPost(request, env, headers);
      }

      return json({
        ok: false,
        error: "Método no permitido. Utiliza POST."
      }, 405, headers);
    }

    if (path === "/inventario") {
      if (request.method === "GET") {
        return handleInventoryGet(env, headers);
      }

      if (request.method === "PUT") {
        return handleInventoryPut(request, env, headers);
      }

      return json({
        ok: false,
        error: "Método no permitido para inventario. Utiliza GET o PUT."
      }, 405, headers);
    }

    // ====================================================
    // HISTORIAL DE REPORTES: GET Y POST
    // ====================================================

    if (path === "/reportes/imagenes") {
      if (request.method === "POST") {
        return handleReportImagePost(request, env, headers);
      }

      return json({
        ok: false,
        error: "Método no permitido para guardar fotografías. Utiliza POST."
      }, 405, headers);
    }

    if (path === "/reportes") {
      if (request.method === "GET") {
        return handleReportsGet(request, env, headers);
      }

      if (request.method === "POST") {
        return handleReportsPost(request, env, headers);
      }

      return json({
        ok: false,
        error: "Método no permitido para historial. Utiliza GET o POST."
      }, 405, headers);
    }

    // ====================================================
    // ESTADO DEL BACKEND
    // ====================================================

    if (path === "/" && request.method === "GET") {
      return json({
        status: "Backend ELECTROMEDICINA CHET activo",
        provider: "Cloudflare Workers AI",
        model: MODEL,
        ready: Boolean(env.AI),
        inventory: "Disponible en /inventario y /inventario/desde-reporte",
        reports: "Disponible en /reportes",
        photos: "Disponible en /reportes/imagenes y /reportes/imagen"
      }, 200, headers);
    }

    // ====================================================
    // SOLO POST PARA LA IA
    // ====================================================

    if (request.method !== "POST" || path !== "/") {
      return json(
        { error: "Método o ruta no permitidos." },
        405,
        headers
      );
    }

    // VALIDAR AI

    if (!env.AI) {
      return json({
        error: "No se encontró la vinculación Workers AI llamada AI."
      }, 503, headers);
    }

    try {
      const contentType =
        request.headers.get("Content-Type") || "";

      if (!contentType.includes("application/json")) {
        return json(
          { error: "Se esperaba una solicitud JSON." },
          415,
          headers
        );
      }

      const body = await request.json();

      const description = String(
        body.description || ""
      ).slice(0, 12000);

      const currentFields =
        body.currentFields &&
        typeof body.currentFields === "object" &&
        !Array.isArray(body.currentFields)
          ? body.currentFields
          : {};

      const images = Array.isArray(body.images)
        ? body.images.slice(0, 6)
        : [];

      if (!description.trim() && images.length === 0) {
        return json(
          { error: "Escribe información o adjunta fotografías." },
          400,
          headers
        );
      }

      await ensureLicense(env);

      // ANALIZAR FOTOGRAFÍAS

      const observations = [];

      for (let i = 0; i < images.length; i++) {
        const dataUrl = images[i]?.dataUrl;

        if (typeof dataUrl !== "string") {
          throw new Error(
            `La fotografía ${i + 1} no tiene formato válido.`
          );
        }

        const imageBytes = decodeImage(dataUrl);

        const imagePrompt = `
Analiza esta fotografía para un reporte técnico de electromedicina.

Extrae únicamente información visible:
marca, modelo, serial, bien nacional, etiquetas y daños físicos evidentes.

No inventes datos.
No supongas que se realizaron reparaciones.
No describas actividades técnicas que no puedan comprobarse en la fotografía.
Si un dato no es legible, indícalo como ilegible.
`;

        const result = await env.AI.run(MODEL, {
          prompt: imagePrompt,
          image: imageBytes,
          max_tokens: 500,
          temperature: 0.1
        });

        observations.push(getText(result));
      }

      const photoInformation = uniqueObservations(
        observations
      ).join("\n\n");

      // PREPARAR INFORMACIÓN GENERAL

      const prompt = `
${INSTRUCTIONS}

==================================================
INFORMACIÓN ORIGINAL ESCRITA O DICTADA POR EL USUARIO
==================================================

${description || "No se proporcionó descripción."}

==================================================
DATOS ACTUALES DEL FORMULARIO
==================================================

Estos datos son contexto y pueden conservarse cuando no exista información que los contradiga.

No copies los datos de identificación dentro del campo trabajos.

${JSON.stringify(currentFields)}

==================================================
INFORMACIÓN EXTRAÍDA DE LAS FOTOGRAFÍAS
==================================================

${photoInformation || "No se adjuntaron fotografías."}

==================================================
INSTRUCCIÓN FINAL
==================================================

Genera el reporte utilizando toda la información disponible.

Presta especial atención al campo trabajos:
debe contar de manera narrativa, completa y profesional
lo que el usuario explicó que se hizo.

No lo conviertas en una lista ni lo reduzcas a frases
separadas por comas.

No repitas marca, modelo, serial ni bien nacional
dentro de trabajos.

No inventes procedimientos ni resultados.

Devuelve exclusivamente el objeto JSON solicitado,
con todas sus propiedades y valores como cadenas.
`;

      // PRIMER INTENTO

      let generatedText;
      let generatedFields;

      try {
        generatedText = await runModel(env, prompt, 2048);
        generatedFields = parseFields(generatedText);

      } catch (firstError) {
        const retryPrompt = `
La respuesta anterior no pudo procesarse correctamente.

Vuelve a analizar la información original y genera
un objeto JSON completo y válido.

No escribas explicaciones.
No uses Markdown.
No omitas ninguna propiedad.
No reduzcas ni resumas el campo trabajos.
Redacta trabajos como una narración técnica continua.
No repitas datos de identificación.
No inventes actividades.

INFORMACIÓN ORIGINAL Y CONTEXTO:
${prompt}

La respuesta anterior fue:
${String(generatedText || firstError.message).slice(0, 7000)}

Devuelve exclusivamente el objeto JSON completo.
`;

        generatedText = await runModel(env, retryPrompt, 2048);
        generatedFields = parseFields(generatedText);
      }

      // VALIDAR Y LIMPIAR

      const clean = cleanFields(
        generatedFields,
        currentFields
      );

      for (const key of FIELDS) {
        if (typeof clean[key] !== "string") {
          clean[key] = "";
        }
      }

      return json({
        fields: clean
      }, 200, headers);

    } catch (error) {
      return json({
        error:
          error.message ||
          "No se pudo analizar la información."
      }, 500, headers);
    }
  }
};