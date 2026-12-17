/*
=========================================================
INTEGRACIÓN REPORTES -> INVENTARIO CHET
Añadir este bloque al Worker actual que el usuario pegó.
No sustituye ninguna función existente.
=========================================================
*/

// ========================================================
// INVENTARIO: NORMALIZACIÓN E IDENTIDAD DESDE REPORTES
// ========================================================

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
  const placeholders = new Set([
    "s/b", "sb", "sin bien", "sin bien nacional", "sin serial",
    "no tiene", "no visible", "n v", "nv", "n/a", "na",
    "none", "null", "undefined", "-", "--", "0", "pendiente",
    "por asignar"
  ]);
  return !valueNorm || placeholders.has(valueNorm) ? "" : valueNorm;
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

  // Si un identificador apunta a un registro y el otro contradice
  // ese registro, no se debe fusionar ni crear automáticamente.
  if (
    (serialMatch && reportAsset && rowAsset && reportAsset !== rowAsset) ||
    (assetMatch && reportSerial && rowSerial && reportSerial !== rowSerial)
  ) {
    return "identity_conflict";
  }

  if (assetMatch) return "already_registered";
  if (serialMatch) return "already_registered";

  const reportFingerprint = [
    report.Servicio, report.Equipo, report.Marca, report.Modelo
  ].map(reportInventoryNorm);

  const rowFingerprint = [
    row.Servicio, row.Equipo, row.Marca, row.Modelo
  ].map(reportInventoryNorm);

  if (
    reportFingerprint.every(Boolean) &&
    reportFingerprint.every((value, index) => value === rowFingerprint[index])
  ) {
    // Coincidencia débil: no se crea otro registro sin identificador único.
    return "possible_duplicate";
  }

  return "";
}

// ========================================================
// POST /inventario/desde-reporte
// Agrega un equipo solo si no existe y conserva el historial.
// Relee GitHub y reintenta ante conflictos SHA entre dispositivos.
// ========================================================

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

    const equipment = String(source.equipo || "").trim().slice(0, 300);
    const service = String(source.servicio || "").trim().slice(0, 300);

    if (!equipment) {
      return json({
        ok: false,
        error: "El reporte debe incluir el nombre del equipo."
      }, 400, headers);
    }

    const reportRow = {
      Servicio: service,
      Equipo: equipment,
      Marca: String(source.marca || "").trim().slice(0, 200),
      Modelo: String(source.modelo || "").trim().slice(0, 200),
      Serial: String(source.serial || "").trim().slice(0, 200),
      "N.º de bien / nacional": String(source.bienNacional || "").trim().slice(0, 200)
    };

    const inventoryStatus = reportInventoryStatus(source.estatus);
    const config = githubConfig(env);
    const fileUrl = githubFileUrl(config.owner, config.repo);

    for (let attempt = 1; attempt <= 6; attempt++) {
      const current = await getGitHubInventory(env);
      const equipmentRows = current.equipos.filter(row =>
        row &&
        typeof row === "object" &&
        !row._deleted &&
        !row._metaType
      );

      let matchedStatus = "";
      let matchedId = null;

      for (const row of equipmentRows) {
        const result = reportInventoryCompare(reportRow, row);

        if (result === "identity_conflict") {
          return json({
            ok: true,
            status: "identity_conflict",
            message: "Los identificadores del reporte contradicen un registro existente. No se modificó el inventario.",
            matchedId: row._id || null
          }, 200, headers);
        }

        if (result === "already_registered") {
          matchedStatus = result;
          matchedId = row._id || null;
          break;
        }

        if (result === "possible_duplicate") {
          matchedStatus = result;
          matchedId = row._id || null;
        }
      }

      if (matchedStatus) {
        return json({
          ok: true,
          status: matchedStatus,
          message: matchedStatus === "already_registered"
            ? "El equipo ya está registrado. No se creó otro registro ni se modificaron sus datos."
            : "Existe una posible coincidencia por equipo, marca, modelo y servicio. No se creó otro registro para evitar duplicados.",
          matchedId
        }, 200, headers);
      }

      const now = new Date().toISOString();
      const uid = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

      const newEquipment = {
        Servicio: reportRow.Servicio,
        Equipo: reportRow.Equipo,
        Marca: reportRow.Marca,
        Modelo: reportRow.Modelo,
        Serial: reportRow.Serial,
        "N.º de bien / nacional": reportRow["N.º de bien / nacional"],
        Estatus: inventoryStatus,
        "Empresa / observaciones": "",
        "Hoja de origen": "Reporte de mantenimiento",
        "Fila de origen": "",
        "Revisión": "",
        _id: `reporte-${uid}`,
        _syncUpdatedAt: Date.now()
      };

      const registrationEvent = {
        _id: `reg-${uid}`,
        _metaType: "registrationEvent",
        eventType: "equipment-added",
        registeredAt: now,
        source: "Reporte de mantenimiento",
        Servicio: newEquipment.Servicio,
        Equipo: newEquipment.Equipo,
        Marca: newEquipment.Marca,
        Modelo: newEquipment.Modelo,
        Serial: newEquipment.Serial,
        bienNacional: newEquipment["N.º de bien / nacional"],
        _syncUpdatedAt: Date.now()
      };

      const newInventory = {
        version: current.version + 1,
        equipos: [...current.equipos, newEquipment, registrationEvent],
        updatedAt: now
      };

      const content = JSON.stringify(newInventory, null, 2);

      if (content.length > 5 * 1024 * 1024) {
        return json({
          ok: false,
          error: "El inventario supera el límite de 5 MB."
        }, 413, headers);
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

        return json({
          ok: true,
          status: "created",
          message: "Equipo agregado al inventario central.",
          equipo: newEquipment,
          version: newInventory.version,
          sha: savedFile.content?.sha || null,
          updatedAt: newInventory.updatedAt
        }, 200, headers);
      }

      const errorText = await saved.text();

      if (
        saved.status === 409 ||
        saved.status === 422
      ) {
        // Otro dispositivo pudo registrar el mismo equipo mientras
        // se procesaba esta solicitud. Se relee y se vuelve a comparar.
        if (attempt < 6) continue;

        return json({
          ok: false,
          conflict: true,
          error: "El inventario cambió simultáneamente desde otro dispositivo. Vuelve a guardar el reporte."
        }, 409, headers);
      }

      throw new Error(
        `GitHub no pudo guardar el equipo (${saved.status}): ${errorText.slice(0, 350)}`
      );
    }

    return json({
      ok: false,
      error: "No se pudo completar el registro automático."
    }, 500, headers);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "No se pudo registrar el equipo desde el reporte."
    }, 500, headers);
  }
}

/*
INTEGRACIÓN EN EL ROUTER DEL WORKER:
Dentro de fetch(), después de validar el origen y antes de la ruta
if (path === "/inventario"), insertar:

    if (path === "/inventario/desde-reporte") {
      if (request.method === "POST") {
        return handleReportInventoryPost(request, env, headers);
      }

      return json({
        ok: false,
        error: "Método no permitido. Utiliza POST."
      }, 405, headers);
    }

El bloque de funciones anterior debe quedar declarado antes de:
export default { async fetch(request, env) { ... } }
*/
