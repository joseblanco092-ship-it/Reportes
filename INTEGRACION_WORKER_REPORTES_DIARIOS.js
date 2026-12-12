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

  return { id, dateKey, createdAt, data, text };
}

async function handleReportsGet(env, headers) {
  try {
    const cfg = githubConfig(env);
    const listing = await fetch(
      githubContentUrl(cfg.owner, cfg.repo, "reportes"),
      { method: "GET", headers: githubHeaders(cfg.token) }
    );

    if (listing.status === 404) {
      return json({ ok: true, reports: [], days: [] }, 200, headers);
    }

    if (!listing.ok) {
      const detail = await listing.text();
      throw new Error(`GitHub no pudo listar el historial (${listing.status}): ${detail.slice(0, 300)}`);
    }

    const files = await listing.json();
    if (!Array.isArray(files)) {
      throw new Error("GitHub devolvió un índice de reportes inválido.");
    }

    const dailyFiles = files.filter(file =>
      file && file.type === "file" &&
      /^\d{4}-\d{2}-\d{2}\.json$/.test(file.name || "")
    );

    const reports = [];
    for (const file of dailyFiles) {
      const dateKey = file.name.slice(0, 10);
      const day = await getDailyReportFile(env, dateKey);
      for (const report of day.reports) {
        const clean = validateIncomingReport(report);
        if (clean) reports.push(clean);
      }
    }

    reports.sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey) ||
      b.createdAt.localeCompare(a.createdAt)
    );

    return json({
      ok: true,
      reports,
      days: [...new Set(reports.map(r => r.dateKey))],
      count: reports.length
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

/*
 * RUTA QUE DEBE INSERTARSE DENTRO DE fetch(), DESPUÉS DEL BLOQUE /inventario
 * y ANTES DE LA RUTA GET / (estado del backend):
 *
 * if (path === "/reportes") {
 *   if (request.method === "GET") return handleReportsGet(env, headers);
 *   if (request.method === "POST") return handleReportsPost(request, env, headers);
 *   return json({ ok:false, error:"Utiliza GET o POST para el historial." }, 405, headers);
 * }
 */
