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
