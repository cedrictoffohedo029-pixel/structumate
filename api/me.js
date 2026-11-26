// Vérifie le jeton d'accès Pi auprès de l'API Pi et renvoie l'utilisateur.
// Le jeton n'est jamais stocké.
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const body = typeof req.body === "string" ? safeParse(req.body) : req.body || {};
  const accessToken = body && body.accessToken;
  if (!accessToken || typeof accessToken !== "string") {
    return res.status(400).json({ error: "missing_token" });
  }

  try {
    const r = await fetch("https://api.minepi.com/v2/me", {
      headers: { Authorization: "Bearer " + accessToken }
    });
    if (!r.ok) return res.status(401).json({ error: "invalid_token" });
    const me = await r.json();
    return res.status(200).json({ uid: me.uid, username: me.username });
  } catch (e) {
    return res.status(502).json({ error: "pi_api_unreachable" });
  }
};

function safeParse(s) {
  try { return JSON.parse(s); } catch (e) { return {}; }
}
