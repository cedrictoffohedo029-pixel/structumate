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

  var api = { concrete: concrete, masonry: masonry, steel: steel, geometry: geometry, stairs: stairs, spiral: spiral, plaster: plaster, tiling: tiling, BLOCKS: BLOCKS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SMCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
