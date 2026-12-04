// Réveil quotidien (tâche planifiée Vercel) : une petite lecture dans la base
// pour que le projet Supabase gratuit ne soit pas mis en pause pour inactivité.
// Ne renvoie aucune donnée.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_KEY || "";
  if (!url || !key) return res.status(500).json({ ok: false, error: "missing_env" });
  const headers = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
  try {
    const r = await fetch(url + "/rest/v1/requests?select=id&limit=1", { headers });
    return res.status(r.ok ? 200 : 502).json({ ok: r.ok });
  } catch (e) {
    return res.status(502).json({ ok: false });
  }
};
