/*
=========================================================
 ELECTROMEDICINA CHET
 Backend de inteligencia artificial + sincronización
 Cloudflare Workers + Workers AI + GitHub Contents API
 Modelo IA: Llama 3.2 Vision 11B

 RUTAS:
 GET  /                  Estado del backend (original)
 POST /                  Inteligencia artificial (original)
 GET  /inventario        Descargar inventario central
 PUT  /inventario        Guardar inventario central

 VARIABLES DE CLOUDFLARE:
 AI                 (binding Workers AI existente)
 ALLOWED_ORIGIN     (dominio exacto de la app)
 GITHUB_TOKEN       (Secret)
 GITHUB_OWNER       (Text: joseblanco092-ship-it)
 GITHUB_REPO        (Text: Base-de-datos-inventario-chet)
=========================================================
*/

const MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

const FIELDS = [
  "servicio",
  "equipo",
  "marca",
  "modelo",
  "serial",
  "bienNacional",
  "fallas",
  "trabajos",
  "estatus",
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
    throw new Error("Formato de imagen no compatible. Utiliza JPG, PNG o WEBP.");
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
    const normalized = clean.toLowerCase().replace(/\s+/g, " ");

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
      if (depth === 0) return clean.slice(start, i + 1);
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

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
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
    let value = typeof generated === "string" && generated.trim()
      ? generated.trim()
      : typeof current === "string" ? current.trim() : "";
    // No eliminar frases repetidas de trabajos: pueden describir actividades reales.
    if (key === "recomendaciones") value = removeRepeatedSentences(value);
    clean[key] = value.slice(0, key === "trabajos" ? 10000 : 4000);
  }
  if (!VALID_STATUS.includes(clean.estatus)) {
    clean.estatus = typeof currentFields.estatus === "string" && VALID_STATUS.includes(currentFields.estatus)
      ? currentFields.estatus : "";
  }
  return clean;
}

// ========================================================
// LIMPIAR OBSERVACIONES REPETIDAS DE FOTOGRAFÍAS
// ========================================================

