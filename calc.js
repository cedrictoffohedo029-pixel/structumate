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

  // ----- Béton armé (BAEL 91, ELU, fissuration peu préjudiciable) -----
  function bendingSteel(Mu, b, d, fc, fe) {
    // Mu in kN.m, b and d in m -> As in cm2, or null if compression steel would be needed
    var fbu = 0.85 * fc / 1.5, fsu = fe / 1.15;
    var mu = (Mu / 1000) / (b * d * d * fbu);
    var muLim = fe >= 500 ? 0.372 : 0.392;
    if (mu > muLim) return { ok: false, mu: mu, muLim: muLim };
    var alpha = 1.25 * (1 - Math.sqrt(1 - 2 * mu));
    var z = d * (1 - 0.4 * alpha);
    return { ok: true, mu: mu, muLim: muLim, As: (Mu / 1000) / (z * fsu) * 1e4, z: z };
  }

  // bars in one layer across a beam of width b (m): cover 3 cm + stirrup 8 mm
  function beamBars(As, b) {
    var list = [10, 12, 14, 16, 20, 25, 32];
    var free = b - 2 * (0.03 + 0.008);
    var one = null, two = null;
    for (var i = 0; i < list.length; i++) {
      var phi = list[i], a = barArea(phi), n = Math.max(2, Math.ceil(As / a - 1e-9));
      var gap = Math.max(phi / 1000, 0.025);
      var perLayer = Math.floor((free + gap) / (phi / 1000 + gap));
      if (perLayer < 2) continue;
      var opt = { n: n, phi: phi, area: n * a };
      if (n <= perLayer) { if (!one || opt.area < one.area - 1e-9) { one = opt; one.layers = 1; } }
      else if (n <= 2 * perLayer) { if (!two || opt.area < two.area - 1e-9) { two = opt; two.layers = 2; } }
    }
    if (one && (!two || two.area >= 0.9 * one.area)) return one;
    return two || one;
  }

  // Armatures de peau (poutres de grande hauteur, h >= 50 cm) : 3 cm2 par metre de parement, par face
  function skinBars(h) {
    if (!(h >= 0.5 - 1e-9)) return null;
    var Aface = 3 * h;                                   // cm2 per face
    var zone = h - 2 * 0.05;                             // between top and bottom bars
    var nMin = Math.max(1, Math.ceil(zone / 0.25 - 1e-9) - 1);   // vertical spacing <= 25 cm
    var opts = [10, 12, 14].map(function (phi) {
      var n = Math.max(nMin, Math.ceil(Aface / barArea(phi) - 1e-9));
      return { phi: phi, n: n, area: n * barArea(phi) };
    });
    var minA = Math.min.apply(null, opts.map(function (o) { return o.area; }));
    var best = opts.filter(function (o) { return o.area <= 1.2 * minA + 1e-9; })[0];   // smallest diameter close to the minimum
    best.Aface = Aface; best.spacing = zone / (best.n + 1);
    return best;
  }

  function beam(p) {
    // p: L (m), b, h (m), g, q (kN/m, g without self-weight), support "simple"|"fixed"|"cantilever", fc, fe (MPa)
    if (!positive([p.L, p.b, p.h, p.fc, p.fe]) || !(p.g >= 0) || !(p.q >= 0)) return null;
    if (p.h <= 0.10 || p.b < 0.10) return null;
    var pp = 25 * p.b * p.h, G = p.g + pp;
    var pu = 1.35 * G + 1.5 * p.q, ps = G + p.q, L = p.L;
    var d = 0.9 * p.h, ft = 0.6 + 0.06 * p.fc;
    var Mu, Ms, Mua = 0, Vu, kDef, limit;
    var Ev = 3700 * Math.pow(p.fc, 1 / 3) * 1000;               // kPa (long term)
    var I = p.b * Math.pow(p.h, 3) / 12;                         // gross section
    if (p.support === "cantilever") {
      Mu = pu * L * L / 2; Ms = ps * L * L / 2; Vu = pu * L;
      var defl = ps * Math.pow(L, 4) / (8 * Ev * I); limit = L / 250;
    } else if (p.support === "fixed") {
      Mu = pu * L * L / 24; Mua = pu * L * L / 12; Ms = ps * L * L / 24; Vu = pu * L / 2;
      defl = ps * Math.pow(L, 4) / (384 * Ev * I); limit = L <= 5 ? L / 500 : 0.005 + L / 1000;
    } else {
      Mu = pu * L * L / 8; Ms = ps * L * L / 8; Vu = pu * L / 2;
      defl = 5 * ps * Math.pow(L, 4) / (384 * Ev * I); limit = L <= 5 ? L / 500 : 0.005 + L / 1000;
    }
    var bend = bendingSteel(Mu, p.b, d, p.fc, p.fe);
    var bendA = Mua > 0 ? bendingSteel(Mua, p.b, d, p.fc, p.fe) : null;
    var Amin = 0.23 * p.b * d * ft / p.fe * 1e4;
    var res = {
      skin: skinBars(p.h),
      pp: pp, pu: pu, ps: ps, Mu: Mu, Mua: Mua, Ms: Ms, Vu: Vu, d: d,
      ok: bend.ok && (!bendA || bendA.ok), mu: bend.mu, muLim: bend.muLim,
      Amin: Amin, slender: p.h / L, deflection: defl, limit: limit,
      volume: p.b * p.h * L
    };
    if (bend.ok) { res.As = Math.max(bend.As, Amin); res.bars = beamBars(res.As, p.b); }
    if (bendA && bendA.ok) { res.Asa = Math.max(bendA.As, Amin); res.barsA = beamBars(res.Asa, p.b); }
    if (p.support === "cantilever") { res.top = true; }
    // BAEL B.6.5.1: deflection check not required if all three hold
    var M0 = p.support === "cantilever" ? Mu : pu * L * L / 8;
    var c1 = p.h / L >= (p.support === "cantilever" ? 1 / 8 : 1 / 16);
    var c2 = p.h / L >= Mu / (10 * M0) || p.support === "cantilever";
    var c3 = res.As ? res.As / 1e4 / (p.b * d) <= 4.2 / p.fe : false;
    res.deflExempt = c1 && c2 && c3;
    // shear (straight stirrups, k = 1)
    var tau = (Vu / 1000) / (p.b * d);
    var tauLim = Math.min(0.2 * p.fc / 1.5, 5);
    res.tau = tau; res.tauLim = tauLim; res.shearOk = tau <= tauLim;
    var At = 2 * barArea(8) / 1e4;                               // 2 legs HA8 (m2)
    var stMax = Math.min(0.9 * d, 0.40);
    var need = (tau - 0.3 * ft) * p.b / (0.9 * p.fe / 1.15);      // At/st (m2/m)
    var st = need > 0 ? At / need : stMax;
    var stMin = At * p.fe / (0.4 * p.b);                          // At.fe/(b.st) >= 0.4 MPa
    st = Math.min(st, stMax, stMin);
    res.st = Math.floor(st * 100) / 100;
    return res;
  }

  function slab(p) {
    // p: Lx (short span, m), Ly (m), h (m), g (kN/m2 finishes), q (kN/m2), cont (bool: continuous panel), fc, fe
    if (!positive([p.Lx, p.Ly, p.h, p.fc, p.fe]) || !(p.g >= 0) || !(p.q >= 0)) return null;
    var Lx = Math.min(p.Lx, p.Ly), Ly = Math.max(p.Lx, p.Ly);
    var alpha = Lx / Ly, twoWay = alpha >= 0.4;
    var pp = 25 * p.h, G = p.g + pp, pu = 1.35 * G + 1.5 * p.q;
    var d = p.h - 0.03;
    if (d <= 0.04) return { ok: false, h: p.h, hMin: Lx / (twoWay ? (p.cont ? 40 : 30) : (p.cont ? 30 : 20)) };
    var M0x, M0y;
    if (twoWay) {
      var mux = 1 / (8 * (1 + 2.4 * Math.pow(alpha, 3)));
      var muy = Math.max(0.25, alpha * alpha * (1 - 0.95 * Math.pow(1 - alpha, 2)));
      M0x = mux * pu * Lx * Lx; M0y = muy * M0x;
    } else {
      M0x = pu * Lx * Lx / 8; M0y = 0;
    }
    var kSpan = p.cont ? 0.75 : 1, kSup = p.cont ? 0.5 : 0.3;
    var Mx = kSpan * M0x, My = kSpan * M0y, Ma = kSup * M0x;
    var rho0 = p.fe >= 500 ? 0.0006 : 0.0008;
    var AyMin = rho0 * 1 * p.h * 1e4;
    var AxMin = twoWay ? rho0 * (3 - alpha) / 2 * p.h * 1e4 : AyMin;
    var bx = bendingSteel(Mx, 1, d, p.fc, p.fe);
    var by = bendingSteel(My, 1, d - 0.01, p.fc, p.fe);
    var ba = bendingSteel(Ma, 1, d, p.fc, p.fe);
    if (!bx.ok || !by.ok || !ba.ok) return { ok: false, h: p.h, hMin: Lx / (twoWay ? (p.cont ? 40 : 30) : (p.cont ? 30 : 20)) };
    var Ax = Math.max(bx.As, AxMin);
    var Ay = twoWay ? Math.max(by.As, AyMin, Ax / 4) : Math.max(Ax / 4, AyMin);
    var Aa = Math.max(ba.As, AyMin);
    var eX = Math.min(3 * p.h, 0.33), eY = Math.min(4 * p.h, 0.45);
    function mesh(As, eMax) {
      var list = [8, 10, 12, 14, 16];
      for (var i = 0; i < list.length; i++) {
        var e = Math.min(eMax, barArea(list[i]) / As);
        e = Math.floor(e * 100) / 100;
        if (e >= 0.10) return { phi: list[i], spacing: e, area: barArea(list[i]) / e };
      }
      return null;
    }
    var mX = mesh(Ax, eX), mY = mesh(Ay, eY), mA = mesh(Aa, eX);
    if (!mX || !mY || !mA) return { ok: false, h: p.h, hMin: Lx / (twoWay ? 30 : 20) };
    // steel weight (kg), without laps: bars along x over width Ly + bars along y over width Lx + top support bars (0.2 Lx each side)
    var steel = (mX.area * Ly * Lx + mY.area * Lx * Ly) * 1e-4 * 7850 +
                (mA.area * 1e-4) * (2 * 0.25 * Lx) * (2 * Ly) * 7850;
    return {
      ok: true, twoWay: twoWay, alpha: alpha, Lx: Lx, Ly: Ly, pp: pp, pu: pu,
      hMin: Lx / (twoWay ? (p.cont ? 40 : 30) : (p.cont ? 30 : 20)),
      Mx: Mx, My: My, Ma: Ma, Ax: Ax, Ay: Ay, Aa: Aa, mX: mX, mY: mY, mA: mA,
      volume: Lx * Ly * p.h, steel: steel, ratio: steel / (Lx * Ly * p.h)
    };
  }

  function column(p) {
    // p: shape "rect"|"circle", a, b (m) or D (m), l0 (m), k (buckling factor), G, Q (kN), fc, fe (MPa)
    var circle = p.shape === "circle";
    if (!positive([p.l0, p.k, p.fc, p.fe, p.G + p.Q]) || p.G < 0 || p.Q < 0) return null;
    if (circle ? !positive([p.D]) : !positive([p.a, p.b])) return null;
    var amin = circle ? p.D : Math.min(p.a, p.b), bmax = circle ? p.D : Math.max(p.a, p.b);
    if (amin < 0.15) return null;
    var Nu = 1.35 * p.G + 1.5 * p.Q;
    var B = circle ? Math.PI * p.D * p.D / 4 : amin * bmax;
    var Br = circle ? Math.PI * Math.pow(p.D - 0.02, 2) / 4 : (amin - 0.02) * (bmax - 0.02);
    var i = circle ? p.D / 4 : amin / Math.sqrt(12);
    var lf = p.k * p.l0, lam = lf / i;
    var res = { Nu: Nu, B: B, Br: Br, lf: lf, lambda: lam, circle: circle };
    if (lam > 70) { res.ok = false; res.reason = "slender"; return res; }
    var alpha = lam <= 50 ? 0.85 / (1 + 0.2 * Math.pow(lam / 35, 2)) : 0.6 * Math.pow(50 / lam, 2);
    var fsc = p.fe / 1.15;                                    // MPa
    var Acalc = ((Nu / 1000) / alpha - Br * p.fc / (0.9 * 1.5)) / fsc * 1e4;   // cm2
    var perim = circle ? Math.PI * p.D : 2 * (amin + bmax);
    var Amin = Math.max(4 * perim, 0.002 * B * 1e4);
    var Amax = 0.05 * B * 1e4;
    var As = Math.max(Acalc, Amin);
    res.alpha = alpha; res.Acalc = Acalc; res.Amin = Amin; res.Amax = Amax; res.As = As;
    res.concreteOnly = Acalc <= 0;
    if (As > Amax) { res.ok = false; res.reason = "steel"; return res; }
    // bars: >= 4 (rect, corners) or 6 (circle); spacing between bars <= min(a + 10 cm, 40 cm)
    var eMax = Math.min(amin + 0.10, 0.40);
    var nMin = circle ? Math.max(6, Math.ceil(Math.PI * (p.D - 0.08) / eMax)) : Math.max(4, 2 * Math.ceil((bmax - 0.08) / eMax) + 2 * Math.ceil((amin - 0.08) / eMax));
    var list = [12, 14, 16, 20, 25, 32], pick = null;
    var square = !circle && Math.abs(amin - bmax) < 1e-9;
    var usable = circle ? Math.PI * (p.D - 0.08) : 2 * (amin + bmax - 0.16);   // bar centre line
    for (var k = 0; k < list.length; k++) {
      var phi = list[k], n = Math.max(nMin, Math.ceil(As / barArea(phi) - 1e-9));
      if (square) n = Math.ceil(n / 4) * 4; else if (!circle && n % 2) n++;
      var nFit = Math.floor(usable / (phi / 1000 + Math.max(phi / 1000, 0.025)));
      if (n > nFit) continue;
      var opt = { n: n, phi: phi, area: n * barArea(phi) };
      if (!pick || opt.area < pick.area - 1e-9) pick = opt;
    }
    if (!pick) { res.ok = false; res.reason = "steel"; return res; }
    var phiT = pick.phi <= 20 ? 6 : 8;
    var st = Math.min(15 * pick.phi / 1000, 0.40, amin + 0.10);
    res.ok = true; res.bars = pick; res.phiT = phiT; res.st = Math.floor(st * 100) / 100;
    res.ratio = pick.area / (B * 1e4) * 100;
    res.volume = B * p.l0;
    res.steelKg = (pick.area * 1e-4 * p.l0 * 1.1) * 7850;     // +10 % laps
    return res;
  }

  // ----- Poutre continue (théorème des trois moments, EI constant, charges alternées) -----
  function supportMoments(L, w) {
    // L: spans, w: uniform load per span -> moments at supports 0..n (hogging negative)
    var n = L.length, m = n - 1, M = new Array(n + 1).fill(0);
    if (m < 1) return M;
    var a = [], bb = [], c = [], d = [];
    for (var j = 1; j <= m; j++) {
      var Ll = L[j - 1], Lr = L[j];
      a.push(Ll); bb.push(2 * (Ll + Lr)); c.push(Lr);
      d.push(-(w[j - 1] * Ll * Ll * Ll + w[j] * Lr * Lr * Lr) / 4);
    }
    for (var i = 1; i < m; i++) { var f = a[i] / bb[i - 1]; bb[i] -= f * c[i - 1]; d[i] -= f * d[i - 1]; }
    var x = new Array(m);
    x[m - 1] = d[m - 1] / bb[m - 1];
    for (i = m - 2; i >= 0; i--) x[i] = (d[i] - c[i] * x[i + 1]) / bb[i];
    for (i = 0; i < m; i++) M[i + 1] = x[i];
    return M;
  }

  function continuousBeam(p) {
    // p: spans [m], b, h, g, q (kN/m), fc, fe
    var L = p.spans;
    if (!L || L.length < 2 || L.length > 8 || !positive(L) || !positive([p.b, p.h, p.fc, p.fe]) || !(p.g >= 0) || !(p.q >= 0)) return null;
    var n = L.length, pp = 25 * p.b * p.h, G = 1.35 * (p.g + pp), Q = 1.5 * p.q;
    var d = 0.9 * p.h, ft = 0.6 + 0.06 * p.fc, NP = 40;
    // unit-load influence on each span k
    var inf = [];
    for (var k = 0; k < n; k++) {
      var w = L.map(function (_, i) { return i === k ? 1 : 0; });
      inf.push(supportMoments(L, w));
    }
    function mAt(k, i, x) {            // moment at x in span i due to unit load on span k
      var Mi = inf[k][i], Mj = inf[k][i + 1], loc = (k === i) ? x * (L[i] - x) / 2 : 0;
      return loc + Mi * (1 - x / L[i]) + Mj * x / L[i];
    }
    function vAt(k, i, side) {          // shear at left (0) or right (1) end of span i, unit load on span k
      var Mi = inf[k][i], Mj = inf[k][i + 1], w0 = (k === i) ? L[i] / 2 : 0;
      return side === 0 ? w0 + (Mj - Mi) / L[i] : -w0 + (Mj - Mi) / L[i];
    }
    var spans = [], sups = [], Vmax = 0;
    for (var i = 0; i < n; i++) {
      var best = 0, bx = 0;
      for (var t = 1; t < NP; t++) {
        var x = L[i] * t / NP, sum = 0, pos = 0;
        for (k = 0; k < n; k++) { var mm = mAt(k, i, x); sum += mm; if (mm > 0) pos += mm; }
        var Mmax = G * sum + Q * pos;
        if (Mmax > best) { best = Mmax; bx = x; }
      }
      for (var side = 0; side < 2; side++) {
        var vs = 0, vp = 0, vn = 0;
        for (k = 0; k < n; k++) { var v = vAt(k, i, side); vs += v; if (v > 0) vp += v; else vn += v; }
        Vmax = Math.max(Vmax, Math.abs(G * vs + Q * vp), Math.abs(G * vs + Q * vn));
      }
      spans.push({ L: L[i], M: best, x: bx });
    }
    var R = [];
    for (var j = 0; j <= n; j++) {
      var sumM = 0, neg = 0;
      for (k = 0; k < n; k++) { var mj = inf[k][j]; sumM += mj; if (mj < 0) neg += mj; }
      var Ms = G * sumM + Q * neg;
      // reaction: shear right of span j-1 end + left of span j
      var rs = 0, rp = 0;
      for (k = 0; k < n; k++) {
        var r = 0;
        if (j > 0) r += -vAt(k, j - 1, 1);
        if (j < n) r += vAt(k, j, 0);
        rs += r; if (r > 0) rp += r;
      }
      R.push(G * rs + Q * rp);
      if (j > 0 && j < n) sups.push({ j: j, M: Ms });
    }
    var Amin = 0.23 * p.b * d * ft / p.fe * 1e4, ok = true;
    spans.forEach(function (s) {
      var bs = bendingSteel(s.M, p.b, d, p.fc, p.fe);
      if (!bs.ok) { ok = false; s.ok = false; return; }
      s.ok = true; s.As = Math.max(bs.As, Amin); s.bars = beamBars(s.As, p.b);
      var M0 = (G + Q) * s.L * s.L / 8;
      s.deflOk = p.h / s.L >= 1 / 16 && p.h / s.L >= s.M / (10 * M0) && s.As / 1e4 / (p.b * d) <= 4.2 / p.fe;
    });
    sups.forEach(function (s) {
      var bs = bendingSteel(-s.M, p.b, d, p.fc, p.fe);
      if (!bs.ok) { ok = false; s.ok = false; return; }
      s.ok = true; s.As = Math.max(bs.As, Amin); s.bars = beamBars(s.As, p.b);
    });
    var tau = (Vmax / 1000) / (p.b * d), tauLim = Math.min(0.2 * p.fc / 1.5, 5);
    var At = 2 * barArea(8) / 1e4, need = (tau - 0.3 * ft) * p.b / (0.9 * p.fe / 1.15);
    var st = Math.min(need > 0 ? At / need : 1, Math.min(0.9 * d, 0.40), At * p.fe / (0.4 * p.b));
    var total = L.reduce(function (s0, v0) { return s0 + v0; }, 0);
    return {
      skin: skinBars(p.h),
      ok: ok, n: n, pp: pp, pu: G + Q, spans: spans, sups: sups, R: R, Vmax: Vmax,
      tau: tau, tauLim: tauLim, shearOk: tau <= tauLim, st: Math.floor(st * 100) / 100,
      Amin: Amin, volume: p.b * p.h * total, length: total
    };
  }

  // ----- Poteau en flexion composée / simple (ELU, armatures symétriques) -----
  function sectionCapacity(b, h, A, c, fc, fe, Nu) {
    // A: steel per face (m2). Returns moment capacity (MN.m) for axial force Nu (MN, compression +), or null if Nu too large
    var fbu = 0.85 * fc / 1.5, fsu = fe / 1.15, Es = 200000, d = h - c;
    function sig(e) { return Math.max(-fsu, Math.min(fsu, Es * e)); }
    function NM(y) {
      var xc = Math.min(0.8 * y, h), Nc = b * xc * fbu, Mc = Nc * (h / 2 - xc / 2);
      var ecu = y > h ? 0.002 * y / (y - 3 * h / 7) : 0.0035;      // pivot C for fully compressed section
      var s1 = sig(ecu * (y - c) / y), s2 = sig(ecu * (y - d) / y);
      return { N: Nc + A * (s1 + s2), M: Mc + A * (s1 - s2) * (h / 2 - c) };
    }
    var lo = 1e-5, hi = 50 * h;
    if (NM(hi).N < Nu) return null;
    if (NM(lo).N > Nu) return NM(lo).M;
    for (var it = 0; it < 80; it++) { var mid = (lo + hi) / 2; if (NM(mid).N < Nu) lo = mid; else hi = mid; }
    return NM((lo + hi) / 2).M;
  }

  function columnBending(p) {
    // p: b (width), h (depth in bending plane), l0, k, Nu (kN), Mu (kN.m, first order), fc, fe
    if (!positive([p.b, p.h, p.l0, p.k, p.fc, p.fe]) || !(p.Nu >= 0) || !(p.Mu >= 0) || p.Nu + p.Mu <= 0) return null;
    if (Math.min(p.b, p.h) < 0.15) return null;
    var c = 0.05, lf = p.k * p.l0, Nu = p.Nu, h = p.h;
    var lambda = lf / (Math.min(p.b, h) / Math.sqrt(12));
    var e1 = Nu > 0 ? p.Mu / Nu : 0;
    var ea = Math.max(0.02, p.l0 / 250);
    var e2 = Nu > 0 ? 3 * lf * lf * (2 + 0.5 * 2) / (1e4 * h) : 0;   // BAEL A.4.3.5, alpha = 0.5, phi = 2
    var forfOk = lf / h <= Math.max(15, 20 * e1 / h);
    var Mtot = Nu > 0 ? Nu * (e1 + ea + e2) : p.Mu;
    var B = p.b * h, Amax = 0.05 * B, perim = 2 * (p.b + h);
    var AminTot = Math.max(4 * perim / 1e4, 0.002 * B);
    var need = function (A) {
      var cap = sectionCapacity(p.b, h, A, c, p.fc, p.fe, Nu / 1000);
      return cap !== null && cap >= Mtot / 1000 - 1e-9;
    };
    var res = { Nu: Nu, Mu1: p.Mu, e1: e1, ea: ea, e2: e2, Mtot: Mtot, lf: lf, lambda: lambda, forfOk: forfOk };
    if (lambda > 70 || !forfOk) { res.ok = false; res.reason = "slender"; return res; }
    var A;
    if (need(0)) A = 0;
    else if (!need(Amax / 2)) { res.ok = false; res.reason = "steel"; return res; }
    else {
      var lo = 0, hi = Amax / 2;
      for (var it = 0; it < 60; it++) { var mid = (lo + hi) / 2; if (need(mid)) hi = mid; else lo = mid; }
      A = hi;
    }
    var Aface = Math.max(A, AminTot / 2) * 1e4;                         // cm2 per face
    var bars = beamBars(Aface, p.b);
    if (bars.layers === 2) { res.ok = false; res.reason = "steel"; return res; }
    var Atot = 2 * bars.area;
    var phiT = bars.phi <= 20 ? 6 : 8;
    var st = Math.min(15 * bars.phi / 1000, 0.40, Math.min(p.b, h) + 0.10);
    res.ok = true; res.Acalc = A * 1e4; res.Aface = Aface; res.bars = bars; res.Atot = Atot;
    res.AminTot = AminTot * 1e4; res.ratio = Atot / (B * 1e4) * 100;
    res.phiT = phiT; res.st = Math.floor(st * 100) / 100; res.volume = B * p.l0;
    res.steelKg = Atot * 1e-4 * p.l0 * 1.1 * 7850;
    return res;
  }

  // ----- Épures M et T (diagrammes) -----
  function beamEnvelope(p) {
    // p: type, spans [m], g (kN/m incl. self-weight), q (kN/m), gG, gQ (load factors)
    // returns { L, supports: [x], segs: [{ x: [], Mmax: [], Mmin: [], Vmax: [], Vmin: [] }] } (global x)
    var L = p.spans, n = L.length, NP = 48, G = p.gG * p.g, Q = p.gQ * p.q, w = G + Q;
    var segs = [], x0 = 0, sup = [0];
    if (p.type !== "continuous") {
      var l = L[0], seg = { x: [], Mmax: [], Mmin: [], Vmax: [], Vmin: [] };
      for (var t = 0; t <= NP; t++) {
        var x = l * t / NP, M, V;
        if (p.type === "cantilever") { M = -w * (l - x) * (l - x) / 2; V = w * (l - x); }
        else if (p.type === "fixed") { M = w * x * (l - x) / 2 - w * l * l / 12; V = w * (l / 2 - x); }
        else { M = w * x * (l - x) / 2; V = w * (l / 2 - x); }
        seg.x.push(x); seg.Mmax.push(M); seg.Mmin.push(M); seg.Vmax.push(V); seg.Vmin.push(V);
      }
      return { L: l, supports: p.type === "cantilever" ? [0] : [0, l], fixedEnds: p.type === "fixed" ? [0, l] : (p.type === "cantilever" ? [0] : []), segs: [seg] };
    }
    var inf = [];
    for (var k = 0; k < n; k++) inf.push(supportMoments(L, L.map(function (_, i) { return i === k ? 1 : 0; })));
    for (var i = 0; i < n; i++) {
      var sg = { x: [], Mmax: [], Mmin: [], Vmax: [], Vmin: [] };
      for (t = 0; t <= NP; t++) {
        x = L[i] * t / NP;
        var ms = 0, mp = 0, mn = 0, vs = 0, vp = 0, vn = 0;
        for (k = 0; k < n; k++) {
          var Mi = inf[k][i], Mj = inf[k][i + 1];
          var m = (k === i ? x * (L[i] - x) / 2 : 0) + Mi * (1 - x / L[i]) + Mj * x / L[i];
          var v = (k === i ? L[i] / 2 - x : 0) + (Mj - Mi) / L[i];
          ms += m; if (m > 0) mp += m; else mn += m;
          vs += v; if (v > 0) vp += v; else vn += v;
        }
        sg.x.push(x0 + x);
        sg.Mmax.push(G * ms + Q * mp); sg.Mmin.push(G * ms + Q * mn);
        sg.Vmax.push(G * vs + Q * vp); sg.Vmin.push(G * vs + Q * vn);
      }
      segs.push(sg); x0 += L[i]; sup.push(x0);
    }
    return { L: x0, supports: sup, fixedEnds: [], segs: segs };
  }

  function stairSteel(p) {
    // p: span (horizontal, m), riser h, tread g (m), slab e (m), q (kN/m2), fin (finishes kN/m2), fc, fe
    if (!positive([p.span, p.riser, p.tread, p.slab, p.fc, p.fe]) || !(p.q >= 0)) return null;
    var cosA = p.tread / Math.sqrt(p.tread * p.tread + p.riser * p.riser);
    var G = 25 * p.slab / cosA + 25 * p.riser / 2 + (p.fin || 1.0);
    var pu = 1.35 * G + 1.5 * p.q, M0 = pu * p.span * p.span / 8;
    var d = p.slab - 0.03;
    if (d <= 0.05) return { ok: false, eMin: p.span / 30 };
    var bs = bendingSteel(M0, 1, d, p.fc, p.fe);
    if (!bs.ok) return { ok: false, eMin: p.span / 30 };
    var rho0 = p.fe >= 500 ? 0.0006 : 0.0008;
    var As = Math.max(bs.As, rho0 * p.slab * 1e4, 0.23 * d * (0.6 + 0.06 * p.fc) / p.fe * 1e4);
    var Ar = Math.max(As / 4, rho0 * p.slab * 1e4);
    var bc = bendingSteel(0.15 * M0, 1, d, p.fc, p.fe);
    var Ac = Math.max(bc.ok ? bc.As : 0, As * 0.15, rho0 * p.slab * 1e4);
    function mesh(A, eMax) {
      var list = [8, 10, 12, 14, 16, 20];
      for (var i = 0; i < list.length; i++) {
        var e = Math.floor(Math.min(eMax, barArea(list[i]) / A) * 100) / 100;
        if (e >= 0.10) return { phi: list[i], spacing: e, area: barArea(list[i]) / e };
      }
      return null;
    }
    var mM = mesh(As, Math.min(3 * p.slab, 0.33)), mR = mesh(Ar, Math.min(4 * p.slab, 0.45)), mC = mesh(Ac, 0.33);
    if (!mM || !mR || !mC) return { ok: false, eMin: p.span / 30 };
    return { ok: true, G: G, pu: pu, M0: M0, As: As, Ar: Ar, Ac: Ac, main: mM, dist: mR, top: mC, eMin: p.span / 30, span: p.span };
  }

  function spiralSteel(p) {
    // p: spiral() result + slab (m), q (kN/m2), fc, fe
    if (!p || !positive([p.slab, p.fc, p.fe]) || !(p.q >= 0)) return null;
    if (p.solidCore && p.r0 >= 0.10) {
      // each step cantilevers from the concrete core
      var gAvg = Math.max(0.15, p.theta * (p.R + p.r0) / 2), w = p.width;
      var heq = p.slab + p.riser / 2, d = heq - 0.03;
      var G = 25 * heq + 1.0, pu = 1.35 * G + 1.5 * p.q;
      var M = pu * gAvg * w * w / 2, V = pu * gAvg * w;
      var bs = bendingSteel(M, gAvg, d, p.fc, p.fe);
      if (!bs.ok) return { ok: false, mode: "core" };
      var Amin = 0.23 * gAvg * d * (0.6 + 0.06 * p.fc) / p.fe * 1e4;
      var As = Math.max(bs.As, Amin), bars = beamBars(As, gAvg);
      return { ok: true, mode: "core", M: M, V: V, As: As, bars: bars, gAvg: gAvg, heq: heq,
        dist: { phi: 8, spacing: 0.20 }, coreBars: { n: Math.max(6, Math.ceil(0.01 * Math.PI * p.r0 * p.r0 * 1e4 / barArea(12))), phi: 12 } };
    }
    var ss = stairSteel({ span: p.walkLength, riser: p.riser, tread: p.tread, slab: p.slab, q: p.q, fc: p.fc, fe: p.fe });
    if (!ss) return null;
    ss.mode = "helix";
    return ss;
  }

  function pileCage(p) {
    // p: D (m), bars {n, phi}, L (m)
    var phiT = p.bars.phi <= 20 ? 8 : 10;
    return { phiT: phiT, sHead: 0.10, sRun: Math.min(0.25, 15 * p.bars.phi / 1000), headLen: Math.max(2 * p.D, 1.0), anchor: 40 * p.bars.phi / 1000 };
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
      stairVolume: slabVol + stepsVol, coreVolume: coreVol, volume: slabVol + stepsVol + coreVol,
      R: R, r0: r0, width: w, theta: theta, totalAngle: total, walkLength: rw * total, solidCore: !!p.solidCore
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
    res.flight1 = n1; res.flight2 = n2; res.run1 = f1.run; res.run2 = f2.run;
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

  var api = { bendingSteel: bendingSteel, skinBars: skinBars, concrete: concrete, masonry: masonry, steel: steel, geometry: geometry, stairs: stairs, spiral: spiral, footing: footing, piles: piles, beam: beam, slab: slab, column: column, continuousBeam: continuousBeam, beamEnvelope: beamEnvelope, stairSteel: stairSteel, spiralSteel: spiralSteel, pileCage: pileCage, columnBending: columnBending, plaster: plaster, tiling: tiling, BLOCKS: BLOCKS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SMCalc = api;
})(typeof window !== "undefined" ? window : globalThis);

