// StructuMate – API v2 (une seule fonction Vercel pour toutes les actions)
// Variables d'environnement (Vercel > Settings > Environment Variables) :
//   PI_API_KEY            clé API de l'application (Pi Developer Console)
//   SUPABASE_URL          https://xxxx.supabase.co
//   SUPABASE_SERVICE_KEY  clé secrète Supabase (sb_secret_... ou service_role)
//   ADMIN_USERNAME        nom d'utilisateur Pi de l'ingénieur (ex : ADINONCEDRIC)

const PI_API = "https://api.minepi.com/v2";
const BUCKET = "files";
const SERVICES = ["ba", "cm", "oa", "ch", "es", "ot"];
const MAX_FILE = 25 * 1024 * 1024; // 25 Mo
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- utilitaires ----------
function httpErr(status, code) {
  const e = new Error(code);
  e.status = status;
  e.code = code;
  return e;
}
function env(name) {
  const v = process.env[name];
  if (!v) throw httpErr(500, "missing_env_" + name);
  return v;
}
function str(v, max, required) {
  if (v === undefined || v === null) v = "";
  if (typeof v !== "string") throw httpErr(400, "invalid_input");
  v = v.trim();
  if (required && !v) throw httpErr(400, "missing_field");
  if (v.length > max) throw httpErr(400, "too_long");
  return v;
}
function uuid(v) {
  if (typeof v !== "string" || !UUID.test(v)) throw httpErr(400, "invalid_id");
  return v;
}
function round2(x) {
  return Math.round(x * 100) / 100;
}
const enc = encodeURIComponent;

// ---------- Supabase (REST + Storage) ----------
function sbBase() {
  return env("SUPABASE_URL").replace(/\/+$/, "");
}
function sbHeaders(extra) {
  const key = env("SUPABASE_SERVICE_KEY");
  const h = Object.assign({ apikey: key }, extra || {});
  // Les anciennes clés service_role sont des JWT : elles vont aussi dans Authorization.
  if (key.startsWith("eyJ")) h.Authorization = "Bearer " + key;
  return h;
}
async function db(method, path, body) {
  const headers = sbHeaders({ "Content-Type": "application/json" });
  if (method !== "GET") headers.Prefer = "return=representation";
  const r = await fetch(sbBase() + "/rest/v1/" + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  if (!r.ok) {
    console.error("db_error", method, path, r.status, text);
    if (r.status === 409) throw httpErr(409, "conflict");
    throw httpErr(500, "db_error");
  }
  return text ? JSON.parse(text) : null;
}
function storagePath(p) {
  return p.split("/").map(enc).join("/");
}
async function storagePost(path, body) {
  const r = await fetch(sbBase() + "/storage/v1" + path, {
    method: "POST",
    headers: sbHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body || {})
  });
  const text = await r.text();
  if (!r.ok) {
    console.error("storage_error", path, r.status, text);
    throw httpErr(500, "storage_error");
  }
  return text ? JSON.parse(text) : {};
}

