import express from "express";
import cors from "cors";
import dotenv from "dotenv";
dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const INSTANCE = (process.env.SERVICENOW_INSTANCE || "https://dev514444.service-now.com").replace(/\/+$/, "");
const CLIENT_ID = process.env.SERVICENOW_CLIENT_ID;
const CLIENT_SECRET = process.env.SERVICENOW_CLIENT_SECRET;
const USERNAME = process.env.SERVICENOW_USERNAME;
const PASSWORD = process.env.SERVICENOW_PASSWORD;
const PORT = Number(process.env.PORT || 4000);
let token = { access: null, refresh: null, expires: 0 };

function grantFields() {
  const grantType = process.env.OAUTH_GRANT_TYPE || "password";
  return {
    grant_type: grantType,
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    ...(grantType === "password" ? { username: USERNAME, password: PASSWORD } : {})
  };
}

function errorMessage(data, status) {
  return data?.error_description || data?.error || data?.message || `ServiceNow returned HTTP ${status}`;
}
async function readResponse(response) {
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw }; }
  if (!response.ok) {
    const e = new Error(errorMessage(data, response.status));
    e.status = response.status; e.details = data; throw e;
  }
  return data;
}
async function tokenRequest(fields) {
  const grantType = process.env.OAUTH_GRANT_TYPE || "password";
  if (!CLIENT_ID || !CLIENT_SECRET || (grantType === "password" && (!USERNAME || !PASSWORD))) {
    const e = new Error("Set SERVICENOW_CLIENT_ID, SERVICENOW_CLIENT_SECRET, SERVICENOW_USERNAME, and SERVICENOW_PASSWORD in .env");
    e.status = 500; throw e;
  }
  const response = await fetch(`${INSTANCE}/oauth_token.do`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(fields)
  });
  const data = await readResponse(response);
  if (!data.access_token) throw new Error("OAuth response did not contain access_token");
  token.access = data.access_token;
  token.refresh = data.refresh_token || token.refresh;
  token.expires = Date.now() + Math.max(Number(data.expires_in || 1800) - 60, 30) * 1000;
  return data;
}
async function getToken(force = false) {
  if (!force && token.access && Date.now() < token.expires) return token.access;
  if (token.refresh) {
    try {
      const data = await tokenRequest({
        grant_type: "refresh_token", client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET, refresh_token: token.refresh
      });
      return data.access_token;
    } catch { token.refresh = null; }
  }
  const data = await tokenRequest(grantFields());
  return data.access_token;
}
async function snRequest(path, options = {}, retry = true) {
  const access = await getToken();
  const response = await fetch(`${INSTANCE}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
      Authorization: `Bearer ${access}`
    }
  });
  if (response.status === 401 && retry) {
    token.expires = 0;
    await getToken(true);
    return snRequest(path, options, false);
  }
  return readResponse(response);
}
function sendError(res, err) {
  res.status(err.status || 500).json({ error: err.message, details: err.details || undefined });
}

app.get("/api/health", (_req, res) => res.json({ ok: true, instance: INSTANCE }));

app.post("/api/auth/token", async (_req, res) => {
  try {
    const data = await tokenRequest(grantFields());
    res.json({
      authenticated: true, token_type: data.token_type || "Bearer",
      access_token: data.access_token,
      instance: INSTANCE,
      expires_in: data.expires_in || null,
      refresh_token_available: Boolean(data.refresh_token),
      message: data.refresh_token
        ? "Access token and refresh token received."
        : "Access token received. This grant did not issue a refresh token; the backend will request a new access token when needed."
    });
  } catch (e) { sendError(res, e); }
});

app.get("/api/incidents", async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 100);
    const allowedSort = new Set(["number", "short_description", "priority", "state", "sys_created_on", "sys_updated_on"]);
    const sort = allowedSort.has(req.query.sort) ? req.query.sort : "sys_updated_on";
    const direction = req.query.direction === "asc" ? "asc" : "desc";
    const q = new URLSearchParams({
      sysparm_limit: String(limit + 1),
      sysparm_offset: String((page - 1) * limit),
      [`sysparm_order_by${direction === "desc" ? "_desc" : ""}`]: sort,
      sysparm_display_value: "true",
      sysparm_fields: "sys_id,number,short_description,description,priority,state,assigned_to,caller_id,category,sys_created_on,sys_updated_on"
    });
    if (req.query.search) {
      const s = String(req.query.search).replace(/[\\^]/g, "");
      q.set("sysparm_query", `numberLIKE${s}^ORshort_descriptionLIKE${s}`);
    }
    const data = await snRequest(`/api/now/table/incident?${q}`);
    const records = data.result || [];
    res.json({ ...data, result: records.slice(0, limit), hasMore: records.length > limit });
  } catch (e) { sendError(res, e); }
});

app.post("/api/incidents", async (req, res) => {
  try {
    const { short_description, description, priority, category } = req.body || {};
    if (!String(short_description || "").trim()) return res.status(400).json({ error: "short_description is required" });
    const body = { short_description: String(short_description).trim() };
    if (description !== undefined) body.description = description;
    if (priority) body.priority = String(priority);
    if (category) body.category = String(category);
    res.status(201).json(await snRequest("/api/now/table/incident", { method: "POST", body: JSON.stringify(body) }));
  } catch (e) { sendError(res, e); }
});

app.put("/api/incidents/:sysId", async (req, res) => {
  try {
    const id = String(req.params.sysId || "");
    if (!/^[a-f0-9]{32}$/i.test(id)) return res.status(400).json({ error: "Valid 32-character sys_id required" });
    const allowed = ["short_description", "description", "priority", "state", "category"];
    const body = Object.fromEntries(allowed.filter(k => req.body?.[k] !== undefined).map(k => [k, req.body[k]]));
    if (!Object.keys(body).length) return res.status(400).json({ error: "Provide at least one field to update" });
    res.json(await snRequest(`/api/now/table/incident/${id}`, { method: "PATCH", body: JSON.stringify(body) }));
  } catch (e) { sendError(res, e); }
});

app.delete("/api/incidents/:sysId", async (req, res) => {
  try {
    const id = String(req.params.sysId || "");
    if (!/^[a-f0-9]{32}$/i.test(id)) return res.status(400).json({ error: "Valid 32-character sys_id required" });
    await snRequest(`/api/now/table/incident/${id}`, { method: "DELETE" });
    res.json({ deleted: true, sys_id: id });
  } catch (e) { sendError(res, e); }
});

if (process.env.NODE_ENV !== "production") {
  app.listen(PORT, () => console.log(`Backend on http://localhost:${PORT}; ServiceNow: ${INSTANCE}`));
}

export default app;