// ===== Chaussées : solveur multicouche (Burmister) + méthode LCPC-SETRA 1994 =====
(function () {
// Multilayer linear elastic solver (Burmister), bonded interfaces, circular loads (Huang formulation)
function besselJ0(x){var ax=Math.abs(x),y,ans1,ans2,z,xx;if(ax<8){y=x*x;ans1=57568490574.0+y*(-13362590354.0+y*(651619640.7+y*(-11214424.18+y*(77392.33017+y*(-184.9052456)))));ans2=57568490411.0+y*(1029532985.0+y*(9494680.718+y*(59272.64853+y*(267.8532712+y))));return ans1/ans2;}z=8/ax;y=z*z;xx=ax-0.785398164;ans1=1+y*(-0.1098628627e-2+y*(0.2734510407e-4+y*(-0.2073370639e-5+y*0.2093887211e-6)));ans2=-0.1562499995e-1+y*(0.1430488765e-3+y*(-0.6911147651e-5+y*(0.7621095161e-6-y*0.934935152e-7)));return Math.sqrt(0.636619772/ax)*(Math.cos(xx)*ans1-z*Math.sin(xx)*ans2);}
function besselJ1(x){var ax=Math.abs(x),y,ans1,ans2,z,xx,ans;if(ax<8){y=x*x;ans1=x*(72362614232.0+y*(-7895059235.0+y*(242396853.1+y*(-2972611.439+y*(15704.48260+y*(-30.16036606))))));ans2=144725228442.0+y*(2300535178.0+y*(18583304.74+y*(99447.43394+y*(376.9991397+y))));return ans1/ans2;}z=8/ax;y=z*z;xx=ax-2.356194491;ans1=1+y*(0.183105e-2+y*(-0.3516396496e-4+y*(0.2457520174e-5+y*(-0.240337019e-6))));ans2=0.04687499995+y*(-0.2002690873e-3+y*(0.8449199096e-5+y*(-0.88228987e-6+y*0.105787412e-6)));ans=Math.sqrt(0.636619772/ax)*(Math.cos(xx)*ans1-z*Math.sin(xx)*ans2);return x<0?-ans:ans;}

function solveLinear(M, b){var n=b.length;for(var c=0;c<n;c++){var p=c,mx=Math.abs(M[c][c]);for(var r=c+1;r<n;r++){var v=Math.abs(M[r][c]);if(v>mx){mx=v;p=r;}}if(p!==c){var tm=M[p];M[p]=M[c];M[c]=tm;var tb=b[p];b[p]=b[c];b[c]=tb;}var d=M[c][c];if(Math.abs(d)<1e-300)d=1e-300;for(r=c+1;r<n;r++){var f=M[r][c]/d;if(f===0)continue;for(var k=c;k<n;k++)M[r][k]-=f*M[c][k];b[r]-=f*b[c];}}var x=new Array(n);for(r=n-1;r>=0;r--){var s=b[r];for(k=r+1;k<n;k++)s-=M[r][k]*x[k];x[r]=s/M[r][r];}return x;}

// layers: [{h (m), E (MPa), nu}], last layer h = Infinity
function makeModel(layers){
  var n=layers.length, H=0, lam=[0];
  for(var i=0;i<n-1;i++){H+=layers[i].h;}
  var acc=0; for(i=0;i<n-1;i++){acc+=layers[i].h;lam.push(acc/H);}
  return {n:n,H:H,lam:lam,L:layers};
}
// coefficient row helpers for layer i at normalized depth l: returns arrays over [A,B,C,D] for kernels
function kern(model,i,m,l){
  var Li=model.L[i], nu=Li.nu, E=Li.E, lam=model.lam;
  var top=lam[i], bot=(i<model.n-1)?lam[i+1]:null;
  var e1=(bot===null)?0:Math.exp(-m*(bot-l)), e2=Math.exp(-m*(l-top));
  var k=(1+nu)/E;
  return {
    sz:[-m*e1, -m*e2, m*(1-2*nu-m*l)*e1, -m*(1-2*nu+m*l)*e2],
    t:[m*e1, -m*e2, m*(2*nu+m*l)*e1, m*(2*nu-m*l)*e2],
    w:[-k*e1, k*e2, k*(2-4*nu-m*l)*e1, k*(2-4*nu+m*l)*e2],
    u:[k*e1, k*e2, k*(1+m*l)*e1, -k*(1-m*l)*e2],
    // for sigma_r / sigma_t: P = [A + C(1+ml)]e1 + [B - D(1-ml)]e2 ; Q = C e1 - D e2
    P:[e1, e2, (1+m*l)*e1, -(1-m*l)*e2],
    Q:[0,0,e1,-e2]
  };
}
function coeffs(model,m){
  var n=model.n, N=4*n-2, M=[], b=[];
  for(var r=0;r<N;r++){M.push(new Array(N).fill(0));b.push(0);}
  function col(i,j){ // index of coefficient j (0..3) of layer i; last layer has only B,D
    if(i<n-1) return 4*i+j;
    if(j===1) return 4*(n-1); if(j===3) return 4*(n-1)+1; return -1;
  }
  var row=0, K=kern(model,0,m,0);
  for(var j=0;j<4;j++){var c=col(0,j); if(c>=0){M[row][c]+=K.sz[j]; M[row+1][c]+=K.t[j];}}
  b[row]=-m; b[row+1]=0; row+=2;
  for(var i=0;i<n-1;i++){
    var l=model.lam[i+1], Ka=kern(model,i,m,l), Kb=kern(model,i+1,m,l);
    ["sz","t","w","u"].forEach(function(key){
      for(var j=0;j<4;j++){var ca=col(i,j); if(ca>=0) M[row][ca]+=Ka[key][j]; var cb=col(i+1,j); if(cb>=0) M[row][cb]-=Kb[key][j];}
      row++;
    });
  }
  var x=solveLinear(M,b);
  return function(i,j){var c=col(i,j);return c<0?0:x[c];};
}
function layerAt(model,z){ // z in m; at interfaces pick layer given by side
  var acc=0;
  for(var i=0;i<model.n-1;i++){ if(z<acc+model.L[i].h-1e-9) return i; acc+=model.L[i].h; }
  return model.n-1;
}
// response at radial distances rs (m) for a single circular load (q MPa, a m), at depth z in layer i
// returns per r: {sz, sr, st, w} (stress MPa, w in m)  -- compression negative here? (Huang: sz = -q at surface under load)
var GL=[[-0.9602898565,0.1012285363],[-0.7966664774,0.2223810345],[-0.5255324099,0.3137066459],[-0.1834346425,0.3626837834],[0.1834346425,0.3626837834],[0.5255324099,0.3137066459],[0.7966664774,0.2223810345],[0.9602898565,0.1012285363]];
function response(model,i,z,q,a,rs,opts){
  opts=opts||{};
  var H=model.H, l=z/H, alpha=a/H, nu=model.L[i].nu;
  var res=rs.map(function(){return {sz:0,sr:0,st:0,w:0,dw:0};});
  var rhos=rs.map(function(r){return r/H;});
  // depth decay: distance to nearest of surface influence ~ l ; integrate until exp(-m*l) negligible or cap
  var mMax = l>1e-6 ? Math.min(60/l, (opts.mcap||3000)/alpha) : (opts.mcap||3000)/alpha;
  var dm = Math.min(Math.PI/alpha, Math.PI/Math.max(alpha, Math.max.apply(null,rhos.concat([alpha]))))/4;
  for(var m0=0;m0<mMax;m0+=dm){
    for(var g=0;g<GL.length;g++){
      var m=m0+dm*(GL[g][0]+1)/2, wgt=GL[g][1]*dm/2;
      if(m<=0) continue;
      var C=coeffs(model,m), K=kern(model,i,m,l);
      var A=[C(i,0),C(i,1),C(i,2),C(i,3)];
      var dot=function(v){return v[0]*A[0]+v[1]*A[1]+v[2]*A[2]+v[3]*A[3];};
      var sz=dot(K.sz), P=dot(K.P), Q=dot(K.Q), w=dot(K.w);
      var f=wgt*besselJ1(m*alpha)/m;
      for(var k=0;k<rhos.length;k++){
        var rho=rhos[k], j0=besselJ0(m*rho), j1r = rho>1e-9 ? besselJ1(m*rho)/rho : m/2;
        res[k].sz += f*sz*j0;
        res[k].sr += f*((m*j0 - j1r)*P + 2*nu*m*j0*Q);
        res[k].st += f*(j1r*P + 2*nu*m*j0*Q);
        res[k].w  += f*w*j0;
        res[k].dw += -wgt*besselJ1(m*alpha)*w*besselJ1(m*rho);
      }
    }
  }
  return res.map(function(R){return {sz:q*alpha*R.sz, sr:q*alpha*R.sr, st:q*alpha*R.st, w:q*alpha*R.w*H, dw:q*alpha*R.dw};});
}

// Multi-point evaluation sharing the coefficient solve for each m. pts: [{i, z, rs:[...] , mcap}]
function responseMulti(model,q,a,pts){
  var H=model.H, alpha=a/H;
  var P=pts.map(function(p){var l=p.z/H;return {i:p.i,l:l,nu:model.L[p.i].nu,rhos:p.rs.map(function(r){return r/H;}),
    mMax: l>1e-6?Math.min(60/l,(p.mcap||1500)/alpha):(p.mcap||600)/alpha,
    res:p.rs.map(function(){return {sz:0,sr:0,st:0,w:0,dw:0};})};});
  var mMaxAll=Math.max.apply(null,P.map(function(p){return p.mMax;}));
  var rmax=0;P.forEach(function(p){p.rhos.forEach(function(r){if(r>rmax)rmax=r;});});
  var dm=Math.min(Math.PI/alpha, Math.PI/Math.max(alpha,rmax))/4;
  for(var m0=0;m0<mMaxAll;m0+=dm){
    for(var g=0;g<GL.length;g++){
      var m=m0+dm*(GL[g][0]+1)/2, wgt=GL[g][1]*dm/2; if(m<=0) continue;
      var C=null, ja=besselJ1(m*alpha), f=wgt*ja/m;
      for(var pi=0;pi<P.length;pi++){
        var p=P[pi]; if(m0>=p.mMax) continue;
        if(!C) C=coeffs(model,m);
        var K=kern(model,p.i,m,p.l), A=[C(p.i,0),C(p.i,1),C(p.i,2),C(p.i,3)];
        var dot=function(v){return v[0]*A[0]+v[1]*A[1]+v[2]*A[2]+v[3]*A[3];};
        var sz=dot(K.sz), PP=dot(K.P), Q=dot(K.Q), w=dot(K.w);
        for(var k=0;k<p.rhos.length;k++){
          var rho=p.rhos[k], j0=besselJ0(m*rho), j1=besselJ1(m*rho), j1r=rho>1e-9?j1/rho:m/2, R=p.res[k];
          R.sz+=f*sz*j0; R.sr+=f*((m*j0-j1r)*PP+2*p.nu*m*j0*Q); R.st+=f*(j1r*PP+2*p.nu*m*j0*Q); R.w+=f*w*j0; R.dw+=-wgt*ja*w*j1;
        }
      }
    }
  }
  return P.map(function(p){return p.res.map(function(R){return {sz:q*alpha*R.sz,sr:q*alpha*R.sr,st:q*alpha*R.st,w:q*alpha*R.w*H,dw:q*alpha*R.dw};});});
}


var PaveB = { makeModel: makeModel, response: response, responseMulti: responseMulti };
// Dimensionnement de chaussées – méthode rationnelle LCPC-SETRA 1994 (type Alizé-LCPC)
var PAVE_MAT = {
  // bitumineux : E15 = module à 15 °C 10 Hz, E10 = module à 10 °C 10 Hz, eps6 (µdéf, 10 °C 25 Hz), b = pente (−1/b = 5), SN, kc
  bbsg: { name: "BBSG (béton bitumineux semi-grenu)", type: "bit", E15: 5400, E10: 7200, eps6: 100, inv_b: 5, SN: 0.25, kc: 1.1, nu: 0.35 },
  gb2:  { name: "Grave-bitume classe 2 (GB2)", type: "bit", E15: 9300, E10: 12300, eps6: 80, inv_b: 5, SN: 0.3, kc: 1.3, nu: 0.35 },
  gb3:  { name: "Grave-bitume classe 3 (GB3)", type: "bit", E15: 9300, E10: 12300, eps6: 90, inv_b: 5, SN: 0.3, kc: 1.3, nu: 0.35 },
  eme2: { name: "Enrobé à module élevé classe 2 (EME2)", type: "bit", E15: 14000, E10: 16900, eps6: 130, inv_b: 5, SN: 0.25, kc: 1.0, nu: 0.35 },
  // graves non traitées : module = min(K × module de la couche inférieure ; Emax), sous-couches de 0,25 m maximum
  gnt1: { name: "GNT catégorie 1 (gnt1)", type: "gnt", K: 3, Emax: 600, nu: 0.35 },
  gnt2: { name: "GNT catégorie 2 (gnt2)", type: "gnt", K: 2.5, Emax: 400, nu: 0.35 },
  gnt3: { name: "GNT catégorie 3 (gnt3)", type: "gnt", K: 2, Emax: 200, nu: 0.35 }
};
var PAVE_CLASSES = [ // MJA PL/j/sens
  { c: "T5", max: 25, risk: 30 }, { c: "T4", max: 50, risk: 30 }, { c: "T3-", max: 85, risk: 25 }, { c: "T3+", max: 150, risk: 25 },
  { c: "T2", max: 300, risk: 12 }, { c: "T1", max: 750, risk: 5 }, { c: "T0", max: 2000, risk: 2 }, { c: "TS", max: 5000, risk: 1 }, { c: "TEX", max: Infinity, risk: 1 }
];
function paveClass(mja) { for (var i = 0; i < PAVE_CLASSES.length; i++) if (mja < PAVE_CLASSES[i].max) return PAVE_CLASSES[i]; return PAVE_CLASSES[PAVE_CLASSES.length - 1]; }
function pfClass(E) { return E < 20 ? "PF0" : E < 50 ? "PF1" : E < 120 ? "PF2" : E < 200 ? "PF3" : "PF4"; }
// fractile u de la loi normale pour un risque r (%) : u = Φ^-1(r)
function normInv(p) {
  var a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  var b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  var c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  var d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  var q, r;
  if (p < 0.02425) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  if (p > 1 - 0.02425) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  q = p - 0.5; r = q * q;
  return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}
function cumulTraffic(mja, years, rate, mode) {
  var n = years, i = rate / 100, f;
  if (mode === "geo") f = i > 0 ? (Math.pow(1 + i, n) - 1) / i : n;
  else f = n + i * n * (n - 1) / 2;
  return { N: 365 * mja * f, factor: f };
}
function shFromH(h) { return h <= 0.10 ? 0.01 : (h >= 0.15 ? 0.025 : 0.01 + 0.3 * (h - 0.10)); }   // m
function ksFromE(E) { return E < 50 ? 1 / 1.2 : (E < 120 ? 1 / 1.1 : 1); }

// p: { layers: [{mat, h}], soilE, NE, risk (%), A (εz), theta (°C, 15) }
function paveDesign(p) {
  var layers = p.layers.filter(function (l) { return l && PAVE_MAT[l.mat] && l.h > 0; });
  if (!layers.length || !(p.soilE > 0) || !(p.NE > 0)) return null;
  // build calculation model bottom-up for GNT moduli
  var model = [], Ebelow = p.soilE, built = [];
  for (var k = layers.length - 1; k >= 0; k--) {
    var L = layers[k], M = PAVE_MAT[L.mat];
    if (M.type === "gnt") {
      var nSub = Math.max(1, Math.ceil(L.h / 0.25 - 1e-9)), hs = L.h / nSub, subs = [];
      for (var s = 0; s < nSub; s++) { Ebelow = Math.min(M.K * Ebelow, M.Emax); subs.push({ h: hs, E: Ebelow, nu: M.nu, mat: L.mat, layer: k, sub: s }); }
      built = subs.reverse().concat(built);
    } else {
      built.unshift({ h: L.h, E: M.E15, nu: M.nu, mat: L.mat, layer: k });
      Ebelow = M.E15;
    }
  }
  built.push({ h: Infinity, E: p.soilE, nu: 0.35, mat: "sol", layer: layers.length });
  // positions of interest
  var z = 0, pts = [];
  built.forEach(function (b, idx) {
    if (b.h === Infinity) { pts.push({ idx: idx, z: z, where: "top", mat: "sol" }); return; }
    pts.push({ idx: idx, z: z, where: "top", mat: b.mat, layer: b.layer, sub: b.sub });
    z += b.h;
    pts.push({ idx: idx, z: z, where: "base", mat: b.mat, layer: b.layer, sub: b.sub });
  });
  var md = PaveB.makeModel(built.map(function (b) { return { h: b.h, E: b.E, nu: b.nu }; }));
  var q = 0.662, a = 0.125, d = 0.375;
  var req = [];
  pts.forEach(function (pt) {
    [0, d / 2].forEach(function (x) { req.push({ i: pt.idx, z: pt.z, rs: [Math.abs(x - d / 2), Math.abs(x + d / 2)] }); });
  });
  var out = PaveB.responseMulti(md, q, a, req);
  pts.forEach(function (pt, n) {
    var Lb = built[pt.idx], vals = [];
    [0, 1].forEach(function (k) {
      var R = out[2 * n + k], exx = 0, eyy = 0, ezz = 0, w = 0;
      R.forEach(function (sg) {
        exx += (sg.sr - Lb.nu * (sg.st + sg.sz)) / Lb.E; eyy += (sg.st - Lb.nu * (sg.sr + sg.sz)) / Lb.E; ezz += (sg.sz - Lb.nu * (sg.sr + sg.st)) / Lb.E; w += sg.w;
      });
      vals.push({ et: Math.min(-exx, -eyy) * 1e6, ez: -ezz * 1e6, w: w, dw: R[0].dw });
    });
    pt.et = Math.min(vals[0].et, vals[1].et);      // convention Alizé : négatif = traction
    pt.ez = Math.max(vals[0].ez, vals[1].ez);
    if (pt.z < 1e-6) { pt.defl = Math.max(vals[0].w, vals[1].w) * 1e5; pt.Rc = -1 / (2 * vals[0].dw / (d / 2)); }
  });
  var surf = pts[0];
  // admissible values
  var risk = p.risk, u = normInv(risk / 100), NE = p.NE, theta = p.theta || 15;
  var bitIdx = -1, hBit = 0;
  layers.forEach(function (L, k) { if (PAVE_MAT[L.mat].type === "bit") { hBit += L.h; bitIdx = k; } });
  var checks = [], adm = {};
  if (bitIdx >= 0) {
    var Mb = PAVE_MAT[layers[bitIdx].mat], bexp = -1 / Mb.inv_b;
    var Sh = shFromH(hBit), shcm = Sh * 100, c = 0.02;
    var delta = Math.sqrt(Mb.SN * Mb.SN + Math.pow(c / bexp, 2) * shcm * shcm);
    var kr = Math.pow(10, -u * bexp * delta);
    var under = built.filter(function (b) { return b.layer > bitIdx; })[0];
    var ks = ksFromE(under.E);
    var ktheta = Math.sqrt(Mb.E10 / Mb.E15);
    var etAdm = Mb.eps6 * Math.pow(NE / 1e6, bexp) * ktheta * kr * Mb.kc * ks;
    adm.et = { mat: layers[bitIdx].mat, value: etAdm, eps6: Mb.eps6, inv_b: Mb.inv_b, b: bexp, E10: Mb.E10, E15: Mb.E15, ktheta: ktheta, hBit: hBit, Sh: Sh, SN: Mb.SN, delta: delta, u: u, kr: kr, kc: Mb.kc, ks: ks, Eunder: under.E };
    var ptB = pts.filter(function (pt) { return pt.where === "base" && pt.layer === bitIdx; })[0];
    checks.push({ crit: "et", pt: ptB, calc: Math.abs(ptB.et), adm: etAdm });
  }
  var A = p.A || 12000, ezAdm = A * Math.pow(NE, -0.222);
  adm.ez = { A: A, b: -0.222, value: ezAdm };
  pts.forEach(function (pt) {
    if (pt.where !== "top") return;
    var isGntTop = pt.mat !== "sol" && PAVE_MAT[pt.mat].type === "gnt" && !(pt.sub > 0 && false);
    if (pt.mat === "sol" || (isGntTop && pt === pts.filter(function (x) { return x.where === "top" && x.layer === pt.layer; })[0])) {
      checks.push({ crit: "ez", pt: pt, calc: pt.ez, adm: ezAdm });
    }
  });
  checks.forEach(function (ch) { ch.ratio = ch.calc / ch.adm; ch.ok = ch.calc <= ch.adm + 1e-9; });
  return { built: built, pts: pts, adm: adm, checks: checks, ok: checks.every(function (ch) { return ch.ok; }), defl: surf.defl, Rc: surf.Rc, NE: NE, u: u };
}

window.SMPave = { MAT: PAVE_MAT, CLASSES: PAVE_CLASSES, paveClass: paveClass, pfClass: pfClass, cumulTraffic: cumulTraffic, design: paveDesign, shFromH: shFromH, ksFromE: ksFromE, normInv: normInv };
})();

