"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT) || 3456;
const ROOT_DIR = __dirname;
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : ROOT_DIR;
const BUNDLED_CONFIG_PATH = path.join(ROOT_DIR, "config.js");
const CONFIG_PATH = path.join(DATA_DIR, "config.js");
const EDIT_PIN = String(process.env.EDIT_PIN || "").trim();
const MAX_BODY_BYTES = 30 * 1024 * 1024; // 30 MB

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const sseClients = new Set();

function ensureDataConfig() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(CONFIG_PATH) && fs.existsSync(BUNDLED_CONFIG_PATH)) {
    fs.copyFileSync(BUNDLED_CONFIG_PATH, CONFIG_PATH);
  }
}

function readStoreFromDisk() {
  ensureDataConfig();
  if (!fs.existsSync(CONFIG_PATH)) {
    return { isInitialTemplate: true, updatedAt: Date.now(), activeCaseId: "", cases: [] };
  }
  const raw = fs.readFileSync(CONFIG_PATH, "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(raw, sandbox);
  const cfg = sandbox.window && sandbox.window.CASE_DOSSIER_CONFIG;
  if (!cfg || !Array.isArray(cfg.cases)) {
    return { isInitialTemplate: true, updatedAt: Date.now(), activeCaseId: "", cases: [] };
  }
  return {
    isInitialTemplate: Boolean(cfg.isInitialTemplate),
    updatedAt: Number(cfg.updatedAt) || Date.now(),
    activeCaseId: String(cfg.activeCaseId || (cfg.cases[0] && cfg.cases[0].id) || ""),
    firebaseUrl: String(cfg.firebaseUrl || ""),
    settings: cfg.settings || { requireLogin: true, allowPublicCourtLinks: true },
    departments: Array.isArray(cfg.departments) ? cfg.departments : [],
    users: Array.isArray(cfg.users) ? cfg.users : [],
    auditLog: Array.isArray(cfg.auditLog) ? cfg.auditLog : [],
    cases: cfg.cases
  };
}

function writeStoreToDisk(storeObj) {
  ensureDataConfig();
  const clean = {
    isInitialTemplate: false,
    updatedAt: Number(storeObj.updatedAt) || Date.now(),
    activeCaseId: String(storeObj.activeCaseId || (storeObj.cases[0] && storeObj.cases[0].id) || ""),
    firebaseUrl: String(storeObj.firebaseUrl || ""),
    settings: storeObj.settings || { requireLogin: true, allowPublicCourtLinks: true },
    departments: Array.isArray(storeObj.departments) ? storeObj.departments : [],
    users: Array.isArray(storeObj.users) ? storeObj.users : [],
    auditLog: Array.isArray(storeObj.auditLog) ? storeObj.auditLog.slice(0, 80) : [],
    cases: Array.isArray(storeObj.cases) ? storeObj.cases : []
  };
  const nextContent = "window.CASE_DOSSIER_CONFIG = " + JSON.stringify(clean, null, 2) + ";\n";
  const tmpPath = CONFIG_PATH + ".tmp";
  fs.writeFileSync(tmpPath, nextContent, "utf8");
  fs.renameSync(tmpPath, CONFIG_PATH);
  return clean;
}

function broadcastEvent(eventPayload) {
  const msg = "data: " + JSON.stringify(eventPayload) + "\n\n";
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch (e) {
      sseClients.delete(res);
    }
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function checkPin(req, res) {
  if (!EDIT_PIN) return true;
  const provided = String(req.headers["x-edit-pin"] || "").trim();
  if (provided !== EDIT_PIN) {
    sendJson(res, 401, { ok: false, error: "Invalid or missing edit PIN" });
    return false;
  }
  return true;
}

function readJsonBody(req, res, onSuccess) {
  let totalBytes = 0;
  const chunks = [];

  req.on("data", (chunk) => {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      sendJson(res, 413, { ok: false, error: "Payload too large" });
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on("end", () => {
    try {
      const raw = Buffer.concat(chunks).toString("utf8");
      const parsed = JSON.parse(raw);
      onSuccess(parsed);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message || "Invalid JSON" });
    }
  });
}

function handleSaveConfig(req, res) {
  if (!checkPin(req, res)) return;
  readJsonBody(req, res, (parsed) => {
    if (!parsed || !Array.isArray(parsed.cases) || parsed.cases.length === 0) {
      return sendJson(res, 400, { ok: false, error: "Invalid config payload: cases array required" });
    }
    const saved = writeStoreToDisk(parsed);
    broadcastEvent({
      type: "store-replaced",
      clientId: parsed.clientId || "",
      updatedAt: saved.updatedAt
    });
    return sendJson(res, 200, {
      ok: true,
      updatedAt: saved.updatedAt,
      caseCount: saved.cases.length
    });
  });
}

function handleSaveMeta(req, res) {
  if (!checkPin(req, res)) return;
  readJsonBody(req, res, (parsed) => {
    const store = readStoreFromDisk();
    if (parsed.settings) store.settings = parsed.settings;
    if (Array.isArray(parsed.departments)) store.departments = parsed.departments;
    if (Array.isArray(parsed.users)) store.users = parsed.users;
    if (Array.isArray(parsed.auditLog)) store.auditLog = parsed.auditLog;
    store.updatedAt = Date.now();
    const saved = writeStoreToDisk(store);
    broadcastEvent({
      type: "meta-updated",
      clientId: parsed.clientId || "",
      updatedAt: saved.updatedAt
    });
    return sendJson(res, 200, { ok: true, updatedAt: saved.updatedAt });
  });
}

function handleSaveCase(req, res) {
  if (!checkPin(req, res)) return;
  readJsonBody(req, res, (parsed) => {
    const caseData = parsed && parsed.caseData;
    if (!caseData || !caseData.id || !caseData.meta || !Array.isArray(caseData.pages)) {
      return sendJson(res, 400, { ok: false, error: "Invalid caseData payload" });
    }
    const store = readStoreFromDisk();
    const idx = store.cases.findIndex((c) => c.id === caseData.id);
    if (idx !== -1) {
      store.cases[idx] = caseData;
    } else {
      store.cases.unshift(caseData);
    }
    store.updatedAt = Date.now();
    if (!store.activeCaseId) store.activeCaseId = caseData.id;

    const saved = writeStoreToDisk(store);
    broadcastEvent({
      type: "case-updated",
      clientId: parsed.clientId || "",
      caseId: caseData.id,
      caseData: caseData,
      updatedAt: saved.updatedAt
    });
    return sendJson(res, 200, {
      ok: true,
      updatedAt: saved.updatedAt,
      caseCount: saved.cases.length
    });
  });
}

function handleDeleteCase(req, res) {
  if (!checkPin(req, res)) return;
  readJsonBody(req, res, (parsed) => {
    const caseId = parsed && parsed.caseId;
    if (!caseId) {
      return sendJson(res, 400, { ok: false, error: "Missing caseId" });
    }
    const store = readStoreFromDisk();
    if (store.cases.length <= 1) {
      return sendJson(res, 400, { ok: false, error: "Cannot delete the last remaining case" });
    }
    store.cases = store.cases.filter((c) => c.id !== caseId);
    if (store.activeCaseId === caseId) {
      store.activeCaseId = store.cases[0].id;
    }
    store.updatedAt = Date.now();
    const saved = writeStoreToDisk(store);
    broadcastEvent({
      type: "case-deleted",
      clientId: parsed.clientId || "",
      caseId: caseId,
      updatedAt: saved.updatedAt
    });
    return sendJson(res, 200, {
      ok: true,
      updatedAt: saved.updatedAt,
      caseCount: saved.cases.length
    });
  });
}

function handleSseEvents(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-store",
    Connection: "keep-alive"
  });
  res.write("data: " + JSON.stringify({ type: "connected", clients: sseClients.size + 1 }) + "\n\n");
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch (e) {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}

function serveStaticFile(reqPath, res) {
  let cleanPath = decodeURIComponent(reqPath.split("?")[0]);
  if (cleanPath === "/") cleanPath = "/index.html";

  // Serve config.js from DATA_DIR if configured
  if (cleanPath === "/config.js") {
    ensureDataConfig();
    fs.readFile(CONFIG_PATH, (err, content) => {
      if (err) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(content);
    });
    return;
  }

  const targetPath = path.resolve(ROOT_DIR, "." + cleanPath);
  if (!targetPath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(targetPath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(targetPath).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (req.method === "GET" && urlPath === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      requiresPin: Boolean(EDIT_PIN),
      clients: sseClients.size,
      configPath: CONFIG_PATH
    });
  }

  if (req.method === "GET" && urlPath === "/api/config") {
    try {
      return sendJson(res, 200, readStoreFromDisk());
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  if (req.method === "GET" && urlPath === "/api/events") {
    return handleSseEvents(req, res);
  }

  if (req.method === "POST" && urlPath === "/api/save-config") {
    return handleSaveConfig(req, res);
  }

  if (req.method === "POST" && urlPath === "/api/save-meta") {
    return handleSaveMeta(req, res);
  }

  if (req.method === "POST" && urlPath === "/api/save-case") {
    return handleSaveCase(req, res);
  }

  if (req.method === "POST" && urlPath === "/api/delete-case") {
    return handleDeleteCase(req, res);
  }

  if (req.method === "GET" || req.method === "HEAD") {
    return serveStaticFile(req.url || "/", res);
  }

  res.writeHead(405);
  res.end("Method Not Allowed");
});

ensureDataConfig();
server.listen(PORT, HOST, () => {
  console.log("FiveM Case Dossier Server running on http://" + HOST + ":" + PORT);
  console.log("Data config path: " + CONFIG_PATH);
  if (EDIT_PIN) console.log("Edit PIN protection is ENABLED.");
});