function uniqueObservations(observations) {
  const seen = new Set();

  return observations.filter(item => {
    const normalized = item.toLowerCase().replace(/\s+/g, " ").trim();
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
// INTEGRACIÓN DE INVENTARIO CON GITHUB
// ========================================================

function encodeBase64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";

  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }

  return btoa(binary);
}

function decodeBase64Utf8(value) {
  const binary = atob(String(value || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new TextDecoder().decode(bytes);
}

function githubConfig(env) {
  const token = env.GITHUB_TOKEN;
  const owner = env.GITHUB_OWNER;
  const repo = env.GITHUB_REPO;

  if (!token || !owner || !repo) {
    throw new Error(
      "Falta configurar GITHUB_TOKEN, GITHUB_OWNER o GITHUB_REPO en Cloudflare."
    );
  }

  return { token, owner, repo };
}

async function githubRequest(env, method = "GET", body = null) {
  const { token, owner, repo } = githubConfig(env);

  const url =
    `https://api.github.com/repos/${encodeURIComponent(owner)}/` +
    `${encodeURIComponent(repo)}/contents/inventario.json`;

  const response = await fetch(url, {
    method,
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const raw = await response.text();
  let data = {};

  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error("GitHub devolvió una respuesta que no se pudo interpretar.");
  }

  return { response, data };
}

async function getCentralInventory(env) {
  const { response, data } = await githubRequest(env, "GET");

  if (!response.ok) {
    throw new Error(
      `No se pudo leer inventario.json desde GitHub (${response.status}): ` +
      (data.message || "Error de GitHub.")
    );
  }

  if (!data.content) {
    throw new Error("GitHub no devolvió el contenido de inventario.json.");
  }

  let inventory;

  try {
    inventory = JSON.parse(decodeBase64Utf8(data.content));
  } catch {
    throw new Error("El archivo inventario.json no contiene JSON válido.");
  }

  if (
    !inventory ||
    typeof inventory !== "object" ||
    !Array.isArray(inventory.equipos)
  ) {
    throw new Error(
      "La estructura de inventario.json no es válida. Se esperaba un arreglo 'equipos'."
    );
  }

  return {
    version: Number(inventory.version) || 1,
    equipos: inventory.equipos,
    sha: data.sha,
    updatedAt: inventory.updatedAt || null
  };
}

function mergeInventoryById(currentRows, incomingRows) {
  if (!Array.isArray(currentRows) || !Array.isArray(incomingRows)) {
    throw new Error("La lista de inventario no es válida.");
  }
  const map = new Map();
  for (const row of currentRows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error("El inventario central contiene un registro inválido.");
    }
    const id = String(row._id || "").trim();
    if (!id) throw new Error("Un registro central no tiene _id. No se guardó para evitar pérdida de datos.");
    if (map.has(id)) throw new Error(`El inventario central contiene el _id duplicado: ${id}`);
    map.set(id, row);
  }
  const seen = new Set();
  for (const row of incomingRows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("La solicitud contiene un equipo inválido.");
    const id = String(row._id || "").trim();
    if (!id || id.length > 180) throw new Error("Cada registro debe tener un _id válido.");
    if (seen.has(id)) throw new Error(`La solicitud contiene el _id repetido: ${id}`);
    seen.add(id);
    const current = map.get(id);
    if (!current) { map.set(id, row); continue; }

    // Una eliminación explícita por el usuario es permanente frente a copias antiguas.
    if (current._deleted === true && current._deletedReason === "user-delete" && row._deleted !== true) {
      map.set(id, { ...row, ...current, _deleted: true, _deletedReason: "user-delete" });
      continue;
    }
    const currentTime = Number(current._syncUpdatedAt) || 0;
    const incomingTime = Number(row._syncUpdatedAt) || 0;
    if (row._deleted === true && current._deleted !== true) {
      map.set(id, incomingTime < currentTime ? current : { ...current, ...row, _deleted: true });
      continue;
    }
    if (current._deleted === true && row._deleted !== true) {
      map.set(id, incomingTime > currentTime ? row : current);
      continue;
    }
    map.set(id, incomingTime < currentTime ? current : { ...current, ...row });
  }
  // Los registros omitidos por un teléfono nunca se borran: solo tombstones explícitos borran.
  return Array.from(map.values());
}

async function saveCentralInventory(env, equipos, expectedSha) {
  if (!Array.isArray(equipos)) return { ok: false, status: 400, error: "El campo equipos debe ser un arreglo." };
  if (equipos.length > 10000) return { ok: false, status: 413, error: "La cantidad de registros supera el límite permitido." };
  if (typeof expectedSha !== "string" || !expectedSha.trim()) return { ok: false, status: 428, error: "Falta el SHA recibido al descargar el inventario. Primero sincroniza." };

  const current = await getCentralInventory(env);
  if (expectedSha !== current.sha) {
    return { ok: false, status: 409, error: "El inventario central cambió desde la última descarga. Vuelve a sincronizar antes de guardar." };
  }
  const merged = mergeInventoryById(current.equipos, equipos);
  const inventory = { version: current.version + 1, equipos: merged, updatedAt: new Date().toISOString() };
  const content = JSON.stringify(inventory, null, 2);
  if (new TextEncoder().encode(content).length > 4 * 1024 * 1024) {
    return { ok: false, status: 413, error: "El inventario supera el límite preventivo de 4 MB." };
  }
  const { response, data } = await githubRequest(env, "PUT", {
    message: `Actualizar inventario electromedicina CHET - versión ${inventory.version}`,
    content: encodeBase64Utf8(content),
    sha: current.sha
  });
  if (!response.ok) {
    if (response.status === 409 || response.status === 422) return { ok: false, status: 409, error: "GitHub detectó un cambio simultáneo. Vuelve a sincronizar antes de guardar." };
    return { ok: false, status: response.status, error: `GitHub no pudo guardar el inventario (${response.status}): ${data.message || "Error desconocido."}` };
  }
  return { ok: true, sha: data.content?.sha || null, commit: data.commit?.sha || null, equipos: merged, version: inventory.version };
}

async function handleInventory(request, env, headers) {
  try {
    if (request.method === "GET") {
      const inventory = await getCentralInventory(env);

      return json({
        ok: true,
        version: inventory.version,
        equipos: inventory.equipos,
        sha: inventory.sha,
        updatedAt: inventory.updatedAt
      }, 200, headers);
    }

    if (request.method === "PUT") {
      const contentType = request.headers.get("Content-Type") || "";

      if (!contentType.includes("application/json")) {
        return json(
          { ok: false, error: "Se esperaba una solicitud JSON." },
          415,
          headers
        );
      }

      let body;

      try {
        body = await request.json();
      } catch {
        return json(
          { ok: false, error: "El cuerpo de la solicitud no contiene JSON válido." },
          400,
          headers
        );
      }

      const result = await saveCentralInventory(
        env,
        body?.equipos,
        body?.sha
      );

      if (!result.ok) {
        return json(result, result.status, headers);
      }

      return json({
        ok: true,
        message: "Inventario guardado correctamente.",
        sha: result.sha,
        commit: result.commit
      }, 200, headers);
    }

    return json(
      { ok: false, error: "Método no permitido para inventario." },
      405,
      headers
    );
  } catch (error) {
    return json({
      ok: false,
      error: error.message || "Error al sincronizar el inventario."
    }, 500, headers);
  }
}


// ========================================================
// COMPATIBILIDAD GITHUB PARA HISTORIAL DIARIO DE REPORTES
// ========================================================
function githubHeaders(token) {
  return {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
    "User-Agent": "Electromedicina-CHET-Worker"
  };
}
function githubContentsUrl(owner, repo, path) {
  const safePath = String(path).split("/").map(encodeURIComponent).join("/");
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${safePath}`;
}
function base64ToUtf8(value) { return decodeBase64Utf8(value); }
function utf8ToBase64(value) { return encodeBase64Utf8(value); }

/*
 * INTEGRACIÓN HISTORIAL DIARIO - CHET
 * Agregar este bloque ANTES de: // WORKER PRINCIPAL
 * No reemplaza ni modifica la ruta /inventario ni la IA.
 */

function githubContentUrl(owner, repo, path) {
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${safePath}`;
}

async function getDailyReportFile(env, dateKey) {
  const cfg = githubConfig(env);
  const response = await fetch(
    githubContentUrl(cfg.owner, cfg.repo, `reportes/${dateKey}.json`),
    { method: "GET", headers: githubHeaders(cfg.token) }
  );

  if (response.status === 404) {
    return { reports: [], sha: null };
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`No se pudo leer reportes/${dateKey}.json (${response.status}): ${detail.slice(0, 300)}`);
  }

  const file = await response.json();
  if (!file.content || !file.sha) {
    throw new Error(`El archivo diario ${dateKey} está incompleto.`);
  }

  let parsed;
  try {
    parsed = JSON.parse(base64ToUtf8(file.content));
  } catch {
    throw new Error(`El archivo diario ${dateKey} contiene JSON inválido.`);
  }

  if (!parsed || !Array.isArray(parsed.reports)) {
    throw new Error(`El archivo diario ${dateKey} no contiene una lista válida.`);
  }

  return { reports: parsed.reports, sha: file.sha };
}

function validateIncomingReport(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return null;

  const id = String(report.id || "").trim();
  const dateKey = String(report.dateKey || "").trim();
  const createdAt = String(report.createdAt || "").trim();
  const text = typeof report.text === "string" ? report.text : "";

  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const parsedDate = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== dateKey) return null;
  if (!createdAt || Number.isNaN(Date.parse(createdAt))) return null;
  if (!text.trim() || text.length > 30000) return null;
  if (!report.data || typeof report.data !== "object" || Array.isArray(report.data)) return null;

  const data = {};
  for (const key of [
    "servicio", "equipo", "marca", "modelo", "serial",
    "bienNacional", "fallas", "trabajos", "estatus",
    "recomendaciones", "fechaReporte"
  ]) {
    const value = report.data[key];
    data[key] = typeof value === "string" ? value.slice(0, 5000) : "";
  }

  const imageRefs = Array.isArray(report.imageRefs) ? report.imageRefs.slice(0, 20).map(ref => {
    if (!ref || typeof ref !== "object") return null;
    const path = String(ref.path || "");
    if (!/^reportes-fotos\/[A-Za-z0-9_-]{8,128}\/foto_\d{1,2}\.jpg$/.test(path)) return null;
    return { path, name: String(ref.name || "foto.jpg").slice(0, 120), type: "image/jpeg" };
  }).filter(Boolean) : [];

  return { id, dateKey, createdAt, data, text, imageRefs };
}

async function handleReportsGet(request, env, headers) {
  try {
    const cfg = githubConfig(env);
    const pageParam = Number(new URL(request.url).searchParams.get("page") || 1);
    const requestedPage = Number.isFinite(pageParam) ? Math.max(1, Math.min(400, Math.floor(pageParam))) : 1;
    // 25 archivos + 1 listado por invocación: mantiene margen frente al límite
    // de subsolicitudes de Workers. El cliente solicita páginas sucesivas.
    const listingUrl = `${githubContentUrl(cfg.owner, cfg.repo, "reportes")}?per_page=25&page=${requestedPage}`;
    const listing = await fetch(listingUrl, { method: "GET", headers: githubHeaders(cfg.token) });

    if (listing.status === 404) {
      return json({ ok: true, reports: [], days: [], nextPage: null, page: requestedPage }, 200, headers);
    }
    if (!listing.ok) {
      const detail = await listing.text();
      throw new Error(`GitHub no pudo listar el historial (${listing.status}): ${detail.slice(0, 300)}`);
    }
    const files = await listing.json();
    if (!Array.isArray(files)) throw new Error("GitHub devolvió un índice de reportes inválido.");
    const dailyFiles = files.filter(file => file && file.type === "file" && /^\d{4}-\d{2}-\d{2}\.json$/.test(file.name || ""));

    const reports = [];
    for (const file of dailyFiles) {
      const dateKey = file.name.slice(0, 10);
      const day = await getDailyReportFile(env, dateKey);
      for (const report of day.reports) { const clean = validateIncomingReport(report); if (clean) reports.push(clean); }
    }

    reports.sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey) ||
      b.createdAt.localeCompare(a.createdAt)
    );

    return json({
      ok: true,
      reports,
      days: [...new Set(reports.map(r => r.dateKey))],
      count: reports.length,
      page: requestedPage,
      nextPage: files.length === 25 ? requestedPage + 1 : null
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo consultar el historial."
    }, 500, headers);
  }
}