// ===== Dalots cadres : portique plan (MEF, radier sur ressorts), Fascicule 61 titre II, BAEL 91 =====
(function () {
// 2D frame FEM for closed multi-cell box culverts (units: t, m) — radier on Winkler springs
function Frame() { this.nodes = []; this.els = []; }
Frame.prototype.node = function (x, y) { this.nodes.push({ x: x, y: y }); return this.nodes.length - 1; };
Frame.prototype.el = function (i, j, E, A, I, tag) { this.els.push({ i: i, j: j, E: E, A: A, I: I, tag: tag, kw: 0 }); return this.els.length - 1; };
function elGeom(F, e) { var a = F.nodes[e.i], b = F.nodes[e.j], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); return { L: L, c: dx / L, s: dy / L }; }
function kLocal(e, L) {
  var EA = e.E * e.A / L, EI = e.E * e.I, k = [];
  for (var r = 0; r < 6; r++) k.push([0, 0, 0, 0, 0, 0]);
  k[0][0] = EA; k[0][3] = -EA; k[3][0] = -EA; k[3][3] = EA;
  var a = 12 * EI / (L * L * L), b = 6 * EI / (L * L), c = 4 * EI / L, d = 2 * EI / L;
  k[1][1] = a; k[1][2] = b; k[1][4] = -a; k[1][5] = b;
  k[2][1] = b; k[2][2] = c; k[2][4] = -b; k[2][5] = d;
  k[4][1] = -a; k[4][2] = -b; k[4][4] = a; k[4][5] = -b;
  k[5][1] = b; k[5][2] = d; k[5][4] = -b; k[5][5] = c;
  if (e.kw) { // consistent Winkler foundation (transverse)
    var f = e.kw * L / 420, W = [[156, 22 * L, 54, -13 * L], [22 * L, 4 * L * L, 13 * L, -3 * L * L], [54, 13 * L, 156, -22 * L], [-13 * L, -3 * L * L, -22 * L, 4 * L * L]], id = [1, 2, 4, 5];
    for (var p = 0; p < 4; p++) for (var q = 0; q < 4; q++) k[id[p]][id[q]] += f * W[p][q];
  }
  return k;
}
function T(c, s) { return [[c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1]]; }
function mul(A, B) { var n = A.length, m = B[0].length, k = B.length, C = []; for (var i = 0; i < n; i++) { C.push(new Array(m).fill(0)); for (var p = 0; p < k; p++) { var a = A[i][p]; if (!a) continue; for (var j = 0; j < m; j++) C[i][j] += a * B[p][j]; } } return C; }
function tr(A) { return A[0].map(function (_, j) { return A.map(function (r) { return r[j]; }); }); }
Frame.prototype.assemble = function (fixed) {
  var F = this, N = 3 * F.nodes.length, K = []; for (var i = 0; i < N; i++) K.push(new Float64Array(N));
  F.els.forEach(function (e) {
    var g = elGeom(F, e); e.g = g; e.kl = kLocal(e, g.L); e.T = T(g.c, g.s);
    var kg = mul(tr(e.T), mul(e.kl, e.T)), dofs = [3 * e.i, 3 * e.i + 1, 3 * e.i + 2, 3 * e.j, 3 * e.j + 1, 3 * e.j + 2]; e.dofs = dofs;
    for (var p = 0; p < 6; p++) for (var q = 0; q < 6; q++) K[dofs[p]][dofs[q]] += kg[p][q];
  });
  fixed.forEach(function (d) { for (var j = 0; j < N; j++) { K[d][j] = 0; K[j][d] = 0; } K[d][d] = 1; });
  this.fixed = fixed; this.N = N;
  // LU factorisation (no pivoting needed: SPD after constraints)
  for (var k = 0; k < N; k++) { var piv = K[k][k], rk = K[k]; for (var r = k + 1; r < N; r++) { var f = K[r][k] / piv; if (f === 0) continue; K[r][k] = f; var rr = K[r]; for (var c = k + 1; c < N; c++) rr[c] -= f * rk[c]; } }
  this.LU = K;
};
Frame.prototype.solve = function (Fv) {
  var N = this.N, LU = this.LU, x = Float64Array.from(Fv);
  this.fixed.forEach(function (d) { x[d] = 0; });
  for (var i = 0; i < N; i++) { var s = x[i], r = LU[i]; for (var j = 0; j < i; j++) s -= r[j] * x[j]; x[i] = s; }
  for (i = N - 1; i >= 0; i--) { s = x[i]; r = LU[i]; for (j = i + 1; j < N; j++) s -= r[j] * x[j]; x[i] = s / r[i]; }
  return x;
};
// element loads (local): qy0,qy1 transverse linear (local y), qx uniform axial. Returns local fixed-end forces vector (to be ADDED to nodal loads as equivalent)
function eqLocal(L, qx, qa, qb) {
  // linear transverse load from qa (at i) to qb (at j)
  var Fi = L * (7 * qa + 3 * qb) / 20, Fj = L * (3 * qa + 7 * qb) / 20, Mi = L * L * (3 * qa + 2 * qb) / 60, Mj = -L * L * (2 * qa + 3 * qb) / 60;
  return [qx * L / 2, Fi, Mi, qx * L / 2, Fj, Mj];
}
Frame.prototype.loadVector = function (elLoads, nodal) {
  var F = this, v = new Float64Array(F.N);
  (elLoads || []).forEach(function (ld) {
    var e = F.els[ld.e], f = eqLocal(e.g.L, ld.qx || 0, ld.qa || 0, ld.qb || 0), fg = mul(tr(e.T), f.map(function (x) { return [x]; }));
    for (var p = 0; p < 6; p++) v[e.dofs[p]] += fg[p][0];
  });
  (nodal || []).forEach(function (n) { v[3 * n.n] += n.fx || 0; v[3 * n.n + 1] += n.fy || 0; v[3 * n.n + 2] += n.m || 0; });
  return v;
};
// end forces (local) for each element: [N_i, V_i, M_i, N_j, V_j, M_j] (element-on-node convention) minus equivalent loads
Frame.prototype.endForces = function (u, elLoads) {
  var F = this, eq = {};
  (elLoads || []).forEach(function (ld) { var e = F.els[ld.e], f = eqLocal(e.g.L, ld.qx || 0, ld.qa || 0, ld.qb || 0); eq[ld.e] = eq[ld.e] ? eq[ld.e].map(function (x, k) { return x + f[k]; }) : f; });
  return F.els.map(function (e, k) {
    var c = e.g.c, s = e.g.s, d = e.dofs;
    var ul = [c * u[d[0]] + s * u[d[1]], -s * u[d[0]] + c * u[d[1]], u[d[2]], c * u[d[3]] + s * u[d[4]], -s * u[d[3]] + c * u[d[4]], u[d[5]]];
    var kl = e.kl, fl = [0, 0, 0, 0, 0, 0];
    for (var p0 = 0; p0 < 6; p0++) { var kr = kl[p0], sum = 0; for (var q0 = 0; q0 < 6; q0++) sum += kr[q0] * ul[q0]; fl[p0] = sum; }
    if (eq[k]) fl = fl.map(function (x, p) { return x - eq[k][p]; });
    // section forces with beam sign convention: N (tension +), V, M (sagging +, y local up)
    return { Ni: -fl[0], Vi: fl[1], Mi: -fl[2], Nj: fl[3], Vj: -fl[4], Mj: fl[5] };
  });
};


// Dalot cadre multi-cellules : portique plan fermé, bande de 1 m (unités t, m)
function dalotAnalysis(p) {
  // p: ncell, ouv, hlib, ed (dalle), er (radier), ep (pieds-droits ext), eref (refend), fc (MPa), gamma_b (t/m3), rosol, Ka, K0, qsurch (t/m2), kv (t/m3),
  //    hremb (m de remblai sur dalle), rorem (t/m3), lroul, lcorps, systems {A,Bc,Bt,Br,Mc120}
  var nc = p.ncell, L = p.ouv + (p.nc > 1 ? p.eref : p.ep);
  // entraxes : rive -> refend
  var xs = [0];
  for (var c = 0; c < nc; c++) {
    var left = c === 0 ? p.ep : p.eref, right = c === nc - 1 ? p.ep : p.eref;
    xs.push(xs[c] + left / 2 + p.ouv + right / 2);
  }
  var H = p.hlib + p.ed / 2 + p.er / 2, Lspan = xs.map(function (x, i) { return i ? x - xs[i - 1] : 0; }).slice(1);
  var E = 11000 * Math.pow(p.fc, 1 / 3) / 9.81e-3; // t/m2
  var F = new Frame(), nH = 20, nV = 20, nS = Math.max(20, Math.round(Math.max.apply(null, Lspan) / 0.1));
  function line(x0, y0, x1, y1, n, sec, tag, prevStart, prevEnd) {
    var ids = [prevStart !== undefined ? prevStart : F.node(x0, y0)];
    for (var k = 1; k < n; k++) ids.push(F.node(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n));
    ids.push(prevEnd !== undefined ? prevEnd : F.node(x1, y1));
    var els = [];
    for (k = 0; k < n; k++) els.push(F.el(ids[k], ids[k + 1], E, sec, sec * sec * sec / 12, tag));
    return { ids: ids, els: els };
  }
  var bot = xs.map(function (x) { return F.node(x, 0); }), top = xs.map(function (x) { return F.node(x, H); });
  var rad = [], dal = [], walls = [];
  for (c = 0; c < nc; c++) {
    rad.push(line(xs[c], 0, xs[c + 1], 0, nH, p.er, "rad" + c, bot[c], bot[c + 1]));
    dal.push(line(xs[c], H, xs[c + 1], H, nS, p.ed, "dal" + c, top[c], top[c + 1]));
  }
  for (c = 0; c <= nc; c++) walls.push(line(xs[c], 0, xs[c], H, nV, (c === 0 || c === nc) ? p.ep : p.eref, "wall" + c, bot[c], top[c]));
  rad.forEach(function (r) { r.els.forEach(function (k) { F.els[k].kw = p.kv * 1.0; }); });
  F.assemble([3 * bot[0]]); // blocage horizontal d'un noeud du radier
  // ---- fixed load cases ----
  function solveCase(elLoads, nodal) { var u = F.solve(F.loadVector(elLoads, nodal)); return { u: u, ef: F.endForces(u, elLoads) }; }
  var gl = [];
  F.els.forEach(function (e, k) {
    var w = p.gamma_b * e.A; // t/m
    var g = e.g;  // gravity (0,-w) in local: qx = -w*s, qy = -w*c
    gl.push({ e: k, qx: -w * g.s, qa: -w * g.c, qb: -w * g.c });
  });
  var qtop = (p.hremb || 0) * (p.rorem || 2.0) + (p.qrev || 0);
  if (qtop > 0) dal.forEach(function (d) { d.els.forEach(function (k) { gl.push({ e: k, qa: -qtop, qb: -qtop }); }); });
  var G = solveCase(gl);
  // earth pressure unit K=1 on outer walls: p(z) = rosol * z, z from ground surface (top of fill or top of slab)
  var z0 = (p.hremb || 0) + p.ed / 2, el2 = [], el3 = [];
  [0, nc].forEach(function (c) {
    var sgn = c === 0 ? 1 : -1; // pressure acts toward inside (+x on left wall, -x on right wall)
    walls[c].els.forEach(function (k) {
      var e = F.els[k], ya = F.nodes[e.i].y, yb = F.nodes[e.j].y;
      var pa = p.rosol * (z0 + H - ya), pb = p.rosol * (z0 + H - yb);
      // global fx = sgn*p ; local y = (-s, c) -> for vertical bar (s=1,c=0) local y = -x => qy = -sgn*p
      el2.push({ e: k, qa: -sgn * pa, qb: -sgn * pb });
      el3.push({ e: k, qa: -sgn * 1, qb: -sgn * 1 });
    });
  });
  var P = solveCase(el2), S3 = solveCase(el3);
  // ---- influence of a unit downward nodal load on deck nodes ----
  var deck = []; // ordered deck nodes with abscissa along the deck
  dal.forEach(function (d, c) { d.ids.forEach(function (id, k) { if (c > 0 && k === 0) return; deck.push({ id: id, x: F.nodes[id].x }); }); });
  var infl = deck.map(function (dn) { return solveCase([], [{ n: dn.id, fy: -1 }]).ef; });
  return { F: F, xs: xs, H: H, Lspan: Lspan, E: E, rad: rad, dal: dal, walls: walls, G: G, P: P, S3: S3, deck: deck, infl: infl, nc: nc };
}
// response extraction: for each element end -> {M_inner, V, N_comp}
function innerSign(tag) { if (tag.indexOf("dal") === 0) return 1; if (tag.indexOf("rad") === 0) return -1; if (tag === "wall0") return 1; return -1; }


// Fascicule 61 titre II traffic on the deck + ELS/ELU envelopes (units t, m)
function f61Coefs(p, Lcalc) {
  var lr = p.lroul, nv = Math.max(1, Math.floor(lr / 3));
  var cls = lr >= 7 ? 1 : (lr > 5.5 ? 2 : 3);
  var v = lr / nv, v0 = cls === 1 ? 3.5 : (cls === 2 ? 3.0 : 2.75);
  var a1 = cls === 1 ? 1.0 : (cls === 2 ? (nv === 1 ? 1.0 : 0.9) : (nv === 1 ? 0.9 : 0.8));
  var nf = Math.min(nv, 2);
  var bc = cls === 1 ? (nf === 1 ? 1.2 : 1.1) : (cls === 2 ? 1.0 : (nf === 1 ? 1.0 : 0.8));
  var bt = cls === 1 ? 1.0 : 0.9;
  var hd = (p.hremb || 0) + p.ed / 2;                     // diffusion à 45° : remblai + demi-dalle
  var bpl = 2.4 * (Lcalc / 4) * (1 - 0.25);               // effet de plaque b = 2,4 x (1 - x/L) à x = L/4
  var wbc = 0.25 + 2 * hd + bpl, wbt = 0.60 + 2 * hd + bpl, wbr = 0.60 + 2 * hd + bpl, wmc = 1.00 + 2 * hd + bpl;
  var kx = { A: a1 * (v0 / v), Bc: bc * nf * 0.5 / wbc, Bt: bt * 0.5 / wbt * (nf === 2 ? 1.25 : 1), Br: 1 / wbr, Mc: 1 / wmc };
  var Gt = p.gamma_b * p.ed * Lcalc * p.lcorps + (p.hremb || 0) * (p.rorem || 2) * Lcalc * p.lcorps;
  var S = { Bc: nf * 24 * bc, Bt: nf * 32 * bt, Br: 10, Mc: 110 * Math.min(1, Lcalc / 6.10) };
  var dyn0 = 0.4 / (1 + 0.2 * Lcalc), d = {};
  Object.keys(S).forEach(function (k) { d[k] = 1 + dyn0 + 0.6 / (1 + 4 * Gt / S[k]); });
  return { cls: cls, nv: nv, nf: nf, v: v, v0: v0, a1: a1, a2: v0 / v, bc: bc, bt: bt, hd: hd, bpl: bpl, w: { Bc: wbc, Bt: wbt, Br: wbr, Mc: wmc }, kx: kx, G: Gt, S: S, delta: d, dyn0: dyn0,
    limp: 0.25 + 2 * hd, limb: 0.30 + 2 * hd, lmc: 6.10 / 12 };
}
function convoys(c) {
  var mc = []; for (var i = 0; i < 12; i++) mc.push({ x: 0.2542 + i * 6.10 / 12, P: 110 / 2 / 12 * 0 + 4.5833, l: c.lmc });
  return {
    Bc1: { axles: [{ x: 2.25, P: 6, l: c.limp }, { x: 6.75, P: 12, l: c.limp }, { x: 8.25, P: 12, l: c.limp }], len: 10.5, max: 2, k: c.kx.Bc * c.delta.Bc, sys: "Bc" },
    Bc2: { axles: [{ x: 2.25, P: 12, l: c.limp }, { x: 3.75, P: 12, l: c.limp }, { x: 8.25, P: 6, l: c.limp }], len: 10.5, max: 2, k: c.kx.Bc * c.delta.Bc, sys: "Bc" },
    Bt: { axles: [{ x: 1.825, P: 16, l: c.limp }, { x: 3.175, P: 16, l: c.limp }], len: 5, max: 1, k: c.kx.Bt * c.delta.Bt, sys: "Bt" },
    Br: { axles: [{ x: 1.5, P: 10, l: c.limb }], len: 3, max: 1, k: c.kx.Br * c.delta.Br, sys: "Br" },
    Mc: { axles: mc, len: 6.10, max: 1, k: c.kx.Mc * c.delta.Mc, sys: "Mc" }
  };
}
// nodal weights of a uniform patch [a,b] of total load P on deck nodes (hat functions)
function patchWeights(deckX, a, b, P, out) {
  var L0 = deckX[0], L1 = deckX[deckX.length - 1];
  var aa = Math.max(a, L0), bb = Math.min(b, L1); if (bb <= aa) return;
  var q = P / (b - a), n = Math.max(2, Math.ceil((bb - aa) / 0.02)), dx = (bb - aa) / n;
  for (var k = 0; k < n; k++) {
    var x = aa + (k + 0.5) * dx, f = q * dx;
    var j = 1; while (j < deckX.length - 1 && deckX[j] < x) j++;
    var x0 = deckX[j - 1], x1 = deckX[j], t = (x - x0) / (x1 - x0);
    out[j - 1] = (out[j - 1] || 0) + f * (1 - t); out[j] = (out[j] || 0) + f * t;
  }
}
// R: analysis result; resp(ef) -> Float64Array of responses
function trafficEnvelope(R, p, coefs, respOf) {
  var deckX = R.deck.map(function (d) { return d.x; }), Ld = deckX[deckX.length - 1];
  var IR = R.infl.map(respOf), nR = IR[0].length;
  var out = {};
  // A(l)
  var Amax = new Float64Array(nR), Amin = new Float64Array(nR);
  for (var r = 0; r < nR; r++) {
    var ap = 0, an = 0, lp = 0, ln = 0;
    for (var j = 0; j < deckX.length - 1; j++) {
      var y0 = IR[j][r], y1 = IR[j + 1][r], dx = deckX[j + 1] - deckX[j];
      if (y0 >= 0 && y1 >= 0) { ap += (y0 + y1) / 2 * dx; lp += dx; }
      else if (y0 <= 0 && y1 <= 0) { an += (y0 + y1) / 2 * dx; ln += dx; }
      else { var t = y0 / (y0 - y1), xa = t * dx; if (y0 > 0) { ap += y0 * xa / 2; lp += xa; an += y1 * (dx - xa) / 2; ln += dx - xa; } else { an += y0 * xa / 2; ln += xa; ap += y1 * (dx - xa) / 2; lp += dx - xa; } }
    }
    var Al = function (l) { return l > 0 ? 0.23 + 36 / (l + 12) : 0; };
    Amax[r] = Al(lp) * coefs.kx.A * ap; Amin[r] = Al(ln) * coefs.kx.A * an;
  }
  out.A = { max: Amax, min: Amin };
  var C = convoys(coefs);
  // cumulative integrals of influence lines at deck nodes : CI[j][r] = ∫_0^{x_j} I_r(x) dx
  var nD = deckX.length, CI = [new Float64Array(nR)];
  for (var j2 = 1; j2 < nD; j2++) {
    var prev = CI[j2 - 1], cur = new Float64Array(nR), dxx = deckX[j2] - deckX[j2 - 1], Ia = IR[j2 - 1], Ib = IR[j2];
    for (var r2 = 0; r2 < nR; r2++) cur[r2] = prev[r2] + (Ia[r2] + Ib[r2]) / 2 * dxx;
    CI.push(cur);
  }
  function addIntegral(acc, x, sign) {   // acc += sign * ∫_0^x I(x) dx (x clamped to the deck)
    if (x <= deckX[0]) return; if (x >= Ld) { var CL = CI[nD - 1]; for (var r3 = 0; r3 < nR; r3++) acc[r3] += sign * CL[r3]; return; }
    var lo = 0, hi = nD - 1; while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (deckX[mid] <= x) lo = mid; else hi = mid; }
    var dx0 = deckX[hi] - deckX[lo], t = (x - deckX[lo]) / dx0, Cj = CI[lo], Ia = IR[lo], Ib = IR[hi];
    var a1 = t * dx0, a2 = t * t * dx0 / 2;
    for (var r4 = 0; r4 < nR; r4++) acc[r4] += sign * (Cj[r4] + Ia[r4] * a1 + (Ib[r4] - Ia[r4]) * a2);
  }
  Object.keys(C).forEach(function (name) {
    var cv = C[name], mx = new Float64Array(nR).fill(0), mn = new Float64Array(nR).fill(0), acc = new Float64Array(nR);
    for (var ntr = 1; ntr <= cv.max; ntr++) {
      var total = cv.len * ntr;
      for (var s = -total; s <= Ld + 1e-9; s += (p.step || 0.05)) {
        acc.fill(0); var any = false;
        for (var tk = 0; tk < ntr; tk++) cv.axles.forEach(function (ax) {
          var xc = s + tk * cv.len + ax.x, a = xc - ax.l / 2, b = xc + ax.l / 2;
          if (b <= 0 || a >= Ld) return; any = true;
          var q = ax.P * cv.k / ax.l;
          addIntegral(acc, b, q); addIntegral(acc, a, -q);
        });
        if (!any) continue;
        for (var rr = 0; rr < nR; rr++) { var v = acc[rr]; if (v > mx[rr]) mx[rr] = v; if (v < mn[rr]) mn[rr] = v; }
      }
    }
    out[name] = { max: mx, min: mn, sys: cv.sys };
  });
  return out;
}
function envelopes(R, p, coefs, respOf) {
  var G = respOf(R.G.ef), P1 = respOf(R.P.ef), S3 = respOf(R.S3.ef), n = G.length;
  var T = trafficEnvelope(R, p, coefs, respOf);
  var sysF = { ELS: { A: 1.2, Bc1: 1.2, Bc2: 1.2, Bt: 1.2, Br: 1.2, Mc: 1.0 }, ELU: { A: 1.605, Bc1: 1.605, Bc2: 1.605, Bt: 1.605, Br: 1.605, Mc: 1.35 } };
  var use = p.systems || { A: 1, Bc1: 1, Bc2: 1, Bt: 1, Br: 1, Mc: 1 };
  function env(st) {
    var mx = new Float64Array(n), mn = new Float64Array(n), gov = new Array(n), govm = new Array(n);
    var gm = st === "ELU" ? 1.35 : 1.0, qs = p.qsurch * p.K0 * (st === "ELU" ? 1.605 : 1.2);
    for (var r = 0; r < n; r++) {
      var Gmax = Math.max(G[r], gm * G[r]), Gmin = Math.min(G[r], gm * G[r]);
      var pk = [p.Ka * P1[r], p.K0 * P1[r]], Pmx = Math.max(pk[0], pk[1]), Pmn = Math.min(pk[0], pk[1]);
      Pmx = Math.max(Pmx, gm * Pmx); Pmn = Math.min(Pmn, gm * Pmn);
      var s3 = qs * S3[r];
      var tmx = 0, tmn = 0, g1 = "-", g2 = "-";
      Object.keys(T).forEach(function (k) {
        if (!use[k]) return;
        var f = sysF[st][k], a = f * T[k].max[r], b = f * T[k].min[r];
        if (a > tmx) { tmx = a; g1 = k; } if (b < tmn) { tmn = b; g2 = k; }
      });
      mx[r] = Gmax + Pmx + Math.max(0, s3) + tmx; mn[r] = Gmin + Pmn + Math.min(0, s3) + tmn; gov[r] = g1; govm[r] = g2;
    }
    return { max: mx, min: mn, govMax: gov, govMin: govm };
  }
  return { ELS: env("ELS"), ELU: env("ELU"), T: T, G: G, P: P1, S3: S3 };
}