// ---------- Pi ----------
async function piUser(accessToken) {
  if (!accessToken || typeof accessToken !== "string") throw httpErr(401, "login_required");
  const r = await fetch(PI_API + "/me", { headers: { Authorization: "Bearer " + accessToken } });
  if (!r.ok) throw httpErr(401, "invalid_token");
  const me = await r.json();
  if (!me || !me.uid) throw httpErr(401, "invalid_token");
  return { uid: String(me.uid), username: String(me.username || "") };
}
function paymentsEnabled() {
  // Sécurité : les paiements sont BLOQUÉS par défaut. Ils ne sont ouverts que si
  // PAYMENTS_ENABLED vaut exactement "true" dans Vercel. Sans approbation du serveur,
  // aucune transaction Pi ne peut avoir lieu.
  return String(process.env.PAYMENTS_ENABLED || "").trim().toLowerCase() === "true";
}
function isAdmin(u) {
  const a = (process.env.ADMIN_USERNAME || "").replace(/^@/, "").trim().toLowerCase();
  return !!a && u.username.toLowerCase() === a;
}
async function piApi(method, path, body) {
  const r = await fetch(PI_API + path, {
    method,
    headers: { Authorization: "Key " + env("PI_API_KEY"), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  if (!r.ok) {
    console.error("pi_api_error", method, path, r.status, text);
    throw httpErr(502, "pi_api_error");
  }
  return json;
}

// ---------- règles métier ----------
function milestonePct(req) {
  const m = Number(req.milestone_pct);
  return m > 0 ? m : 0;
}
function amounts(req) {
  if (req.quote_amount === null || req.quote_amount === undefined) return { deposit: null, milestone: null, balance: null };
  const quote = Number(req.quote_amount);
  const deposit = round2((quote * Number(req.deposit_pct)) / 100);
  const milestone = round2((quote * milestonePct(req)) / 100);
  const balance = round2(quote - deposit - milestone);
  return { deposit, milestone, balance };
}
function withAmounts(req) {
  const a = amounts(req);
  return Object.assign({}, req, { milestone_pct: milestonePct(req), deposit_amount: a.deposit, milestone_amount: a.milestone, balance_amount: a.balance });
}
// étape suivante après l'acompte (ou après le paiement intermédiaire)
function afterWorkStatus(req) {
  return amounts(req).balance > 0 ? "delivered" : "completed";
}
async function loadRequest(id) {
  const rows = await db("GET", "requests?select=*&id=eq." + uuid(id));
  if (!rows || !rows.length) throw httpErr(404, "not_found");
  return rows[0];
}
function canSee(user, req) {
  return req.user_uid === user.uid || isAdmin(user);
}
async function setRequest(id, fields) {
  fields.updated_at = new Date().toISOString();
  const rows = await db("PATCH", "requests?id=eq." + uuid(id), fields);
  return rows && rows[0];
}

// ---------- paiements ----------
async function completePayment(user, paymentId, txid) {
  const p = await piApi("GET", "/payments/" + enc(paymentId));
  if (!p || p.user_uid !== user.uid) throw httpErr(403, "forbidden");
  if (!p.transaction || p.transaction.txid !== txid) throw httpErr(400, "txid_mismatch");

  const rows = await db("GET", "payments?select=*&pi_payment_id=eq." + enc(paymentId));
  const row = rows && rows[0];
  if (!row) throw httpErr(400, "unknown_payment");

  if (!(p.status && p.status.developer_completed)) {
    await piApi("POST", "/payments/" + enc(paymentId) + "/complete", { txid });
  }
  if (row.status !== "completed") {
    await db("PATCH", "payments?id=eq." + row.id, {
      status: "completed",
      txid,
      updated_at: new Date().toISOString()
    });
    const req = await loadRequest(row.request_id);
    if (row.kind === "deposit" && req.status === "quoted") {
      await setRequest(req.id, { status: "deposit_paid" });
    } else if (row.kind === "milestone" && req.status === "milestone_due") {
      await setRequest(req.id, { status: "milestone_paid" });
    } else if (row.kind === "balance" && req.status === "delivered") {
      await setRequest(req.id, { status: "completed" });
    }
  }
  return { ok: true };
}


// ---------- projets (chantiers) ----------
const ITEM_KINDS = ["c", "m", "s", "g", "st", "sp", "fd", "bm", "co", "sl", "pi", "br", "dl", "pv", "pl", "ti"];
const MAX_PROJECTS = 50;
const MAX_ITEMS = 200;
async function loadProject(user, id) {
  const rows = await db("GET", "projects?select=*&id=eq." + uuid(id));
  const pr = rows && rows[0];
  if (!pr) throw httpErr(404, "not_found");
  if (pr.user_uid !== user.uid) throw httpErr(403, "forbidden");
  return pr;
}
function cleanInputs(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) throw httpErr(400, "invalid_input");
  const out = {};
  const keys = Object.keys(o);
  if (keys.length > 120) throw httpErr(400, "too_long");
  keys.forEach((k) => {
    if (k === "__labels") {
      const lab = o[k], m = {};
      if (lab && typeof lab === "object" && !Array.isArray(lab)) Object.keys(lab).slice(0, 120).forEach((id) => { if (/^[A-Za-z0-9_]{1,40}$/.test(id)) m[id] = String(lab[id]).trim().slice(0, 80); });
      out.__labels = m;
      return;
    }
    if (!/^[A-Za-z0-9_]{1,40}$/.test(k)) throw httpErr(400, "invalid_input");
    const v = o[k];
    if (typeof v === "boolean") out[k] = v;
    else out[k] = str(String(v === null || v === undefined ? "" : v), 200, false);
  });
  return out;
}
function cleanSummary(a) {
  if (!Array.isArray(a) || a.length > 80) throw httpErr(400, "invalid_input");
  return a.map((r) => {
    if (!Array.isArray(r) || r.length !== 2) throw httpErr(400, "invalid_input");
    return [str(String(r[0]), 160, false), str(String(r[1]), 240, false)];
  });
}
function cleanQty(o) {
  const out = {};
  if (!o || typeof o !== "object" || Array.isArray(o)) return out;
  Object.keys(o).slice(0, 20).forEach((k) => {
    const v = Number(o[k]);
    if (/^[A-Za-z0-9_]{1,30}$/.test(k) && isFinite(v) && v >= 0 && v < 1e9) out[k] = Math.round(v * 1000) / 1000;
  });
  return out;
}
async function touchProject(id) {
  await db("PATCH", "projects?id=eq." + uuid(id), { updated_at: new Date().toISOString() });
}

// ---------- actions ----------
const actions = {
  // Public : derniers avis (nom d'utilisateur masqué)
  async reviews() {
    const rows = await db("GET", "reviews?select=username,rating,comment,created_at&order=created_at.desc&limit=20");
    return rows.map((r) => ({
      user: (r.username || "").slice(0, 2) + "…",
      rating: r.rating,
      comment: r.comment,
      created_at: r.created_at
    }));
  },

  async me(user) {
    return { uid: user.uid, username: user.username, admin: isAdmin(user), paymentsEnabled: paymentsEnabled() };
  },

  async createRequest(user, p) {
    const service = str(p.service, 10, true);
    if (SERVICES.indexOf(service) === -1) throw httpErr(400, "invalid_service");
    const row = {
      user_uid: user.uid,
      username: user.username,
      service,
      title: str(p.title, 120, true),
      description: str(p.description, 4000, true),
      location: str(p.location, 120, false) || null
    };
    // Lien vers un projet et estimation d'origine (colonnes ajoutées par supabase-update-v4.sql)
    if (p.projectId) row.project_id = (await loadProject(user, p.projectId)).id;
    if (p.estimate && typeof p.estimate === "object") {
      const e = p.estimate;
      const kind = str(e.kind, 4, false);
      row.estimate = {
        kind: ITEM_KINDS.indexOf(kind) !== -1 ? kind : null,
        title: str(e.title, 120, false),
        label: str(e.label, 120, false),
        itemId: e.itemId && UUID.test(String(e.itemId)) ? String(e.itemId) : null,
        summary: cleanSummary(e.summary || [])
      };
    }
    const rows = await db("POST", "requests", row);
    return withAmounts(rows[0]);
  },

  async myRequests(user) {
    const rows = await db("GET", "requests?select=*&user_uid=eq." + enc(user.uid) + "&order=created_at.desc&limit=100");
    return rows.map(withAmounts);
  },

  async getRequest(user, p) {
    const req = await loadRequest(p.id);
    if (!canSee(user, req)) throw httpErr(403, "forbidden");
    const files = await db("GET", "files?select=id,kind,name,size,created_at&request_id=eq." + req.id + "&order=created_at.asc");
    const payments = await db("GET", "payments?select=id,pi_payment_id,kind,amount,status,txid,created_at&request_id=eq." + req.id + "&order=created_at.asc");
    const reviews = await db("GET", "reviews?select=rating,comment&request_id=eq." + req.id);
    return {
      request: withAmounts(req),
      files,
      payments,
      review: reviews[0] || null,
      isOwner: req.user_uid === user.uid,
      isAdmin: isAdmin(user)
    };
  },

  async uploadUrl(user, p) {
    const req = await loadRequest(p.requestId);
    const kind = p.kind === "deliverable" ? "deliverable" : "client";
    if (kind === "client") {
      if (req.user_uid !== user.uid) throw httpErr(403, "forbidden");
      if (["new", "quoted", "deposit_paid", "milestone_due", "milestone_paid"].indexOf(req.status) === -1) throw httpErr(400, "bad_status");
    } else {
      if (!isAdmin(user)) throw httpErr(403, "forbidden");
      if (["deposit_paid", "milestone_due", "milestone_paid", "delivered"].indexOf(req.status) === -1) throw httpErr(400, "bad_status");
    }
    const size = Number(p.size);
    if (!(size > 0) || size > MAX_FILE) throw httpErr(400, "file_too_large");
    const name = str(p.name, 200, true);
    const safe = name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-100) || "fichier";
    const path = req.id + "/" + kind + "/" + Date.now() + "-" + safe;
    const out = await storagePost("/object/upload/sign/" + BUCKET + "/" + storagePath(path), {});
    if (!out.url) throw httpErr(500, "storage_error");
    return { uploadUrl: sbBase() + "/storage/v1" + out.url, path };
  },

  async addFile(user, p) {
    const req = await loadRequest(p.requestId);
    const kind = p.kind === "deliverable" ? "deliverable" : "client";
    if (kind === "client" && req.user_uid !== user.uid) throw httpErr(403, "forbidden");
    if (kind === "deliverable" && !isAdmin(user)) throw httpErr(403, "forbidden");
    const path = str(p.path, 400, true);
    if (path.indexOf(req.id + "/" + kind + "/") !== 0 || path.indexOf("..") !== -1) throw httpErr(400, "invalid_path");
    const rows = await db("POST", "files", {
      request_id: req.id,
      kind,
      path,
      name: str(p.name, 200, true),
      size: Math.min(Number(p.size) || 0, MAX_FILE)
    });
    return rows[0];
  },

  async downloadUrl(user, p) {
    const rows = await db("GET", "files?select=*&id=eq." + uuid(p.fileId));
    const f = rows && rows[0];
    if (!f) throw httpErr(404, "not_found");
    const req = await loadRequest(f.request_id);
    if (!canSee(user, req)) throw httpErr(403, "forbidden");
    if (f.kind === "deliverable" && !isAdmin(user) && req.status !== "completed") throw httpErr(403, "locked");
    const out = await storagePost("/object/sign/" + BUCKET + "/" + storagePath(f.path), { expiresIn: 600 });
    const signed = out.signedURL || out.signedUrl;
    if (!signed) throw httpErr(500, "storage_error");
    return { url: sbBase() + "/storage/v1" + signed + "&download=" + enc(f.name) };
  },

  async createPartner(user, p) {
    const rows = await db("POST", "partners", {
      user_uid: user.uid,
      username: user.username,
      organization: str(p.organization, 120, false) || null,
      project: str(p.project, 200, true),
      message: str(p.message, 3000, true)
    });
    return { id: rows[0].id };
  },

  async addReview(user, p) {
    const req = await loadRequest(p.requestId);
    if (req.user_uid !== user.uid) throw httpErr(403, "forbidden");
    if (req.status !== "completed") throw httpErr(400, "bad_status");
    const rating = Number(p.rating);
    if (!(rating >= 1 && rating <= 5) || Math.floor(rating) !== rating) throw httpErr(400, "invalid_rating");
    const rows = await db("POST", "reviews", {
      request_id: req.id,
      user_uid: user.uid,
      username: user.username,
      rating,
      comment: str(p.comment, 1000, false) || null
    });
    return rows[0];
  },

  // ----- paiements Pi -----
  async payApprove(user, p) {
    if (!paymentsEnabled()) throw httpErr(403, "payments_disabled");
    const paymentId = str(p.paymentId, 200, true);
    const pay = await piApi("GET", "/payments/" + enc(paymentId));
    if (!pay || pay.user_uid !== user.uid) throw httpErr(403, "forbidden");
    const meta = pay.metadata || {};
    const kind = meta.kind;
    if (kind !== "deposit" && kind !== "milestone" && kind !== "balance") throw httpErr(400, "invalid_kind");
    const req = await loadRequest(meta.requestId);
    if (req.user_uid !== user.uid) throw httpErr(403, "forbidden");
    if (kind === "deposit" && req.status !== "quoted") throw httpErr(400, "bad_status");
    if (kind === "milestone" && req.status !== "milestone_due") throw httpErr(400, "bad_status");
    if (kind === "balance" && req.status !== "delivered") throw httpErr(400, "bad_status");
    const expected = amounts(req)[kind];
    if (!(expected > 0) || Math.abs(Number(pay.amount) - expected) > 1e-7) throw httpErr(400, "amount_mismatch");

    const done = await db("GET", "payments?select=id&request_id=eq." + req.id + "&kind=eq." + kind + "&status=eq.completed");
    if (done.length) throw httpErr(400, "already_paid");

    const existing = await db("GET", "payments?select=id&pi_payment_id=eq." + enc(paymentId));
    if (!existing.length) {
      await db("POST", "payments", {
        request_id: req.id,
        user_uid: user.uid,
        kind,
        pi_payment_id: paymentId,
        amount: expected,
        status: "approved"
      });
    }
    if (!(pay.status && pay.status.developer_approved)) {
      await piApi("POST", "/payments/" + enc(paymentId) + "/approve");
    }
    return { ok: true };
  },

  async payComplete(user, p) {
    return completePayment(user, str(p.paymentId, 200, true), str(p.txid, 200, true));
  },

  async payIncomplete(user, p) {
    const id = p.payment && p.payment.identifier;
    const paymentId = str(id, 200, true);
    const pay = await piApi("GET", "/payments/" + enc(paymentId));
    if (!pay || pay.user_uid !== user.uid) throw httpErr(403, "forbidden");
    if (pay.transaction && pay.transaction.txid) {
      return completePayment(user, paymentId, pay.transaction.txid);
    }
    await piApi("POST", "/payments/" + enc(paymentId) + "/cancel");
    await db("PATCH", "payments?pi_payment_id=eq." + enc(paymentId) + "&status=eq.approved", {
      status: "cancelled",
      updated_at: new Date().toISOString()
    });
    return { ok: true, cancelled: true };
  },


  // ----- projets -----
  async myProjects(user) {
    const projects = await db("GET", "projects?select=*&user_uid=eq." + enc(user.uid) + "&order=updated_at.desc&limit=" + MAX_PROJECTS);
    const items = await db("GET", "project_items?select=project_id&user_uid=eq." + enc(user.uid) + "&limit=5000");
    const count = {};
    items.forEach((i) => { count[i.project_id] = (count[i.project_id] || 0) + 1; });
    return projects.map((p) => Object.assign({}, p, { items: count[p.id] || 0 }));
  },

  async createProject(user, p) {
    const existing = await db("GET", "projects?select=id&user_uid=eq." + enc(user.uid) + "&limit=" + (MAX_PROJECTS + 1));
    if (existing.length >= MAX_PROJECTS) throw httpErr(400, "too_many");
    const rows = await db("POST", "projects", {
      user_uid: user.uid,
      username: user.username,
      name: str(p.name, 120, true),
      location: str(p.location, 120, false) || null
    });
    return rows[0];
  },

  async updateProject(user, p) {
    const pr = await loadProject(user, p.id);
    const rows = await db("PATCH", "projects?id=eq." + pr.id, {
      name: str(p.name, 120, true),
      location: str(p.location, 120, false) || null,
      updated_at: new Date().toISOString()
    });
    return rows[0];
  },

  async deleteProject(user, p) {
    const pr = await loadProject(user, p.id);
    await db("DELETE", "project_items?project_id=eq." + pr.id);
    await db("DELETE", "projects?id=eq." + pr.id);
    return { ok: true };
  },

  async getProject(user, p) {
    const pr = await loadProject(user, p.id);
    const items = await db("GET", "project_items?select=*&project_id=eq." + pr.id + "&order=updated_at.desc&limit=" + MAX_ITEMS);
    let requests = [];
    try {
      requests = (await db("GET", "requests?select=*&project_id=eq." + pr.id + "&order=created_at.desc&limit=50")).map(withAmounts);
    } catch (e) { requests = []; }
    return { project: pr, items, requests };
  },

  async saveItem(user, p) {
    const pr = await loadProject(user, p.projectId);
    const kind = str(p.kind, 4, true);
    if (ITEM_KINDS.indexOf(kind) === -1) throw httpErr(400, "invalid_input");
    const fields = {
      label: str(p.label, 120, true),
      inputs: cleanInputs(p.inputs),
      summary: cleanSummary(p.summary),
      qty: cleanQty(p.qty),
      updated_at: new Date().toISOString()
    };
    let row;
    if (p.itemId) {
      const rows = await db("GET", "project_items?select=*&id=eq." + uuid(p.itemId));
      const it = rows && rows[0];
      if (!it || it.user_uid !== user.uid || it.project_id !== pr.id) throw httpErr(404, "not_found");
      const history = (Array.isArray(it.history) ? it.history : []).concat([{ at: it.updated_at || it.created_at, label: it.label, summary: it.summary, qty: it.qty, inputs: it.inputs }]).slice(-20);
      fields.history = history;
      row = (await db("PATCH", "project_items?id=eq." + it.id, fields))[0];
    } else {
      const n = await db("GET", "project_items?select=id&project_id=eq." + pr.id + "&limit=" + (MAX_ITEMS + 1));
      if (n.length >= MAX_ITEMS) throw httpErr(400, "too_many");
      row = (await db("POST", "project_items", Object.assign({ project_id: pr.id, user_uid: user.uid, kind, history: [] }, fields)))[0];
    }
    await touchProject(pr.id);
    return row;
  },

  async deleteItem(user, p) {
    const rows = await db("GET", "project_items?select=*&id=eq." + uuid(p.id));
    const it = rows && rows[0];
    if (!it || it.user_uid !== user.uid) throw httpErr(404, "not_found");
    await db("DELETE", "project_items?id=eq." + it.id);
    await touchProject(it.project_id);
    return { ok: true };
  },

  // ----- espace ingénieur -----
  async adminList(user) {
    if (!isAdmin(user)) throw httpErr(403, "forbidden");
    const rows = await db("GET", "requests?select=*&order=created_at.desc&limit=200");
    return rows.map(withAmounts);
  },

  async adminPartners(user) {
    if (!isAdmin(user)) throw httpErr(403, "forbidden");
    return db("GET", "partners?select=*&order=created_at.desc&limit=200");
  },

  async adminQuote(user, p) {
    if (!isAdmin(user)) throw httpErr(403, "forbidden");
    const req = await loadRequest(p.id);
    if (["new", "quoted"].indexOf(req.status) === -1) throw httpErr(400, "bad_status");
    const amount = round2(Number(p.amount));
    if (!(amount > 0) || amount > 1000000) throw httpErr(400, "invalid_amount");
    const pct = Math.round(Number(p.depositPct));
    if (!(pct >= 10 && pct <= 100)) throw httpErr(400, "invalid_pct");
    const mPct = Math.round(Number(p.milestonePct) || 0);
    if (!(mPct >= 0 && mPct <= 80) || pct + mPct > 100) throw httpErr(400, "invalid_pct");
    const fields = {
      quote_amount: amount,
      deposit_pct: pct,
      quote_note: str(p.note, 3000, false) || null,
      status: "quoted"
    };
    // colonne ajoutée par supabase-update-v3.sql : envoyée seulement si utilisée (ou pour la remettre à 0)
    if (mPct > 0 || milestonePct(req) > 0) fields.milestone_pct = mPct;
    // offre détaillée : délai et périmètre (colonnes ajoutées par supabase-update-v5.sql)
    const days = Math.round(Number(p.days) || 0);
    if (!(days >= 0 && days <= 365)) throw httpErr(400, "invalid_days");
    const scope = str(p.scope, 2000, false);
    if (days > 0 || req.quote_days) fields.quote_days = days > 0 ? days : null;
    if (scope || req.quote_scope) fields.quote_scope = scope || null;
    const updated = await setRequest(req.id, fields);
    return withAmounts(updated);
  },

  async adminMilestone(user, p) {
    if (!isAdmin(user)) throw httpErr(403, "forbidden");
    const req = await loadRequest(p.id);
    if (req.status !== "deposit_paid" || !(milestonePct(req) > 0)) throw httpErr(400, "bad_status");
    return withAmounts(await setRequest(req.id, { status: "milestone_due" }));
  },

  async adminDeliver(user, p) {
    if (!isAdmin(user)) throw httpErr(403, "forbidden");
    const req = await loadRequest(p.id);
    const ready = (req.status === "deposit_paid" && !(milestonePct(req) > 0)) || req.status === "milestone_paid";
    if (!ready) throw httpErr(400, "bad_status");
    const files = await db("GET", "files?select=id&kind=eq.deliverable&request_id=eq." + req.id);
    if (!files.length) throw httpErr(400, "no_deliverables");
    return withAmounts(await setRequest(req.id, { status: afterWorkStatus(req) }));
  },

  async adminCancel(user, p) {
    if (!isAdmin(user)) throw httpErr(403, "forbidden");
    const req = await loadRequest(p.id);
    if (["new", "quoted"].indexOf(req.status) === -1) throw httpErr(400, "bad_status");
    return withAmounts(await setRequest(req.id, { status: "cancelled" }));
  }
};

const PUBLIC_ACTIONS = ["reviews"];

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  body = body || {};
  const action = body.action;
  const fn = Object.prototype.hasOwnProperty.call(actions, action) ? actions[action] : null;
  if (!fn) return res.status(400).json({ error: "unknown_action" });
  try {
    let result;
    if (PUBLIC_ACTIONS.indexOf(action) !== -1) {
      result = await fn(body);
    } else {
      const user = await piUser(body.accessToken);
      result = await fn(user, body);
    }
    return res.status(200).json({ data: result });
  } catch (e) {
    if (!e.status) console.error("server_error", action, e);
    return res.status(e.status || 500).json({ error: e.code || "server_error" });
  }
};

// Exporté pour les tests
module.exports._internal = { amounts, round2 };