async function saveDailyReportsWithRetry(env, dateKey, incoming) {
  const cfg = githubConfig(env);
  const path = `reportes/${dateKey}.json`;

  // SHA + relectura permiten recuperar conflictos entre teléfonos.
  for (let attempt = 1; attempt <= 6; attempt++) {
    const current = await getDailyReportFile(env, dateKey);
    const known = new Set(current.reports.map(r => String(r.id)));
    const additions = incoming.filter(r => !known.has(r.id));

    if (!additions.length) {
      return { dateKey, added: 0, total: current.reports.length };
    }

    const merged = current.reports.concat(additions);
    const document = {
      schemaVersion: 1,
      date: dateKey,
      updatedAt: new Date().toISOString(),
      reports: merged
    };
    const content = JSON.stringify(document, null, 2);

    if (content.length > 4 * 1024 * 1024) {
      throw new Error(`El historial del ${dateKey} alcanzó el límite de tamaño permitido.`);
    }

    const body = {
      message: `Historial técnico CHET - ${dateKey} (+${additions.length})`,
      content: utf8ToBase64(content)
    };
    if (current.sha) body.sha = current.sha;

    const response = await fetch(githubContentUrl(cfg.owner, cfg.repo, path), {
      method: "PUT",
      headers: githubHeaders(cfg.token),
      body: JSON.stringify(body)
    });

    if (response.ok) {
      return { dateKey, added: additions.length, total: merged.length };
    }

    const detail = await response.text();
    if (response.status === 409 || response.status === 422) {
      // Otro dispositivo guardó primero. Releer, fusionar y volver a intentar.
      continue;
    }

    throw new Error(`GitHub no pudo guardar el día ${dateKey} (${response.status}): ${detail.slice(0, 300)}`);
  }

  throw new Error(`Hubo demasiados guardados simultáneos para ${dateKey}. Los reportes permanecen pendientes en los teléfonos y se pueden reintentar.`);
}