// BAEL 91 mod. 99 – flexion simple, section 1 m, ELS (fissuration) + ELU + non-fragilité (unités kN, m)
var DAL_BARS = [10, 12, 14, 16, 20, 25], DAL_SP = [0.10, 0.125, 0.15, 0.20, 0.25];
function dalBarArea(phi) { return Math.PI * phi * phi / 400; }
function sigmaSlim(fe, ft, fiss) {
  var fp = Math.min(2 / 3 * fe, Math.max(0.5 * fe, 110 * Math.sqrt(1.6 * ft)));
  return fiss === "fpp" ? fe / 1.15 : (fiss === "ftp" ? 0.8 * fp : fp);
}
function elsStress(M, A, d, b) { // M kN.m, A cm2 ; returns x (m), sbc, ss (MPa)
  var As = A * 1e-4, n = 15;
  // b x^2/2 = n As (d - x)
  var x = (-n * As + Math.sqrt(n * n * As * As + 2 * b * n * As * d)) / b;
  var I = b * x * x * x / 3 + n * As * (d - x) * (d - x);
  var Mm = M / 1000;
  return { x: x, sbc: Mm * x / I, ss: n * Mm * (d - x) / I };
}
function dalSection(Mels, Mel, h, p) {
  // p: fc, fe, fiss, cover (m) ; Mels, Mel in kN.m (abs)
  var b = 1, d = h - (p.cover + 0.01), ft = 0.6 + 0.06 * p.fc, fbu = 0.85 * p.fc / 1.5, fsu = p.fe / 1.15;
  var sbc = 0.6 * p.fc, ss = sigmaSlim(p.fe, ft, p.fiss);
  var a1 = 15 * sbc / (15 * sbc + ss), z1 = d * (1 - a1 / 3), Mrb = 0.5 * a1 * (1 - a1 / 3) * b * d * d * sbc * 1000;
  var Aels = p.fiss === "fpp" ? 0 : Mels / 1000 / (z1 * ss) * 1e4;
  var mu = Mel / 1000 / (b * d * d * fbu), al = 1.25 * (1 - Math.sqrt(Math.max(0, 1 - 2 * mu))), zu = d * (1 - 0.4 * al);
  var muLim = p.fe >= 500 ? 0.372 : 0.392;
  var Aelu = Mel / 1000 / (zu * fsu) * 1e4;
  var Amin = 0.23 * b * d * ft / p.fe * 1e4;
  var Areq = Math.max(Aels, Aelu, Amin);
  var eMax = p.fiss === "fpp" ? Math.min(3 * h, 0.25) : (p.fiss === "ftp" ? Math.min(1.5 * h, 0.20) : Math.min(2 * h, 0.20));
  // choix pratique : plus petit diamètre permettant un espacement ≥ 10 cm, puis le plus grand espacement suffisant
  var best = null;
  for (var bi = 0; bi < DAL_BARS.length && !best; bi++) {
    var phi = DAL_BARS[bi];
    for (var si = DAL_SP.length - 1; si >= 0; si--) {
      var e = DAL_SP[si]; if (e > eMax + 1e-9) continue;
      var A = dalBarArea(phi) / e; if (A >= Areq - 1e-9) { best = { phi: phi, e: e, A: A }; break; }
    }
  }
  var res = { h: h, d: d, Mels: Mels, Mel: Mel, sbcLim: sbc, ssLim: ss, a1: a1, z1: z1, Mrb: Mrb, Aels: Aels, mu: mu, muLim: muLim, alpha: al, zu: zu, Aelu: Aelu, Amin: Amin, Areq: Areq,
    okMrb: Mels <= Mrb, okMu: mu <= muLim, bars: best };
  if (best) { var st = elsStress(Mels, best.A, d, b); res.x = st.x; res.sbc = st.sbc; res.ss = st.ss; res.okEls = st.sbc <= sbc + 1e-6 && (p.fiss === "fpp" || st.ss <= ss + 1e-6); }
  res.ok = !!best && res.okMrb && res.okMu && res.okEls;
  return res;
}
function dalRepart(A) { // armatures de répartition ≥ A/3 : plus petit diamètre avec espacement ≥ 15 cm
  var req = A / 3, best = null, phis = [10, 12, 14], sps = [0.15, 0.20, 0.25];
  for (var i = 0; i < phis.length && !best; i++) for (var j = sps.length - 1; j >= 0; j--) { var a = dalBarArea(phis[i]) / sps[j]; if (a >= req - 1e-9) { best = { phi: phis[i], e: sps[j], A: a }; break; } }
  return { req: req, bars: best };
}


// Calcul complet d'un dalot cadre : entrées en unités usuelles (m, MPa, kN/m3, kN/m2)
function dalotCompute(inp) {
  var g = 9.81;
  var p = {
    ncell: inp.ncell, ouv: inp.ouv, hlib: inp.hlib, ed: inp.ed, er: inp.er, ep: inp.ep, eref: inp.ncell > 1 ? inp.eref : inp.ep,
    fc: inp.fc, gamma_b: 2.5, rosol: inp.gsol / g, Ka: inp.Ka, K0: inp.K0, qsurch: inp.qsurch / g, kv: inp.kv / g,
    hremb: inp.hremb || 0, rorem: (inp.grem || 20) / g, qrev: 0, lroul: inp.lroul, lcorps: inp.lcorps, step: 0.05, systems: inp.systems
  };
  var R = dalotAnalysis(p), F = R.F, coefs = f61Coefs(p, Math.max.apply(null, R.Lspan));
  function respOf(ef) { var a = new Float64Array(ef.length * 5); ef.forEach(function (f, k) { var s = innerSign(F.els[k].tag); a[5 * k] = s * f.Mi; a[5 * k + 1] = s * f.Mj; a[5 * k + 2] = f.Vi; a[5 * k + 3] = f.Vj; a[5 * k + 4] = -f.Ni; }); return a; }
  var EV = envelopes(R, p, coefs, respOf);
  function els(tag) { var o = []; F.els.forEach(function (e, k) { if (e.tag === tag) o.push(k); }); return o; }
  function V(st, mm, k, slot) { return EV[st][mm][5 * k + slot] * g; }   // kN, kN.m
  var nc = R.nc, sec = [], dp = { fc: inp.fc, fe: inp.fe, fiss: inp.fiss, cover: inp.cover };
  function addSec(key, label, h, mEls, mElu, face, elem) {
    var d = dalSection(Math.abs(mEls), Math.abs(mElu), h, dp);
    d.key = key; d.label = label; d.face = face; d.elem = elem; d.MelsS = mEls; d.MeluS = mElu; d.rep = d.bars ? dalRepart(d.bars.A) : null; sec.push(d);
  }
  function extreme(list, st, mm, slots, fn) { var best = null; list.forEach(function (k) { slots.forEach(function (sl) { var v = V(st, mm, k, sl); if (best === null || fn(v, best)) best = v; }); }); return best || 0; }
  var gt = function (a, b) { return a > b; }, lt = function (a, b) { return a < b; };
  ["dal", "rad"].forEach(function (pre) {
    var isD = pre === "dal", h = isD ? inp.ed : inp.er, lab = isD ? "dalle" : "radier";
    var all = [], mids = [], innerEnds = [], outerEnds = [];
    for (var c = 0; c < nc; c++) {
      var ks = els(pre + c); all = all.concat(ks); mids.push(ks[Math.floor(ks.length / 2)]);
      (c === 0 ? outerEnds : innerEnds).push([ks[0], 0]); (c === nc - 1 ? outerEnds : innerEnds).push([ks[ks.length - 1], 1]);
    }
    var tMax = { ELS: extreme(all, "ELS", "max", [0, 1], gt), ELU: extreme(all, "ELU", "max", [0, 1], gt) };
    addSec(pre + "_trav_in", lab + "|travee|" + (isD ? "inf" : "sup"), h, tMax.ELS, tMax.ELU, isD ? "inf" : "sup", lab);
    function endMin(list, st) { var b = 0; list.forEach(function (q) { var v = V(st, "min", q[0], q[1]); if (v < b) b = v; }); return b; }
    if (innerEnds.length) addSec(pre + "_app_c", lab + "|appui_c|" + (isD ? "sup" : "inf"), h, endMin(innerEnds, "ELS"), endMin(innerEnds, "ELU"), isD ? "sup" : "inf", lab);
    addSec(pre + "_app_r", lab + "|appui_r|" + (isD ? "sup" : "inf"), h, endMin(outerEnds, "ELS"), endMin(outerEnds, "ELU"), isD ? "sup" : "inf", lab);
    var mMin = { ELS: Math.min(0, extreme(mids, "ELS", "min", [0], lt)), ELU: Math.min(0, extreme(mids, "ELU", "min", [0], lt)) };
    addSec(pre + "_trav_out", lab + "|travee|" + (isD ? "sup" : "inf"), h, mMin.ELS, mMin.ELU, isD ? "sup" : "inf", lab);
  });
  var w0 = els("wall0"), wN = els("wall" + nc), wm = function (ks) { return ks[Math.floor(ks.length / 2)]; };
  var both = function (st, mm, slotFn) { var a = slotFn(w0, st, mm), b = slotFn(wN, st, mm); return mm === "min" ? Math.min(a, b) : Math.max(a, b); };
  var top = function (ks, st, mm) { return V(st, mm, ks[ks.length - 1], 1); }, bot = function (ks, st, mm) { return V(st, mm, ks[0], 0); }, mid = function (ks, st, mm) { return V(st, mm, wm(ks), 0); };
  addSec("pd_tete", "pd|tete|ext", inp.ep, both("ELS", "min", top), both("ELU", "min", top), "ext", "pd");
  var midExt = { ELS: both("ELS", "min", mid), ELU: both("ELU", "min", mid) }, midInt = { ELS: both("ELS", "max", mid), ELU: both("ELU", "max", mid) };
  if (Math.abs(midExt.ELS) >= Math.abs(midInt.ELS)) addSec("pd_mi", "pd|mi|ext", inp.ep, midExt.ELS, midExt.ELU, "ext", "pd");
  else addSec("pd_mi", "pd|mi|int", inp.ep, midInt.ELS, midInt.ELU, "int", "pd");
  addSec("pd_pied", "pd|pied|ext", inp.ep, both("ELS", "min", bot), both("ELU", "min", bot), "ext", "pd");
  // shear (ELU) at member ends
  var lim = 0.07 * inp.fc / 1.5, shear = [];
  function vmax(list, st) { var b = 0; list.forEach(function (k) { [2, 3].forEach(function (sl) { b = Math.max(b, Math.abs(V(st, "max", k, sl)), Math.abs(V(st, "min", k, sl))); }); }); return b; }
  var dAll = [], rAll = [], refAll = [];
  for (var c = 0; c < nc; c++) { dAll = dAll.concat(els("dal" + c)); rAll = rAll.concat(els("rad" + c)); }
  for (c = 1; c < nc; c++) refAll = refAll.concat(els("wall" + c));
  [["dalle", dAll, inp.ed], ["radier", rAll, inp.er], ["pd", w0.concat(wN), inp.ep]].concat(nc > 1 ? [["refend", refAll, inp.eref]] : []).forEach(function (q) {
    var Vu = vmax(q[1], "ELU"), Vs = vmax(q[1], "ELS"), d = q[2] - (inp.cover + 0.01), tau = Vu / 1000 / (1 * d);
    shear.push({ elem: q[0], Vu: Vu, Vels: Vs, d: d, tau: tau, lim: lim, ok: tau <= lim });
  });
  // normal forces
  function nmax(ks, st) { var b = -1e9; ks.forEach(function (k) { b = Math.max(b, V(st, "max", k, 4)); }); return b; }
  var N = { dalle: { ELS: nmax(dAll, "ELS"), ELU: nmax(dAll, "ELU") }, radier: { ELS: nmax(rAll, "ELS"), ELU: nmax(rAll, "ELU") },
    pdTete: { ELS: Math.max(V("ELS", "max", w0[w0.length - 1], 4), V("ELS", "max", wN[wN.length - 1], 4)), ELU: Math.max(V("ELU", "max", w0[w0.length - 1], 4), V("ELU", "max", wN[wN.length - 1], 4)) },
    pdPied: { ELS: Math.max(V("ELS", "max", w0[0], 4), V("ELS", "max", wN[0], 4)), ELU: Math.max(V("ELU", "max", w0[0], 4), V("ELU", "max", wN[0], 4)) } };
  // refend (compression centrée, armatures constructives HA10/20 deux faces)
  var refend = null;
  if (nc > 1) {
    var Nref = { ELS: -1e9, ELU: -1e9 }, Mref = { ELS: 0, ELU: 0 };
    for (c = 1; c < nc; c++) { var ks2 = els("wall" + c); ["ELS", "ELU"].forEach(function (st) { Nref[st] = Math.max(Nref[st], V(st, "max", ks2[0], 4)); ks2.forEach(function (k) { [0, 1].forEach(function (sl) { Mref[st] = Math.max(Mref[st], Math.abs(V(st, "max", k, sl)), Math.abs(V(st, "min", k, sl))); }); }); }); }
    var lf = inp.hlib, i = inp.eref / Math.sqrt(12), lam = lf / i, al = lam <= 50 ? 0.85 / (1 + 0.2 * Math.pow(lam / 35, 2)) : 0.6 * Math.pow(50 / lam, 2);
    var Br = (inp.eref - 0.02) * (1 - 0.02), Ac = 2 * dalBarArea(10) / 0.20, Nlim = al * (Br * inp.fc / (0.9 * 1.5) + Ac * 1e-4 * inp.fe / 1.15) * 1000;
    refend = { N: Nref, M: Mref, sigma: Nref.ELU / 1000 / (inp.eref * 1), lf: lf, lambda: lam, alpha: al, Br: Br, A: Ac, Nlim: Nlim, ok: Nref.ELU <= Nlim };
  }
  // contrainte moyenne sur le sol
  var Bext = R.xs[R.xs.length - 1] + inp.ep, feet = { ELS: 0, ELU: 0 };
  for (c = 0; c <= nc; c++) { var kw = els("wall" + c)[0]; feet.ELS += V("ELS", "max", kw, 4); feet.ELU += V("ELU", "max", kw, 4); }
  var Wr = 25 * inp.er * Bext, soil = { feet: feet, Wr: Wr, Bext: Bext, ELS: (feet.ELS + Wr) / Bext, ELU: (feet.ELU + 1.35 * Wr) / Bext, adm: inp.sadm * 1000 };
  soil.ok = soil.ELS <= soil.adm + 1e-6;
  // épures : stations along each member
  var members = [];
  for (c = 0; c < nc; c++) { members.push({ tag: "rad" + c, kind: "h", inner: 1 }); members.push({ tag: "dal" + c, kind: "h", inner: -1 }); }
  for (c = 0; c <= nc; c++) members.push({ tag: "wall" + c, kind: "v", inner: c === 0 ? 1 : -1 });
  members.forEach(function (m) {
    var ks = els(m.tag); m.pts = [];
    ks.forEach(function (k, idx) {
      var e = F.els[k], a = F.nodes[e.i], b = F.nodes[e.j];
      [[a, 0, 2], [b, 1, 3]].forEach(function (q) {
        var o = { x: q[0].x, y: q[0].y };
        ["ELS", "ELU"].forEach(function (st) { o[st] = { Mmax: V(st, "max", k, q[1]), Mmin: V(st, "min", k, q[1]), Vmax: V(st, "max", k, q[2]), Vmin: V(st, "min", k, q[2]), Nmax: V(st, "max", k, 4), Nmin: V(st, "min", k, 4) }; });
        m.pts.push(o);
      });
    });
  });
  return { nc: nc, p: p, coefs: coefs, xs: R.xs, H: R.H, Lspan: R.Lspan, E: R.E * g / 1000, sections: sec, shear: shear, N: N, refend: refend, soil: soil, members: members,
    ok: sec.every(function (s) { return s.ok; }) && shear.every(function (s) { return s.ok; }) && (!refend || refend.ok) };
}

window.SMDalot = { compute: dalotCompute, coefs: f61Coefs, sigmaSlim: sigmaSlim, barArea: dalBarArea };
})();

