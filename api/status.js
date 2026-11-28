// Page publique de vérification : /api/status
// Indique seulement si les paiements Pi sont ouverts sur cette version (aucune donnée sensible).
module.exports = function handler(req, res) {
  const enabled = String(process.env.PAYMENTS_ENABLED || "").trim().toLowerCase() === "true";
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({ app: "StructuMate", paymentsEnabled: enabled }));
};