async function handleReportsPost(request, env, headers) {
  try {
    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.includes("application/json")) {
      return json({ ok: false, error: "Se esperaba una solicitud JSON." }, 415, headers);
    }

    const rawBody = await request.text();
    if (rawBody.length > 1024 * 1024) {
      return json({ ok: false, error: "La solicitud supera 1 MB." }, 413, headers);
    }

    let body;
    try { body = JSON.parse(rawBody); }
    catch { return json({ ok: false, error: "JSON inválido." }, 400, headers); }

    if (!body || !Array.isArray(body.reports) || body.reports.length < 1 || body.reports.length > 100) {
      return json({ ok: false, error: "Envía entre 1 y 100 reportes por solicitud." }, 400, headers);
    }

    const valid = body.reports.map(validateIncomingReport);
    if (valid.some(r => !r)) {
      return json({ ok: false, error: "Uno o más reportes tienen datos inválidos." }, 400, headers);
    }

    const grouped = new Map();
    for (const report of valid) {
      if (!grouped.has(report.dateKey)) grouped.set(report.dateKey, []);
      grouped.get(report.dateKey).push(report);
    }

    if (grouped.size > 10) {
      return json({ ok: false, error: "Envía como máximo 10 fechas por solicitud." }, 400, headers);
    }

    const results = [];
    for (const [dateKey, reports] of grouped) {
      results.push(await saveDailyReportsWithRetry(env, dateKey, reports));
    }

    return json({
      ok: true,
      message: "Reportes agregados al historial diario.",
      days: results
    }, 200, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudieron guardar los reportes."
    }, 500, headers);
  }
}