// ===== Ponts à poutres BA : tablier et pile =====
(function () {
// ===== Pont à poutres BA : tablier (répartition transversale harmonique type Guyon-Massonnet, Fascicule 61, BAEL) =====
// unités : t, m (sorties converties en kN si besoin)
function brSolveSym(K, F) { // dense Gaussian elimination with partial pivoting
  var n = F.length, M = K.map(function (r) { return r.slice(); }), b = F.slice();
  for (var c = 0; c < n; c++) {
    var p = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    var t = M[p]; M[p] = M[c]; M[c] = t; var tb = b[p]; b[p] = b[c]; b[c] = tb;
    for (r = c + 1; r < n; r++) { var f = M[r][c] / M[c][c]; if (!f) continue; for (var k = c; k < n; k++) M[r][k] -= f * M[c][k]; b[r] -= f * b[c]; }
  }
  var x = new Array(n); for (r = n - 1; r >= 0; r--) { var s = b[r]; for (k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; } return x;
}
function brSection(p) { // poutre en T : hourdis de largeur e (table), âme b0 ; h totale
  var bf = p.e, hf = p.hf, b0 = p.b0, h = p.h, hw = h - hf;
  var A = bf * hf + b0 * hw, yc = (bf * hf * (h - hf / 2) + b0 * hw * hw / 2) / A;   // from bottom
  var I = bf * hf * hf * hf / 12 + bf * hf * Math.pow(h - hf / 2 - yc, 2) + b0 * hw * hw * hw / 12 + b0 * hw * Math.pow(hw / 2 - yc, 2);
  function kt(b, t) { var a = Math.max(b, t), c = Math.min(b, t); return (1 / 3 - 0.21 * c / a * (1 - Math.pow(c / a, 4) / 12)) * a * c * c * c; }
  var J = kt(b0, hw) + bf * hf * hf * hf / 6;   // âme + moitié de la torsion de la table (Guyon)
  return { A: A, yc: yc, I: I, J: J };
}
// coefficients de répartition transversale η_i(y) (part de charge reprise par la poutre i pour une charge linéique unité en y)
function brTransverse(p) {
  var n = p.n, e = p.e, B = p.B, y0 = (B - (n - 1) * e) / 2, L = p.L, m = Math.PI / L;
  var E = 1, G = E / 2.4, S = brSection(p);
  var kv = E * S.I * Math.pow(m, 4), kr = G * S.J * m * m, Dt = E * p.hf * p.hf * p.hf / 12;
  // transverse beam nodes : edges + girders + 3 intermediate nodes per bay
  var ys = [0]; for (var i = 0; i < n; i++) { if (i === 0 && y0 > 1e-6) ys.push(y0); else if (i > 0) { var a = y0 + (i - 1) * e; for (var k = 1; k <= 3; k++) ys.push(a + e * k / 4); ys.push(y0 + i * e); } }
  if (B - (y0 + (n - 1) * e) > 1e-6) ys.push(B);
  if (ys[0] === ys[1]) ys.shift();
  var N = ys.length, K = []; for (i = 0; i < 2 * N; i++) K.push(new Array(2 * N).fill(0));
  for (i = 0; i < N - 1; i++) {
    var l = ys[i + 1] - ys[i], c = Dt, k4 = [[12 * c / (l * l * l), 6 * c / (l * l), -12 * c / (l * l * l), 6 * c / (l * l)], [6 * c / (l * l), 4 * c / l, -6 * c / (l * l), 2 * c / l], [-12 * c / (l * l * l), -6 * c / (l * l), 12 * c / (l * l * l), -6 * c / (l * l)], [6 * c / (l * l), 2 * c / l, -6 * c / (l * l), 4 * c / l]];
    var d = [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 3];
    for (var a1 = 0; a1 < 4; a1++) for (var b1 = 0; b1 < 4; b1++) K[d[a1]][d[b1]] += k4[a1][b1];
  }
  var gi = []; for (i = 0; i < n; i++) { var yy = y0 + i * e, idx = ys.findIndex(function (v) { return Math.abs(v - yy) < 1e-9; }); gi.push(idx); K[2 * idx][2 * idx] += kv; K[2 * idx + 1][2 * idx + 1] += kr; }
  function eta(y) { // unit load at y : linear interpolation between nodes
    var F = new Array(2 * N).fill(0), j = 0; while (j < N - 2 && ys[j + 1] < y) j++;
    var t = Math.min(1, Math.max(0, (y - ys[j]) / (ys[j + 1] - ys[j]))); F[2 * j] += 1 - t; F[2 * j + 2] += t;
    var w = brSolveSym(K, F); return gi.map(function (q) { return kv * w[2 * q]; });
  }
  var grid = []; for (var yv = 0; yv <= B + 1e-9; yv += 0.05) grid.push(Math.min(yv, B));
  var tab = grid.map(function (y) { return eta(y); });
  function etaAt(i, y) { if (y <= 0) return tab[0][i]; if (y >= B) return tab[tab.length - 1][i]; var k = Math.min(tab.length - 2, Math.floor(y / 0.05)), t = (y - grid[k]) / (grid[k + 1] - grid[k]); return tab[k][i] * (1 - t) + tab[k + 1][i] * t; }
  var theta = (B / 2) / L * Math.pow(S.I / e / Dt, 0.25), alpha = G * (S.J / e) / (2 * Math.sqrt(E * S.I / e * Dt));
  return { y0: y0, ys: ys, grid: grid, tab: tab, etaAt: etaAt, S: S, theta: theta, alpha: alpha, girderY: gi.map(function (q) { return ys[q]; }) };
}
// moments / efforts tranchants longitudinaux d'une travée isostatique sous convois
function brLongitudinal(L, nx) {
  var xs = []; for (var k = 0; k <= nx; k++) xs.push(L * k / nx);
  function envPoint(loads) { // loads: [{x, P}] point loads (t) at abs x
    return xs.map(function (x) { var M = 0, V = 0; loads.forEach(function (q) { if (q.x < 0 || q.x > L) return; var Ra = q.P * (L - q.x) / L; M += q.x <= x ? q.P * (L - x) * q.x / L : Ra * x; V += q.x > x ? Ra : Ra - q.P; }); return { M: M, V: V }; });
  }
  function convoy(axles, len, nmax, step) {
    var Mx = xs.map(function () { return 0; }), Vx = xs.map(function () { return 0; }), Vn = xs.map(function () { return 0; });
    for (var nt = 1; nt <= nmax; nt++) [1, -1].forEach(function (dir) {
      var ext = Math.max.apply(null, axles.map(function (a) { return a.x; })) + (nt - 1) * len;
      for (var s = -ext - 0.01; s <= L + ext + 0.01; s += step) {
        var loads = []; for (var t = 0; t < nt; t++) axles.forEach(function (a) { loads.push({ x: s + dir * (t * len + a.x), P: a.P }); });
        envPoint(loads).forEach(function (r, i) { if (r.M > Mx[i]) Mx[i] = r.M; if (r.V > Vx[i]) Vx[i] = r.V; if (r.V < Vn[i]) Vn[i] = r.V; });
      }
    });
    return { M: Mx, V: xs.map(function (_, i) { return Math.max(Vx[i], -Vn[i]); }) };
  }
  function uniform(q) { return { M: xs.map(function (x) { return q * x * (L - x) / 2; }), V: xs.map(function (x) { return q * Math.max(x, L - x) * Math.max(x, L - x) / (2 * L); }) }; }   // V max with partial loading
  function patch(P, c, step) { // uniform patch of total P over length c, moving
    var Mx = xs.map(function () { return 0; }), Vx = xs.map(function () { return 0; }), q = P / c;
    for (var s = -c; s <= L; s += step) { var loads = []; for (var u = 0; u < 20; u++) loads.push({ x: s + (u + 0.5) * c / 20, P: q * c / 20 }); envPoint(loads).forEach(function (r, i) { Mx[i] = Math.max(Mx[i], r.M); Vx[i] = Math.max(Vx[i], Math.abs(r.V)); }); }
    return { M: Mx, V: Vx };
  }
  return { xs: xs, convoy: convoy, uniform: uniform, patch: patch };
}

function brDeck(inp) {
  // inp: L, B, n, e, b0, h, hf, tg, td (trottoirs), erev (m), wtr (t/ml de trottoir, par côté), qtr (t/m² surcharge trottoir), fc, fe, ...
  var T = brTransverse({ n: inp.n, e: inp.e, B: inp.B, L: inp.L, hf: inp.hf, b0: inp.b0, h: inp.h });
  var L = inp.L, n = inp.n, lc0 = inp.tg, lc1 = inp.B - inp.td, lc = lc1 - lc0;
  var nv = Math.max(1, Math.floor(lc / 3)), v = lc / nv, cls = lc >= 7 ? 1 : (lc > 5.5 ? 2 : 3);
  var v0 = cls === 1 ? 3.5 : (cls === 2 ? 3.0 : 2.75), a2 = v0 / v;
  function a1(k) { if (cls === 1) return k <= 2 ? 1 : (k === 3 ? 0.9 : 0.75); if (cls === 2) return k === 1 ? 1 : 0.9; return k === 1 ? 0.9 : 0.8; }
  function bcF(nf) { return cls === 1 ? (nf === 1 ? 1.2 : 1.1) : (cls === 2 ? 1.0 : (nf === 1 ? 1.0 : 0.8)); }
  var bt = cls === 1 ? 1.0 : 0.9;
  var Lg = brLongitudinal(L, 28), xs = Lg.xs;
  var BcAx = [{ x: 0, P: 6 }, { x: 4.5, P: 12 }, { x: 6, P: 12 }], BtAx = [{ x: 0, P: 16 }, { x: 1.35, P: 16 }];
  var Lbc = Lg.convoy(BcAx, 10.5, 2, 0.1), Lbt = Lg.convoy(BtAx, 1e9, 1, 0.05), Lbr = Lg.convoy([{ x: 0, P: 10 }], 1e9, 1, 0.05), Lmc = Lg.patch(110, 6.10, 0.1), Lu = Lg.uniform(1);
  // poids
  var gam = 2.5, Ag = T.S.A, wg = Ag * gam, qrev = inp.erev * 2.2;
  var Gdeck = (n * wg + qrev * lc + 2 * inp.wtr) * L;
  function Smax(axles, len, nmax) { var best = 0; for (var nt = 1; nt <= nmax; nt++) { var xsA = []; for (var t = 0; t < nt; t++) axles.forEach(function (a) { xsA.push({ x: t * len + a.x, P: a.P }); }); xsA.forEach(function (st) { var s = 0; xsA.forEach(function (q) { if (q.x >= st.x - 1e-9 && q.x <= st.x + L + 1e-9) s += q.P; }); best = Math.max(best, s); }); } return best; }
  var S1bc = Smax(BcAx, 10.5, 2);
  function delta(S) { return 1 + 0.4 / (1 + 0.2 * L) + 0.6 / (1 + 4 * Gdeck / S); }
  function integ(i, a, b) { var s = 0, N = Math.max(4, Math.ceil((b - a) / 0.02)), dx = (b - a) / N; for (var k = 0; k < N; k++) s += T.etaAt(i, a + (k + 0.5) * dx) * dx; return s; }
  var res = [];
  for (var i = 0; i < n; i++) {
    var r = { i: i, y: T.girderY[i] };
    // permanents
    r.g = wg + qrev * integ(i, lc0, lc1) + inp.wtr * (T.etaAt(i, inp.tg / 2) + T.etaAt(i, inp.B - inp.td / 2));
    // A(l)
    var Al = 0.23 + 36 / (L + 12), bestA = { K: 0 };
    for (var k = 1; k <= nv; k++) for (var s0 = 0; s0 + k <= nv; s0++) { var Kk = a1(k) * a2 * integ(i, lc0 + s0 * v, lc0 + (s0 + k) * v); if (Kk > bestA.K) bestA = { K: Kk, k: k, s0: s0 }; }
    r.A = { K: bestA.K, q: Al * bestA.K, k: bestA.k, pos: bestA.s0 };
    // Bc
    var bestB = { f: 0 };
    for (var nf = 1; nf <= Math.min(nv, 2); nf++) {
      var w = 2.5 * nf, dl = delta(S1bc * nf * bcF(nf));
      for (var s = lc0; s + w <= lc1 + 1e-9; s += 0.05) { var Ts = 0; for (var f = 0; f < nf; f++) { Ts += 0.5 * T.etaAt(i, s + f * 2.5 + 0.25) + 0.5 * T.etaAt(i, s + f * 2.5 + 2.25); } var fct = Ts * bcF(nf) * dl; if (fct > bestB.f) bestB = { f: fct, T: Ts, nf: nf, s: s, bc: bcF(nf), d: dl }; }
    }
    r.Bc = bestB;
    var bestT = { f: 0 };
    for (nf = 1; nf <= Math.min(nv, 2); nf++) {
      var w2 = 3 * nf, dt = delta(32 * nf * bt);
      for (s = lc0; s + w2 <= lc1 + 1e-9; s += 0.05) { Ts = 0; for (f = 0; f < nf; f++) Ts += 0.5 * T.etaAt(i, s + f * 3 + 0.5) + 0.5 * T.etaAt(i, s + f * 3 + 2.5); fct = Ts * bt * dt; if (fct > bestT.f) bestT = { f: fct, T: Ts, nf: nf, s: s, d: dt }; }
    }
    r.Bt = bestT;
    var dr = delta(10), bestR = { f: 0 };
    for (s = lc0 + 0.3; s <= lc1 - 0.3 + 1e-9; s += 0.05) { var e1 = T.etaAt(i, s); if (e1 * dr > bestR.f) bestR = { f: e1 * dr, T: e1, s: s, d: dr }; }
    r.Br = bestR;
    var dm = delta(110), bestM = { f: 0 };
    for (s = lc0; s + 4.30 <= lc1 + 1e-9; s += 0.05) { var Tm = 0.5 * integ(i, s, s + 1) + 0.5 * integ(i, s + 3.3, s + 4.3); if (Tm * dm > bestM.f) bestM = { f: Tm * dm, T: Tm, s: s, d: dm }; }
    r.Mc = bestM;
    var Ktr = Math.max(0, integ(i, 0, inp.tg)) + Math.max(0, integ(i, inp.B - inp.td, inp.B));
    r.tr = { K: Ktr, q: inp.qtr * Ktr };
    // enveloppes M(x), V(x)
    function comb(sel) { return xs.map(function (_, k) { return sel(k); }); }
    var sysM = { A: comb(function (k) { return r.A.q * Lu.M[k]; }), Bc: comb(function (k) { return r.Bc.f * Lbc.M[k]; }), Bt: comb(function (k) { return r.Bt.f * Lbt.M[k]; }), Br: comb(function (k) { return r.Br.f * Lbr.M[k]; }), Mc: comb(function (k) { return r.Mc.f * Lmc.M[k]; }) };
    var sysV = { A: comb(function (k) { return r.A.q * Lu.V[k]; }), Bc: comb(function (k) { return r.Bc.f * Lbc.V[k]; }), Bt: comb(function (k) { return r.Bt.f * Lbt.V[k]; }), Br: comb(function (k) { return r.Br.f * Lbr.V[k]; }), Mc: comb(function (k) { return r.Mc.f * Lmc.V[k]; }) };
    var MG = comb(function (k) { return r.g * Lu.M[k]; }), VG = comb(function (k) { return r.g * Math.abs(L / 2 - xs[k]); });
    var Mtr = comb(function (k) { return r.tr.q * Lu.M[k]; }), Vtr = comb(function (k) { return r.tr.q * Lu.V[k]; });
    var Mciv = comb(function (k) { return Math.max(sysM.A[k], sysM.Bc[k], sysM.Bt[k], sysM.Br[k]) + Mtr[k]; }), Vciv = comb(function (k) { return Math.max(sysV.A[k], sysV.Bc[k], sysV.Bt[k], sysV.Br[k]) + Vtr[k]; });
    r.sysM = sysM; r.MG = MG; r.VG = VG; r.Mciv = Mciv;
    r.env = {
      ELS: { civ: comb(function (k) { return MG[k] + 1.2 * Mciv[k]; }), mc: comb(function (k) { return MG[k] + sysM.Mc[k]; }), Vciv: comb(function (k) { return VG[k] + 1.2 * Vciv[k]; }), Vmc: comb(function (k) { return VG[k] + sysV.Mc[k]; }) },
      ELU: { civ: comb(function (k) { return 1.35 * MG[k] + 1.5 * Mciv[k]; }), mc: comb(function (k) { return 1.35 * MG[k] + 1.35 * sysM.Mc[k]; }), Vciv: comb(function (k) { return 1.35 * VG[k] + 1.5 * Vciv[k]; }), Vmc: comb(function (k) { return 1.35 * VG[k] + 1.35 * sysV.Mc[k]; }) }
    };
    ["ELS", "ELU"].forEach(function (st) { var E = r.env[st]; E.M = comb(function (k) { return Math.max(E.civ[k], E.mc[k]); }); E.V = comb(function (k) { return Math.max(E.Vciv[k], E.Vmc[k]); }); });
    r.Mmid = { ELS: r.env.ELS.M[14], ELU: r.env.ELU.M[14] }; r.V0 = { ELS: r.env.ELS.V[0], ELU: r.env.ELU.V[0] };
    res.push(r);
  }
  return { a1: a1, bcF: bcF, bt: bt, delta: delta, T: T, xs: xs, girders: res, cls: cls, nv: nv, v: v, a2: a2, lc0: lc0, lc1: lc1, Gdeck: Gdeck, Al: 0.23 + 36 / (L + 12), long: { Bc: Lbc, Bt: Lbt, Br: Lbr, Mc: Lmc }, wg: wg, qrev: qrev, S1bc: S1bc };
}

// ---------- BAEL : poutre en T ----------
function brBarA(phi) { return Math.PI * phi * phi / 400; }
function brSigmaLim(fe, ft, fiss) {
  var oa = 110 * Math.sqrt(1.6 * ft);
  if (fiss === "fp_oa") return Math.min(2 / 3 * fe, oa);
  var fp = Math.min(2 / 3 * fe, Math.max(0.5 * fe, oa));
  return fiss === "ftp" ? 0.8 * fp : (fiss === "fpp" ? fe / 1.15 : fp);
}
function brElsT(M, A, b, b0, hf, d) { // M (MN.m), A (m2) -> x, I, sbc, ss
  var n = 15, x = (-n * A + Math.sqrt(n * n * A * A + 2 * b * n * A * d)) / b;
  if (x > hf) { // T : b hf (x - hf/2) + b0 (x-hf)^2/2 = n A (d - x)
    var a = b0 / 2, bb = b * hf - b0 * hf + n * A, c = -(b * hf * hf / 2 - b0 * hf * hf / 2 + n * A * d);
    x = (-bb + Math.sqrt(bb * bb - 4 * a * c)) / (2 * a);
  }
  var I = b * x * x * x / 3 - (x > hf ? (b - b0) * Math.pow(x - hf, 3) / 3 : 0) + n * A * (d - x) * (d - x);
  return { x: x, I: I, sbc: M * x / I, ss: n * M * (d - x) / I };
}
function brLayout(nBars, phi, b0, cover, phit) { // bars per layer (pairs), centroid from bottom
  var gap = Math.max(phi / 1000, 0.03), free = b0 - 2 * (cover + phit / 1000);
  var per = Math.max(2, Math.floor((free + gap) / (phi / 1000 + gap)));
  if (per % 2) per--;
  var layers = [], left = nBars; while (left > 0) { var k = Math.min(per, left); layers.push(k); left -= k; }
  var y1 = cover + phit / 1000 + phi / 2000, sy = 0;
  layers.forEach(function (k, j) { sy += k * (y1 + j * 2 * phi / 1000); });
  return { layers: layers, per: per, yc: sy / nBars, y1: y1 };
}
function brBeamDesign(p, Mu, Ms, Vu, Vq, env) {
  // p: b (table), b0, h, hf, fc, fe, fiss, cover ; Mu, Ms in t.m ; Vu (t) at support, Vq (t) at L/4 ; env: { xs, Mu[] } for curtailment
  var g = 9.81e-3, fbu = 0.85 * p.fc / 1.5, fsu = p.fe / 1.15, ft = 0.6 + 0.06 * p.fc, sbcL = 0.6 * p.fc, ssL = brSigmaLim(p.fe, ft, p.fiss);
  var MuN = Mu * g, MsN = Ms * g, best = null, log = [];
  [25, 32, 20].forEach(function (phi) {
    for (var nB = 2; nB <= 24; nB += 2) {
      var lay = brLayout(nB, phi, p.b0, p.cover, 10); if (lay.layers.length > 3) break;
      var d = p.h - lay.yc, A = nB * brBarA(phi) * 1e-4;
      // ELU (table / T)
      var Mtu = p.b * p.hf * fbu * (p.h - lay.yc - p.hf / 2), Aelu, mu, al;
      if (MuN <= Mtu) { mu = MuN / (p.b * d * d * fbu); al = 1.25 * (1 - Math.sqrt(1 - 2 * mu)); Aelu = MuN / (d * (1 - 0.4 * al) * fsu); }
      else { var Mt = (p.b - p.b0) * p.hf * fbu * (d - p.hf / 2), M2 = MuN - Mt; mu = M2 / (p.b0 * d * d * fbu); al = 1.25 * (1 - Math.sqrt(1 - 2 * mu)); Aelu = Mt / ((d - p.hf / 2) * fsu) + M2 / (d * (1 - 0.4 * al) * fsu); }
      var Amin = 0.23 * p.b0 * d * ft / p.fe, st = brElsT(MsN, A, p.b, p.b0, p.hf, d);
      var ok = A >= Aelu - 1e-9 && A >= Amin && st.ss <= ssL + 1e-6 && st.sbc <= sbcL + 1e-6;
      if (ok) { var c = { phi: phi, n: nB, A: A, lay: lay, d: d, Aelu: Aelu, Amin: Amin, mu: mu, alpha: al, Mtu: Mtu, tableOk: MuN <= Mtu, els: st }; if (!best || c.A < best.A - 1e-9 || (Math.abs(c.A - best.A) < 1e-9 && c.n < best.n)) best = c; break; }
    }
  });
  if (!best) return { ok: false, ssL: ssL, sbcL: sbcL };
  // ELS : section minimale qui respecte σs (pour information)
  var Aels = best.A; for (var A2 = 0.0005; A2 <= best.A; A2 += 0.00005) { var s2 = brElsT(MsN, A2, p.b, p.b0, p.hf, best.d); if (s2.ss <= ssL && s2.sbc <= sbcL) { Aels = A2; break; } }
  best.Aels = Aels;
  // effort tranchant
  var VuN = Vu * g, d = best.d, tau = VuN / (p.b0 * d), tlim = Math.min(0.15 * p.fc / 1.5, 4);
  var At = 2 * brBarA(10) * 1e-4, sts = [0.10, 0.125, 0.15, 0.20, 0.25, 0.30];
  function spacing(V) { var t = V * g / (p.b0 * d), need = Math.max(0, (t - (p.reprise ? 0 : 0.3 * ft))) * p.b0 / (0.9 * p.fe / 1.15), s = need > 0 ? At / need : 1; s = Math.min(s, 0.9 * d, 0.40, At * p.fe / (0.4 * p.b0)); var r = sts[0]; sts.forEach(function (v) { if (v <= s + 1e-9) r = v; }); return { tau: t, s: r, sth: s }; }
  var sh = { tau: tau, lim: tlim, ok: tau <= tlim, sup: spacing(Vu), mid: spacing(Vq), At: At };
  // armatures de peau 3 cm²/m de parement (hauteur d'âme)
  var hw = p.h - p.hf, Ap = 3 * hw, nP = Math.max(Math.ceil(Ap / brBarA(10) - 1e-9), Math.ceil(hw / 0.20) - 1);
  var skin = { Ap: Ap, n: nP, phi: 10, A: nP * brBarA(10) };
  // barres sur appui et ancrage
  var nSup = Math.max(best.lay.layers[0], 2 * Math.ceil(best.n / 4)), Asup = nSup * brBarA(best.phi) * 1e-4, AreqSup = VuN * 1.15 / p.fe;
  var taus = 0.6 * 1.5 * 1.5 * ft, ls = best.phi / 1000 * p.fe / (4 * taus);
  // arrêt des barres : courbe ELU décalée de 0,8 h, barres arrêtées par paires depuis les lits supérieurs
  var stops = [];
  if (env) {
    var xs = env.xs, Lsp = xs[xs.length - 1], dec = 0.8 * p.h;
    function decal(arr) { return xs.map(function (x) { var m = 0; xs.forEach(function (xi, k) { if (Math.abs(xi - x) <= dec + 1e-9) m = Math.max(m, arr[k]); }); return m; }); }
    var Mdec = decal(env.Mu), Msdec = decal(env.Ms);
    function Msr(nb) { var A = nb * brBarA(best.phi) * 1e-4, s1 = brElsT(1, A, p.b, p.b0, p.hf, best.d); return Math.min(ssL / s1.ss, sbcL / s1.sbc) / g; }
    function Mr(nb) { var A = nb * brBarA(best.phi) * 1e-4, y = A * fsu / (0.8 * p.b * fbu); return A * fsu * (best.d - 0.4 * y) / g; }
    var remaining = best.n;
    var groups = [];
    for (var nr = best.n - 2; nr >= nSup; nr -= 2) groups.push(nr);
    groups.forEach(function (nr) {
      var MrN = Mr(nr), MsN2 = Msr(nr), xth = 0;
      for (var k = 0; k <= xs.length / 2; k++) { if (Mdec[k] <= MrN && Msdec[k] <= MsN2) xth = xs[k]; else break; }
      stops.push({ nAfter: nr, Mr: MrN, Msr: MsN2, xth: xth, xstop: Math.max(0, xth - ls) });
    });
  }
  best.shear = sh; best.skin = skin; best.nSup = nSup; best.Asup = Asup; best.AreqSup = AreqSup; best.ls = ls; best.stops = stops;
  best.ssL = ssL; best.sbcL = sbcL; best.ft = ft; best.fbu = fbu; best.fsu = fsu; best.ok = sh.ok;
  return best;
}
// ---------- hourdis (dalle entre poutres, bande de 1 m) ----------
function brSlab(p) {
  // p: e (entraxe), b0, hf, erev, cover, fc, fe, fiss, hpred (prédalle non comptée)
  var Lh = p.e - p.b0 + p.hf, hr = p.erev, hd = p.hf, dyn = 1.25, g = 2.5 * p.hf + 2.2 * hr;
  function wheel(P, a, b) { // a transverse (le long de la portée), b longitudinal
    var u = a + 2 * hr + hd, w = b + 2 * hr + hd, beff = w + 0.5 * Lh;
    if (u >= Lh) return P * dyn * (Lh / u) / beff * Lh / 8;
    return P * dyn / beff * (Lh / 4 - u / 8);
  }
  var cases = [
    { k: "Bc", M0: wheel(6, 0.25, 0.25) },
    { k: "Bc2", M0: wheel(12, 0.75, 0.25) },           // deux roues de files voisines à 0,50 m
    { k: "Br", M0: wheel(10, 0.60, 0.30) },
    { k: "Mc", M0: (function () { var q = 55 / (6.10 + 2 * hr + hd) / (1.0 + 2 * hr + hd); return q * Math.min(Lh, 1.0 + 2 * hr + hd) * (Lh - Math.min(Lh, 1.0 + 2 * hr + hd) / 2) / 2; })() }
  ];
  var Mg = g * Lh * Lh / 8, gov = cases.reduce(function (a, c) { return c.M0 > a.M0 ? c : a; });
  var qf = gov.k === "Mc" ? 1.35 : 1.5, qs = gov.k === "Mc" ? 1.0 : 1.2;
  var M = { tr: { u: 0.8 * (1.35 * Mg + qf * gov.M0), s: 0.8 * (Mg + qs * gov.M0) }, ap: { u: 0.5 * (1.35 * Mg + qf * gov.M0), s: 0.5 * (Mg + qs * gov.M0) } };
  var ft = 0.6 + 0.06 * p.fc, ssL = brSigmaLim(p.fe, ft, p.fiss), d = p.hf - p.cover - 0.02, fbu = 0.85 * p.fc / 1.5, fsu = p.fe / 1.15, gk = 9.81e-3;
  function design(Mu, Ms) {
    var mu = Mu * gk / (d * d * fbu), al = 1.25 * (1 - Math.sqrt(1 - 2 * mu)), Au = Mu * gk / (d * (1 - 0.4 * al) * fsu) * 1e4, Amin = 0.23 * d * ft / p.fe * 1e4;
    var best = null;
    [10, 12, 14, 16].some(function (phi) { return [0.15, 0.125, 0.10].some(function (e) { var A = brBarA(phi) / e; if (A < Math.max(Au, Amin)) return false; var s = brElsT(Ms * gk, A * 1e-4, 1, 1, 1, d); if (s.ss > ssL || s.sbc > 0.6 * p.fc) return false; best = { phi: phi, e: e, A: A, ss: s.ss, sbc: s.sbc }; return true; }); });
    return { Mu: Mu, Ms: Ms, mu: mu, Au: Au, Amin: Amin, bars: best };
  }
  var Vu = 1.35 * g * Lh / 2 + qf * (gov.k === "Mc" ? 55 / (6.10 + 2 * hr + hd) / 1.0 * Lh / 2 * dyn : 6 * dyn / ((0.25 + 2 * hr + hd) + 0.5 * Lh));
  var tau = Vu * gk / d;
  var tr = design(M.tr.u, M.tr.s), ap = design(M.ap.u, M.ap.s);
  var rep = (function () { var req = Math.max(tr.bars ? tr.bars.A : 0, ap.bars ? ap.bars.A : 0) / 4; var b = null; [10, 12].some(function (phi) { return [0.20, 0.15].some(function (e) { var A = brBarA(phi) / e; if (A >= req) { b = { phi: phi, e: e, A: A }; return true; } return false; }); }); return b; })();
  return { Lh: Lh, g: g, Mg: Mg, cases: cases, gov: gov, M: M, d: d, tr: tr, ap: ap, rep: rep, Vu: Vu, tau: tau, tlim: 0.07 * p.fc / 1.5, ok: tau <= 0.07 * p.fc / 1.5 && !!tr.bars && !!ap.bars };
}
function brCompute(inp) {
  var D = brDeck(inp), gi = D.girders.reduce(function (a, g) { return g.Mmid.ELU > a.Mmid.ELU ? g : a; });
  var k4 = Math.round(D.xs.length / 4);
  var beam = brBeamDesign({ b: inp.e, b0: inp.b0, h: inp.h, hf: inp.hf, fc: inp.fc, fe: inp.fe, fiss: inp.fiss, cover: inp.cover, reprise: inp.reprise !== false }, gi.Mmid.ELU, gi.Mmid.ELS, gi.V0.ELU, gi.env.ELU.V[k4], { xs: D.xs, Mu: gi.env.ELU.M, Ms: gi.env.ELS.M });
  var slab = brSlab({ e: inp.e, b0: inp.b0, hf: inp.hf, erev: inp.erev, cover: inp.cover, fc: inp.fc, fe: inp.fe, fiss: inp.fiss });
  return { D: D, gov: gi, beam: beam, slab: slab, ok: beam.ok !== false && slab.ok };
}

// ===================== PILE : chevêtre, fûts, semelle =====================
// unités : t, m ; contraintes MPa (1 t = 9,81e-3 MN)
var PG = 9.81e-3;
function frSolve(nodes, elems, fixed, loadsList) {
  // nodes [{x,y}], elems [{i,j,EA,EI}], fixed: array of [node, dof], loadsList: array of nodal load arrays (length 3*nn)
  var nn = nodes.length, N = 3 * nn, K = []; for (var a = 0; a < N; a++) K.push(new Float64Array(N));
  elems.forEach(function (e) {
    var p = nodes[e.i], q = nodes[e.j], dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy), c = dx / L, s = dy / L;
    var k1 = e.EA / L, k2 = 12 * e.EI / (L * L * L), k3 = 6 * e.EI / (L * L), k4 = 4 * e.EI / L, k5 = 2 * e.EI / L;
    var kl = [[k1, 0, 0, -k1, 0, 0], [0, k2, k3, 0, -k2, k3], [0, k3, k4, 0, -k3, k5], [-k1, 0, 0, k1, 0, 0], [0, -k2, -k3, 0, k2, -k3], [0, k3, k5, 0, -k3, k4]];
    var T = [[c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1]];
    e.L = L; e.kl = kl; e.T = T;
    var dofs = [3 * e.i, 3 * e.i + 1, 3 * e.i + 2, 3 * e.j, 3 * e.j + 1, 3 * e.j + 2];
    for (var r = 0; r < 6; r++) for (var cc = 0; cc < 6; cc++) { var v = 0; for (var m = 0; m < 6; m++) for (var n2 = 0; n2 < 6; n2++) v += T[m][r] * kl[m][n2] * T[n2][cc]; K[dofs[r]][dofs[cc]] += v; }
    e.dofs = dofs;
  });
  var isF = new Uint8Array(N); fixed.forEach(function (f) { isF[3 * f[0] + f[1]] = 1; });
  var free = []; for (a = 0; a < N; a++) if (!isF[a]) free.push(a);
  var nf = free.length, A = []; for (a = 0; a < nf; a++) { A.push(new Float64Array(nf)); for (var b = 0; b < nf; b++) A[a][b] = K[free[a]][free[b]]; }
  // Cholesky
  for (var j = 0; j < nf; j++) { var sum = A[j][j]; for (var k = 0; k < j; k++) sum -= A[j][k] * A[j][k]; A[j][j] = Math.sqrt(sum); for (var i = j + 1; i < nf; i++) { var s2 = A[i][j]; for (k = 0; k < j; k++) s2 -= A[i][k] * A[j][k]; A[i][j] = s2 / A[j][j]; } }
  return loadsList.map(function (F) {
    var y = new Float64Array(nf); for (var i = 0; i < nf; i++) { var s = F[free[i]] || 0; for (var k = 0; k < i; k++) s -= A[i][k] * y[k]; y[i] = s / A[i][i]; }
    var x = new Float64Array(nf); for (i = nf - 1; i >= 0; i--) { s = y[i]; for (k = i + 1; k < nf; k++) s -= A[k][i] * x[k]; x[i] = s / A[i][i]; }
    var u = new Float64Array(N); free.forEach(function (d, i) { u[d] = x[i]; });
    var ef = elems.map(function (e) { var ug = e.dofs.map(function (d) { return u[d]; }), ul = e.T.map(function (row) { return row.reduce(function (s, v, m) { return s + v * ug[m]; }, 0); }); return e.kl.map(function (row) { return row.reduce(function (s, v, m) { return s + v * ul[m]; }, 0); }); });
    return { u: u, f: ef };
  });
}
function brLever(ys, y) { // part de chaque poutre pour une charge unitaire en y (hourdis isostatique entre poutres)
  var n = ys.length, P = new Float64Array(n);
  if (y <= ys[0]) { var e = ys[1] - ys[0], t = (ys[0] - y) / e; P[0] = 1 + t; P[1] = -t; return P; }
  if (y >= ys[n - 1]) { e = ys[n - 1] - ys[n - 2]; t = (y - ys[n - 1]) / e; P[n - 1] = 1 + t; P[n - 2] = -t; return P; }
  for (var i = 0; i < n - 1; i++) if (y <= ys[i + 1]) { var w = (y - ys[i]) / (ys[i + 1] - ys[i]); P[i] = 1 - w; P[i + 1] = w; return P; }
  return P;
}
// ---- section circulaire : interaction N-M (parabole-rectangle, aciers élasto-plastiques) ----
function brCircNM(D, nb, phi, rs, fck, fyk, NEd) {
  var fcd = 0.85 * fck / 1.5, fyd = fyk / 1.15, Es = 200000, R = D / 2, As1 = brBarA(phi) * 1e-4, ns = 80;
  var bars = []; for (var k = 0; k < nb; k++) { var a = 2 * Math.PI * k / nb; bars.push(R - rs * Math.cos(a)); } // profondeur depuis la fibre comprimée
  function eps(x, y) { if (x <= D) return 0.0035 * (x - y) / x; return 0.002 * (x - y) / (x - 3 * D / 7); }
  function sig(e) { if (e <= 0) return 0; if (e >= 0.002) return fcd; var r = e / 0.002; return fcd * (2 * r - r * r); }
  function NM(x) {
    var N = 0, M = 0, dy = D / ns;
    for (var i = 0; i < ns; i++) { var y = (i + 0.5) * dy, w = 2 * Math.sqrt(Math.max(0, R * R - (y - R) * (y - R))), sc = sig(eps(x, y)); N += sc * w * dy; M += sc * w * dy * (R - y); }
    bars.forEach(function (y) { var e = eps(x, y), ss = Math.max(-fyd, Math.min(fyd, Es * e)), sc2 = e > 0 ? sig(e) : 0; N += (ss - sc2) * As1; M += (ss - sc2) * As1 * (R - y); });
    return { N: N, M: M };
  }
  var lo = 0.01 * D, hi = 20 * D, Nmax = NM(1e3 * D).N;
  if (NEd >= Nmax) return { MRd: 0, Nmax: Nmax };
  for (var it = 0; it < 60; it++) { var mid = (lo + hi) / 2; if (NM(mid).N > NEd) hi = mid; else lo = mid; }
  var r = NM((lo + hi) / 2); return { MRd: r.M, x: (lo + hi) / 2, Nmax: Nmax };
}
function brRectDesign(Mu, Ms, b, h, cover, fc, fe, ssL, phis) { // Mu, Ms en t.m ; renvoie barres
  var fbu = 0.85 * fc / 1.5, fsu = fe / 1.15, ft = 0.6 + 0.06 * fc, best = null;
  (phis || [20, 25, 32]).some(function (phi) {
    var d = h - cover - 0.012 - phi / 2000, mu = Math.max(0, Mu) * PG / (b * d * d * fbu); if (mu > 0.372) return false;
    var al = 1.25 * (1 - Math.sqrt(1 - 2 * mu)), Au = Math.max(0, Mu) * PG / (d * (1 - 0.4 * al) * fsu), Amin = 0.23 * b * d * ft / fe;
    var nmin = Math.max(2, Math.ceil((b - 2 * cover) / 0.25) + 1);
    for (var n = nmin; n <= 40; n++) { var A = n * brBarA(phi) * 1e-4; if (A < Au || A < Amin) continue; var s = brElsT(Math.max(0, Ms) * PG, A, b, b, h, d); if (s.ss > ssL || s.sbc > 0.6 * fc) continue; if ((b - 2 * cover) / (n - 1) < Math.max(phi / 1000, 0.025) + phi / 1000) break; best = { phi: phi, n: n, A: A, d: d, Au: Au, Amin: Amin, mu: mu, ss: s.ss, sbc: s.sbc }; return true; }
    return false;
  });
  return best;
}
function brSlabBars(Areq, Amin, Ms, h, d, fc, ssL, phis, sps) { // cm2/m
  var best = null;
  (phis || [12, 14, 16, 20, 25]).some(function (phi) { return (sps || [0.20, 0.15]).some(function (e) { var A = brBarA(phi) / e; if (A < Areq || A < Amin) return false; if (Ms > 0) { var s = brElsT(Ms * PG, A * 1e-4, 1, 1, h, d); if (s.ss > ssL || s.sbc > 0.6 * fc) return false; best = { phi: phi, e: e, A: A, ss: s.ss }; return true; } best = { phi: phi, e: e, A: A }; return true; }); });
  return best;
}

function brPile(inp, D) {
  // inp : deck inputs + pile : nc, Dc (diamètre fût), ec (entraxe fûts), Hc (hauteur visible fût), hb (appareils+bossages), Lch, bch, hch,
  //       Bs (semelle, sens long.), Ls (semelle, sens transv.), hs, qels, qelu (MPa), tand, Hfr (t), wv (kPa), cov (m), phief
  var L = inp.L, ys = D.T.girderY, n = ys.length, off = (inp.Lch - inp.B) / 2;
  var fc = inp.fc, fe = inp.fe, ft = 0.6 + 0.06 * fc, ssL = brSigmaLim(fe, ft, inp.fiss), Ec = 11000 * Math.pow(fc, 1 / 3) * 100; // t/m2 (≈ MPa*100)
  // ---- maillage du portique ----
  var xc = []; for (var c = 0; c < inp.nc; c++) xc.push(inp.Lch / 2 + (c - (inp.nc - 1) / 2) * inp.ec);
  var gx = ys.map(function (y) { return y + off; });
  var pts = [0, inp.Lch].concat(xc, gx); for (var t = 0; t <= inp.Lch + 1e-9; t += 0.1) pts.push(Math.round(t * 1000) / 1000);
  pts.sort(function (a, b) { return a - b; }); var xsC = []; pts.forEach(function (p) { if (!xsC.length || p - xsC[xsC.length - 1] > 1e-4) xsC.push(p); });
  var Hcol = inp.Hc + inp.hch / 2, nodes = xsC.map(function (x) { return { x: x, y: Hcol }; });
  var nC = nodes.length, Ab = inp.bch * inp.hch, Ib = inp.bch * Math.pow(inp.hch, 3) / 12, Acol = Math.PI * inp.Dc * inp.Dc / 4, Icol = Math.PI * Math.pow(inp.Dc, 4) / 64;
  var elems = []; for (var k = 0; k < nC - 1; k++) elems.push({ i: k, j: k + 1, EA: Ec * Ab, EI: Ec * Ib, beam: true });
  var colTop = xc.map(function (x) { var b = 0; xsC.forEach(function (p, k) { if (Math.abs(p - x) < 1e-4) b = k; }); return b; });
  var colBase = [], colMid = [], fixed = [];
  xc.forEach(function (x, c) {
    var bI = nodes.length; nodes.push({ x: x, y: 0 }); var mI = nodes.length; nodes.push({ x: x, y: inp.Hc / 2 });
    colBase.push(bI); colMid.push(mI); fixed.push([bI, 0], [bI, 1], [bI, 2]);
    elems.push({ i: bI, j: mI, EA: Ec * Acol, EI: Ec * Icol, col: c, part: 0 }, { i: mI, j: colTop[c], EA: Ec * Acol, EI: Ec * Icol, col: c, part: 1 });
  });
  var NN = 3 * nodes.length, gNode = gx.map(function (x) { var b = 0; xsC.forEach(function (p, k) { if (Math.abs(p - x) < 1e-4) b = k; }); return b; });
  function zero() { return new Float64Array(NN); }
  var cases = [];
  for (var g = 0; g < n; g++) { var F = zero(); F[3 * gNode[g] + 1] = -1; cases.push(F); } // charge unitaire descendante sur poutre g
  // permanentes : réactions des poutres (2 demi-travées) + poids du chevêtre
  var RG = D.girders.map(function (q) { return q.g * L; }), wch = 2.5 * Ab;
  var FG = zero(); RG.forEach(function (R, g) { FG[3 * gNode[g] + 1] -= R; });
  for (k = 0; k < nC - 1; k++) { var lk = xsC[k + 1] - xsC[k]; FG[3 * k + 1] -= wch * lk / 2; FG[3 * (k + 1) + 1] -= wch * lk / 2; }
  cases.push(FG);
  // vent transversal : tablier (hauteur exposée h + revêtement + 0,50 m), chevêtre, fûts
  var w = inp.wv / 9.81, hexp = inp.h + inp.erev + 0.5, Fdeck = w * hexp * L, Fch = w * inp.hch * inp.bch, Fcolq = w * inp.Dc * inp.Hc;
  var FW = zero(); FW[3 * 0] += Fdeck + Fch; // force appliquée au niveau du chevêtre
  colMid.forEach(function (m) { FW[3 * m] += Fcolq / 2; }); colTop.forEach(function (m) { FW[3 * m] += Fcolq / 4; });
  cases.push(FW);
  var sol = frSolve(nodes, elems, fixed, cases);
  // effets : moments et efforts tranchants du chevêtre aux nœuds, N et M des fûts
  function effects(s) {
    var M = new Float64Array(nC), Vl = new Float64Array(nC), Vr = new Float64Array(nC);
    for (var k = 0; k < nC - 1; k++) { var f = s.f[k]; M[k] = -f[2]; M[k + 1] = f[5]; Vr[k] = f[1]; Vl[k + 1] = -f[4]; }
    var col = xc.map(function (_, c) { var f0 = s.f[nC - 1 + 2 * c], f1 = s.f[nC - 1 + 2 * c + 1]; return { Ntop: -f1[3], Nbase: f0[0], Mbase: -f0[2], Mtop: f1[5], V: Math.abs(f0[1]) }; });
    return { M: M, Vl: Vl, Vr: Vr, col: col };
  }
  var U = sol.slice(0, n).map(effects), EG = effects(sol[n]), EW = effects(sol[n + 1]);
  // vecteur d'effets à plat
  function flat(E) { var a = [].concat(Array.from(E.M), Array.from(E.Vl), Array.from(E.Vr)); E.col.forEach(function (c) { a.push(c.Ntop, c.Nbase, c.Mtop, c.Mbase); }); return a; }
  var Uf = U.map(flat), nE = Uf[0].length, Gf = flat(EG), Wf = flat(EW);
  // ---- charges d'exploitation : réaction longitudinale par ligne de charge (lignes d'influence de la réaction sur pile, 2 travées) ----
  function ilR(x) { return x < -L || x > L ? 0 : 1 - Math.abs(x) / L; }
  function convoyR(axles, len, nmax) { var best = 0; for (var nt = 1; nt <= nmax; nt++) { var ax = []; for (var t = 0; t < nt; t++) axles.forEach(function (a) { ax.push({ x: t * len + a.x, P: a.P }); }); var ext = ax[ax.length - 1].x; for (var s = -ext - L; s <= L + 0.01; s += 0.05) { var R = 0; ax.forEach(function (a) { R += a.P * ilR(s + a.x); }); best = Math.max(best, R); } } return best; }
  var RBc = convoyR([{ x: 0, P: 6 }, { x: 4.5, P: 12 }, { x: 6, P: 12 }], 10.5, 2), RBt = convoyR([{ x: 0, P: 16 }, { x: 1.35, P: 16 }], 1e3, 1);
  var RMc = 110 * (1 - 6.10 / (4 * L)), Al2 = 0.23 + 36 / (2 * L + 12);
  var lc0 = D.lc0 + off, lc1 = D.lc1 + off, nv = D.nv, v = D.v;
  var dBc = function (nf) { return D.delta(D.S1bc * nf * D.bcF(nf)); }, dBt = function (nf) { return D.delta(32 * nf * D.bt); }, dMc = D.delta(110);
  // placements -> vecteurs de charges poutres
  function loadsAt(list) { var P = new Float64Array(n); list.forEach(function (l) { var p = brLever(ys, l.y - off); for (var g = 0; g < n; g++) P[g] += l.P * p[g]; }); return P; }
  var pl = { A: [], Bc: [], Bt: [], Mc: [], trG: null, trD: null };
  for (var kk = 1; kk <= nv; kk++) for (var s0 = 0; s0 + kk <= nv; s0++) { var q = D.a1(kk) * D.a2 * Al2 * L, list = []; for (var z = 0; z < 20; z++) list.push({ y: lc0 + s0 * v + (z + 0.5) * kk * v / 20, P: q * kk * v / 20 }); pl.A.push({ P: loadsAt(list), tag: kk + (kk > 1 ? " voies" : " voie") }); }
  for (var nf = 1; nf <= Math.min(nv, 2); nf++) {
    for (var s = lc0; s + 2.5 * nf <= lc1 + 1e-9; s += 0.1) { list = []; for (var f = 0; f < nf; f++) { list.push({ y: s + f * 2.5 + 0.25, P: RBc / 2 * D.bcF(nf) * dBc(nf) }, { y: s + f * 2.5 + 2.25, P: RBc / 2 * D.bcF(nf) * dBc(nf) }); } pl.Bc.push({ P: loadsAt(list), nf: nf, s: s }); }
    for (s = lc0; s + 3 * nf <= lc1 + 1e-9; s += 0.1) { list = []; for (f = 0; f < nf; f++) { list.push({ y: s + f * 3 + 0.5, P: RBt / 2 * D.bt * dBt(nf) }, { y: s + f * 3 + 2.5, P: RBt / 2 * D.bt * dBt(nf) }); } pl.Bt.push({ P: loadsAt(list), nf: nf, s: s }); }
  }
  for (s = lc0; s + 4.30 <= lc1 + 1e-9; s += 0.1) { list = []; [0, 3.3].forEach(function (o) { for (var z = 0; z < 4; z++) list.push({ y: s + o + (z + 0.5) * 0.25, P: RMc * dMc / 8 }); }); pl.Mc.push({ P: loadsAt(list), s: s }); }
  var qtrL = inp.qtr * L; // t/m de largeur de trottoir (2 demi-travées)
  pl.trG = loadsAt([{ y: off + inp.tg / 2, P: qtrL * inp.tg }]); pl.trD = loadsAt([{ y: off + inp.B - inp.td / 2, P: qtrL * inp.td }]);
  function eff(P) { var a = new Float64Array(nE); for (var g = 0; g < n; g++) if (P[g]) { var u = Uf[g]; for (var e = 0; e < nE; e++) a[e] += P[g] * u[e]; } return a; }
  function env(arr) { var mx = new Float64Array(nE).fill(-1e9), mn = new Float64Array(nE).fill(1e9); arr.forEach(function (p) { var a = eff(p.P); for (var e = 0; e < nE; e++) { if (a[e] > mx[e]) mx[e] = a[e]; if (a[e] < mn[e]) mn[e] = a[e]; } }); return { mx: mx, mn: mn }; }
  var EA_ = env(pl.A), EBc = env(pl.Bc), EBt = env(pl.Bt), EMc = env(pl.Mc), TL = eff(pl.trG), TR = eff(pl.trD);
  var civ = { mx: new Float64Array(nE), mn: new Float64Array(nE) };
  for (var e = 0; e < nE; e++) { var t1 = Math.max(0, TL[e]) + Math.max(0, TR[e]), t2 = Math.min(0, TL[e]) + Math.min(0, TR[e]); civ.mx[e] = Math.max(EA_.mx[e], EBc.mx[e], EBt.mx[e], 0) + t1; civ.mn[e] = Math.min(EA_.mn[e], EBc.mn[e], EBt.mn[e], 0) + t2; }
  var mcE = { mx: EMc.mx.map(function (v) { return Math.max(0, v); }), mn: EMc.mn.map(function (v) { return Math.min(0, v); }) };
  var gq = 1.605;
  function comb(st) {
    var mx = new Float64Array(nE), mn = new Float64Array(nE);
    for (var e = 0; e < nE; e++) {
      var G = Gf[e], Gmx = st === "ELU" ? Math.max(1.35 * G, G) : G, Gmn = st === "ELU" ? Math.min(1.35 * G, G) : G;
      var qc = st === "ELU" ? gq : 1.2, qm = st === "ELU" ? 1.35 : 1.0, qw = st === "ELU" ? 1.5 : 1.0;
      mx[e] = Math.max(Gmx + qc * civ.mx[e], Gmx + qm * mcE.mx[e], Gmx + qw * Math.abs(Wf[e]));
      mn[e] = Math.min(Gmn + qc * civ.mn[e], Gmn + qm * mcE.mn[e], Gmn - qw * Math.abs(Wf[e]));
    }
    return { mx: mx, mn: mn };
  }
  var CE = { ELS: comb("ELS"), ELU: comb("ELU") };
  function sl(a, from, len) { return Array.from(a.slice(from, from + len)); }
  var ch = { xs: xsC, xc: xc, gx: gx };
  ["ELS", "ELU"].forEach(function (st) { ch[st] = { Mmx: sl(CE[st].mx, 0, nC), Mmn: sl(CE[st].mn, 0, nC), Vlmx: sl(CE[st].mx, nC, nC), Vlmn: sl(CE[st].mn, nC, nC), Vrmx: sl(CE[st].mx, 2 * nC, nC), Vrmn: sl(CE[st].mn, 2 * nC, nC) }; });
  ["ELS", "ELU"].forEach(function (st) { var E = ch[st]; E.Msup = -Math.min.apply(null, E.Mmn); E.Mtr = Math.max.apply(null, E.Mmx); E.V = Math.max(Math.max.apply(null, E.Vlmx.map(Math.abs)), Math.max.apply(null, E.Vlmn.map(Math.abs)), Math.max.apply(null, E.Vrmx.map(Math.abs)), Math.max.apply(null, E.Vrmn.map(Math.abs))); });
  // ---- ferraillage du chevêtre ----
  var cov = inp.cov, chS = brRectDesign(ch.ELU.Msup, ch.ELS.Msup, inp.bch, inp.hch, cov, fc, fe, ssL, [20, 25, 32]), chT = brRectDesign(ch.ELU.Mtr, ch.ELS.Mtr, inp.bch, inp.hch, cov, fc, fe, ssL, [20, 25, 32]);
  var dch = Math.min(chS ? chS.d : inp.hch - 0.08, chT ? chT.d : inp.hch - 0.08), tauC = ch.ELU.V * PG / (inp.bch * dch), legs = inp.bch >= 1.0 ? 4 : 2, AtC = legs * brBarA(10) * 1e-4;
  var needC = Math.max(0, tauC - 0.3 * ft) * inp.bch / (0.9 * fe / 1.15), stC = Math.min(needC > 0 ? AtC / needC : 1, AtC * fe / (0.4 * inp.bch), 0.9 * dch, 0.40), stOpts = [0.10, 0.125, 0.15, 0.20, 0.25, 0.30], stCh = stOpts[0]; stOpts.forEach(function (o) { if (o <= stC + 1e-9) stCh = o; });
  var skinA = 3 * inp.hch, skinN = Math.max(2, Math.ceil(skinA / brBarA(12) - 1e-9));
  var chev = { sup: chS, tr: chT, tau: tauC, tlim: Math.min(0.15 * fc / 1.5, 4), legs: legs, st: stCh, AtSt: AtC / stCh * 1e4, AtMin: 0.4 * inp.bch / fe * 1e4, skinA: skinA, skinN: skinN };
  chev.ok = !!chS && !!chT && tauC <= chev.tlim;
  // ---- fûts ----
  var wc0 = 2.5 * Acol * inp.Hc, off3 = 3 * nC, colRes = xc.map(function (_, c) {
    var b = off3 + 4 * c; function g4(E, k) { return { mx: E.mx[b + k], mn: E.mn[b + k] }; }
    return { NtopG: Gf[b], NbaseG: Gf[b + 1] + 2.5 * Acol * inp.Hc, civ: { Ntop: g4(civ, 0), Nbase: g4(civ, 1), Mtop: g4(civ, 2), Mbase: g4(civ, 3) }, mc: { Ntop: g4(mcE, 0), Mtop: g4(mcE, 2), Mbase: g4(mcE, 3) }, MG: { top: Gf[b + 2], base: Gf[b + 3] }, W: { N: Wf[b + 1], top: Wf[b + 2], base: Wf[b + 3] },
      ELS: { Ntop: { mx: CE.ELS.mx[b], mn: CE.ELS.mn[b] }, Nbase: { mx: CE.ELS.mx[b + 1] + wc0, mn: CE.ELS.mn[b + 1] + wc0 } }, ELU: { Ntop: { mx: CE.ELU.mx[b], mn: CE.ELU.mn[b] }, Nbase: { mx: CE.ELU.mx[b + 1] + 1.35 * wc0, mn: CE.ELU.mn[b + 1] + wc0 }, Mtop: { mx: CE.ELU.mx[b + 2], mn: CE.ELU.mn[b + 2] }, Mbase: { mx: CE.ELU.mx[b + 3], mn: CE.ELU.mn[b + 3] } } };
  });
  var wcol = 2.5 * Acol * inp.Hc, arm = inp.Hc + inp.hch + inp.hb, Hb = inp.Hfr / inp.nc, l0 = 2 * arm, ic = inp.Dc / 4, lam = l0 / ic;
  var fcd = 0.85 * fc / 1.5, fyd = fe / 1.15;
  // cas de calcul ELU (par fût, on retient le plus défavorable des fûts)
  var cases2 = [];
  colRes.forEach(function (r, c) {
    var MtB = function (fG, q, M) { return fG * r.MG.base + q * M; };
    cases2.push({ k: "civ", c: c, N: 1.35 * r.NtopG + gq * r.civ.Ntop.mx, Nb: 1.35 * r.NbaseG + gq * r.civ.Nbase.mx + 1.35 * 0, Ml: gq * Hb * arm, Mt: Math.max(Math.abs(1.35 * r.MG.base + gq * r.civ.Mbase.mx), Math.abs(1.35 * r.MG.base + gq * r.civ.Mbase.mn)) });
    cases2.push({ k: "Nmin", c: c, N: r.NtopG, Nb: r.NbaseG, Ml: gq * Hb * arm, Mt: Math.abs(r.MG.base) });
    cases2.push({ k: "mc", c: c, N: 1.35 * (r.NtopG + r.mc.Ntop.mx), Nb: 0, Ml: 0, Mt: Math.max(Math.abs(1.35 * (r.MG.base + r.mc.Mbase.mx)), Math.abs(1.35 * (r.MG.base + r.mc.Mbase.mn))) });
    cases2.push({ k: "vent", c: c, N: 1.35 * r.NtopG + 1.5 * Math.abs(r.W.N), Nb: 0, Ml: 0, Mt: Math.abs(1.35 * r.MG.base) + 1.5 * Math.abs(r.W.base) });
  });
  var rs0 = function (phi) { return inp.Dc / 2 - cov - (phi >= 32 ? 0.012 : 0.010) - phi / 2000; };
  function secondOrder(cs, nb, phi) {
    var NEd = cs.N * PG, As = nb * brBarA(phi) * 1e-4, Ac = Acol, rs = rs0(phi), om = As * fyd / (Ac * fcd), nn = NEd / (Ac * fcd);
    var Kr = Math.min(1, Math.max(0, (1 + om - nn) / (1 + om - 0.4))), beta = 0.35 + fc / 200 - lam / 150, Kphi = Math.max(1, 1 + beta * inp.phief);
    var d = inp.Dc / 2 + rs / Math.SQRT2, r0 = fyd / 200000 / (0.45 * d), e2 = Kr * Kphi * r0 * l0 * l0 / 10, ei = l0 / 400;
    var Ml = cs.Ml * PG, M0 = Math.hypot(Ml, cs.Mt * PG), MEd = Math.hypot(Ml + NEd * (ei + e2), cs.Mt * PG);
    MEd = Math.max(MEd, NEd * Math.max(0.02, inp.Dc / 30));
    var NR = brCircNM(inp.Dc, nb, phi, rs, fc, fe, NEd);
    return { NEd: NEd, M0: M0, ei: ei, e2: e2, Kr: Kr, Kphi: Kphi, d: d, MEd: MEd, MRd: NR.MRd, ratio: MEd / NR.MRd, om: om };
  }
  var perim = Math.PI * 2 * rs0(25), nminC = Math.max(6, Math.ceil(perim / 0.20)); if (nminC % 2) nminC++;
  var colD = null;
  [25, 20, 32].some(function (phi) {
    var per = Math.PI * 2 * rs0(phi);
    for (var nb = nminC; nb <= 60; nb += 2) {
      if (per / nb < 0.10) break; var As = nb * brBarA(phi) * 1e-4; if (As < Math.max(0.002 * Acol, 0.10 * Math.max.apply(null, cases2.map(function (c) { return c.N; })) * PG / fyd)) continue;
      var worst = null; cases2.forEach(function (cs) { var r = secondOrder(cs, nb, phi); r.cs = cs; if (!worst || r.ratio > worst.ratio) worst = r; });
      if (worst.ratio <= 1) { colD = { phi: phi, nb: nb, As: As, worst: worst, all: cases2.map(function (cs) { var r = secondOrder(cs, nb, phi); r.cs = cs; return r; }) }; return true; }
    }
    return false;
  });
  var phit = colD && colD.phi >= 32 ? 12 : 10, zone = Math.max(inp.Dc, inp.Hc / 6), lsCol = colD ? colD.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft) : 0;
  var Vcol = Math.max.apply(null, colRes.map(function (r) { return Math.abs(r.W.N) * 0; })) + gq * Hb, tauCol = Vcol * PG / (0.9 * inp.Dc * inp.Dc * 0.8);
  var nCerces = Math.ceil(2 * zone / 0.15) + Math.ceil(Math.max(0, inp.Hc - 2 * zone) / 0.20) + 1;
  var col = { l0: l0, lam: lam, arm: arm, Hb: Hb, wcol: wcol, res: colRes, d: colD, phit: phit, zone: zone, st1: 0.15, st2: 0.20, nCerces: nCerces, ls: lsCol, V: Vcol, tau: tauCol, ok: !!colD };
  // ---- semelle ----
  var Wsem = 2.5 * inp.Bs * inp.Ls * inp.hs, Wsol = 1.8 * inp.hr * (inp.Bs * inp.Ls - inp.nc * Acol);
  var NGtot = RG.reduce(function (a, b) { return a + b; }, 0) + wch * inp.Lch + inp.nc * wcol, NGb = NGtot + Wsem + Wsol;
  var armB = arm + inp.hs, cx0 = inp.Lch / 2;
  // placements : charge totale et moment transversal par rapport à l'axe de la semelle
  function totals(P) { var N = 0, M = 0; for (var g = 0; g < n; g++) { N += P[g]; M += P[g] * (gx[g] - cx0); } return { N: N, M: M }; }
  var trT = totals(pl.trG), trD2 = totals(pl.trD), qcases = [];
  ["A", "Bc", "Bt"].forEach(function (k) { pl[k].forEach(function (p) { var t = totals(p.P); [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (tt) { qcases.push({ k: "civ", sys: k, N: t.N + tt[0] * trT.N + tt[1] * trD2.N, M: t.M + tt[0] * trT.M + tt[1] * trD2.M, br: k === "Bt" ? 0 : 1 }); }); }); });
  pl.Mc.forEach(function (p) { var t = totals(p.P); qcases.push({ k: "mc", sys: "Mc120", N: t.N, M: t.M, br: 0 }); });
  var MGt = 0; RG.forEach(function (R, g) { MGt += R * (gx[g] - cx0); });
  var Wt = Fdeck * (armB + inp.hb * 0 + hexp / 2) + Fch * (inp.Hc + inp.hs + inp.hch / 2) + Fcolq * (inp.hs + inp.Hc / 2), WH = Fdeck + Fch + Fcolq;
  var semCases = [];
  function addCase(st, k, N, ML, MT, H, tag) { semCases.push({ st: st, k: k, N: N, ML: ML, MT: MT, H: H, tag: tag }); }
  qcases.forEach(function (q) {
    var fq = q.k === "civ" ? 1.2 : 1.0, fu = q.k === "civ" ? gq : 1.35;
    addCase("ELS", q.k, NGb + fq * q.N, fq * q.br * inp.Hfr * armB, MGt + fq * q.M, fq * q.br * inp.Hfr, q.sys);
    addCase("ELU", q.k, 1.35 * NGb + fu * q.N, fu * q.br * inp.Hfr * armB, 1.35 * MGt + fu * q.M, fu * q.br * inp.Hfr, q.sys);
  });
  addCase("ELS", "vent", NGb, 0, MGt + Wt, WH, "vent"); addCase("ELU", "vent", 1.35 * NGb, 0, 1.35 * MGt + 1.5 * Wt, 1.5 * WH, "vent");
  function soil(cs) {
    var eL = cs.ML / cs.N, eT = Math.abs(cs.MT) / cs.N, A = inp.Bs * inp.Ls;
    var smax = cs.N / A * (1 + 6 * eL / inp.Bs + 6 * eT / inp.Ls), smin = cs.N / A * (1 - 6 * eL / inp.Bs - 6 * eT / inp.Ls);
    var Bp = inp.Bs - 2 * eL, Lp = inp.Ls - 2 * eT, qm = cs.N / (Bp * Lp);
    return { eL: eL, eT: eT, smax: smax * PG, smin: smin * PG, Bp: Bp, Lp: Lp, qm: qm * PG };
  }
  var worstELS = null, worstELU = null, worstUp = null;
  semCases.forEach(function (cs) { var s = soil(cs); cs.s = s; if (cs.st === "ELS") { if (!worstELS || s.smax > worstELS.s.smax) worstELS = cs; if (!worstUp || s.smin < worstUp.s.smin) worstUp = cs; } else { if (!worstELU || s.qm > worstELU.s.qm) worstELU = cs; } });
  var renv = (NGb * inp.Bs / 2) / (inp.Hfr * armB), gliss = NGb * inp.tand / inp.Hfr;
  // flexion : sens B (console au nu à 0,35 D) et sens L (poutre continue sur les fûts)
  var dS = inp.hs - cov - 0.02;
  // pression de bande dans le sens B (excentricité longitudinale seule) : ELU Meyerhof, ELS trapèze
  var qbU = 0, qbS = 0; semCases.forEach(function (cs) { var eL = cs.ML / cs.N; if (cs.st === "ELU") qbU = Math.max(qbU, cs.N / ((inp.Bs - 2 * eL) * inp.Ls)); else qbS = Math.max(qbS, cs.N / (inp.Bs * inp.Ls) * (1 + 6 * eL / inp.Bs)); });
  var qnetU = qbU - 1.35 * (2.5 * inp.hs + 1.8 * inp.hr), qnetS = qbS - (2.5 * inp.hs + 1.8 * inp.hr);
  var lcons = inp.Bs / 2 - 0.35 * inp.Dc, MuB = qnetU * lcons * lcons / 2, MsB = qnetS * lcons * lcons / 2, VuB = Math.max(0, qnetU * (lcons - dS));
  // sens L : réaction nette moyenne (N / Ls) répartie, appuis aux fûts
  var nodesL = [], xsL = []; for (t = 0; t <= inp.Ls + 1e-9; t += 0.05) xsL.push(Math.round(t * 1000) / 1000);
  var xcs = xc.map(function (x) { return x - cx0 + inp.Ls / 2; }); xcs.forEach(function (x) { xsL.push(x); }); xsL.sort(function (a, b) { return a - b; }); var xL = []; xsL.forEach(function (p) { if (!xL.length || p - xL[xL.length - 1] > 1e-4) xL.push(p); });
  xL.forEach(function (x) { nodesL.push({ x: x, y: 0 }); });
  var elL = []; for (k = 0; k < xL.length - 1; k++) elL.push({ i: k, j: k + 1, EA: 1e6, EI: 1e4 });
  var fixL = [[0, 0]]; xcs.forEach(function (x) { xL.forEach(function (p, k) { if (Math.abs(p - x) < 1e-4) fixL.push([k, 1]); }); });
  var FU = new Float64Array(3 * xL.length), FS = new Float64Array(3 * xL.length), pu = (worstELU.N - 1.35 * (Wsem + Wsol)) / inp.Ls, ps = (worstELS.N - (Wsem + Wsol)) / inp.Ls;
  for (k = 0; k < xL.length - 1; k++) { var lk2 = xL[k + 1] - xL[k]; FU[3 * k + 1] += pu * lk2 / 2; FU[3 * (k + 1) + 1] += pu * lk2 / 2; FS[3 * k + 1] += ps * lk2 / 2; FS[3 * (k + 1) + 1] += ps * lk2 / 2; }
  var sL = frSolve(nodesL, elL, fixL, [FU, FS]);
  function mm(s) { var mx = 0, mn = 0; s.f.forEach(function (f) { mx = Math.max(mx, -f[2], f[5]); mn = Math.min(mn, -f[2], f[5]); }); return { mx: mx, mn: mn }; }
  var mU = mm(sL[0]), mS = mm(sL[1]); // mx : fibre inf. tendue (au droit des fûts, réaction vers le haut) -> ici signe : charge vers le haut
  var MuLbot = Math.max(-mU.mn, 0) / inp.Bs, MuLtop = Math.max(mU.mx, 0) / inp.Bs, MsLbot = Math.max(-mS.mn, 0) / inp.Bs, MsLtop = Math.max(mS.mx, 0) / inp.Bs;
  function asReq(Mu) { var mu = Mu * PG / (dS * dS * fcd), al = 1.25 * (1 - Math.sqrt(1 - 2 * mu)); return Mu * PG / (dS * (1 - 0.4 * al) * fyd) * 1e4; }
  var AminS = 0.23 * dS * ft / fe * 1e4, AuB = asReq(MuB), AuLb = asReq(MuLbot), AuLt = asReq(MuLtop);
  var bielle = colRes.map(function (r) { return (1.35 * r.NbaseG + gq * r.civ.Nbase.mx) * (inp.Bs - inp.Dc) / (8 * dS) * PG / fyd * 1e4; });
  var barsB = brSlabBars(AuB, AminS, MsB, inp.hs, dS, fc, ssL, [16, 20, 25, 32], [0.20, 0.15]);
  var barsLb = brSlabBars(AuLb, AminS, MsLbot, inp.hs, dS, fc, ssL, [16, 20, 25, 32], [0.20, 0.15]);
  var botPhi = Math.max(barsB.phi, barsLb.phi), botE = Math.min(barsB.e, barsLb.e); // nappe inférieure identique dans les 2 sens
  var bot = brSlabBars(Math.max(AuB, AuLb), AminS, Math.max(MsB, MsLbot), inp.hs, dS, fc, ssL, [botPhi, 20, 25, 32].filter(function (v, i, a) { return a.indexOf(v) === i && v >= botPhi; }), [0.20, 0.15]);
  var topL = brSlabBars(AuLt, AminS, MsLtop, inp.hs, dS - 0.02, fc, ssL, [12, 14, 16, 20, 25], [0.20, 0.15]);
  var topT = brSlabBars(Math.max(topL.A / 4, 0), 0, 0, inp.hs, dS, fc, ssL, [12], [0.20]);
  var tauS = VuB * PG / dS, skinS = 3 * inp.hs, skinSN = Math.max(2, Math.ceil(skinS / brBarA(12) - 1e-9));
  var nChaises = Math.ceil(inp.Bs * inp.Ls);
  var sem = { Wsem: Wsem, Wsol: Wsol, NGtot: NGtot, NGb: NGb, armB: armB, ELS: worstELS, ELU: worstELU, up: worstUp, renv: renv, gliss: gliss, dS: dS, lcons: lcons, MuB: MuB, MsB: MsB, VuB: VuB, tau: tauS, tlim: 0.07 * fc / 1.5,
    MuLbot: MuLbot, MuLtop: MuLtop, MsLbot: MsLbot, MsLtop: MsLtop, AuB: AuB, AuLb: AuLb, AuLt: AuLt, Amin: AminS, bielle: Math.max.apply(null, bielle), bot: bot, topL: topL, topT: topT, skinA: skinS, skinN: skinSN, nChaises: nChaises, qnetU: qnetU, qnetS: qnetS };
  sem.ok = worstELS.s.smax <= inp.qels + 1e-9 && worstUp.s.smin >= -1e-9 && worstELU.s.qm <= inp.qelu + 1e-9 && renv >= 1.5 && gliss >= 1.5 && tauS <= sem.tlim && !!bot && !!topL;
  var reac = { RG: RG, RBc: RBc, RBt: RBt, RMc: RMc, Al2: Al2, dBc1: dBc(1), dBc2: nv >= 2 ? dBc(2) : null, dMc: dMc, dBt: dBt(1), wch: wch, Fdeck: Fdeck, Fch: Fch, Fcol: Fcolq, hexp: hexp, ssL: ssL, Qmax: Math.max.apply(null, qcases.map(function (q) { return q.N; })) };
  return { reac: reac, ch: ch, chev: chev, col: col, sem: sem, ok: chev.ok && col.ok && sem.ok, off: off };
}
function brComputeAll(inp) {
  var r = brCompute(inp);
  if (inp.pile) r.pile = brPile(Object.assign({}, inp, inp.pile), r.D);
  if (inp.a) r.abut = brAbut(inp, r.D, r.gov);
  return r;
}

// ===================== CULÉE, MURS EN RETOUR, SOMMIER, DALLE DE TRANSITION =====================
function brAbut(inp, D, gov) {
  // inp: deck inputs + a : { Lc, B, hs, lp, ev, hv, bsom, hsom, hgg, egg, gam (t/m3), phi (deg), q (t/m2), qels, qelu, tand, Hfr (t), cov,
  //                          ew, Lw1 (en tête), Lw0 (en pied), zw (hauteur à longueur constante), Ld, bd, ed, hrd, Lcal, ap (plaque) }
  var a = inp.a, L = inp.L, fc = inp.fc, fe = inp.fe, ft = 0.6 + 0.06 * fc, ssL = brSigmaLim(fe, ft, inp.fiss), fsu = fe / 1.15, fbu = 0.85 * fc / 1.5, gq = 1.605;
  var Ka = Math.pow(Math.tan(Math.PI / 4 - a.phi * Math.PI / 360), 2), g = a.gam, q = a.q, gc = 2.5, cov = a.cov;
  var hw = a.hv + a.hsom + a.hgg, H = a.hs + hw, tal = a.B - a.lp - a.ev, xv0 = a.lp, xv1 = a.lp + a.ev;
  // --- charges du tablier sur la culée (une demi-travée) ---
  var GT = D.girders.reduce(function (s, r) { return s + r.g; }, 0) * L / 2;
  function ilA(x) { return x < 0 || x > L ? 0 : 1 - x / L; }
  function convoyA(axles, len, nmax) { var best = 0; for (var nt = 1; nt <= nmax; nt++) { var ax = []; for (var t = 0; t < nt; t++) axles.forEach(function (b) { ax.push({ x: t * len + b.x, P: b.P }); }); for (var s = -ax[ax.length - 1].x; s <= L; s += 0.05) { var R = 0; ax.forEach(function (b) { R += b.P * ilA(s + b.x); }); best = Math.max(best, R); } } return best; }
  var RBc = convoyA([{ x: 0, P: 6 }, { x: 4.5, P: 12 }, { x: 6, P: 12 }], 10.5, 2), RBt = convoyA([{ x: 0, P: 16 }, { x: 1.35, P: 16 }], 1e3, 1);
  var nf = Math.min(D.nv, 2), lc = D.lc1 - D.lc0, AlA = 0.23 + 36 / (L + 12);
  var QA = D.a1(D.nv) * D.a2 * AlA * lc * L / 2, QBc = RBc * nf * D.bcF(nf) * D.delta(D.S1bc * nf * D.bcF(nf)), QBt = RBt * nf * D.bt * D.delta(32 * nf * D.bt);
  var QMc = 110 * (1 - 6.10 / (2 * L)) * D.delta(110), Qtr = inp.qtr * (inp.tg + inp.td) * L / 2;
  var Qciv = Math.max(QA, QBc, QBt) + Qtr, Qd = { A: QA, Bc: QBc, Bt: QBt, Mc: QMc, tr: Qtr, civ: Qciv };
  var Vu = gov.V0.ELU; // réaction ELU d'une poutre (t)
  // --- par mètre de culée ---
  var gT = GT / a.Lc, qC = Qciv / a.Lc, qM = QMc / a.Lc, hb = a.Hfr / a.Lc;
  var xd = xv1 - a.bsom / 2, armBr = a.hs + a.hv + a.hsom; // point d'application du tablier, bras du freinage
  var W = [ // poids propres par m : { P, x }
    { k: "sem", P: gc * a.B * a.hs, x: a.B / 2 }, { k: "voile", P: gc * a.ev * a.hv, x: (xv0 + xv1) / 2 },
    { k: "som", P: gc * a.bsom * a.hsom, x: xv1 - a.bsom / 2 }, { k: "gg", P: gc * a.egg * a.hgg, x: xv1 - a.egg / 2 },
    { k: "sol", P: g * hw * tal, x: xv1 + tal / 2 }];
  var Wsum = W.reduce(function (s, w) { return s + w.P; }, 0), MWtoe = W.reduce(function (s, w) { return s + w.P * w.x; }, 0);
  var Pa = Ka * g * H * H / 2, Pq = Ka * q * H; // poussées sur le plan vertical du talon
  function caseRes(fG, fGd, fP, fV, withQ, withSur, mc) {
    var N = fG * Wsum + fGd * gT + (withQ ? fV * (mc ? qM : qC) : 0) + (withSur ? fV * q * tal : 0) * 0;
    var Mst = fG * MWtoe + fGd * gT * xd + (withQ ? fV * (mc ? qM : qC) * xd : 0);
    var Hh = fP * Pa + (withSur ? fV * Pq : 0) + (withQ && !mc ? fV * hb : 0);
    var Mr = fP * Pa * H / 3 + (withSur ? fV * Pq * H / 2 : 0) + (withQ && !mc ? fV * hb * armBr : 0);
    var xr = (Mst - Mr) / N, e = a.B / 2 - xr, smax, smin;
    if (Math.abs(e) <= a.B / 6) { smax = N / a.B * (1 + 6 * Math.abs(e) / a.B); smin = N / a.B * (1 - 6 * Math.abs(e) / a.B); } else { smax = 2 * N / (3 * Math.min(xr, a.B - xr)); smin = 0; }
    return { N: N, H: Hh, Mst: Mst, Mr: Mr, xr: xr, e: e, smax: smax * PG, smin: smin * PG, sToe: e >= 0 ? smax : smin, sHeel: e >= 0 ? smin : smax };
  }
  var stab = {
    ELS: [caseRes(1, 1, 1, 1.2, true, true, false), caseRes(1, 1, 1, 1.0, true, true, true), caseRes(1, 1, 1, 1.2, false, true, false)],
    ELU: [caseRes(1.35, 1.35, 1.35, gq, true, true, false), caseRes(1.35, 1.35, 1.35, 1.35, true, true, true), caseRes(1.0, 1.0, 1.35, gq, false, true, false), caseRes(1.35, 1.35, 1.35, gq, false, true, false)]
  };
  function worst(arr) { return arr.reduce(function (b, c) { return c.smax > b.smax ? c : b; }); }
  var sELS = worst(stab.ELS), sELU = worst(stab.ELU);
  var MstG = MWtoe + gT * xd, MrG = Pa * H / 3 + Pq * H / 2 + hb * armBr, renv = MstG / MrG, gliss = (Wsum + gT) * a.tand / (Pa + Pq + hb);
  // --- voile : console encastrée sur la semelle ---
  function Mv(z, st) { var s = hw - z, MP = Ka * g * s * s * s / 6, Mq = Ka * q * s * s / 2, Mb = hb * Math.max(0, a.hv + a.hsom - z); return st === "ELU" ? 1.35 * MP + gq * (Mq + Mb) : MP + 1.2 * (Mq + Mb); }
  function Vv(z, st) { var s = hw - z, VP = Ka * g * s * s / 2, Vq = Ka * q * s; return st === "ELU" ? 1.35 * VP + gq * (Vq + hb) : VP + 1.2 * (Vq + hb); }
  var dV = a.ev - cov - 0.016, AminV = 0.23 * dV * ft / fe * 1e4;
  function asReq(Mu, d) { var mu = Mu * PG / (d * d * fbu), al = 1.25 * (1 - Math.sqrt(1 - 2 * Math.min(mu, 0.39))); return Mu * PG / (d * (1 - 0.4 * al) * fsu) * 1e4; }
  var MuV = Mv(0, "ELU"), MsV = Mv(0, "ELS"), AuV = asReq(MuV, dV);
  var voileB = brSlabBars(AuV, AminV, MsV, a.ev, dV, fc, ssL, [20, 25, 32], [0.20, 0.15, 0.10]);
  var vStop = null;
  if (voileB && voileB.e <= 0.10 + 1e-9) {
    var halfA = voileB.A / 2, lsV = voileB.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft);
    var zst = 0; for (var z = 0; z <= hw; z += 0.05) { var s1 = brElsT(Mv(z, "ELS") * PG, halfA * 1e-4, 1, 1, a.ev, dV); if (asReq(Mv(z, "ELU"), dV) <= halfA && s1.ss <= ssL) { zst = z; break; } }
    vStop = { z: zst, ls: lsV, zStop: Math.ceil((zst + lsV) * 2) / 2, eAbove: voileB.e * 2 };
  }
  var tauV = Vv(0, "ELU") * PG / dV;
  var frontV = brSlabBars(0.0012 * a.ev * 1e4, 0, 0, a.ev, dV, fc, ssL, [12, 14, 16, 20], [0.20, 0.15]), horV = brSlabBars(0.0015 * a.ev * 1e4, 0, 0, a.ev, dV, fc, ssL, [12, 14, 16, 20], [0.20, 0.15]);
  var voile = { Mu: MuV, Ms: MsV, Vu: Vv(0, "ELU"), d: dV, Au: AuV, Amin: AminV, bars: voileB, stop: vStop, tau: tauV, front: frontV, hor: horV, ls: voileB ? voileB.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft) : 0 };
  // --- semelle : patin et talon (pressions linéaires du cas déterminant) ---
  function sig(cs, x) { var N = cs.N, xr = cs.xr, e = a.B / 2 - xr; if (Math.abs(e) <= a.B / 6) { return N / a.B * (1 + 12 * e * (a.B / 2 - x) / (a.B * a.B)); } if (e > 0) { var l = 3 * xr; return x < l ? 2 * N / l * (1 - x / l) : 0; } var l2 = 3 * (a.B - xr); return a.B - x < l2 ? 2 * N / l2 * (1 - (a.B - x) / l2) : 0; }
  function patinM(cs, fG) { var M = 0, n = 100, dx = a.lp / n; for (var i = 0; i < n; i++) { var x = (i + 0.5) * dx; M += (sig(cs, x) - fG * gc * a.hs) * (a.lp - x) * dx; } return M; }
  function talonM(cs, fG, fV) { var M = 0, n = 100, dx = tal / n; for (var i = 0; i < n; i++) { var x = xv1 + (i + 0.5) * dx; M += (fG * (gc * a.hs + g * hw) + fV * q - sig(cs, x)) * (x - xv1) * dx; } return M; }
  var MuP = Math.max.apply(null, stab.ELU.map(function (c) { return patinM(c, 1.0); })), MsP = Math.max.apply(null, stab.ELS.map(function (c) { return patinM(c, 1.0); }));
  var MuT = Math.max.apply(null, stab.ELU.map(function (c) { return talonM(c, 1.35, gq); })), MsT = Math.max.apply(null, stab.ELS.map(function (c) { return talonM(c, 1, 1.2); }));
  var VuP = 0; stab.ELU.forEach(function (c) { var V = 0, n = 100, xe = a.lp - (a.hs - cov), dx = xe / n; for (var i = 0; i < n; i++) V += (sig(c, (i + 0.5) * dx) - gc * a.hs) * dx; VuP = Math.max(VuP, V); });
  var dS = a.hs - cov - 0.02, AminS = 0.23 * dS * ft / fe * 1e4;
  var patB = brSlabBars(asReq(Math.max(0, MuP), dS), AminS, Math.max(0, MsP), a.hs, dS, fc, ssL, [16, 20, 25, 32], [0.20, 0.15]);
  var talB = brSlabBars(asReq(Math.max(0, MuT), dS), AminS, Math.max(0, MsT), a.hs, dS, fc, ssL, [16, 20, 25, 32], [0.20, 0.15]);
  var sem = { MuP: MuP, MsP: MsP, MuT: MuT, MsT: MsT, AuP: asReq(Math.max(0, MuP), dS), AuT: asReq(Math.max(0, MuT), dS), Amin: AminS, pat: patB, tal: talB, d: dS, VuP: VuP, tau: VuP * PG / dS, tlim: 0.07 * fc / 1.5,
    skinN: Math.max(2, Math.ceil(3 * a.hs / brBarA(12) - 1e-9)), nCh: Math.ceil(a.B * a.Lc), long: brSlabBars(Math.max(patB ? patB.A : 0, talB ? talB.A : 0) / 4, 0, 0, a.hs, dS, fc, ssL, [12, 14, 16], [0.20, 0.15]) };
  // --- garde-grève : poussée + roue Bc (diffusion 45°) + freinage d'une roue ---
  var hg = a.hgg, Mt = Ka * g * hg * hg * hg / 6, Mbc = 0; (function () { var n = 60, dz = hg / n, P = 6 * D.bcF(1); for (var i = 0; i < n; i++) { var z = (i + 0.5) * dz, w = 0.25 + 2 * z, f = Ka * P / (w * w) * Math.min(1, w); Mbc += f * (hg - z) * dz; } })();
  var Mf = 6 * hg / (0.25 + 2 * hg), MuG = 1.35 * Mt + gq * (Mbc + Mf), MsG = Mt + 1.2 * (Mbc + Mf), dG = a.egg - cov - 0.008;
  var ggB = brSlabBars(asReq(MuG, dG), 0.23 * dG * ft / fe * 1e4, MsG, a.egg, dG, fc, ssL, [12, 14, 16, 20], [0.20, 0.15, 0.10]);
  var gg = { Mt: Mt, Mbc: Mbc, Mf: Mf, Mu: MuG, Ms: MsG, Au: asReq(MuG, dG), bars: ggB, ls: ggB ? ggB.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft) : 0 };
  // --- sommier et frettage ---
  var nS = Math.max(2, Math.ceil((a.bsom - 2 * cov) / 0.25) + 1), AtMin = 0.4 * a.bsom / fe * 1e4, stS = 0.20, legsS = a.bsom >= 1.0 ? 4 : 2, phS = 10;
  if (legsS * brBarA(10) / stS < AtMin) phS = 12;
  var sigP = Vu * PG / (a.ap * a.ap), bF = Math.min(inp.e, a.bsom, 2 * a.ap), Ffr = 0.25 * Vu * (1 - a.ap / bF), AsF = Ffr * PG / fsu * 1e4;
  var som = { nS: nS, phi: 16, AtMin: AtMin, legs: legsS, phiSt: phS, st: stS, At: legsS * brBarA(phS) / stS, skinN: Math.max(2, Math.ceil(3 * a.hsom / brBarA(12) - 1e-9)), Vu: Vu, sigP: sigP, fcd: 0.85 * fc / 1.5, bF: bF, F: Ffr, AsF: AsF, AsFp: 4 * 2 * brBarA(10), nCages: inp.n };
  // --- murs en retour : console encastrée sur le voile (flexion horizontale : poussée totale ; flexion verticale : 50 %) ---
  function Lw(zb) { return zb <= a.zw ? a.Lw0 : a.Lw0 + (zb - a.zw) / (hw - a.zw) * (a.Lw1 - a.Lw0); } // zb : hauteur au-dessus de la semelle
  var MhU = 0, MhS = 0, zMh = 0, VhU = 0;
  for (var zz = 0; zz <= hw + 1e-9; zz += 0.05) { var dep = hw - zz, l = Lw(zz), pU = Ka * (1.35 * g * dep + gq * q), pS = Ka * (g * dep + 1.2 * q); if (pU * l * l / 2 > MhU) { MhU = pU * l * l / 2; MhS = pS * l * l / 2; zMh = zz; } VhU = Math.max(VhU, pU * l); }
  var MvU = 0.5 * (1.35 * Ka * g * hw * hw * hw / 6 + gq * Ka * q * hw * hw / 2), MvS = 0.5 * (Ka * g * hw * hw * hw / 6 + 1.2 * Ka * q * hw * hw / 2), VvU = 0.5 * (1.35 * Ka * g * hw * hw / 2 + gq * Ka * q * hw);
  var dW = a.ew - cov - 0.016, AminW = 0.23 * dW * ft / fe * 1e4;
  var wH = brSlabBars(asReq(MhU, dW), AminW, MhS, a.ew, dW, fc, ssL, [14, 16, 20, 25], [0.15]), wV = brSlabBars(asReq(MvU, dW), AminW, MvS, a.ew, dW, fc, ssL, [16, 20, 25, 32], [0.20, 0.15, 0.10]);
  var zVhalf = 0; if (wV) { for (zz = 0; zz <= hw; zz += 0.05) { var s3 = hw - zz, mU = 0.5 * (1.35 * Ka * g * s3 * s3 * s3 / 6 + gq * Ka * q * s3 * s3 / 2), mS = 0.5 * (Ka * g * s3 * s3 * s3 / 6 + 1.2 * Ka * q * s3 * s3 / 2); if (asReq(mU, dW) <= wV.A / 2 && brElsT(mS * PG, wV.A / 2 * 1e-4, 1, 1, a.ew, dW).ss <= ssL) { zVhalf = zz; break; } } }
  // poids propre : traction du chaînage en tête
  var Ww = 0, Sx = 0; for (zz = 0; zz < hw; zz += 0.05) { var l2 = Lw(zz + 0.025); Ww += gc * a.ew * l2 * 0.05; Sx += gc * a.ew * l2 * 0.05 * l2 / 2; }
  var xg = Sx / Ww, Tch = 1.35 * Ww * xg / (0.9 * hw), AsCh = Tch * PG / fsu * 1e4, nCh = Math.max(4, Math.ceil(AsCh / brBarA(16) - 1e-9));
  var wing = { MhU: MhU, MhS: MhS, zMh: zMh, MvU: MvU, MvS: MvS, AuH: asReq(MhU, dW), AuV: asReq(MvU, dW), Amin: AminW, hB: wH, vB: wV, zVhalf: Math.ceil((zVhalf + (wV ? wV.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft) : 0)) * 2) / 2, tau: Math.max(VhU, VvU) * PG / dW, W: Ww, xg: xg, T: Tch, AsCh: AsCh, nCh: nCh, lsH: wH ? wH.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft) : 0, lsV: wV ? wV.phi / 1000 * fe / (4 * 0.6 * 2.25 * ft) : 0 };
  // --- dalle de transition (poutre simple de portée Lcal, par m) ---
  var gd = gc * a.ed + 2.2 * a.hrd, Mg = gd * a.Lcal * a.Lcal / 8, hdf = a.hrd + a.ed / 2, dyn = 1.25;
  // charges ponctuelles diffusées : moment exact par intégration
  function Mmax(list) { var best = 0; for (var s = -8; s <= a.Lcal + 0.01; s += 0.02) { for (var xx = 0.05; xx < a.Lcal; xx += 0.05) { var Mm = 0; list.forEach(function (p) { var x0 = Math.max(0, s + p.x0), x1 = Math.min(a.Lcal, s + p.x0 + p.l); if (x1 <= x0) return; var w = p.P / p.l, Pin = w * (x1 - x0), c = (x0 + x1) / 2, R = Pin * (a.Lcal - c) / a.Lcal, m = R * xx; if (xx > x0) { var xe = Math.min(xx, x1); m -= w * (xe - x0) * (xx - (x0 + xe) / 2); } Mm += m; }); best = Math.max(best, Mm); } } return best; }
  var wW = 0.25 + 2 * hdf, overl = Math.max(wW, 0.5 + wW); // 2 roues de files voisines à 0,50 m
  var pBc = 12 * D.bcF(2) / overl; // t par m de largeur par essieu de 12 t (2 roues voisines)
  var MBc = dyn * Mmax([{ x0: 0, l: wW, P: pBc }, { x0: 1.5, l: wW, P: pBc }]);
  var wMc = 1.0 + 2 * hdf, pMc = 55 / 6.10 / wMc; // t/m² sous une chenille
  var MMc = dyn * Mmax([{ x0: 0, l: 6.10, P: pMc * 6.10 }]);
  var MuD = Math.max(1.35 * Mg + gq * MBc, 1.35 * Mg + 1.35 * MMc), MsD = Math.max(Mg + 1.2 * MBc, Mg + MMc), dD = a.ed - cov - 0.008;
  var VuD = 1.35 * gd * a.Lcal / 2 + Math.max(1.35 * dyn * pMc * Math.min(6.10, a.Lcal) * (1 - Math.min(6.10, a.Lcal) / (2 * a.Lcal)), gq * dyn * pBc * (1 + Math.max(0, 1 - 1.5 / a.Lcal)));
  var dalB = brSlabBars(asReq(MuD, dD), 0.23 * dD * ft / fe * 1e4, MsD, a.ed, dD, fc, ssL, [12, 14, 16, 20], [0.20, 0.15, 0.125, 0.10]);
  var dalR = brSlabBars(dalB ? dalB.A / 4 : 0, 0, 0, a.ed, dD, fc, ssL, [10, 12, 14], [0.20, 0.15]);
  var dal = { g: gd, Mg: Mg, MBc: MBc, MMc: MMc, Mu: MuD, Ms: MsD, gov: 1.35 * MMc >= gq * MBc ? "Mc120" : "Bc", Au: asReq(MuD, dD), Amin: 0.23 * dD * ft / fe * 1e4, bars: dalB, rep: dalR, Vu: VuD, tau: VuD * PG / dD, tlim: 0.07 * fc / 1.5,
    nAtt: Math.floor(a.bd / 0.5) + 1, ls14: 0.014 * fe / (4 * 0.6 * 2.25 * ft), nMain: dalB ? Math.round(a.bd / dalB.e) + 1 : 0 };
  var tie = 0.4 * VuD, AsTie = tie * PG / fsu * 1e4; som.tie = tie; som.AsTie = AsTie; som.tieB = brSlabBars(AsTie, 0, 0, 0.3, 0.25, fc, ssL, [12], [0.20, 0.15]);
  var ok = sELS.smax <= a.qels + 1e-9 && sELU.smax <= a.qelu + 1e-9 && renv >= 1.5 && gliss >= 1.5 && !!voileB && !!patB && !!talB && voile.tau <= 1.4 && sem.tau <= sem.tlim && !!ggB && !!wH && !!wV && !!dalB && dal.tau <= dal.tlim && sigP <= som.fcd;
  return { Ka: Ka, H: H, hw: hw, tal: tal, GT: GT, Qd: Qd, gT: gT, qC: qC, qM: qM, hb: hb, armBr: armBr, xd: xd, W: W, Wsum: Wsum, Pa: Pa, Pq: Pq, stab: stab, sELS: sELS, sELU: sELU, renv: renv, gliss: gliss,
    voile: voile, sem: sem, gg: gg, som: som, wing: wing, dal: dal, ok: ok, Mv: Mv };
}

window.SMBridge = { compute: brComputeAll, sigmaLim: brSigmaLim, barA: brBarA };
})();
