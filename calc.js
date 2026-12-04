/* StructuMate – fonctions de calcul (valeurs indicatives) */
(function (root) {
  // Proportions courantes pour 1 m3 de béton : ~400 L de sable, ~800 L de gravier,
  // rapport eau/ciment ~0,5. Valeurs indicatives à ajuster selon les granulats.
  var SAND_PER_M3 = 0.4;   // m3
  var GRAVEL_PER_M3 = 0.8; // m3
  var WATER_CEMENT = 0.5;  // L d'eau par kg de ciment

  function positive(values) {
    return values.every(function (v) { return typeof v === "number" && isFinite(v) && v > 0; });
  }

  function concrete(p) {
    // p: length, width, thick, count, dosage, waste(%), bag
    if (!positive([p.length, p.width, p.thick, p.count, p.dosage, p.bag]) || !(p.waste >= 0)) return null;
    var volume = p.length * p.width * p.thick * p.count * (1 + p.waste / 100);
    var cement = volume * p.dosage;
    return {
      volume: volume,
      cement: cement,
      bags: Math.ceil(cement / p.bag),
      sand: volume * SAND_PER_M3,
      gravel: volume * GRAVEL_PER_M3,
      water: cement * WATER_CEMENT
    };
  }

  // Blocs : dimensions en m (longueur, hauteur, épaisseur)
  var BLOCKS = {
    p10: { l: 0.40, h: 0.20, t: 0.10, label: "Parpaing 10×20×40" },
    p15: { l: 0.40, h: 0.20, t: 0.15, label: "Parpaing 15×20×40" },
    p20: { l: 0.40, h: 0.20, t: 0.20, label: "Parpaing 20×20×40" },
    b10: { l: 0.22, h: 0.105, t: 0.10, label: "Brique pleine 10,5×22" }
  };

  function masonry(p) {
    // p: wallLen, wallH, openings, block (key), joint (cm), waste (%)
    var b = BLOCKS[p.block];
    if (!b || !positive([p.wallLen, p.wallH]) || !(p.openings >= 0) || !(p.joint >= 0) || !(p.waste >= 0)) return null;
    var area = p.wallLen * p.wallH - p.openings;
    if (!(area > 0)) return null;
    var j = p.joint / 100;
    var perM2 = 1 / ((b.l + j) * (b.h + j));
    var blocks = Math.ceil(area * perM2 * (1 + p.waste / 100));
    // mortier : joint horizontal + joint vertical par bloc, sur l'épaisseur du bloc
    var mortarPerBlock = (b.l + b.h) * j * b.t;
    var mortar = area * perM2 * mortarPerBlock * (1 + p.waste / 100);
    return {
      area: area,
      blocks: blocks,
      mortar: mortar,
      mortarCement: mortar * 350
    };
  }

  function steel(p) {
    // p: diameter (mm), length (m), count
    if (!positive([p.diameter, p.length, p.count])) return null;
    var unit = 0.00617 * p.diameter * p.diameter; // kg/m (densité 7850 kg/m3)
    var totalLen = p.length * p.count;
    var bars12;
    if (p.length <= 12) {
      var perBar = Math.floor(12 / p.length);
      bars12 = Math.ceil(p.count / perBar);
    } else {
      bars12 = Math.ceil(totalLen / 12);
    }
    return { unit: unit, totalLen: totalLen, total: unit * totalLen, bars12: bars12 };
  }

  function geometry(p) {
    // p: shape ('rect'|'circle'), length, width, diameter, height
    var surface;
    if (p.shape === "rect") {
      if (!positive([p.length, p.width])) return null;
      surface = p.length * p.width;
    } else if (p.shape === "circle") {
      if (!positive([p.diameter])) return null;
      surface = Math.PI * p.diameter * p.diameter / 4;
    } else {
      return null;
    }
    var result = { surface: surface, volume: null };
    if (p.height > 0) result.volume = surface * p.height;
    return result;
  }


  // Escalier droit, avec palier intermédiaire en option.
  // Formule de Blondel 2h + g ≈ 0,63 m (valeurs indicatives)
  // ----- Fondations -----
  var HA = [8, 10, 12, 14, 16, 20, 25];
  function barArea(phi) { return Math.PI * phi * phi / 400; } // cm2
  function ceilTo(x, step) { return Math.ceil(x / step - 1e-9) * step; }

  // choose bars over a width (m) for a section As (cm2): spacing 10..25 cm, cover 5 cm
  function pickBars(As, width) {
    var span = Math.max(0.05, width - 0.10);
    for (var i = 1; i < HA.length; i++) {
      var phi = HA[i];
      var n = Math.max(Math.ceil(As / barArea(phi) - 1e-9), Math.ceil(span / 0.25) + 1, 2);
      var e = span / (n - 1);
      if (e >= 0.10) return { n: n, phi: phi, spacing: e, area: n * barArea(phi) };
    }
    var phiM = HA[HA.length - 1], nM = Math.ceil(As / barArea(phiM));
    return { n: nM, phi: phiM, spacing: span / Math.max(1, nM - 1), area: nM * barArea(phiM) };
  }
  // bars per metre run (strip footing): spacing <= 25 cm
  function pickBarsPerM(As) {
    for (var i = 0; i < HA.length; i++) {
      var phi = HA[i], e = Math.min(0.25, barArea(phi) / As);
      e = Math.floor(e * 100) / 100;
      if (e >= 0.10) return { phi: phi, spacing: e, area: barArea(phi) / e };
    }
    return null;
  }

  function footing(p) {
    // p: type "pad"|"strip", G, Q (kN, or kN/m for strip), q (allowable soil pressure, kPa),
    //    a, b (column, m) or b (wall thickness, m), fe (MPa), length (m, strip)
    var strip = p.type === "strip";
    if (!positive([p.G + p.Q, p.q, p.b, p.fe]) || p.G < 0 || p.Q < 0) return null;
    if (!strip && !positive([p.a])) return null;
    if (strip && !positive([p.length])) return null;
    var Ns = p.G + p.Q, Nu = 1.35 * p.G + 1.5 * p.Q, fsu = p.fe / 1.15, gc = 25;
    var A, B, h, d, it;
    if (!strip) {
      var a = p.a, b = p.b, S = Ns / p.q;
      for (it = 0; it < 30; it++) {
        A = Math.sqrt(S * a / b); B = S / A;
        A = Math.max(ceilTo(A, 0.05), a + 0.10); B = Math.max(ceilTo(B, 0.05), b + 0.10);
        d = Math.max((A - a) / 4, (B - b) / 4);
        h = Math.max(0.20, ceilTo(d + 0.05, 0.05));
        var S2 = (Ns + gc * A * B * h) / p.q;
        if (A * B >= S2 - 1e-9) break;
        S = S2;
      }
      d = h - 0.05;
      var Ax = Nu / 1000 * (A - a) / (8 * d * fsu) * 1e4;   // bars parallel to A (cm2)
      var Ay = Nu / 1000 * (B - b) / (8 * d * fsu) * 1e4;
      var W = gc * A * B * h;
      return {
        type: "pad", Ns: Ns, Nu: Nu, A: A, B: B, h: h, d: d,
        sigma: (Ns + W) / (A * B), weight: W,
        Ax: Ax, Ay: Ay, barsX: pickBars(Ax, B), barsY: pickBars(Ay, A),
        volume: A * B * h, blinding: (A + 0.10) * (B + 0.10) * 0.05
      };
    }
    var bw = p.b; S = Ns / p.q;
    for (it = 0; it < 30; it++) {
      B = Math.max(ceilTo(S, 0.05), bw + 0.10);
      d = (B - bw) / 4;
      h = Math.max(0.20, ceilTo(d + 0.05, 0.05));
      var S3 = (Ns + gc * B * h) / p.q;
      if (B >= S3 - 1e-9) break;
      S = S3;
    }
    d = h - 0.05;
    var As = Nu / 1000 * (B - bw) / (8 * d * fsu) * 1e4;    // cm2 per metre
    var main = pickBarsPerM(Math.max(As, 0.0001));
    var Ar = Math.max(As / 4, 1.0);                           // distribution bars, cm2/m (min ~HA8 e=50... 1 cm2)
    var W2 = gc * B * h;
    return {
      type: "strip", Ns: Ns, Nu: Nu, B: B, h: h, d: d,
      sigma: (Ns + W2) / B, weight: W2,
      As: As, bars: main, Ar: Ar, barsR: pickBarsPerM(Ar),
      volumePerM: B * h, volume: B * h * p.length, blinding: (B + 0.10) * 0.05 * p.length
    };
  }

  function piles(p) {
    // p: N (service load, kN), D (m), L (m), qp (MPa, unit tip resistance),
    //    qs (kPa, mean unit skin friction), Fp, Fs (safety factors), fc (MPa)
    if (!positive([p.N, p.D, p.L, p.Fp, p.Fs, p.fc])) return null;
    if (!(p.qp >= 0) || !(p.qs >= 0) || p.qp + p.qs <= 0) return null;
    var Ap = Math.PI * p.D * p.D / 4, per = Math.PI * p.D;
    var Qp = p.qp * 1000 * Ap, Qs = p.qs * per * p.L, Qu = Qp + Qs;
    var Qadm = Qp / p.Fp + Qs / p.Fs;
    var Qstruct = 0.3 * p.fc * 1000 * Ap;                     // indicative concrete limit (kN)
    var Qd = Math.min(Qadm, Qstruct);
    var n = Math.max(1, Math.ceil(p.N / Qd - 1e-9));
    var load = p.N / n;
    var Asmin = 0.005 * Ap * 1e4;                              // 0.5 % of section (cm2)
    var phi = 12, nb = 6;
    for (var i = 2; i < HA.length; i++) {
      phi = HA[i]; nb = Math.max(6, Math.ceil(Asmin / barArea(phi) - 1e-9));
      var circ = Math.PI * (p.D - 0.15);
      if (circ / nb >= 0.12 || i === HA.length - 1) break;
    }
    return {
      Ap: Ap, Qp: Qp, Qs: Qs, Qu: Qu, Qadm: Qadm, Qstruct: Qstruct, Qd: Qd,
      structGoverns: Qstruct < Qadm, n: n, load: load,
      stress: load / Ap / 1000, Asmin: Asmin, bars: { n: nb, phi: phi },
      spacing: 3 * p.D, volume1: Ap * p.L, volume: Ap * p.L * n
    };
  }

  function spiral(p) {
    // p: height (m), outer (outer diameter, m), inner (core / open-well diameter, m),
    //    slab (m), solidCore (bool: concrete central column)
    if (!positive([p.height, p.outer, p.slab])) return null;
    var inner = isFinite(p.inner) && p.inner >= 0 ? p.inner : NaN;
    if (isNaN(inner)) return null;
    var R = p.outer / 2, r0 = inner / 2, w = R - r0;
    if (w < 0.5) return null;
    var n = Math.max(2, Math.round(p.height / 0.17));
    var h = p.height / n;
    if (h > 0.19) { n = Math.ceil(p.height / 0.19); h = p.height / n; }
    var g = Math.min(0.32, Math.max(0.25, 0.63 - 2 * h));      // tread on walking line
    var rw = r0 + (w > 1 ? 0.5 : w / 2);                        // walking line radius
    var theta = g / rw;                                         // angle per step (rad)
    var treads = n - 1;
    var total = treads * theta;
    var deg = theta * 180 / Math.PI;
    var stepsPerTurn = 2 * Math.PI / theta;
    var headroom = stepsPerTurn * h;                            // rise per full turn
    // helicoidal slab: thickness x helicoid area between r0 and R, pitch c = h / theta
    var c = h / theta;
    function F(r) { var q = Math.sqrt(r * r + c * c); return (r * q + c * c * Math.log(r + q)) / 2; }
    var slabVol = p.slab * total * (F(R) - F(r0));
    var stepsVol = treads * (theta * (R * R - r0 * r0) / 2) * (h / 2);
    var coreVol = p.solidCore ? Math.PI * r0 * r0 * p.height : 0;
    return {
      risers: n, riser: h, tread: g, blondel: 2 * h + g,
      treadInner: theta * r0, treadOuter: theta * R, walkRadius: rw,
      stepAngle: deg, rotation: total * 180 / Math.PI, turns: total / (2 * Math.PI),
      headroom: headroom, angle: Math.atan(h / g) * 180 / Math.PI,
      stairVolume: slabVol + stepsVol, coreVolume: coreVol, volume: slabVol + stepsVol + coreVol
    };
  }

  function stairs(p) {
    // p: height, width, slab (m); shape: "straight" | "landing" | "L" | "U"
    //    landingDepth (m) for "landing" and "U"; gap (m, jour between flights) for "U"
    var shape = p.shape || (p.landing ? "landing" : "straight");
    if (!positive([p.height, p.width, p.slab])) return null;
    if ((shape === "landing" || shape === "U") && !positive([p.landingDepth])) return null;
    var gap = shape === "U" ? (isFinite(p.gap) && p.gap >= 0 ? p.gap : NaN) : 0;
    if (isNaN(gap)) return null;
    var n = Math.max(2, Math.round(p.height / 0.17));
    var h = p.height / n;
    if (h > 0.19) { n = Math.ceil(p.height / 0.19); h = p.height / n; }
    var g = Math.min(0.32, Math.max(0.25, 0.63 - 2 * h));

    function flight(risers) {
      var treads = Math.max(0, risers - 1);
      var run = treads * g;
      var rise = risers * h;
      var inclined = Math.sqrt(run * run + rise * rise);
      return { risers: risers, treads: treads, run: run, volume: (inclined * p.slab + treads * (h * g / 2)) * p.width };
    }

    var res = { shape: shape, risers: n, riser: h, tread: g, blondel: 2 * h + g, angle: Math.atan(h / g) * 180 / Math.PI, landing: shape !== "straight" };
    if (shape === "straight") {
      var f = flight(n);
      res.treads = f.treads; res.run = f.run; res.volume = f.volume;
      return res;
    }
    if (n < 4) return null;
    var n1 = Math.ceil(n / 2), n2 = n - n1;
    var f1 = flight(n1), f2 = flight(n2);
    var W = p.width, landLen, landWid;
    if (shape === "landing") { landLen = p.landingDepth; landWid = W; }
    else if (shape === "L") { landLen = W; landWid = W; }
    else { landLen = p.landingDepth; landWid = 2 * W + gap; }
    var landingVol = landLen * landWid * p.slab;
    res.flight1 = n1; res.flight2 = n2;
    res.treads = f1.treads + f2.treads;
    res.landingHeight = n1 * h;
    res.landingLength = landLen; res.landingWidth = landWid;
    res.landingVolume = landingVol;
    res.volume = f1.volume + f2.volume + landingVol;
    if (shape === "landing") {
      res.run = f1.run + landLen + f2.run;
    } else if (shape === "L") {
      res.footA = f1.run + W; res.footB = f2.run + W;   // footprint (m x m)
      res.walk = f1.run + W + f2.run;                     // walking line length (approx.)
    } else {
      res.footA = Math.max(f1.run, f2.run) + landLen; res.footB = landWid;
      res.walk = f1.run + landLen + f2.run;
    }
    return res;
  }


  // Enduit / crépi au mortier de ciment
  function plaster(p) {
    // p: area (m²), thick (cm), dosage (kg/m³), waste (%), bag (kg)
    if (!positive([p.area, p.thick, p.dosage, p.bag]) || !(p.waste >= 0)) return null;
    var mortar = p.area * p.thick / 100 * (1 + p.waste / 100);
    var cement = mortar * p.dosage;
    return { mortar: mortar, cement: cement, bags: Math.ceil(cement / p.bag), sand: mortar * 1.1 };
  }

  // Carrelage : carreaux, cartons, colle et joint
  function tiling(p) {
    // p: area (m²), tileL, tileW (cm), joint (mm), thick (mm), waste (%), boxM2 (m², facultatif)
    if (!positive([p.area, p.tileL, p.tileW, p.thick]) || !(p.joint >= 0) || !(p.waste >= 0)) return null;
    var j = p.joint / 1000;
    var perM2 = 1 / ((p.tileL / 100 + j) * (p.tileW / 100 + j));
    var areaW = p.area * (1 + p.waste / 100);
    var A = p.tileL * 10, B = p.tileW * 10; // mm
    var groutPerM2 = ((A + B) / (A * B)) * p.joint * p.thick * 1.6; // kg/m²
    var adhesive = p.area * 5; // kg, ~5 kg/m² en simple encollage
    return {
      tiles: Math.ceil(p.area * perM2 * (1 + p.waste / 100)),
      boxes: p.boxM2 > 0 ? Math.ceil(areaW / p.boxM2) : null,
      adhesive: adhesive,
      adhesiveBags: Math.ceil(adhesive / 25),
      grout: p.area * groutPerM2
    };
  }

  var api = { concrete: concrete, masonry: masonry, steel: steel, geometry: geometry, stairs: stairs, spiral: spiral, footing: footing, piles: piles, plaster: plaster, tiling: tiling, BLOCKS: BLOCKS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SMCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
