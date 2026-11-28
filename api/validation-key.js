// Sert /validation-key.txt à partir de la variable d'environnement PI_VALIDATION_KEY.
// Ainsi, le projet Testnet et le projet Mainnet (même code) ont chacun leur propre clé.
module.exports = function handler(req, res) {
  const key = (process.env.PI_VALIDATION_KEY || "").trim();
  if (!key) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.end("Not found");
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(key);
};