// ========================================================
// ALMACENAMIENTO DE FOTOGRAFÍAS DE REPORTES EN GITHUB
// ========================================================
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
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
async function handleReportImagePost(request, env, headers) {
  try {
    const url = new URL(request.url);
    const id = String(url.searchParams.get("id") || "");
    const index = Number(url.searchParams.get("index"));
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id) || !Number.isInteger(index) || index < 0 || index > 19) {
      return json({ ok:false, error:"Identificador o número de fotografía inválido." }, 400, headers);
    }
    const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
    if (contentType !== "image/jpeg") return json({ ok:false, error:"Las fotografías deben estar convertidas a JPG." }, 415, headers);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > 900 * 1024) return json({ ok:false, error:"La fotografía supera el límite de 900 KB o está vacía." }, 413, headers);
    const cfg = githubConfig(env);
    const path = `reportes-fotos/${id}/foto_${index + 1}.jpg`;
    let sha = null;
    const existing = await fetch(githubContentUrl(cfg.owner, cfg.repo, path), { method:"GET", headers:githubHeaders(cfg.token) });
    if (existing.ok) { const old = await existing.json(); sha = old.sha || null; }
    else if (existing.status !== 404) { const detail=await existing.text(); throw new Error(`No se pudo revisar la fotografía (${existing.status}): ${detail.slice(0,180)}`); }
    const body = { message:`Fotografía de reporte CHET ${id} #${index+1}`, content:bytesToBase64(bytes) };
    if (sha) body.sha = sha;
    const saved = await fetch(githubContentUrl(cfg.owner,cfg.repo,path), { method:"PUT", headers:githubHeaders(cfg.token), body:JSON.stringify(body) });
    if (!saved.ok) { const detail=await saved.text(); throw new Error(`GitHub no pudo guardar la fotografía (${saved.status}): ${detail.slice(0,220)}`); }
    return json({ ok:true, path }, 200, headers);
  } catch (error) {
    return json({ ok:false, error:error.message || "No se pudo guardar la fotografía." }, 500, headers);
  }
}
async function handleStandaloneGalleryPost(request, env, headers) {
  try {
    const type=(request.headers.get("Content-Type")||"").toLowerCase();
    if(type!=="image/jpeg") return json({ok:false,error:"La imagen debe convertirse a JPG."},415,headers);
    const bytes=new Uint8Array(await request.arrayBuffer());
    if(!bytes.length || bytes.length>900*1024) return json({ok:false,error:"La imagen supera 900 KB o está vacía."},413,headers);
    const cfg=githubConfig(env);
    const stamp=Date.now();
    const id=crypto.randomUUID().replace(/-/g,"");
    const path=`reportes-fotos/galeria/${stamp}_${id}.jpg`;
    const saved=await fetch(githubContentUrl(cfg.owner,cfg.repo,path),{method:"PUT",headers:githubHeaders(cfg.token),body:JSON.stringify({message:"Fotografía independiente reseña CHET",content:bytesToBase64(bytes)})});
    if(!saved.ok){const detail=await saved.text();throw new Error(`GitHub no pudo guardar la imagen (${saved.status}): ${detail.slice(0,180)}`);}
    return json({ok:true,path,timestamp:stamp},200,headers);
  } catch(error){return json({ok:false,error:error.message||"No se pudo guardar la imagen."},500,headers);}
}
async function handleStandaloneGalleryGet(request, env, headers) {
  try {
    const cfg=githubConfig(env);
    const response=await fetch(githubContentUrl(cfg.owner,cfg.repo,"reportes-fotos/galeria"),{headers:githubHeaders(cfg.token)});
    if(response.status===404) return json({ok:true,photos:[]},200,headers);
    if(!response.ok){const detail=await response.text();throw new Error(`No se pudo consultar la galería (${response.status}): ${detail.slice(0,160)}`);}
    const files=await response.json();
    const photos=(Array.isArray(files)?files:[]).filter(f=>f.type==="file" && /^\d{13}_[a-f0-9]{32}\.jpg$/.test(f.name)).map(f=>({path:`reportes-fotos/galeria/${f.name}`,timestamp:Number(f.name.split("_")[0])}));
    return json({ok:true,photos},200,headers);
  } catch(error){return json({ok:false,error:error.message||"No se pudo consultar la galería."},500,headers);}
}

async function handleReportImageGet(request, env, headers) {
  try {
    const path = String(new URL(request.url).searchParams.get("path") || "");
    if (!(/^reportes-fotos\/[A-Za-z0-9_-]{8,128}\/foto_\d{1,2}\.jpg$/.test(path) || /^reportes-fotos\/galeria\/\d{13}_[a-f0-9]{32}\.jpg$/.test(path))) {
      return json({ ok:false, error:"Ruta de fotografía inválida." }, 400, headers);
    }
    const cfg = githubConfig(env);
    const response = await fetch(githubContentUrl(cfg.owner,cfg.repo,path), { method:"GET", headers:githubHeaders(cfg.token) });
    if (!response.ok) {
      const detail=await response.text();
      return json({ ok:false, error:response.status===404 ? "Fotografía no encontrada." : `No se pudo leer la fotografía (${response.status}): ${detail.slice(0,160)}` }, response.status===404?404:502, headers);
    }
    const file = await response.json();
    if (!file.content || file.encoding !== "base64") return json({ ok:false, error:"El archivo de fotografía no está disponible." }, 502, headers);
    const bytes = base64ToBytes(file.content);
    const outHeaders = new Headers(headers);
    outHeaders.set("Content-Type","image/jpeg");
    outHeaders.set("Cache-Control","public, max-age=86400");
    outHeaders.set("X-Content-Type-Options","nosniff");
    return new Response(bytes,{status:200,headers:outHeaders});
  } catch (error) {
    return json({ ok:false, error:error.message || "No se pudo descargar la fotografía." }, 500, headers);
  }
}

// ========================================================
// WORKER PRINCIPAL
// ========================================================

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGIN || "").trim();
    const headers = getCorsHeaders(origin, allowed);

    const pathname = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
    const isInventoryRoute = pathname === "/inventario";

    // GET: ESTADO DEL BACKEND (comportamiento original)

    if (request.method === "GET" && pathname === "/") {
      return json({
        status: "Backend ELECTROMEDICINA CHET activo",
        provider: "Cloudflare Workers AI",
        model: MODEL,
        ready: Boolean(env.AI)
      }, 200, headers);
    }

    // OPTIONS: CORS

    if (request.method === "OPTIONS") {
      if (
        !allowed ||
        (allowed !== "*" && origin !== allowed)
      ) {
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

    // VALIDAR ORIGEN PARA LAS RUTAS DE OPERACIÓN

    if (
      !allowed ||
      (allowed !== "*" && origin !== allowed)
    ) {
      return json(
        { error: "Origen no autorizado." },
        403,
        headers
      );
    }

    // ====================================================
    // API DE INVENTARIO CENTRAL — GITHUB
    // ====================================================

    if (isInventoryRoute) {
      return handleInventory(request, env, headers);
    }

    // ====================================================
    // HISTORIAL COMPARTIDO DE REPORTES — GITHUB
    // ====================================================
    if (pathname === "/reportes/galeria") {
      if (request.method === "POST") return handleStandaloneGalleryPost(request, env, headers);
      if (request.method === "GET") return handleStandaloneGalleryGet(request, env, headers);
      return json({ok:false,error:"Método no permitido para galería."},405,headers);
    }
    if (pathname === "/reportes/imagenes") {
      if (request.method === "POST") return handleReportImagePost(request, env, headers);
      return json({ ok:false, error:"Método no permitido para guardar fotografías." }, 405, headers);
    }
    if (pathname === "/reportes/imagen") {
      if (request.method === "GET") return handleReportImageGet(request, env, headers);
      return json({ ok:false, error:"Método no permitido para consultar fotografías." }, 405, headers);
    }
    if (pathname === "/reportes") {
      if (request.method === "GET") return handleReportsGet(request, env, headers);
      if (request.method === "POST") return handleReportsPost(request, env, headers);
      return json({ ok: false, error: "Método no permitido para historial. Utiliza GET o POST." }, 405, headers);
    }

    // ====================================================
    // INTELIGENCIA ARTIFICIAL — RUTA ORIGINAL POST /
    // ====================================================

    if (request.method !== "POST") {
      return json(
        { error: "Método no permitido." },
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
      // VALIDAR SOLICITUD

      const contentType = request.headers.get("Content-Type") || "";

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

      // ACEPTACIÓN DE LICENCIA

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

      // PRIMER INTENTO DE GENERACIÓN

      let generatedText;
      let generatedFields;

      try {
        generatedText = await runModel(
          env,
          prompt,
          2048
        );

        generatedFields = parseFields(generatedText);

      } catch (firstError) {

        // SEGUNDO INTENTO SI EL JSON FALLA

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

        generatedText = await runModel(
          env,
          retryPrompt,
          2048
        );

        generatedFields = parseFields(generatedText);
      }

      // VALIDAR Y LIMPIAR

      const clean = cleanFields(
        generatedFields,
        currentFields
      );

      // COMPROBAR QUE EXISTAN TODAS LAS PROPIEDADES

      for (const key of FIELDS) {
        if (typeof clean[key] !== "string") {
          clean[key] = "";
        }
      }

      // DEVOLVER RESULTADO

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
