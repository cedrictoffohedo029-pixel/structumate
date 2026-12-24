/* StructuMate – application (version 2) */
(function () {
  "use strict";

  // ---------- Langue ----------
  function storedLang() {
    try { return localStorage.getItem("sm_lang"); } catch (e) { return null; }
  }
  function saveLang(l) {
    try { localStorage.setItem("sm_lang", l); } catch (e) { /* ignore */ }
  }
  var browserLang = (navigator.language || "fr").slice(0, 2) === "en" ? "en" : "fr";
  var lang = storedLang() || browserLang;

  function t(key, vars) {
    var dict = window.I18N[lang] || window.I18N.fr;
    var val = dict[key];
    if (val === undefined) val = window.I18N.fr[key];
    if (val === undefined) return key;
    if (typeof val === "string" && vars) {
      Object.keys(vars).forEach(function (k) { val = val.replace("{" + k + "}", vars[k]); });
    }
    return val;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmt(n, digits) {
    return Number(n).toLocaleString(lang === "fr" ? "fr-FR" : "en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits === undefined ? 2 : digits
    });
  }

  // ---------- Toast ----------
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 4000);
  }

  // ---------- Pi SDK ----------
  // Mode sandbox : ajouter ?sandbox=1 à l'URL (utilisé par le Sandbox du Developer Console)
  var SANDBOX = new URLSearchParams(window.location.search).has("sandbox");
  var piReady = false;
  try {
    if (window.Pi) {
      window.Pi.init({ version: "2.0", sandbox: SANDBOX });
      piReady = true;
    }
  } catch (e) {
    piReady = false;
  }

  var user = null; // { uid, username, admin }
  var accessToken = null;
  var pendingIncomplete = [];
  var loginPromise = null;
  var MAX_FILE = 25 * 1024 * 1024;

  function onIncompletePaymentFound(payment) {
    // Traité juste après la connexion (il faut le jeton d'accès)
    pendingIncomplete.push(payment);
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise(function (_, reject) { setTimeout(function () { reject(new Error("timeout")); }, ms); })
    ]);
  }

  function api(action, params) {
    var body = Object.assign({ action: action, accessToken: accessToken }, params || {});
    return fetch("/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error(j.error || "error");
          e.code = j.error || "error";
          throw e;
        }
        return j.data;
      });
    });
  }

  function apiError(e) {
    var code = (e && e.code) || "generic";
    var msg = t("err_" + code);
    if (msg === "err_" + code) msg = t("err_generic");
    toast(msg);
  }

  function login() {
    if (user) return Promise.resolve(user);
    if (loginPromise) return loginPromise;
    if (!piReady) {
      toast(t("login_fail"));
      return Promise.reject(new Error("no-sdk"));
    }
    var btn = document.getElementById("loginBtn");
    btn.disabled = true;
    loginPromise = withTimeout(window.Pi.authenticate(["username", "payments"], onIncompletePaymentFound), 60000)
      .then(function (auth) {
        accessToken = auth.accessToken;
        return api("me");
      })
      .then(function (me) {
        user = me;
        toast(t("login_ok", { u: user.username }));
        var list = pendingIncomplete.splice(0);
        return Promise.all(list.map(function (pay) {
          return api("payIncomplete", { payment: pay }).catch(function () { return null; });
        })).then(function () {
          if (list.length) toast(t("pay_recovered"));
          render();
          return user;
        });
      })
      .catch(function (err) {
        accessToken = null;
        toast(t("login_fail"));
        throw err;
      })
      .finally(function () {
        btn.disabled = false;
        loginPromise = null;
      });
    return loginPromise;
  }

  function renderLogin() {
    var btn = document.getElementById("loginBtn");
    btn.textContent = user ? t("logged_as", { u: user.username }) : t("login");
  }

  // ---------- Données des services ----------
  var SERVICES = [
    { id: "ba", icon: "🏢", sw: "Robot Structural Analysis" },
    { id: "cm", icon: "🏗️", sw: "Robot Structural Analysis" },
    { id: "oa", icon: "🌉", sw: "ST1 – Guyon-Massonnet" },
    { id: "ch", icon: "🛣️", sw: "Alizé" },
    { id: "es", icon: "📋", sw: "Excel" },
    { id: "ot", icon: "💧", sw: "Epanet · AutoCAD · MS Project" }
  ];

  function serviceName(id) {
    return t("s_" + id + "_t");
  }

  // ---------- Navigation ----------
  function navRoutes() {
    var r = [
      { path: "/", key: "nav_home" },
      { path: "/calc", key: "nav_calc" },
      { path: "/projects", key: "nav_projects" },
      { path: "/services", key: "nav_services" },
      { path: "/my", key: "nav_my" },
      { path: "/expert", key: "nav_expert" },
      { path: "/partner", key: "nav_partner" }
    ];
    if (user && user.admin) r.push({ path: "/admin", key: "nav_admin" });
    return r;
  }

  function currentPath() {
    var h = window.location.hash.replace(/^#/, "");
    return h || "/";
  }

  function resolve(path) {
    var parts = path.split("/").filter(Boolean);
    switch (parts[0]) {
      case "calc": return { tab: "/calc", render: viewCalc };
      case "services": return { tab: "/services", render: viewServices };
      case "request": return { tab: "/services", render: function (el) { viewRequestForm(el, parts[1]); } };
      case "my": return { tab: "/my", render: viewMy };
      case "projects": return { tab: "/projects", render: viewProjects };
      case "project": return { tab: "/projects", render: function (el) { viewProject(el, parts[1]); } };
      case "req": return { tab: "/my", render: function (el) { viewRequest(el, parts[1]); } };
      case "expert": return { tab: "/expert", render: viewExpert };
      case "partner": return { tab: "/partner", render: viewPartner };
      case "admin": return { tab: "/admin", render: viewAdmin };
      case "privacy": return { tab: "", render: viewLegal("privacy") };
      case "terms": return { tab: "", render: viewLegal("terms") };
      case "get-pi": return { tab: "/services", render: viewGetPi };
      default: return { tab: "/", render: viewHome };
    }
  }

  function render() {
    var route = resolve(currentPath());

    document.documentElement.lang = lang;
    document.getElementById("langBtn").textContent = lang === "fr" ? "EN" : "FR";
    renderLogin();

    document.getElementById("tabs").innerHTML = navRoutes().map(function (r) {
      return '<a href="#' + r.path + '"' + (r.path === route.tab ? ' class="active"' : "") + ">" + esc(t(r.key)) + "</a>";
    }).join("");

    // Nouveau conteneur à chaque rendu : les réponses tardives d'une ancienne page n'écrivent plus à l'écran
    var view = document.getElementById("view");
    view.innerHTML = "";
    var el = document.createElement("div");
    view.appendChild(el);
    route.render(el);

    document.getElementById("footer").innerHTML =
      "<div>" + esc(t("footer_text")) + "</div>" +
      '<div><a href="#/privacy">' + esc(t("footer_privacy")) + '</a>·<a href="#/terms">' + esc(t("footer_terms")) + '</a>·<a href="#" data-share>' + esc(t("share")) + "</a></div>";

    window.scrollTo(0, 0);
  }

  function needLogin(el) {
    if (user) return false;
    el.innerHTML =
      '<div class="card"><div class="icon">🔐</div><p>' + esc(t("login_needed")) + "</p>" +
      '<button class="btn-primary" type="button" data-login>' + esc(t("login")) + "</button></div>";
    el.querySelector("[data-login]").onclick = function () { login().catch(function () {}); };
    return true;
  }

  function loading(el) {
    el.innerHTML = '<p class="lead">' + esc(t("loading")) + "</p>";
  }

  function fmtDate(s) {
    try {
      return new Date(s).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", { year: "numeric", month: "short", day: "numeric" });
    } catch (e) { return ""; }
  }

  function statusBadge(s) {
    return '<span class="badge st-' + esc(s) + '">' + esc(t("st_" + s)) + "</span>";
  }

  function viewHome(el) {
    el.innerHTML =
      '<section class="hero">' +
        "<h1>" + esc(t("hero_title")) + "</h1>" +
        "<p>" + esc(t("hero_text")) + "</p>" +
        '<a class="btn-primary" style="display:inline-block;text-decoration:none;margin:0 8px 8px 0" href="#/calc">' + esc(t("hero_cta_calc")) + "</a>" +
        '<a class="btn-secondary" style="display:inline-block;text-decoration:none;margin:0 8px 8px 0" href="#/services">' + esc(t("hero_cta_services")) + "</a>" +
        '<button class="btn-ghost" type="button" data-share>📤 ' + esc(t("share")) + "</button>" +
        '<p class="hero-new"><span class="badge-new">' + esc(t("new_badge")) + "</span> " + esc(t("hero_new")) + "</p>" +
      "</section>" +
      "<h2>" + esc(t("home_why")) + "</h2>" +
      '<div class="grid">' +
        card("🧮", t("home_f1_t"), t("home_f1_d")) +
        card("👷", t("home_f2_t"), t("home_f2_d")) +
        card("💳", t("home_f3_t"), t("home_f3_d")) +
      "</div>";
  }

  function card(icon, title, text) {
    return '<div class="card"><div class="icon">' + icon + "</div><h3>" + esc(title) + "</h3><p>" + esc(text) + "</p></div>";
  }

  // ----- Calculateurs -----
  function field(id, labelKey, value, attrs) {
    return '<label for="' + id + '">' + esc(t(labelKey)) +
      '<input id="' + id + '" type="number" inputmode="decimal" step="any" min="0" value="' + value + '" ' + (attrs || "") + "></label>";
  }

  function num(id) {
    var v = document.getElementById(id).value.replace(",", ".");
    return v === "" ? NaN : Number(v);
  }

  function resultTable(rows) {
    return "<table>" + rows.map(function (r) {
      return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>";
    }).join("") + "</table>";
  }

  var HYP_KIND = { cRes: "concrete", mRes: "masonry", sRes: "steel", gRes: "geometry", plRes: "plaster", tiRes: "tiling", stRes: "stairs", spRes: "spiral", fdRes: "footing", bmRes: "beam", coRes: "column", slRes: "slab", piRes: "piles", dlRes: "dalot", pvRes: "pavement", brRes: "bridge" };
  function showResult(id, html, r) {
    var box = document.getElementById(id);
    if (html.indexOf("⚠️") !== 0 && html.indexOf('<p class="small">⚠️') !== 0 && HYP_KIND[id]) {
      var k = id.replace(/Res$/, "");
      lastR[k] = r || {};
      try { html += hypBox(HYP_KIND[id], r || {}); } catch (e) { console.error(e); }
      html += saveBar(k);
    }
    box.innerHTML = html;
    box.classList.add("show");
  }

  // ----- Épures (SVG) -----
  function diagramSVG(o) {
    // o: { L, segs: [{ x: [], hi: [], lo: [] }], supports: [x], fixed: [x], title, unit, down (bool: positive drawn downward), color, ends (bool: label segment ends) }
    var W = 640, H = 190, padL = 34, padR = 34, top = 46, hh = 112;
    var all = [0];
    o.segs.forEach(function (sg) { all = all.concat(sg.hi, sg.lo); });
    var vmax = Math.max.apply(null, all), vmin = Math.min.apply(null, all);
    if (vmax - vmin < 1e-9) { vmax += 1; vmin -= 1; }
    function X(x) { return padL + x / o.L * (W - padL - padR); }
    function Y(v) { return o.down ? top + (v - vmin) / (vmax - vmin) * hh : top + (vmax - v) / (vmax - vmin) * hh; }
    var y0 = Y(0), out = [];
    out.push('<svg class="diag" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.title) + '">');
    out.push('<text x="' + padL + '" y="18" class="diag-title">' + esc(o.title) + "</text>");
    o.segs.forEach(function (sg) {
      [sg.hi, sg.lo].forEach(function (arr, idx) {
        if (idx === 1 && arr === sg.hi) return;
        var d = "M" + X(sg.x[0]).toFixed(1) + "," + y0.toFixed(1);
        for (var i = 0; i < sg.x.length; i++) d += " L" + X(sg.x[i]).toFixed(1) + "," + Y(arr[i]).toFixed(1);
        d += " L" + X(sg.x[sg.x.length - 1]).toFixed(1) + "," + y0.toFixed(1) + " Z";
        out.push('<path d="' + d + '" fill="' + o.color + '" fill-opacity="0.22" stroke="' + o.color + '" stroke-width="1.6"/>');
      });
    });
    out.push('<line x1="' + X(0) + '" y1="' + y0 + '" x2="' + X(o.L) + '" y2="' + y0 + '" stroke="#1c2430" stroke-width="2"/>');
    (o.supports || []).forEach(function (x) {
      var cx = X(x);
      if ((o.fixed || []).indexOf(x) >= 0) {
        out.push('<line x1="' + cx + '" y1="' + (y0 - 12) + '" x2="' + cx + '" y2="' + (y0 + 12) + '" stroke="#1c2430" stroke-width="3"/>');
      } else {
        out.push('<path d="M' + cx + "," + y0 + " l-6,10 l12,0 Z" + '" fill="#1c2430"/>');
      }
    });
    // labels
    var labels = [];
    function lab(x, v) {
      if (Math.abs(v) < 0.02 * (vmax - vmin)) return;
      var px = X(x), py = Y(v), above = o.down ? v < 0 : v > 0;
      var ty = above ? py - 5 : py + 13;
      for (var k = 0; k < labels.length; k++) if (Math.abs(labels[k][0] - px) < 46 && Math.abs(labels[k][1] - ty) < 12) return;
      labels.push([px, ty]);
      var anchor = px < 60 ? "start" : (px > W - 60 ? "end" : "middle");
      out.push('<text x="' + px.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="' + anchor + '" class="diag-val">' + esc(fmt(v, 1)) + "</text>");
    }
    o.segs.forEach(function (sg) {
      var n = sg.x.length;
      if (o.ends) {
        lab(sg.x[0], sg.hi[0]); lab(sg.x[n - 1], sg.lo[n - 1]);
        if (sg.hi[0] !== sg.lo[0]) lab(sg.x[0], sg.lo[0]);
        if (sg.hi[n - 1] !== sg.lo[n - 1]) lab(sg.x[n - 1], sg.hi[n - 1]);
      } else {
        var iMax = 0, iMin = 0;
        for (var i = 0; i < n; i++) { if (sg.hi[i] > sg.hi[iMax]) iMax = i; if (sg.lo[i] < sg.lo[iMin]) iMin = i; }
        lab(sg.x[iMax], sg.hi[iMax]); lab(sg.x[iMin], sg.lo[iMin]);
      }
    });
    out.push('<text x="' + (W - padR) + '" y="18" text-anchor="end" class="diag-unit">' + esc(o.unit) + "</text>");
    out.push("</svg>");
    return out.join("");
  }

  function beamEpures(type, spans, gTot, q) {
    var html = '<div class="epures"><h3>' + esc(t("ep_title")) + "</h3>";
    [["ELU", 1.35, 1.5], ["ELS", 1, 1]].forEach(function (st) {
      var e = window.SMCalc.beamEnvelope({ type: type, spans: spans, g: gTot, q: q, gG: st[1], gQ: st[2] });
      var mSegs = e.segs.map(function (sg) { return { x: sg.x, hi: sg.Mmax, lo: type === "continuous" ? sg.Mmin : sg.Mmax }; });
      var vSegs = e.segs.map(function (sg) { return { x: sg.x, hi: sg.Vmax, lo: type === "continuous" ? sg.Vmin : sg.Vmax }; });
      var common = { L: e.L, supports: e.supports, fixed: e.fixedEnds };
      html += diagramSVG(Object.assign({ segs: mSegs, title: t("ep_M") + " — " + st[0], unit: "kN·m", down: true, color: "#1e5fa8" }, common));
      html += diagramSVG(Object.assign({ segs: vSegs, title: t("ep_T") + " — " + st[0], unit: "kN", down: false, color: "#d9822b", ends: true }, common));
    });
    html += '<p class="small">' + esc(t("ep_N_beam")) + " " + esc(t("ep_conv")) + (type === "continuous" ? " " + esc(t("ep_env")) : "") + "</p></div>";
    return html;
  }

  function columnEpureN(l0, Nu, Ns, ppU, ppS) {
    var html = '<div class="epures"><h3>' + esc(t("ep_title_col")) + "</h3>";
    [["ELU", Nu, ppU], ["ELS", Ns, ppS]].forEach(function (st) {
      var x = [], v = [], NP = 10;
      for (var i = 0; i <= NP; i++) { var z = l0 * i / NP; x.push(z); v.push(st[1] - st[2] * (l0 - z)); }
      html += diagramSVG({ L: l0, segs: [{ x: x, hi: v, lo: v }], supports: [], title: t("ep_N") + " — " + st[0], unit: "kN", down: false, color: "#0e9f6e", ends: true });
    });
    html += '<p class="small">' + esc(t("ep_col_note")) + "</p></div>";
    return html;
  }

  // ===== Dessins de ferraillage (SVG schématiques) =====
  var RF = { conc: "#eef1f5", edge: "#5b6675", main: "#c0392b", sec: "#2b6cb0", stir: "#2f855a", ink: "#1c2430" };
  function rfSvg(w, h, title, body, small) {
    return '<svg class="rf' + (small ? " rf-sm" : "") + '" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="' + esc(title) + '">' +
      '<text x="12" y="18" class="rf-title">' + esc(title) + "</text>" + body + "</svg>";
  }
  function L_(x1, y1, x2, y2, c, w, dash) {
    return '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
      '" stroke="' + c + '" stroke-width="' + (w || 1.5) + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : "") + ' stroke-linecap="round"/>';
  }
  function R_(x, y, w, h, fill, stroke, sw, rx) {
    return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (sw || 1.2) + '"' + (rx ? ' rx="' + rx + '"' : "") + "/>";
  }
  function C_(x, y, r, fill) { return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + fill + '"/>'; }
  function T_(x, y, txt, anchor, cls) {
    return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + (anchor || "start") + '" class="' + (cls || "rf-lbl") + '">' + esc(txt) + "</text>";
  }
  function P_(d, c, w, fill) { return '<path d="' + d + '" fill="' + (fill || "none") + '" stroke="' + c + '" stroke-width="' + (w || 1.5) + '" stroke-linejoin="round" stroke-linecap="round"/>'; }
  function dimH(x1, x2, y, txt) {
    return L_(x1, y, x2, y, RF.edge, 0.8) + L_(x1, y - 4, x1, y + 4, RF.edge, 0.8) + L_(x2, y - 4, x2, y + 4, RF.edge, 0.8) + T_((x1 + x2) / 2, y - 4, txt, "middle", "rf-dim");
  }
  function dimV(x, y1, y2, txt) {
    return L_(x, y1, x, y2, RF.edge, 0.8) + L_(x - 4, y1, x + 4, y1, RF.edge, 0.8) + L_(x - 4, y2, x + 4, y2, RF.edge, 0.8) +
      '<text x="' + (x - 6).toFixed(1) + '" y="' + ((y1 + y2) / 2).toFixed(1) + '" text-anchor="middle" class="rf-dim" transform="rotate(-90 ' + (x - 6).toFixed(1) + " " + ((y1 + y2) / 2).toFixed(1) + ')">' + esc(txt) + "</text>";
  }
  function cm(v) { return fmt(v * 100, 0) + " cm"; }
  function m2(v) { return fmt(v, 2) + " m"; }
  function rfWrap(svgs, note, title) {
    return '<div class="rf-box"><h3>' + esc(title || t("rf_title")) + "</h3>" + svgs.join("") + (note ? '<p class="small">' + esc(note) + "</p>" : "") + "</div>";
  }
  function barLbl(b) { return b.n + " HA" + b.phi; }

  // cross-section of a rectangular member: bottom/top bars, stirrup
  function rectSection(b, h, botBars, topBars, stirTxt, title, faceMode, skin) {
    var W = 300, H = 230, maxW = 150, maxH = 160;
    var sc = Math.min(maxW / b, maxH / h), w = b * sc, hh = h * sc;
    var x = (W - w) / 2 + 10, y = 34, cov = Math.max(6, 0.035 * sc);
    var out = R_(x, y, w, hh, RF.conc, RF.edge, 1.4);
    out += R_(x + cov - 2, y + cov - 2, w - 2 * cov + 4, hh - 2 * cov + 4, "none", RF.stir, 1.6, 3);
    function row(bars, yy, col) {
      if (!bars || !bars.n) return "";
      var r = Math.max(3, Math.min(7, bars.phi / 1000 * sc / 2 + 1.5)), o = "";
      var n = bars.layers === 2 ? Math.ceil(bars.n / 2) : bars.n, x1 = x + cov + r, x2 = x + w - cov - r;
      for (var i = 0; i < n; i++) o += C_(n === 1 ? (x1 + x2) / 2 : x1 + (x2 - x1) * i / (n - 1), yy, r, col);
      if (bars.layers === 2) {
        var n2 = bars.n - n, yy2 = yy + (yy > y + hh / 2 ? -1 : 1) * (2 * r + 4);
        for (i = 0; i < n2; i++) o += C_(n2 === 1 ? (x1 + x2) / 2 : x1 + (x2 - x1) * i / Math.max(1, n2 - 1), yy2, r, col);
      }
      return o;
    }
    out += row(botBars, y + hh - cov - 5, RF.main);
    out += row(topBars, y + cov + 5, (topBars && topBars.note) ? RF.sec : RF.main);
    if (skin) {
      var ys1 = y + cov + 5, ys2 = y + hh - cov - 5;
      for (var si = 1; si <= skin.n; si++) {
        var yy0 = ys1 + (ys2 - ys1) * si / (skin.n + 1);
        out += C_(x + cov + 4, yy0, 3.2, "#7c3aed") + C_(x + w - cov - 4, yy0, 3.2, "#7c3aed");
      }
    }
    out += dimH(x, x + w, y + hh + 16, cm(b)) + dimV(x - 12, y, y + hh, cm(h));
    var lx = x + w + 14;
    if (skin) out += T_(lx, y + hh / 2 + 22, skin.n + " HA" + skin.phi + " / " + t("rf_face") + " (" + t("rf_skin") + ")", "start", "rf-lbl rf-purple");
    if (topBars && topBars.n) out += T_(lx, y + cov + 9, barLbl(topBars) + (topBars.note ? " " + topBars.note : ""));
    if (botBars && botBars.n) out += T_(lx, y + hh - cov - 1, barLbl(botBars));
    out += T_(lx, y + hh / 2 + 4, stirTxt, "start", "rf-lbl rf-green");
    return rfSvg(W + 150, H + 10, title, out, true);
  }

  // ----- Poutre -----
  function drawBeam(o) {
    // o: { type, spans:[], b, h, bottom:[bars per span], supTop:[bars per interior support], endTop:[bars at fixed ends], st, stTxt }
    var Lt = o.spans.reduce(function (a, v) { return a + v; }, 0);
    var W = 660, x0 = 40, x1 = W - 30, sc = (x1 - x0) / Lt, y = 50, hh = 58, cov = 8;
    var out = "", xs = [x0];
    o.spans.forEach(function (l) { xs.push(xs[xs.length - 1] + l * sc); });
    out += R_(x0, y, x1 - x0, hh, RF.conc, RF.edge, 1.4);
    // supports
    if (o.type === "cantilever") {
      out += R_(x0 - 14, y - 20, 14, hh + 40, "#cfd6df", RF.edge, 1);
    } else {
      xs.forEach(function (xx, i) {
        if (o.type === "fixed" && (i === 0 || i === xs.length - 1)) out += R_(i === 0 ? xx - 14 : xx, y - 20, 14, hh + 40, "#cfd6df", RF.edge, 1);
        else out += P_("M" + xx + "," + (y + hh) + " l-8,13 l16,0 Z", RF.ink, 1, RF.ink);
      });
    }
    // stirrups
    var step = Math.max(o.st * sc, 6);
    for (var xx = x0 + 6; xx < x1 - 3; xx += step) out += L_(xx, y + 4, xx, y + hh - 4, RF.stir, 1.1);
    if (o.skin) {
      for (var sk = 1; sk <= o.skin.n; sk++) {
        var ysk = y + cov + (hh - 2 * cov) * sk / (o.skin.n + 1);
        out += L_(x0 + 4, ysk, x1 - 4, ysk, "#7c3aed", 1.3, "3 3");
      }
      out += T_(x1 - 4, y + hh + 74, t("rf_skin_full") + " : " + o.skin.n + " HA" + o.skin.phi + " / " + t("rf_face"), "end", "rf-lbl rf-purple");
    }
    // bottom bars per span
    var yb = y + hh - cov;
    o.spans.forEach(function (l, i) {
      var a = xs[i] + (i === 0 ? 4 : -0.1 * l * sc), b2 = xs[i + 1] + (i === o.spans.length - 1 ? -4 : 0.1 * l * sc);
      var yy = yb - (i % 2) * 3;
      out += P_("M" + a + "," + (yy - (i === 0 ? 10 : 0)) + " L" + a + "," + yy + " L" + b2 + "," + yy + " L" + b2 + "," + (yy - (i === o.spans.length - 1 ? 10 : 0)), RF.main, 2.4);
      if (o.bottom[i]) out += T_((xs[i] + xs[i + 1]) / 2, y + hh + 30, barLbl(o.bottom[i]) + (o.bottom[i].layers === 2 ? " (2 " + t("rf_layers") + ")" : ""), "middle", "rf-lbl rf-red");
    });
    // top bars
    var yt = y + cov;
    if (o.type === "cantilever") {
      out += P_("M" + (x0 - 10) + "," + (yt + 30) + " L" + (x0 - 10) + "," + yt + " L" + (x1 - 4) + "," + yt + " L" + (x1 - 4) + "," + (yt + 12), RF.main, 2.4);
      out += T_((x0 + x1) / 2, y - 8, barLbl(o.endTop[0]) + " " + t("rf_top_main"), "middle", "rf-lbl rf-red");
    } else {
      out += L_(x0 + 4, yt, x1 - 4, yt, RF.sec, 1.6, "6 4");
      out += T_(x0 + 4, y - 8, "2 HA10 " + t("rf_hangers"), "start", "rf-lbl rf-blue");
      if (o.type === "fixed") {
        [0, 1].forEach(function (k) {
          var l = o.spans[0] * 0.25 * sc, a = k === 0 ? x0 - 10 : x1 - l, b2 = k === 0 ? x0 + l : x1 + 10;
          out += L_(a, yt + 3, b2, yt + 3, RF.main, 2.4);
        });
        out += T_(x1 - 4, y - 8, barLbl(o.endTop[0]) + " " + t("rf_chap") + " (L/4)", "end", "rf-lbl rf-red");
      }
      if (o.type === "continuous") {
        (o.supTop || []).forEach(function (bars, j) {
          var xc = xs[j + 1], la = o.spans[j] * 0.25 * sc, lb = o.spans[j + 1] * 0.25 * sc;
          out += L_(xc - la, yt + 3, xc + lb, yt + 3, RF.main, 2.4);
          out += T_(xc, y - 8, barLbl(bars), "middle", "rf-lbl rf-red");
        });
      }
    }
    o.spans.forEach(function (l, i) { out += dimH(xs[i], xs[i + 1], y + hh + 50, m2(l)); });
    out += T_(W - 30, 18, o.stTxt, "end", "rf-lbl rf-green");
    var svgs = [rfSvg(W, y + hh + (o.skin ? 84 : 64), t("rf_elev"), out)];
    // sections
    var midBot = o.bottom.reduce(function (a, v) { return v && (!a || v.area > a.area) ? v : a; }, null);
    if (o.type === "cantilever") {
      svgs.push(rectSection(o.b, o.h, { n: 2, phi: 10, layers: 1 }, o.endTop[0], o.stTxt, t("rf_sec_fixed"), false, o.skin));
    } else {
      svgs.push(rectSection(o.b, o.h, midBot, { n: 2, phi: 10, layers: 1, note: t("rf_hangers") }, o.stTxt, t("rf_sec_span"), false, o.skin));
      var supB = o.type === "fixed" ? o.endTop[0] : (o.supTop || []).reduce(function (a, v) { return v && (!a || v.area > a.area) ? v : a; }, null);
      if (supB) svgs.push(rectSection(o.b, o.h, { n: 2, phi: Math.min(midBot ? midBot.phi : 12, 12), layers: 1 }, supB, o.stTxt, t("rf_sec_sup"), false, o.skin));
    }
    return rfWrap(svgs, t("rf_beam_note"));
  }

  // ----- Poteau -----
  function drawColumn(o) {
    // o: { circle, a, b (m) or D, l0, bars:{n,phi}, phiT, st, faceBars (bending: bars per face along b) }
    var W = 300, H = 230, out = "", cx = 160, cy = 120;
    var svgs = [];
    if (o.circle) {
      var R = 75, cov = 9;
      out += C_(cx, cy, R, RF.conc) + '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="' + RF.edge + '" stroke-width="1.4"/>';
      out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (R - cov) + '" fill="none" stroke="' + RF.stir + '" stroke-width="1.6"/>';
      for (var i = 0; i < o.bars.n; i++) {
        var a = 2 * Math.PI * i / o.bars.n - Math.PI / 2;
        out += C_(cx + (R - cov - 6) * Math.cos(a), cy + (R - cov - 6) * Math.sin(a), 5, RF.main);
      }
      out += dimH(cx - R, cx + R, cy + R + 18, "Ø " + cm(o.D));
    } else {
      var b = o.b, h = o.a, sc = Math.min(160 / h, 170 / b), w = b * sc, hh = h * sc;
      var x = cx - w / 2, y = cy - hh / 2, c2 = 9;
      out += R_(x, y, w, hh, RF.conc, RF.edge, 1.4) + R_(x + c2, y + c2, w - 2 * c2, hh - 2 * c2, "none", RF.stir, 1.6, 3);
      var pts = [], x1 = x + c2 + 6, x2 = x + w - c2 - 6, y1 = y + c2 + 6, y2 = y + hh - c2 - 6;
      if (o.faceBars) {
        var nf = o.faceBars.n;
        for (i = 0; i < nf; i++) { var px = nf === 1 ? (x1 + x2) / 2 : x1 + (x2 - x1) * i / (nf - 1); pts.push([px, y1]); pts.push([px, y2]); }
      } else {
        var n = o.bars.n, rem = Math.max(0, n - 4) / 2;
        var eb = Math.round(rem * b / (b + h)), eh = rem - eb, nb = eb + 2;
        for (i = 0; i < nb; i++) { px = x1 + (x2 - x1) * i / (nb - 1); pts.push([px, y1]); pts.push([px, y2]); }
        for (i = 1; i <= eh; i++) { var py = y1 + (y2 - y1) * i / (eh + 1); pts.push([x1, py]); pts.push([x2, py]); }
      }
      pts.forEach(function (p0) { out += C_(p0[0], p0[1], 5, RF.main); });
      out += dimH(x, x + w, y + hh + 16, cm(b)) + dimV(x - 12, y, y + hh, cm(h));
      if (o.faceBars) out += T_(x + w + 12, y + c2 + 10, barLbl(o.faceBars) + " / " + t("rf_face"));
    }
    out += T_(cx + 95, cy - 20, barLbl(o.bars), "start", "rf-lbl rf-red");
    out += T_(cx + 95, cy, t("rf_ties") + " HA" + o.phiT, "start", "rf-lbl rf-green");
    out += T_(cx + 95, cy + 16, "e = " + cm(o.st), "start", "rf-lbl rf-green");
    svgs.push(rfSvg(W + 140, H + 20, t("rf_col_sec"), out, true));
    // elevation
    var E = "", ex = 70, ew = 54, ey = 36, eh = 220;
    E += R_(ex, ey, ew, eh, RF.conc, RF.edge, 1.4);
    E += R_(ex - 30, ey + eh, ew + 60, 18, "#cfd6df", RF.edge, 1);
    E += L_(ex + 9, ey - 14, ex + 9, ey + eh + 14, RF.main, 2.2) + L_(ex + ew - 9, ey - 14, ex + ew - 9, ey + eh + 14, RF.main, 2.2);
    var nT = Math.min(40, Math.floor(o.l0 / o.st));
    for (i = 0; i <= nT; i++) { var yy = ey + 4 + (eh - 8) * i / Math.max(1, nT); E += L_(ex + 4, yy, ex + ew - 4, yy, RF.stir, 1.1); }
    E += dimV(ex - 14, ey, ey + eh, m2(o.l0));
    E += T_(ex + ew + 16, ey + 30, barLbl(o.bars), "start", "rf-lbl rf-red");
    E += T_(ex + ew + 16, ey + 48, t("rf_ties") + " HA" + o.phiT + " e = " + cm(o.st), "start", "rf-lbl rf-green");
    E += T_(ex + ew + 16, ey + 66, t("rf_ties_zone"), "start", "rf-lbl");
    E += T_(ex + ew + 40, ey + eh - 6, t("rf_lap"), "start", "rf-lbl");
    svgs.push(rfSvg(440, ey + eh + 30, t("rf_col_elev"), E, true));
    return rfWrap(svgs, t("rf_col_note"));
  }

  // ----- Semelle -----
  function drawFooting(o) {
    // o: { type:"pad"|"strip", A, B, h, a, b, barsX, barsY  |  B, h, bw, main{phi,spacing}, dist{phi,spacing} }
    var svgs = [];
    if (o.type === "pad") {
      var sc = Math.min(200 / o.A, 200 / o.B), w = o.A * sc, hh = o.B * sc, x = 60, y = 36, out = "";
      out += R_(x, y, w, hh, RF.conc, RF.edge, 1.4);
      var nx = Math.min(o.barsX.n, 30), ny = Math.min(o.barsY.n, 30), c2 = 6;
      for (var i = 0; i < nx; i++) { var yy = y + c2 + (hh - 2 * c2) * i / Math.max(1, nx - 1); out += L_(x + c2, yy, x + w - c2, yy, RF.main, 1.4); }
      for (i = 0; i < ny; i++) { var xx = x + c2 + (w - 2 * c2) * i / Math.max(1, ny - 1); out += L_(xx, y + c2, xx, y + hh - c2, RF.sec, 1.4); }
      out += R_(x + w / 2 - o.a * sc / 2, y + hh / 2 - o.b * sc / 2, o.a * sc, o.b * sc, "#9aa6b5", RF.ink, 1.2);
      out += dimH(x, x + w, y + hh + 16, "A = " + m2(o.A)) + dimV(x - 14, y, y + hh, "B = " + m2(o.B));
      out += T_(x + w + 14, y + 20, barLbl(o.barsX) + " // A", "start", "rf-lbl rf-red");
      out += T_(x + w + 14, y + 36, "e ≈ " + cm(o.barsX.spacing), "start", "rf-lbl rf-red");
      out += T_(x + w + 14, y + 60, barLbl(o.barsY) + " // B", "start", "rf-lbl rf-blue");
      out += T_(x + w + 14, y + 76, "e ≈ " + cm(o.barsY.spacing), "start", "rf-lbl rf-blue");
      svgs.push(rfSvg(460, y + hh + 34, t("rf_plan"), out, true));
      // section
      var S = "", sw = 300, s2 = sw / o.A, sh = Math.max(40, o.h * s2), sx = 60, sy = 90, col = o.a * s2;
      S += R_(sx - 6, sy + sh, sw + 12, 8, "#d9dee5", RF.edge, 1);
      S += R_(sx, sy, sw, sh, RF.conc, RF.edge, 1.4);
      S += R_(sx + sw / 2 - col / 2, sy - 60, col, 60, RF.conc, RF.edge, 1.4);
      S += P_("M" + (sx + 6) + "," + (sy + 10) + " L" + (sx + 6) + "," + (sy + sh - 7) + " L" + (sx + sw - 6) + "," + (sy + sh - 7) + " L" + (sx + sw - 6) + "," + (sy + 10), RF.main, 2.4);
      for (i = 0; i < Math.min(o.barsY.n, 16); i++) S += C_(sx + 10 + (sw - 20) * i / Math.max(1, Math.min(o.barsY.n, 16) - 1), sy + sh - 12, 3, RF.sec);
      [sx + sw / 2 - col / 2 + 6, sx + sw / 2 + col / 2 - 6].forEach(function (px, k) {
        S += P_("M" + px + "," + (sy - 70) + " L" + px + "," + (sy + sh - 16) + " L" + (px + (k === 0 ? -26 : 26)) + "," + (sy + sh - 16), RF.main, 2);
      });
      S += dimH(sx, sx + sw, sy + sh + 24, m2(o.A)) + dimV(sx - 14, sy, sy + sh, cm(o.h));
      S += T_(sx + sw + 14, sy + sh - 8, barLbl(o.barsX), "start", "rf-lbl rf-red");
      S += T_(sx + sw / 2 + col / 2 + 8, sy - 40, t("rf_starters"), "start", "rf-lbl rf-red");
      S += T_(sx + sw + 14, sy + sh + 8, t("rf_blinding"), "start", "rf-lbl");
      svgs.push(rfSvg(560, sy + sh + 40, t("rf_section"), S, true));
    } else {
      var Sb = "", W2 = 300, s3 = W2 / o.B, sh2 = Math.max(40, o.h * s3), bx = 70, by = 90, wall = o.bw * s3;
      Sb += R_(bx - 6, by + sh2, W2 + 12, 8, "#d9dee5", RF.edge, 1);
      Sb += R_(bx, by, W2, sh2, RF.conc, RF.edge, 1.4);
      Sb += R_(bx + W2 / 2 - wall / 2, by - 60, wall, 60, "#d4c4a8", RF.edge, 1.2);
      Sb += P_("M" + (bx + 6) + "," + (by + 10) + " L" + (bx + 6) + "," + (by + sh2 - 7) + " L" + (bx + W2 - 6) + "," + (by + sh2 - 7) + " L" + (bx + W2 - 6) + "," + (by + 10), RF.main, 2.4);
      var nd = Math.max(3, Math.min(12, Math.round(o.B / o.dist.spacing) + 1));
      for (i = 0; i < nd; i++) Sb += C_(bx + 12 + (W2 - 24) * i / (nd - 1), by + sh2 - 12, 3, RF.sec);
      Sb += dimH(bx, bx + W2, by + sh2 + 24, "B = " + m2(o.B)) + dimV(bx - 14, by, by + sh2, cm(o.h));
      Sb += T_(bx + W2 + 12, by + sh2 - 6, "HA" + o.main.phi + " e = " + cm(o.main.spacing), "start", "rf-lbl rf-red");
      Sb += T_(bx + W2 + 12, by + sh2 + 10, t("rf_dist") + " HA" + o.dist.phi + " e = " + cm(o.dist.spacing), "start", "rf-lbl rf-blue");
      Sb += T_(bx + W2 / 2 + wall / 2 + 8, by - 30, t("rf_wall"), "start", "rf-lbl");
      svgs.push(rfSvg(600, by + sh2 + 40, t("rf_section_strip"), Sb, true));
    }
    return rfWrap(svgs, t("rf_foot_note"));
  }

  // ----- Dalle -----
  function drawSlab(o) {
    // o: { Lx, Ly, h, twoWay, mX, mY, mA }
    var sc = Math.min(330 / o.Ly, 210 / o.Lx), w = o.Ly * sc, hh = o.Lx * sc, x = 50, y = 36, out = "";
    out += R_(x, y, w, hh, RF.conc, RF.edge, 1.6);
    // bars parallel to Lx (vertical in plan, Lx is vertical side), spaced along Ly
    var nX = Math.min(60, Math.floor(o.Ly / o.mX.spacing));
    for (var i = 0; i <= nX; i++) { var xx = x + 5 + (w - 10) * i / Math.max(1, nX); out += L_(xx, y + 5, xx, y + hh - 5, RF.main, 1); }
    var nY = Math.min(60, Math.floor(o.Lx / o.mY.spacing));
    for (i = 0; i <= nY; i++) { var yy = y + 5 + (hh - 10) * i / Math.max(1, nY); out += L_(x + 5, yy, x + w - 5, yy, RF.sec, 1); }
    var band = 0.25 * o.Lx * sc;
    out += R_(x, y, w, band, "none", "#b7791f", 1.6).replace("/>", ' stroke-dasharray="6 4"/>');
    out += R_(x, y + hh - band, w, band, "none", "#b7791f", 1.6).replace("/>", ' stroke-dasharray="6 4"/>');
    out += R_(x, y, band, hh, "none", "#b7791f", 1.6).replace("/>", ' stroke-dasharray="6 4"/>');
    out += R_(x + w - band, y, band, hh, "none", "#b7791f", 1.6).replace("/>", ' stroke-dasharray="6 4"/>');
    out += dimH(x, x + w, y + hh + 16, "Ly = " + m2(o.Ly)) + dimV(x - 14, y, y + hh, "Lx = " + m2(o.Lx));
    var lx = x + w + 14;
    out += T_(lx, y + 16, t("rf_bottom") + " // Lx", "start", "rf-lbl rf-red");
    out += T_(lx, y + 32, "HA" + o.mX.phi + " e = " + cm(o.mX.spacing), "start", "rf-lbl rf-red");
    out += T_(lx, y + 56, (o.twoWay ? t("rf_bottom") : t("rf_dist")) + " // Ly", "start", "rf-lbl rf-blue");
    out += T_(lx, y + 72, "HA" + o.mY.phi + " e = " + cm(o.mY.spacing), "start", "rf-lbl rf-blue");
    out += T_(lx, y + 96, t("rf_chap") + " (0,25 Lx)", "start", "rf-lbl rf-orange");
    out += T_(lx, y + 112, "HA" + o.mA.phi + " e = " + cm(o.mA.spacing), "start", "rf-lbl rf-orange");
    var svgs = [rfSvg(lx + 170, y + hh + 34, t("rf_slab_plan"), out)];
    // section along Lx
    var S = "", sw = 420, s2 = sw / o.Lx, th = Math.max(26, o.h * s2 * 2.5), sx = 50, sy = 50;
    S += R_(sx, sy, sw, th, RF.conc, RF.edge, 1.4);
    S += R_(sx - 18, sy - 10, 18, th + 40, "#cfd6df", RF.edge, 1) + R_(sx + sw, sy - 10, 18, th + 40, "#cfd6df", RF.edge, 1);
    S += L_(sx - 10, sy + th - 6, sx + sw + 10, sy + th - 6, RF.main, 2.4);
    var nd = Math.min(30, Math.floor(o.Lx / o.mY.spacing));
    for (i = 0; i <= nd; i++) S += C_(sx + 8 + (sw - 16) * i / Math.max(1, nd), sy + th - 11, 2.6, RF.sec);
    var lc = 0.25 * o.Lx * s2;
    S += P_("M" + (sx - 10) + "," + (sy + th - 10) + " L" + (sx - 10) + "," + (sy + 6) + " L" + (sx + lc) + "," + (sy + 6) + " L" + (sx + lc) + "," + (sy + 12), "#b7791f", 2.2);
    S += P_("M" + (sx + sw + 10) + "," + (sy + th - 10) + " L" + (sx + sw + 10) + "," + (sy + 6) + " L" + (sx + sw - lc) + "," + (sy + 6) + " L" + (sx + sw - lc) + "," + (sy + 12), "#b7791f", 2.2);
    S += dimH(sx, sx + sw, sy + th + 40, "Lx = " + m2(o.Lx)) + T_(sx + sw / 2, sy - 8, "h = " + cm(o.h), "middle", "rf-dim");
    svgs.push(rfSvg(sw + 110, sy + th + 54, t("rf_slab_sec"), S));
    return rfWrap(svgs, t("rf_slab_note"));
  }

  // ----- Escalier (coupe longitudinale, développé) -----
  function drawStairs(o) {
    // o: { n1, n2, riser, tread, landing (m, 0 if none), slab, main, dist, top, shapeTxt }
    var flights = o.n2 ? [o.n1, o.n2] : [o.n1];
    var run = flights.reduce(function (a, n) { return a + (n - 1) * o.tread; }, 0) + (o.landing || 0);
    var rise = (o.n1 + (o.n2 || 0)) * o.riser;
    var sc = Math.min(520 / run, 230 / rise), x0 = 50, y0 = 40 + rise * sc;   // y0 = ground level
    var e = Math.max(o.slab * sc, 10), out = "", top = [], bot = [];
    var x = x0, y = y0, k;
    // flight profile (steps) + soffit
    var pts = ["M" + x + "," + y];
    function flight(n) {
      for (k = 0; k < n; k++) {
        y -= o.riser * sc; pts.push("L" + x.toFixed(1) + "," + y.toFixed(1));
        if (k < n - 1) { x += o.tread * sc; pts.push("L" + x.toFixed(1) + "," + y.toFixed(1)); }
      }
    }
    var segs = [];   // soffit segments for bars
    var sx = x, sy = y;
    var rs = o.riser * sc;
    flight(flights[0]); segs.push([sx, sy, x, y + rs]);
    if (flights.length === 2) {
      var lx0 = x; x += o.landing * sc; pts.push("L" + x.toFixed(1) + "," + y.toFixed(1)); segs.push([lx0, y, x, y]);
      sx = x; sy = y; flight(flights[1]); segs.push([sx, sy, x, y + rs]);
    }
    segs.push([x, y, x + 0.6 * o.tread * sc, y]);
    x += 0.6 * o.tread * sc; pts.push("L" + x.toFixed(1) + "," + y.toFixed(1));
    var xEnd = x, yTop = y;
    // join consecutive offset segments at their intersections

    // soffit polyline offset by e (perpendicular approx: vertical offset e / cos)
    var soff = [];
    segs.forEach(function (s0) {
      var dx = s0[2] - s0[0], dy = s0[3] - s0[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len, ny = dx / len;           // normal pointing down-right
      if (ny < 0) { nx = -nx; ny = -ny; }
      soff.push([s0[0] + nx * e, s0[1] + ny * e, s0[2] + nx * e, s0[3] + ny * e, nx, ny]);
    });
    function inter(a, b) {
      var x1 = a[0], y1 = a[1], x2 = a[2], y2 = a[3], x3 = b[0], y3 = b[1], x4 = b[2], y4 = b[3];
      var den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      if (Math.abs(den) < 1e-6) return [x2, y2];
      var tt = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
      return [x1 + tt * (x2 - x1), y1 + tt * (y2 - y1)];
    }
    for (k = 0; k < soff.length - 1; k++) {
      var ip = inter(soff[k], soff[k + 1]);
      soff[k][2] = ip[0]; soff[k][3] = ip[1]; soff[k + 1][0] = ip[0]; soff[k + 1][1] = ip[1];
    }
    soff[0][0] = x0 - 10; soff[0][1] = soff[0][1] + (soff[0][0] - (x0 - 10)) * 0;
    var poly = pts.join(" ") + " L" + xEnd + "," + (yTop + e);
    for (k = soff.length - 1; k >= 0; k--) poly += " L" + soff[k][2].toFixed(1) + "," + soff[k][3].toFixed(1) + " L" + soff[k][0].toFixed(1) + "," + soff[k][1].toFixed(1);
    poly += " L" + (x0 - 10) + "," + (y0 + e) + " L" + (x0 - 10) + "," + y0 + " Z";
    out += P_(poly, RF.edge, 1.4, RF.conc);
    out += L_(x0 - 40, y0, x0, y0, RF.edge, 1.2) + L_(xEnd, yTop, xEnd + 40, yTop, RF.edge, 1.2);
    // main bottom bars (parallel to soffit, inside cover)
    var c = 6, d = "";
    soff.forEach(function (s0, i) {
      var ax = s0[0] - s0[4] * c, ay = s0[1] - s0[5] * c, bx = s0[2] - s0[4] * c, by = s0[3] - s0[5] * c;
      d += (i === 0 ? "M" + (ax - 22) + "," + (ay + 2) + " L" : " L") + ax.toFixed(1) + "," + ay.toFixed(1) + " L" + bx.toFixed(1) + "," + by.toFixed(1);
      var nn = Math.max(3, Math.round(Math.hypot(bx - ax, by - ay) / 18));
      for (var j = 0; j <= nn; j++) out += C_(ax + (bx - ax) * j / nn - s0[4] * 5, ay + (by - ay) * j / nn - s0[5] * 5, 2.4, RF.sec);
    });
    d += " L" + (xEnd + 22) + "," + (yTop + e - c);
    out += P_(d, RF.main, 2.4);
    // top bars (chapeaux) at both supports
    var cl = Math.min(60, 0.25 * run * sc);
    out += P_("M" + (x0 - 28) + "," + (y0 + 4) + " L" + (x0 - 6) + "," + (y0 + 4) + " L" + (x0 + cl * 0.7) + "," + (y0 - cl * 0.7 * o.riser / o.tread + 4), "#b7791f", 2.2);
    out += P_("M" + (xEnd + 28) + "," + (yTop + 5) + " L" + (xEnd - cl) + "," + (yTop + 5), "#b7791f", 2.2);
    out += T_(x0 + 30, y0 + e + 28, t("rf_main") + " HA" + o.main.phi + " e = " + cm(o.main.spacing), "start", "rf-lbl rf-red");
    out += T_(x0 + 30, y0 + e + 44, t("rf_dist") + " HA" + o.dist.phi + " e = " + cm(o.dist.spacing), "start", "rf-lbl rf-blue");
    out += T_(x0 + 30, y0 + e + 60, t("rf_chap") + " HA" + o.top.phi + " e = " + cm(o.top.spacing), "start", "rf-lbl rf-orange");
    out += T_(xEnd + 30, yTop - 8, o.shapeTxt, "end", "rf-lbl");
    return rfWrap([rfSvg(Math.max(640, xEnd + 70), y0 + e + 74, t("rf_stair_sec"), out),
      stairCross(o.width, o.slab, o.riser, o.main, o.dist)], t("rf_stair_note"));
  }

  // ----- Coupe transversale d'une paillasse d'escalier -----
  function stairCross(width, slab, riser, main, dist, title) {
    var W = 330, sc = Math.min(260 / width, 90 / (slab + riser)), w = width * sc, e = Math.max(slab * sc, 14), rh = Math.max(riser * sc, 10);
    var x = 50, y = 40 + rh, out = "";
    out += R_(x, y - rh, w, rh, "#f6f7f9", RF.edge, 1, 0).replace("/>", ' stroke-dasharray="4 3"/>');
    out += R_(x, y, w, e, RF.conc, RF.edge, 1.4);
    var n = Math.max(3, Math.min(40, Math.round(width / main.spacing) + 1)), c = 6;
    out += L_(x + c, y + e - c - 7, x + w - c, y + e - c - 7, RF.sec, 2);
    for (var i = 0; i < n; i++) out += C_(x + c + 4 + (w - 2 * c - 8) * i / (n - 1), y + e - c - 2, 3.2, RF.main);
    out += dimH(x, x + w, y + e + 18, m2(width)) + dimV(x - 14, y, y + e, cm(slab));
    out += T_(x + w + 10, y + e - 2, "HA" + main.phi + " e = " + cm(main.spacing), "start", "rf-lbl rf-red");
    out += T_(x + w + 10, y + e - 18, t("rf_dist") + " HA" + dist.phi + " e = " + cm(dist.spacing), "start", "rf-lbl rf-blue");
    out += T_(x + w / 2, y - rh - 6, t("rf_step"), "middle", "rf-dim");
    return rfSvg(W + 200, y + e + 34, title || t("rf_stair_cross"), out, true);
  }

  // ----- Escalier hélicoïdal -----
  function drawSpiral(o) {
    // o: { R, r0, theta, n, solidCore, ss (spiralSteel), slab, riser }
    var cx = 170, cy = 160, Rp = 125, sc = Rp / o.R, rp = Math.max(o.r0 * sc, 8), out = "", svgs = [];
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + Rp + '" fill="' + RF.conc + '" stroke="' + RF.edge + '" stroke-width="1.4"/>';
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rp + '" fill="' + (o.solidCore ? "#9aa6b5" : "#fff") + '" stroke="' + RF.edge + '" stroke-width="1.4"/>';
    var perTurn = Math.min(o.n, Math.floor(2 * Math.PI / o.theta));
    for (var k = 0; k <= perTurn; k++) {
      var a = -Math.PI / 2 + k * o.theta;
      out += L_(cx + rp * Math.cos(a), cy + rp * Math.sin(a), cx + Rp * Math.cos(a), cy + Rp * Math.sin(a), RF.edge, 0.9);
    }
    var ss = o.ss;
    if (ss.mode === "core") {
      for (k = 0; k < perTurn; k++) {
        var am = -Math.PI / 2 + (k + 0.5) * o.theta;
        out += L_(cx + rp * 0.4 * Math.cos(am), cy + rp * 0.4 * Math.sin(am), cx + (Rp - 6) * Math.cos(am), cy + (Rp - 6) * Math.sin(am), RF.main, 2);
      }
      [0.45, 0.75].forEach(function (f) {
        var rr = rp + (Rp - rp) * f;
        out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rr.toFixed(1) + '" fill="none" stroke="' + RF.sec + '" stroke-width="1.2" stroke-dasharray="5 3"/>';
      });
      for (k = 0; k < ss.coreBars.n; k++) { var ac = 2 * Math.PI * k / ss.coreBars.n; out += C_(cx + (rp - 5) * Math.cos(ac), cy + (rp - 5) * Math.sin(ac), 2.6, RF.main); }
    } else {
      var nArc = Math.max(3, Math.min(10, Math.round((o.R - o.r0) / ss.main.spacing)));
      for (k = 0; k < nArc; k++) {
        var rr2 = rp + 6 + (Rp - rp - 12) * k / (nArc - 1);
        out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rr2.toFixed(1) + '" fill="none" stroke="' + RF.main + '" stroke-width="1.6"/>';
      }
      for (k = 0; k < perTurn; k++) {
        var ar = -Math.PI / 2 + (k + 0.5) * o.theta;
        out += L_(cx + (rp + 3) * Math.cos(ar), cy + (rp + 3) * Math.sin(ar), cx + (Rp - 3) * Math.cos(ar), cy + (Rp - 3) * Math.sin(ar), RF.sec, 1.1, "4 3");
      }
    }
    out += dimH(cx - Rp, cx + Rp, cy + Rp + 18, "Ø " + m2(2 * o.R));
    var lx = cx + Rp + 24;
    if (ss.mode === "core") {
      out += T_(lx, 60, barLbl(ss.bars) + " / " + t("rf_per_step"), "start", "rf-lbl rf-red");
      out += T_(lx, 76, t("rf_top_cant"), "start", "rf-lbl rf-red");
      out += T_(lx, 100, t("rf_dist") + " HA8 e = 20 cm", "start", "rf-lbl rf-blue");
      out += T_(lx, 124, t("rf_core") + " : " + barLbl(ss.coreBars), "start", "rf-lbl"); out += T_(lx, 140, t("rf_min"), "start", "rf-lbl");
    } else {
      out += T_(lx, 60, t("rf_helix_main"), "start", "rf-lbl rf-red");
      out += T_(lx, 76, "HA" + ss.main.phi + " e = " + cm(ss.main.spacing), "start", "rf-lbl rf-red");
      out += T_(lx, 100, t("rf_radial") + " HA" + ss.dist.phi + " e = " + cm(ss.dist.spacing), "start", "rf-lbl rf-blue");
    }
    svgs.push(rfSvg(lx + 240, cy + Rp + 36, t("rf_spiral_plan"), out, true));
    // radial section
    var S = "", w = o.R - o.r0, s2 = 300 / w, sx = 110, sy = 70;
    if (ss.mode === "core") {
      var th = Math.max(ss.heq * s2, 22);
      S += R_(sx - 50, sy - 40, 50, th + 90, "#9aa6b5", RF.edge, 1.2);
      S += R_(sx, sy, 300, th, RF.conc, RF.edge, 1.4);
      S += P_("M" + (sx - 30) + "," + (sy + 40) + " L" + (sx - 30) + "," + (sy + 7) + " L" + (sx + 294) + "," + (sy + 7) + " L" + (sx + 294) + "," + (sy + 18), RF.main, 2.4);
      S += L_(sx - 10, sy + th - 7, sx + 294, sy + th - 7, RF.sec, 1.6);
      for (k = 1; k < 4; k++) S += C_(sx + 300 * k / 4, sy + 12, 2.6, RF.sec);
      S += dimH(sx, sx + 300, sy + th + 18, m2(w)) + dimV(sx + 316, sy, sy + th, cm(ss.heq));
      S += T_(sx - 25, sy + th + 66, t("rf_core"), "middle", "rf-lbl");
      S += T_(sx + 150, sy - 8, barLbl(ss.bars) + " " + t("rf_anch_core"), "middle", "rf-lbl rf-red");
    } else {
      var th2 = Math.max(o.slab * s2, 18);
      S += R_(sx, sy, 300, th2, RF.conc, RF.edge, 1.4);
      S += L_(sx + 6, sy + th2 - 12, sx + 294, sy + th2 - 12, RF.sec, 1.8);
      var nd = Math.max(3, Math.min(20, Math.round(w / ss.main.spacing) + 1));
      for (k = 0; k < nd; k++) S += C_(sx + 9 + 282 * k / (nd - 1), sy + th2 - 7, 3, RF.main);
      S += dimH(sx, sx + 300, sy + th2 + 18, m2(w)) + dimV(sx - 14, sy, sy + th2, cm(o.slab));
      S += T_(sx + 150, sy - 8, t("rf_helix_dots"), "middle", "rf-lbl rf-red");
    }
    svgs.push(rfSvg(500, sy + 150, t("rf_spiral_sec"), S, true));
    return rfWrap(svgs, t(ss.mode === "core" ? "rf_spiral_note_core" : "rf_spiral_note_helix"));
  }

  // ----- Pieux -----
  function drawPile(o) {
    // o: { D, L, bars {n, phi}, cage (pileCage), n (number of piles) }
    var svgs = [], cx = 140, cy = 120, Rp = 80, out = "";
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + Rp + '" fill="' + RF.conc + '" stroke="' + RF.edge + '" stroke-width="1.4"/>';
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (Rp - 12) + '" fill="none" stroke="' + RF.stir + '" stroke-width="1.8"/>';
    for (var k = 0; k < o.bars.n; k++) { var a = 2 * Math.PI * k / o.bars.n - Math.PI / 2; out += C_(cx + (Rp - 18) * Math.cos(a), cy + (Rp - 18) * Math.sin(a), 4.5, RF.main); }
    out += dimH(cx - Rp, cx + Rp, cy + Rp + 18, "Ø " + cm(o.D));
    out += T_(cx + Rp + 16, cy - 24, barLbl(o.bars), "start", "rf-lbl rf-red");
    out += T_(cx + Rp + 16, cy - 6, t("rf_spiral_hoop") + " HA" + o.cage.phiT, "start", "rf-lbl rf-green");
    out += T_(cx + Rp + 16, cy + 12, t("rf_cover") + " 7 cm", "start", "rf-lbl");
    svgs.push(rfSvg(420, cy + Rp + 34, t("rf_pile_sec"), out, true));
    // elevation
    var E = "", ex = 120, ew = 44, ey = 70, eh = 300, capH = 40;
    E += R_(ex - 50, ey - capH, ew + 100, capH, "#cfd6df", RF.edge, 1.2);
    E += R_(ex, ey, ew, eh, RF.conc, RF.edge, 1.4);
    var anch = Math.min(capH - 6, 30);
    E += L_(ex + 8, ey - anch, ex + 8, ey + eh - 8, RF.main, 2.2) + L_(ex + ew - 8, ey - anch, ex + ew - 8, ey + eh - 8, RF.main, 2.2);
    var headPx = Math.min(eh * 0.4, o.cage.headLen / o.L * eh), yy = ey + 4;
    while (yy < ey + eh - 8) {
      E += L_(ex + 4, yy, ex + ew - 4, yy + 4, RF.stir, 1.1);
      yy += (yy - ey < headPx) ? 6 : 14;
    }
    E += dimV(ex - 16, ey, ey + eh, m2(o.L));
    E += L_(ex + ew + 6, ey, ex + ew + 6, ey + headPx, RF.stir, 1) ;
    E += T_(ex + ew + 58, ey - capH + 24, t("rf_pile_cap"), "start", "rf-lbl");
    E += T_(ex + ew + 58, ey + 6, t("rf_pile_anchor") + " ≥ " + cm(o.cage.anchor), "start", "rf-lbl rf-red");
    E += T_(ex + ew + 14, ey + 30, t("rf_spiral_hoop") + " HA" + o.cage.phiT + " e = " + cm(o.cage.sHead), "start", "rf-lbl rf-green");
    E += T_(ex + ew + 14, ey + 46, t("rf_head_zone") + " " + m2(o.cage.headLen), "start", "rf-lbl rf-green");
    E += T_(ex + ew + 14, ey + headPx + 40, t("rf_spiral_hoop") + " HA" + o.cage.phiT + " e = " + cm(o.cage.sRun), "start", "rf-lbl rf-green");
    E += T_(ex + ew + 14, ey + eh / 2 + 60, barLbl(o.bars) + " " + t("rf_full_len"), "start", "rf-lbl rf-red");
    svgs.push(rfSvg(500, ey + eh + 24, t("rf_pile_elev"), E, true));
    // group plan
    if (o.n > 1) {
      var P = "", nCol = Math.ceil(Math.sqrt(o.n)), nRow = Math.ceil(o.n / nCol), sp = 3 * o.D, ed = 0.75 * o.D;
      var Wc = (nCol - 1) * sp + 2 * ed, Hc = (nRow - 1) * sp + 2 * ed, s3 = Math.min(260 / Wc, 180 / Hc), px0 = 60, py0 = 40;
      P += R_(px0, py0, Wc * s3, Hc * s3, "#e6ebf1", RF.edge, 1.4);
      for (k = 0; k < o.n; k++) {
        var ci = k % nCol, ri = Math.floor(k / nCol);
        P += '<circle cx="' + (px0 + (ed + ci * sp) * s3).toFixed(1) + '" cy="' + (py0 + (ed + ri * sp) * s3).toFixed(1) + '" r="' + (o.D / 2 * s3).toFixed(1) + '" fill="' + RF.conc + '" stroke="' + RF.ink + '" stroke-width="1.2"/>';
      }
      if (nCol > 1) P += dimH(px0 + ed * s3, px0 + (ed + sp) * s3, py0 + Hc * s3 + 16, "3 D = " + m2(sp));
      P += T_(px0 + Wc * s3 + 14, py0 + 16, o.n + " " + t("rf_piles"), "start", "rf-lbl");
      P += T_(px0 + Wc * s3 + 14, py0 + 32, t("rf_cap_dims") + " " + m2(Wc) + " × " + m2(Hc), "start", "rf-lbl");
      P += T_(px0 + Wc * s3 + 14, py0 + 48, t("rf_edge") + " " + m2(ed), "start", "rf-lbl");
      svgs.push(rfSvg(560, py0 + Hc * s3 + 40, t("rf_group_plan"), P, true));
    }
    return rfWrap(svgs, t("rf_pile_note"));
  }

  // ===== Notes de calcul =====
  var NC = {
    fr: {
      doc: "Note de calcul", ref: "Référence", date: "Date", project: "Projet", element: "Ouvrage / élément", author: "Établie par",
      project_ph: "Nom du projet", element_ph: "Ex. : poutre P1, niveau R+1", author_ph: "Nom de l'ingénieur",
      print: "Imprimer / PDF", close: "Fermer", open: "Note de calcul",
      s_hyp: "Hypothèses et règlement", s_geo: "Données géométriques", s_load: "Charges et combinaisons", s_eff: "Sollicitations",
      s_steel: "Calcul des armatures", s_check: "Vérifications", s_res: "Ferraillage retenu", s_draw: "Épures et dessins", s_warn: "Conformité et visa",
      code: "Règlement", code_v: "BAEL 91 modifié 99, ELU / ELS, fissuration peu préjudiciable",
      fc: "Résistance du béton", ft: "Résistance à la traction", fe: "Limite élastique de l'acier", fbu: "Contrainte de calcul du béton", fsu: "Contrainte de calcul de l'acier",
      cover: "Enrobage", gc: "Poids volumique du béton armé",
      pp: "Poids propre", G: "Charges permanentes", Q: "Charges d'exploitation", ELU: "Combinaison ELU", ELS: "Combinaison ELS",
      Mu: "Moment ultime", Mt: "Moment en travée", Ma: "Moment sur appui", Vu: "Effort tranchant ultime", Ms: "Moment de service",
      d: "Hauteur utile", mu: "Moment réduit", mulim: "Moment réduit limite", alpha: "Position relative de l'axe neutre", z: "Bras de levier",
      As: "Section d'acier calculée", Amin: "Section minimale (non-fragilité)", Aret: "Section retenue",
      tau: "Contrainte tangente", taulim: "Contrainte tangente limite", st: "Espacement des cadres", stmax: "Espacement maximal",
      defl: "Flèche", defl_ex: "Dispense de vérification (BAEL B.6.5.1)", ok: "vérifié", nok: "non vérifié",
      warn: "Calculs établis conformément au BAEL 91 révisé 99, à partir des données d'entrée indiquées dans la présente note. Les caractéristiques du sol sont celles du rapport géotechnique du projet. Note générée par StructuMate, plateforme d'ingénierie civile.",
      span: "Portée", width: "Largeur", height: "Hauteur", support: "Conditions d'appui",
      sup_simple: "deux appuis simples (isostatique)", sup_fixed: "encastrée aux deux extrémités", sup_cant: "console (encastrée à une extrémité)", sup_cont: "poutre continue (hyperstatique)",
      spans: "Portées", method_cont: "Méthode", method_cont_v: "analyse élastique, théorème des trois moments (Clapeyron), charges d'exploitation alternées",
      react: "Réactions d'appui maximales (ELU)", bottom: "Aciers inférieurs", top: "Aciers supérieurs", hangers: "Aciers de montage", stirrups: "Cadres",
      vol: "Volume de béton", steelw: "Poids d'acier",
      t_beam: "Poutre en béton armé", t_col: "Poteau en béton armé", t_pad: "Semelle isolée sous poteau", t_strip: "Semelle filante sous mur",
      t_pile: "Fondation profonde sur pieux", t_slab: "Dalle pleine en béton armé", t_stair: "Escalier en béton armé", t_spiral: "Escalier hélicoïdal en béton armé",
      sec: "Section", circle: "circulaire", rect: "rectangulaire", l0: "Hauteur libre", lf: "Longueur de flambement", i: "Rayon de giration", lambda: "Élancement",
      Br: "Section réduite", Nu: "Effort normal ultime", Ns: "Effort normal de service", Ath: "Section d'acier théorique", Amax: "Section maximale (5 %)",
      ties: "Armatures transversales", e1: "Excentricité du 1er ordre", ea: "Excentricité additionnelle", e2: "Excentricité du 2e ordre", Mtot: "Moment de calcul",
      method_bend: "Méthode", method_bend_v: "équilibre de la section (bloc rectangulaire 0,8 y, εbc = 3,5 ‰), armatures symétriques, recherche de la section minimale",
      q_soil: "Contrainte admissible du sol", S: "Surface nécessaire", sigma: "Contrainte sur le sol", Ax: "Aciers parallèles à A", Ay: "Aciers parallèles à B",
      bielles: "Méthode des bielles", wall: "Épaisseur du mur", length: "Longueur", dist: "Aciers de répartition", blind: "Béton de propreté",
      D: "Diamètre du pieu", L: "Longueur du pieu", Ap: "Section de pointe", qp: "Résistance de pointe unitaire", qs: "Frottement latéral unitaire",
      Qp: "Effort de pointe", Qs: "Frottement latéral", Qu: "Charge limite", Qadm: "Charge admissible (sol)", Qstr: "Limite de résistance du béton", Qd: "Capacité retenue",
      npile: "Nombre de pieux", load: "Charge par pieu", stress: "Contrainte dans le béton", cage: "Cage d'armatures", spirals: "Spires", spacing3D: "Entraxe minimal",
      Lx: "Petite portée", Ly: "Grande portée", h: "Épaisseur", alpha_s: "Rapport des portées", behav: "Fonctionnement", two: "porte dans deux sens", one: "porte dans un seul sens",
      mux: "Coefficient μx", muy: "Coefficient μy", M0x: "Moment isostatique M0x", M0y: "Moment isostatique M0y", cont: "Panneau", iso: "isolé", contin: "continu",
      meshX: "Nappe inférieure // Lx", meshY: "Nappe inférieure // Ly", chap: "Chapeaux sur appuis", hmin: "Épaisseur conseillée",
      risers: "Nombre de contremarches", riser: "Hauteur de marche", tread: "Giron", blondel: "Règle de Blondel", slab: "Épaisseur de paillasse", shape: "Forme",
      cosA: "Inclinaison", G_stair: "Charge permanente (paillasse + marches + revêtements)", main: "Aciers principaux",
      model: "Modèle", core: "marches en console encastrées dans le noyau", helix: "paillasse hélicoïdale développée sur la ligne de foulée",
      gAvg: "Giron moyen de la marche", heq: "Épaisseur équivalente", coreBars: "Aciers du noyau (minimum)", walk: "Longueur développée (ligne de foulée)",
      outer: "Diamètre extérieur", inner: "Diamètre du noyau / jour",
      sign_by: "Ingénieur", sign_date: "Date", sign_visa: "Visa / cachet",
      skin: "Armatures de peau", skin_no: "non requises"
    },
    en: {
      doc: "Calculation note", ref: "Reference", date: "Date", project: "Project", element: "Structure / element", author: "Prepared by",
      project_ph: "Project name", element_ph: "E.g. beam B1, first floor", author_ph: "Engineer's name",
      print: "Print / PDF", close: "Close", open: "Calculation note",
      s_hyp: "Assumptions and code", s_geo: "Geometry", s_load: "Loads and combinations", s_eff: "Internal forces",
      s_steel: "Reinforcement design", s_check: "Checks", s_res: "Adopted reinforcement", s_draw: "Diagrams and drawings", s_warn: "Compliance and approval",
      code: "Design code", code_v: "BAEL 91 revised 99, ULS / SLS, non-aggressive exposure",
      fc: "Concrete strength", ft: "Tensile strength", fe: "Steel yield strength", fbu: "Concrete design stress", fsu: "Steel design stress",
      cover: "Cover", gc: "Reinforced concrete unit weight",
      pp: "Self-weight", G: "Permanent loads", Q: "Imposed loads", ELU: "ULS combination", ELS: "SLS combination",
      Mu: "Ultimate moment", Mt: "Midspan moment", Ma: "Support moment", Vu: "Ultimate shear force", Ms: "Service moment",
      d: "Effective depth", mu: "Reduced moment", mulim: "Limit reduced moment", alpha: "Relative neutral axis depth", z: "Lever arm",
      As: "Calculated steel area", Amin: "Minimum steel (non-brittleness)", Aret: "Adopted steel area",
      tau: "Shear stress", taulim: "Limit shear stress", st: "Stirrup spacing", stmax: "Maximum spacing",
      defl: "Deflection", defl_ex: "Check not required (BAEL B.6.5.1)", ok: "satisfied", nok: "not satisfied",
      warn: "Calculations carried out in accordance with BAEL 91 revised 99, based on the input data stated in this note. Soil properties are those of the project geotechnical report. Note generated by StructuMate, civil engineering platform.",
      span: "Span", width: "Width", height: "Depth", support: "Support conditions",
      sup_simple: "simply supported (statically determinate)", sup_fixed: "fixed at both ends", sup_cant: "cantilever (fixed at one end)", sup_cont: "continuous beam (statically indeterminate)",
      spans: "Spans", method_cont: "Method", method_cont_v: "elastic analysis, three-moment theorem (Clapeyron), alternating imposed loads",
      react: "Maximum support reactions (ULS)", bottom: "Bottom bars", top: "Top bars", hangers: "Hanger bars", stirrups: "Stirrups",
      vol: "Concrete volume", steelw: "Steel weight",
      t_beam: "Reinforced concrete beam", t_col: "Reinforced concrete column", t_pad: "Pad footing under column", t_strip: "Strip footing under wall",
      t_pile: "Deep foundation on piles", t_slab: "Reinforced concrete solid slab", t_stair: "Reinforced concrete staircase", t_spiral: "Reinforced concrete spiral staircase",
      sec: "Section", circle: "circular", rect: "rectangular", l0: "Clear height", lf: "Buckling length", i: "Radius of gyration", lambda: "Slenderness",
      Br: "Reduced section", Nu: "Ultimate axial force", Ns: "Service axial force", Ath: "Theoretical steel area", Amax: "Maximum steel (5 %)",
      ties: "Transverse reinforcement", e1: "First-order eccentricity", ea: "Additional eccentricity", e2: "Second-order eccentricity", Mtot: "Design moment",
      method_bend: "Method", method_bend_v: "section equilibrium (0.8 y rectangular block, εbc = 3.5 ‰), symmetric reinforcement, minimum area search",
      q_soil: "Allowable soil pressure", S: "Required area", sigma: "Soil pressure", Ax: "Bars parallel to A", Ay: "Bars parallel to B",
      bielles: "Strut-and-tie method", wall: "Wall thickness", length: "Length", dist: "Distribution bars", blind: "Blinding concrete",
      D: "Pile diameter", L: "Pile length", Ap: "Toe area", qp: "Unit end bearing", qs: "Unit skin friction",
      Qp: "End bearing", Qs: "Skin friction", Qu: "Ultimate load", Qadm: "Allowable load (soil)", Qstr: "Concrete strength limit", Qd: "Capacity used",
      npile: "Number of piles", load: "Load per pile", stress: "Concrete stress", cage: "Reinforcement cage", spirals: "Spirals", spacing3D: "Minimum spacing",
      Lx: "Short span", Ly: "Long span", h: "Thickness", alpha_s: "Span ratio", behav: "Behaviour", two: "spans two ways", one: "spans one way",
      mux: "Coefficient μx", muy: "Coefficient μy", M0x: "Simply supported moment M0x", M0y: "Simply supported moment M0y", cont: "Panel", iso: "isolated", contin: "continuous",
      meshX: "Bottom mesh // Lx", meshY: "Bottom mesh // Ly", chap: "Top bars over supports", hmin: "Recommended thickness",
      risers: "Number of risers", riser: "Riser height", tread: "Tread", blondel: "Blondel's rule", slab: "Waist slab thickness", shape: "Shape",
      cosA: "Slope", G_stair: "Permanent load (waist + steps + finishes)", main: "Main bars",
      model: "Model", core: "steps cantilevering from the core", helix: "helical waist slab unfolded along the walking line",
      gAvg: "Mean step tread", heq: "Equivalent thickness", coreBars: "Core steel (minimum)", walk: "Unfolded length (walking line)",
      outer: "Outer diameter", inner: "Core / well diameter",
      sign_by: "Engineer", sign_date: "Date", sign_visa: "Signature / stamp",
      skin: "Skin reinforcement", skin_no: "not required"
    }
  };
  function nc(k) { var d = NC[lang] || NC.fr; return d[k] || NC.fr[k] || k; }
  var NOTES = {}, noteSeq = 0;
  function F(v, n) { return fmt(v, n === undefined ? 2 : n); }

  function noteMaterials(fc, fe, cover) {
    var ft = 0.6 + 0.06 * fc;
    return { h: nc("s_hyp"), rows: [
      [nc("code"), "", nc("code_v")],
      [nc("fc"), "fc28", F(fc, 0) + " MPa"],
      [nc("ft"), "ft28 = 0,6 + 0,06 fc28", F(ft, 2) + " MPa"],
      [nc("fe"), "fe", F(fe, 0) + " MPa"],
      [nc("fbu"), "fbu = 0,85 fc28 / (θ γb) ; γb = 1,5", F(0.85 * fc / 1.5, 2) + " MPa"],
      [nc("fsu"), "fsu = fe / γs ; γs = 1,15", F(fe / 1.15, 1) + " MPa"],
      [nc("gc"), "γ", "25 kN/m³"],
      [nc("cover"), "c", cover]
    ] };
  }
  function bendRows(label, Mu, b, d, fc, fe) {
    var bs = window.SMCalc.bendingSteel(Mu, b, d, fc, fe);
    var al = bs.ok ? 1.25 * (1 - Math.sqrt(1 - 2 * bs.mu)) : NaN;
    var rows = [
      [label + " — " + nc("mu"), "μ = Mu / (b d² fbu) = " + F(Mu / 1000, 4) + " / (" + F(b, 2) + " × " + F(d, 3) + "² × " + F(0.85 * fc / 1.5, 2) + ")", F(bs.mu, 4)],
      [nc("mulim"), "μlim (" + (fe >= 500 ? "Fe E500" : "Fe E400") + ")", F(bs.muLim, 3) + (bs.ok ? " → μ ≤ μlim ✓ (A' = 0)" : " → μ > μlim ✗")]
    ];
    if (bs.ok) rows.push(
      [nc("alpha"), "α = 1,25 (1 − √(1 − 2μ))", F(al, 4)],
      [nc("z"), "z = d (1 − 0,4 α)", F(bs.z, 3) + " m"],
      [nc("As"), "As = Mu / (z fsu)", F(bs.As, 2) + " cm²"]
    );
    return rows;
  }
  function skinNoteRow(sk, h) {
    if (!sk) return [nc("skin"), "h = " + F(h * 100, 0) + " cm < 50 cm", nc("skin_no")];
    return [nc("skin"), "h ≥ 50 cm : Ap = 3 cm²/m × h = 3 × " + F(h, 2) + " (" + (lang === "en" ? "per face" : "par face") + ") ; e ≤ 25 cm",
      F(sk.Aface, 2) + " cm² → " + sk.n + " HA" + sk.phi + " / face (" + F(sk.area, 2) + " cm²)"];
  }
  function noteButton(note) {
    var id = "n" + (++noteSeq);
    NOTES[id] = note;
    return '<div class="nc-open"><button type="button" class="btn-primary" data-note="' + id + '">📄 ' + esc(nc("open")) + "</button></div>";
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function openNote(note) {
    var now = note.at ? new Date(note.at) : new Date();
    var ref = note.ref || ("SM-" + now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + "-" + pad2(now.getHours()) + pad2(now.getMinutes()));
    var dateTxt = now.toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR");
    var h = '<div class="nc-toolbar"><button type="button" class="btn-primary" id="ncPrint">🖨️ ' + esc(nc("print")) + '</button><button type="button" class="btn-ghost" id="ncClose">' + esc(nc("close")) + "</button></div>";
    h += '<article class="nc-doc">';
    h += '<header class="nc-head"><div class="nc-brand"><img src="/logo.svg" alt="" width="34" height="34"><div><strong>StructuMate</strong><span>' + esc(lang === "en" ? "Civil engineering on Pi" : "Ingénierie civile sur Pi") + "</span></div></div>" +
      '<div class="nc-meta"><div><b>' + esc(nc("ref")) + " :</b> " + ref + "</div><div><b>" + esc(nc("date")) + " :</b> " + esc(dateTxt) + "</div></div></header>";
    h += '<h1 class="nc-title">' + esc(note.docLabel || nc("doc")) + " — " + esc(note.title) + "</h1>";
    if (!note.receipt) h += '<table class="nc-fields"><tr><th>' + esc(nc("project")) + '</th><td contenteditable="true" data-ph="' + esc(nc("project_ph")) + '"></td></tr>' +
      "<tr><th>" + esc(nc("element")) + '</th><td contenteditable="true" data-ph="' + esc(nc("element_ph")) + '"></td></tr>' +
      "<tr><th>" + esc(nc("author")) + '</th><td contenteditable="true" data-ph="' + esc(nc("author_ph")) + '"></td></tr></table>';
    var num_ = 0;
    note.sections.forEach(function (s) {
      num_++;
      h += '<section class="nc-sec"><h2>' + num_ + ". " + esc(s.h) + "</h2>";
      if (s.text && !s.table) h += "<p>" + esc(s.text) + "</p>";
      if (s.rows && s.rows.length) {
        h += '<table class="nc-table"><tbody>' + s.rows.map(function (r) {
          if (!r[1]) return "<tr><td>" + esc(r[0]) + '</td><td class="nc-v" colspan="2">' + esc(r[2]) + "</td></tr>";
          return "<tr><td>" + esc(r[0]) + '</td><td class="nc-f">' + esc(r[1]) + '</td><td class="nc-v">' + esc(r[2]) + "</td></tr>";
        }).join("") + "</tbody></table>";
      }
      if (s.table) {
        h += '<table class="nc-grid"><thead><tr>' + s.table.head.map(function (x) { return "<th>" + esc(x) + "</th>"; }).join("") + "</tr></thead><tbody>" +
          s.table.rows.map(function (r) { return "<tr>" + r.map(function (x) { return "<td>" + esc(x) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table>";
        if (s.text) h += "<p>" + esc(s.text) + "</p>";
      }
      if (s.html) h += '<div class="nc-fig">' + s.html + "</div>";
      h += "</section>";
    });
    if (note.receipt) {
      h += '<p class="nc-warn">' + esc(note.warn) + "</p>";
    } else {
    num_++;
    h += '<section class="nc-sec"><h2>' + num_ + ". " + esc(nc("s_warn")) + '</h2><p class="nc-warn">' + esc(note.warn || nc("warn")) + "</p>" +
      '<table class="nc-sign"><tr><th>' + esc(nc("sign_by")) + "</th><th>" + esc(nc("sign_date")) + "</th><th>" + esc(nc("sign_visa")) + "</th></tr>" +
      '<tr><td contenteditable="true"></td><td contenteditable="true"></td><td></td></tr></table></section>';
    }
    h += '<footer class="nc-foot">StructuMate — ' + esc(location.host) + " — " + ref + "</footer></article>";
    var m = document.getElementById("ncModal");
    if (!m) { m = document.createElement("div"); m.id = "ncModal"; document.body.appendChild(m); }
    m.innerHTML = h;
    m.className = "show";
    document.body.classList.add("nc-open-body");
    m.scrollTop = 0;
    document.getElementById("ncClose").onclick = function () { m.className = ""; m.innerHTML = ""; document.body.classList.remove("nc-open-body"); };
    document.getElementById("ncPrint").onclick = function () { window.print(); };
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest ? ev.target.closest("[data-note]") : null;
    if (b && NOTES[b.getAttribute("data-note")]) openNote(NOTES[b.getAttribute("data-note")]);
  });

  // ----- Contenu des notes par élément -----
  function noteBeam(inp, r, extraHtml) {
    var sup = inp.support, fc = inp.fc, fe = inp.fe, ft = 0.6 + 0.06 * fc, L = inp.L;
    var supTxt = { simple: nc("sup_simple"), fixed: nc("sup_fixed"), cantilever: nc("sup_cant") }[sup];
    var G = inp.g + r.pp;
    var sections = [noteMaterials(fc, fe, "3 cm")];
    sections.push({ h: nc("s_geo"), rows: [
      [nc("support"), "", supTxt], [nc("span"), "L", F(L, 2) + " m"], [nc("width"), "b", F(inp.b, 2) + " m"], [nc("height"), "h", F(inp.h, 2) + " m"],
      [nc("d"), "d = 0,9 h", F(r.d, 3) + " m"], [nc("vol"), "b × h × L", F(r.volume, 3) + " m³"]
    ] });
    sections.push({ h: nc("s_load"), rows: [
      [nc("pp"), "25 × b × h", F(r.pp, 2) + " kN/m"], [nc("G"), "G = g + pp = " + F(inp.g, 2) + " + " + F(r.pp, 2), F(G, 2) + " kN/m"],
      [nc("Q"), "q", F(inp.q, 2) + " kN/m"], [nc("ELU"), "pu = 1,35 G + 1,5 Q", F(r.pu, 2) + " kN/m"], [nc("ELS"), "ps = G + Q", F(r.ps, 2) + " kN/m"]
    ] });
    var eff = [];
    if (sup === "cantilever") { eff.push([nc("Mu"), "Mu = pu L² / 2", F(r.Mu, 2) + " kN·m"], [nc("Vu"), "Vu = pu L", F(r.Vu, 2) + " kN"], [nc("Ms"), "Ms = ps L² / 2", F(r.Ms, 2) + " kN·m"]); }
    else if (sup === "fixed") { eff.push([nc("Mt"), "Mt = pu L² / 24", F(r.Mu, 2) + " kN·m"], [nc("Ma"), "Ma = − pu L² / 12", "−" + F(r.Mua, 2) + " kN·m"], [nc("Vu"), "Vu = pu L / 2", F(r.Vu, 2) + " kN"], [nc("Ms"), "Ms = ps L² / 24", F(r.Ms, 2) + " kN·m"]); }
    else { eff.push([nc("Mu"), "Mu = pu L² / 8", F(r.Mu, 2) + " kN·m"], [nc("Vu"), "Vu = pu L / 2", F(r.Vu, 2) + " kN"], [nc("Ms"), "Ms = ps L² / 8", F(r.Ms, 2) + " kN·m"]); }
    sections.push({ h: nc("s_eff"), rows: eff });
    var st = bendRows(sup === "cantilever" ? nc("top") : nc("bottom"), r.Mu, inp.b, r.d, fc, fe);
    if (r.Mua > 0) st = st.concat(bendRows(nc("top") + " (" + nc("Ma").toLowerCase() + ")", r.Mua, inp.b, r.d, fc, fe));
    st.push([nc("Amin"), "Amin = 0,23 b d ft28 / fe", F(r.Amin, 2) + " cm²"]);
    st.push(skinNoteRow(r.skin, inp.h));
    sections.push({ h: nc("s_steel"), rows: st });
    if (r.ok) {
      var ck = [
        [nc("tau"), "τu = Vu / (b d)", F(r.tau, 3) + " MPa"],
        [nc("taulim"), "min(0,2 fc28 / γb ; 5 MPa)", F(r.tauLim, 2) + " MPa → " + (r.shearOk ? nc("ok") + " ✓" : nc("nok") + " ✗")],
        [nc("st"), "At / st ≥ (τu − 0,3 ft28) b / (0,9 fe / γs) ; At = 2 HA8", F(r.st * 100, 0) + " cm"],
        [nc("stmax"), "st ≤ min(0,9 d ; 40 cm) ; At fe / (b st) ≥ 0,4 MPa", F(Math.min(0.9 * r.d, 0.4) * 100, 0) + " cm"]
      ];
      if (r.deflExempt) ck.push([nc("defl"), "h/L ≥ 1/16 ; h/L ≥ Mt/(10 M0) ; As/(b d) ≤ 4,2/fe", nc("defl_ex") + " ✓"]);
      else ck.push([nc("defl"), "f = k ps L⁴ / (Ev I) ; Ev = 3700 fc28^(1/3)", F(r.deflection * 100, 2) + " cm / " + F(r.limit * 100, 2) + " cm → " + (r.deflection <= r.limit ? nc("ok") + " ✓" : nc("nok") + " ✗")]);
      sections.push({ h: nc("s_check"), rows: ck });
      var res = [[sup === "cantilever" ? nc("top") : nc("bottom"), F(r.As, 2) + " cm²", r.bars.n + " HA" + r.bars.phi + " (" + F(r.bars.area, 2) + " cm²)" + (r.bars.layers === 2 ? " — 2 lits" : "")]];
      if (r.barsA) res.push([nc("top") + " (" + nc("Ma").toLowerCase() + ")", F(r.Asa, 2) + " cm²", r.barsA.n + " HA" + r.barsA.phi + " (" + F(r.barsA.area, 2) + " cm²)"]);
      if (sup !== "cantilever") res.push([nc("hangers"), "", "2 HA10"]);
      if (r.skin) res.push([nc("skin"), "", r.skin.n + " HA" + r.skin.phi + " / face (" + (2 * r.skin.n) + " HA" + r.skin.phi + ")"]);
      res.push([nc("stirrups"), "", "HA8, 2 " + (lang === "en" ? "legs" : "brins") + ", e = " + F(r.st * 100, 0) + " cm"]);
      sections.push({ h: nc("s_res"), rows: res });
    }
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_beam") + " — " + supTxt, sections: sections };
  }

  function noteContBeam(inp, r, extraHtml) {
    var fc = inp.fc, fe = inp.fe, d = 0.9 * inp.h, G = inp.g + r.pp;
    var sections = [noteMaterials(fc, fe, "3 cm")];
    sections.push({ h: nc("s_geo"), rows: [
      [nc("support"), "", nc("sup_cont")], [nc("spans"), "L1 … L" + inp.spans.length, inp.spans.map(function (x) { return F(x, 2); }).join(" ; ") + " m"],
      [nc("width"), "b", F(inp.b, 2) + " m"], [nc("height"), "h", F(inp.h, 2) + " m"], [nc("d"), "d = 0,9 h", F(d, 3) + " m"], [nc("vol"), "b × h × ΣL", F(r.volume, 3) + " m³"]
    ] });
    sections.push({ h: nc("s_load"), rows: [
      [nc("pp"), "25 × b × h", F(r.pp, 2) + " kN/m"], [nc("G"), "G = g + pp", F(G, 2) + " kN/m"], [nc("Q"), "q", F(inp.q, 2) + " kN/m"],
      [nc("ELU"), "1,35 G (toutes travées) + 1,5 Q (travées défavorables)", F(r.pu, 2) + " kN/m max"], [nc("method_cont"), "", nc("method_cont_v")]
    ] });
    var eff = [];
    r.spans.forEach(function (s, i) { eff.push([nc("Mt") + " " + (i + 1), "max M(x), x ≈ " + F(s.x, 2) + " m", F(s.M, 2) + " kN·m"]); });
    r.sups.forEach(function (s) { eff.push([nc("Ma") + " " + (s.j + 1), "L(i) M(i−1) + 2(L(i)+L(i+1)) M(i) + L(i+1) M(i+1) = −Σ p L³/4", F(s.M, 2) + " kN·m"]); });
    eff.push([nc("Vu"), "max |V|", F(r.Vmax, 2) + " kN"], [nc("react"), "R1 … R" + (r.R.length), r.R.map(function (x) { return F(x, 0); }).join(" / ") + " kN"]);
    sections.push({ h: nc("s_eff"), rows: eff });
    var st = [];
    r.spans.forEach(function (s, i) { if (s.ok) st.push([nc("bottom") + " " + (i + 1), "Mu = " + F(s.M, 2) + " kN·m → As = Mu / (z fsu)", F(s.As, 2) + " cm² → " + s.bars.n + " HA" + s.bars.phi]); });
    r.sups.forEach(function (s) { if (s.ok) st.push([nc("top") + " " + (s.j + 1), "Mu = " + F(-s.M, 2) + " kN·m → As = Mu / (z fsu)", F(s.As, 2) + " cm² → " + s.bars.n + " HA" + s.bars.phi]); });
    st.push([nc("Amin"), "0,23 b d ft28 / fe", F(r.Amin, 2) + " cm²"]);
    st.push(skinNoteRow(r.skin, inp.h));
    sections.push({ h: nc("s_steel"), rows: st });
    sections.push({ h: nc("s_check"), rows: [
      [nc("tau"), "τu = Vmax / (b d)", F(r.tau, 3) + " MPa"],
      [nc("taulim"), "min(0,2 fc28 / γb ; 5 MPa)", F(r.tauLim, 2) + " MPa → " + (r.shearOk ? nc("ok") + " ✓" : nc("nok") + " ✗")],
      [nc("st"), "At / st ≥ (τu − 0,3 ft28) b / (0,9 fe / γs)", F(r.st * 100, 0) + " cm"]
    ] });
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_beam") + " — " + nc("sup_cont"), sections: sections };
  }

  function noteColumn(inp, r, extraHtml) {
    var fc = inp.fc, fe = inp.fe, sections = [noteMaterials(fc, fe, "3 cm")];
    var geo = [[nc("sec"), "", r.circle ? nc("circle") + " Ø " + F(inp.D * 100, 0) + " cm" : nc("rect") + " " + F(inp.a * 100, 0) + " × " + F(inp.b * 100, 0) + " cm"],
      [nc("l0"), "l0", F(inp.l0, 2) + " m"], [nc("lf"), "lf = k l0 = " + F(inp.k, 2) + " × " + F(inp.l0, 2), F(r.lf, 2) + " m"],
      [nc("i"), r.circle ? "i = D / 4" : "i = a / √12", F(r.circle ? inp.D / 4 : Math.min(inp.a, inp.b) / Math.sqrt(12), 4) + " m"],
      [nc("lambda"), "λ = lf / i", F(r.lambda, 1) + (r.lambda <= 70 ? " ≤ 70 ✓" : " > 70 ✗")]];
    sections.push({ h: nc("s_geo"), rows: geo });
    sections.push({ h: nc("s_load"), rows: [[nc("G"), "G", F(inp.G, 1) + " kN"], [nc("Q"), "Q", F(inp.Q, 1) + " kN"],
      [nc("Nu"), "Nu = 1,35 G + 1,5 Q", F(r.Nu, 1) + " kN"], [nc("Ns"), "Ns = G + Q", F(inp.G + inp.Q, 1) + " kN"]] });
    if (r.ok) {
      sections.push({ h: nc("s_steel"), rows: [
        [nc("alpha"), r.lambda <= 50 ? "α = 0,85 / (1 + 0,2 (λ/35)²)" : "α = 0,6 (50/λ)²", F(r.alpha, 4)],
        [nc("Br"), r.circle ? "Br = π (D − 2 cm)² / 4" : "Br = (a − 2 cm)(b − 2 cm)", F(r.Br * 1e4, 0) + " cm²"],
        [nc("Ath"), "Ath = (Nu/α − Br fc28 / (0,9 γb)) γs / fe", r.concreteOnly ? "≤ 0" : F(r.Acalc, 2) + " cm²"],
        [nc("Amin"), "max(4 cm²/m × périmètre ; 0,2 % B)", F(r.Amin, 2) + " cm²"],
        [nc("Amax"), "5 % B", F(r.Amax, 2) + " cm²"],
        [nc("Aret"), "", r.bars.n + " HA" + r.bars.phi + " = " + F(r.bars.area, 2) + " cm² (" + F(r.ratio, 2) + " %)"],
        [nc("ties"), "φt ≥ φl / 3 ; st ≤ min(15 φl ; 40 cm ; a + 10 cm)", "HA" + r.phiT + " e = " + F(r.st * 100, 0) + " cm"],
        [nc("vol"), "B × l0", F(r.volume, 3) + " m³"], [nc("steelw"), "+10 %", F(r.steelKg, 1) + " kg"]
      ] });
    }
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_col") + " — " + (lang === "en" ? "centred compression" : "compression centrée"), sections: sections };
  }

  function noteColumnBend(inp, r, extraHtml) {
    var fc = inp.fc, fe = inp.fe, sections = [noteMaterials(fc, fe, "5 cm")];
    sections.push({ h: nc("s_geo"), rows: [[nc("sec"), "b × h", F(inp.b * 100, 0) + " × " + F(inp.h * 100, 0) + " cm"],
      [nc("l0"), "l0", F(inp.l0, 2) + " m"], [nc("lf"), "lf = k l0", F(r.lf, 2) + " m"], [nc("lambda"), "λ = lf √12 / a", F(r.lambda, 1)]] });
    sections.push({ h: nc("s_load"), rows: [[nc("Nu"), "Nu", F(r.Nu, 1) + " kN"], [nc("Mu"), "Mu (1er ordre)", F(r.Mu1, 2) + " kN·m"]] });
    var eff = [];
    if (r.Nu > 0) eff.push([nc("e1"), "e1 = Mu / Nu", F(r.e1 * 100, 2) + " cm"], [nc("ea"), "ea = max(2 cm ; l0 / 250)", F(r.ea * 100, 2) + " cm"],
      [nc("e2"), "e2 = 3 lf² (2 + α φ) / (10⁴ h) ; α = 0,5 ; φ = 2", F(r.e2 * 100, 2) + " cm"], ["lf / h ≤ max(15 ; 20 e1/h)", "", r.forfOk ? nc("ok") + " ✓" : nc("nok") + " ✗"]);
    eff.push([nc("Mtot"), r.Nu > 0 ? "Mu,tot = Nu (e1 + ea + e2)" : "Mu", F(r.Mtot, 2) + " kN·m"]);
    sections.push({ h: nc("s_eff"), rows: eff });
    if (r.ok) sections.push({ h: nc("s_steel"), rows: [
      [nc("method_bend"), "", nc("method_bend_v")],
      [nc("As") + " / face", "", r.Acalc > 0 ? F(r.Acalc, 2) + " cm²" : "0"],
      [nc("Amin"), "max(4 cm²/m × périmètre ; 0,2 % B)", F(r.AminTot, 2) + " cm²"],
      [nc("Aret"), "", r.bars.n + " HA" + r.bars.phi + " / face → " + (2 * r.bars.n) + " HA" + r.bars.phi + " = " + F(r.Atot, 2) + " cm² (" + F(r.ratio, 2) + " %)"],
      [nc("ties"), "φt ≥ φl / 3 ; st ≤ min(15 φl ; 40 cm ; a + 10 cm)", "HA" + r.phiT + " e = " + F(r.st * 100, 0) + " cm"],
      [nc("vol"), "b × h × l0", F(r.volume, 3) + " m³"]
    ] });
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_col") + " — " + (r.Nu > 0 ? (lang === "en" ? "combined bending" : "flexion composée") : (lang === "en" ? "simple bending" : "flexion simple")), sections: sections };
  }

  function noteFooting(inp, r, extraHtml) {
    var fe = inp.fe, fsu = fe / 1.15, sections = [], strip = r.type === "strip";
    sections.push({ h: nc("s_hyp"), rows: [[nc("code"), "", nc("code_v")], [nc("bielles"), "", lang === "en" ? "centred load, rigid footing (d ≥ (A − a)/4)" : "charge centrée, semelle rigide (d ≥ (A − a)/4)"],
      [nc("fe"), "fe", F(fe, 0) + " MPa"], [nc("fsu"), "fsu = fe / 1,15", F(fsu, 1) + " MPa"], [nc("q_soil"), "q̄", F(inp.q, 0) + " kPa"], [nc("cover"), "c", "5 cm"]] });
    var u = strip ? " kN/m" : " kN";
    sections.push({ h: nc("s_load"), rows: [[nc("G"), "G", F(inp.G, 1) + u], [nc("Q"), "Q", F(inp.Q, 1) + u],
      [nc("ELS"), "Ns = G + Q", F(r.Ns, 1) + u], [nc("ELU"), "Nu = 1,35 G + 1,5 Q", F(r.Nu, 1) + u]] });
    if (!strip) {
      sections.push({ h: nc("s_geo"), rows: [
        [nc("S"), "A × B ≥ (Ns + pp) / q̄", F(r.A * r.B, 3) + " m²"],
        ["A / B = a / b", "A × B", F(r.A, 2) + " × " + F(r.B, 2) + " m"],
        [nc("d"), "d ≥ max((A − a)/4 ; (B − b)/4)", F(r.d * 100, 0) + " cm"], [nc("height"), "h = d + 5 cm", F(r.h * 100, 0) + " cm"],
        [nc("pp"), "25 A B h", F(r.weight, 1) + " kN"],
        [nc("sigma"), "σ = (Ns + pp) / (A B) ≤ q̄", F(r.sigma, 0) + " kPa ≤ " + F(inp.q, 0) + " kPa ✓"]
      ] });
      sections.push({ h: nc("s_steel"), rows: [
        [nc("Ax"), "Ax = Nu (A − a) / (8 d fsu)", F(r.Ax, 2) + " cm² → " + r.barsX.n + " HA" + r.barsX.phi + " (e ≈ " + F(r.barsX.spacing * 100, 0) + " cm)"],
        [nc("Ay"), "Ay = Nu (B − b) / (8 d fsu)", F(r.Ay, 2) + " cm² → " + r.barsY.n + " HA" + r.barsY.phi + " (e ≈ " + F(r.barsY.spacing * 100, 0) + " cm)"],
        [nc("vol"), "A B h", F(r.volume, 3) + " m³"], [nc("blind"), "(A + 0,1)(B + 0,1) × 0,05", F(r.blinding, 3) + " m³"]
      ] });
    } else {
      sections.push({ h: nc("s_geo"), rows: [
        [nc("width") + " B", "B ≥ (Ns + pp) / q̄", F(r.B, 2) + " m"], [nc("d"), "d ≥ (B − b) / 4", F(r.d * 100, 0) + " cm"], [nc("height"), "h = d + 5 cm", F(r.h * 100, 0) + " cm"],
        [nc("sigma"), "σ = (Ns + pp) / B ≤ q̄", F(r.sigma, 0) + " kPa ≤ " + F(inp.q, 0) + " kPa ✓"]
      ] });
      sections.push({ h: nc("s_steel"), rows: [
        [nc("main"), "As = Nu (B − b) / (8 d fsu)", F(r.As, 2) + " cm²/m → HA" + r.bars.phi + " e = " + F(r.bars.spacing * 100, 0) + " cm"],
        [nc("dist"), "Ar = max(As / 4 ; 1 cm²/m)", F(r.Ar, 2) + " cm²/m → HA" + r.barsR.phi + " e = " + F(r.barsR.spacing * 100, 0) + " cm"],
        [nc("vol"), "B h L", F(r.volume, 3) + " m³"], [nc("blind"), "(B + 0,1) × 0,05 × L", F(r.blinding, 3) + " m³"]
      ] });
    }
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: strip ? nc("t_strip") : nc("t_pad"), sections: sections };
  }

  function notePiles(inp, r, cage, extraHtml) {
    var sections = [];
    sections.push({ h: nc("s_hyp"), rows: [[lang === "en" ? "Method" : "Méthode", "", lang === "en" ? "static method from soil parameters (pressuremeter / CPT)" : "méthode statique à partir des paramètres de sol (pressiomètre / pénétromètre)"],
      [nc("qp"), "qp", F(inp.qp, 2) + " MPa"], [nc("qs"), "qs", F(inp.qs, 0) + " kPa"], ["Fp ; Fs", "", F(inp.Fp, 1) + " ; " + F(inp.Fs, 1)], [nc("fc"), "fc28", F(inp.fc, 0) + " MPa"], [nc("cover"), "c", "7 cm"]] });
    sections.push({ h: nc("s_geo"), rows: [[nc("D"), "D", F(inp.D, 2) + " m"], [nc("L"), "L", F(inp.L, 2) + " m"], [nc("Ap"), "Ap = π D² / 4", F(r.Ap, 4) + " m²"], [nc("Ns"), "N", F(inp.N, 0) + " kN"]] });
    sections.push({ h: nc("s_eff"), rows: [
      [nc("Qp"), "Qp = qp × Ap", F(r.Qp, 0) + " kN"], [nc("Qs"), "Qs = qs × π D × L", F(r.Qs, 0) + " kN"], [nc("Qu"), "Qu = Qp + Qs", F(r.Qu, 0) + " kN"],
      [nc("Qadm"), "Qadm = Qp / Fp + Qs / Fs", F(r.Qadm, 0) + " kN"], [nc("Qstr"), "0,3 fc28 × Ap", F(r.Qstruct, 0) + " kN"],
      [nc("Qd"), "min(Qadm ; Qstr)", F(r.Qd, 0) + " kN"], [nc("npile"), "n = ⌈N / Qd⌉", String(r.n)], [nc("load"), "N / n", F(r.load, 0) + " kN"],
      [nc("stress"), "σ = (N / n) / Ap", F(r.stress, 2) + " MPa"]
    ] });
    sections.push({ h: nc("s_steel"), rows: [
      [nc("Amin"), "0,5 % Ap", F(r.Asmin, 2) + " cm² → " + r.bars.n + " HA" + r.bars.phi],
      [nc("spirals"), "HA" + cage.phiT + " ; " + (lang === "en" ? "head zone" : "zone de tête") + " " + F(cage.headLen, 2) + " m", "e = " + F(cage.sHead * 100, 0) + " cm puis " + F(cage.sRun * 100, 0) + " cm"],
      [lang === "en" ? "Anchorage in pile cap" : "Ancrage dans le chevêtre", "≥ 40 Ø", F(cage.anchor * 100, 0) + " cm"],
      [nc("spacing3D"), "3 D", F(r.spacing, 2) + " m"], [nc("vol"), "n × Ap × L", F(r.volume, 3) + " m³"]
    ] });
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_pile"), sections: sections };
  }

  function noteSlab(inp, r, extraHtml) {
    var fc = inp.fc, fe = inp.fe, sections = [noteMaterials(fc, fe, "2 à 3 cm")], a = r.alpha;
    sections.push({ h: nc("s_geo"), rows: [[nc("Lx"), "Lx", F(r.Lx, 2) + " m"], [nc("Ly"), "Ly", F(r.Ly, 2) + " m"], [nc("h"), "h", F(inp.h * 100, 0) + " cm"],
      [nc("alpha_s"), "α = Lx / Ly", F(a, 3)], [nc("behav"), "α ≥ 0,4 ?", r.twoWay ? nc("two") : nc("one")], [nc("cont"), "", inp.cont ? nc("contin") : nc("iso")],
      [nc("hmin"), r.twoWay ? (inp.cont ? "Lx / 40" : "Lx / 30") : (inp.cont ? "Lx / 30" : "Lx / 20"), F(r.hMin * 100, 0) + " cm"], [nc("d"), "d = h − 3 cm", F((inp.h - 0.03) * 100, 0) + " cm"]] });
    sections.push({ h: nc("s_load"), rows: [[nc("pp"), "25 h", F(r.pp, 2) + " kN/m²"], [nc("G"), "G = g + pp", F(inp.g + r.pp, 2) + " kN/m²"], [nc("Q"), "q", F(inp.q, 2) + " kN/m²"],
      [nc("ELU"), "pu = 1,35 G + 1,5 Q", F(r.pu, 2) + " kN/m²"]] });
    var eff = [];
    var kS = inp.cont ? 0.75 : 1, kA = inp.cont ? 0.5 : 0.3;
    if (r.twoWay) {
      var mux = 1 / (8 * (1 + 2.4 * Math.pow(a, 3))), muy = Math.max(0.25, a * a * (1 - 0.95 * Math.pow(1 - a, 2)));
      eff.push([nc("mux"), "μx = 1 / (8 (1 + 2,4 α³))", F(mux, 4)], [nc("muy"), "μy = α² (1 − 0,95 (1 − α)²) ≥ 0,25", F(muy, 4)],
        [nc("M0x"), "M0x = μx pu Lx²", F(r.Mx / kS, 2) + " kN·m/m"], [nc("M0y"), "M0y = μy M0x", F(r.My / kS, 2) + " kN·m/m"]);
    } else eff.push([nc("M0x"), "M0 = pu Lx² / 8", F(r.Mx / kS, 2) + " kN·m/m"]);
    eff.push([nc("Mt") + " x", "Mtx = " + F(kS, 2) + " M0x", F(r.Mx, 2) + " kN·m/m"]);
    if (r.twoWay) eff.push([nc("Mt") + " y", "Mty = " + F(kS, 2) + " M0y", F(r.My, 2) + " kN·m/m"]);
    eff.push([nc("Ma"), "Ma = " + F(kA, 2) + " M0x", F(r.Ma, 2) + " kN·m/m"]);
    sections.push({ h: nc("s_eff"), rows: eff });
    var d = inp.h - 0.03, st = bendRows(nc("meshX"), r.Mx, 1, d, fc, fe);
    st.push([nc("Aret") + " // Lx", "max(As ; Amin) ; e ≤ min(3h ; 33 cm)", F(r.Ax, 2) + " cm²/m → HA" + r.mX.phi + " e = " + F(r.mX.spacing * 100, 0) + " cm"]);
    st.push([nc("Aret") + " // Ly", r.twoWay ? "max(As,y ; Amin ; Ax/4) ; e ≤ min(4h ; 45 cm)" : "Ax / 4", F(r.Ay, 2) + " cm²/m → HA" + r.mY.phi + " e = " + F(r.mY.spacing * 100, 0) + " cm"]);
    st.push([nc("chap"), "Ma → As", F(r.Aa, 2) + " cm²/m → HA" + r.mA.phi + " e = " + F(r.mA.spacing * 100, 0) + " cm"]);
    st.push([nc("vol"), "Lx Ly h", F(r.volume, 3) + " m³"], [nc("steelw"), lang === "en" ? "without laps" : "hors recouvrements", F(r.steel, 0) + " kg (" + F(r.ratio, 0) + " kg/m³)"]);
    sections.push({ h: nc("s_steel"), rows: st });
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_slab"), sections: sections };
  }

  function noteStairs(inp, r, ss, extraHtml) {
    var sections = [noteMaterials(25, 500, "3 cm")];
    var cosA = r.tread / Math.sqrt(r.tread * r.tread + r.riser * r.riser);
    sections.push({ h: nc("s_geo"), rows: [[nc("shape"), "", inp.shapeTxt], [nc("height"), "H", F(inp.height, 2) + " m"], [nc("width"), "", F(inp.width, 2) + " m"],
      [nc("risers"), "n = H / h", String(r.risers)], [nc("riser"), "h", F(r.riser * 100, 1) + " cm"], [nc("tread"), "g = 0,63 − 2h", F(r.tread * 100, 1) + " cm"],
      [nc("blondel"), "60 ≤ 2h + g ≤ 64 cm", F(r.blondel * 100, 1) + " cm ✓"], [nc("cosA"), "α = atan(h / g)", F(r.angle, 1) + "°"],
      [nc("span"), lang === "en" ? "horizontal span" : "portée horizontale", F(ss.span, 2) + " m"], [nc("slab"), "e ≥ L / 30 = " + F(ss.eMin * 100, 0) + " cm", F(inp.slab * 100, 0) + " cm " + (inp.slab >= ss.eMin - 1e-9 ? "✓" : "✗")]] });
    sections.push({ h: nc("s_load"), rows: [
      [nc("G_stair"), "G = 25 e / cos α + 25 h / 2 + 1,0", F(ss.G, 2) + " kN/m²"], [nc("Q"), "q", F(inp.q, 2) + " kN/m²"],
      [nc("ELU"), "pu = 1,35 G + 1,5 Q", F(ss.pu, 2) + " kN/m²"]] });
    sections.push({ h: nc("s_eff"), rows: [[nc("Mu"), "M0 = pu L² / 8 (" + (lang === "en" ? "per metre width" : "par mètre de largeur") + ")", F(ss.M0, 2) + " kN·m/m"]] });
    var st = bendRows(nc("main"), ss.M0, 1, inp.slab - 0.03, 25, 500);
    st.push([nc("Aret"), "max(As ; Amin)", F(ss.As, 2) + " cm²/m → HA" + ss.main.phi + " e = " + F(ss.main.spacing * 100, 0) + " cm"],
      [nc("dist"), "Ar = As / 4", F(ss.Ar, 2) + " cm²/m → HA" + ss.dist.phi + " e = " + F(ss.dist.spacing * 100, 0) + " cm"],
      [nc("chap"), "0,15 M0", F(ss.Ac, 2) + " cm²/m → HA" + ss.top.phi + " e = " + F(ss.top.spacing * 100, 0) + " cm"],
      [nc("vol"), "", F(r.volume, 3) + " m³"]);
    sections.push({ h: nc("s_steel"), rows: st });
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_stair") + " — " + inp.shapeTxt, sections: sections };
  }

  function noteSpiral(inp, r, ss, extraHtml) {
    var sections = [noteMaterials(25, 500, "3 cm")];
    sections.push({ h: nc("s_geo"), rows: [[nc("height"), "H", F(inp.height, 2) + " m"], [nc("outer"), "D", F(2 * r.R, 2) + " m"], [nc("inner"), "d", F(2 * r.r0, 2) + " m"],
      [nc("risers"), "n", String(r.risers)], [nc("riser"), "h", F(r.riser * 100, 1) + " cm"], [nc("tread"), lang === "en" ? "on walking line" : "sur la ligne de foulée", F(r.tread * 100, 1) + " cm"],
      [nc("blondel"), "2h + g", F(r.blondel * 100, 1) + " cm"], [lang === "en" ? "Angle per step" : "Angle par marche", "θ = g / rf", F(r.stepAngle, 1) + "°"],
      [lang === "en" ? "Total rotation" : "Rotation totale", "", F(r.rotation, 0) + "°"], [nc("vol"), "", F(r.volume, 3) + " m³"]] });
    if (ss.mode === "core") {
      sections.push({ h: nc("s_load"), rows: [[nc("model"), "", nc("core")], [nc("heq"), "e + h/2", F(ss.heq * 100, 1) + " cm"],
        [nc("G"), "G = 25 (e + h/2) + 1,0", F(25 * ss.heq + 1, 2) + " kN/m²"], [nc("Q"), "q", F(inp.q, 2) + " kN/m²"], [nc("gAvg"), "θ (R + r) / 2", F(ss.gAvg * 100, 1) + " cm"]] });
      sections.push({ h: nc("s_eff"), rows: [[nc("Mu"), "Mu = pu × g × (R − r)² / 2", F(ss.M, 3) + " kN·m"], [nc("Vu"), "Vu = pu × g × (R − r)", F(ss.V, 2) + " kN"]] });
      var st = bendRows(nc("top"), ss.M, ss.gAvg, ss.heq - 0.03, 25, 500);
      st.push([nc("Aret"), "", F(ss.As, 2) + " cm² → " + ss.bars.n + " HA" + ss.bars.phi + " / " + (lang === "en" ? "step" : "marche")],
        [nc("dist"), "", "HA8 e = 20 cm"], [nc("coreBars"), "≥ 1 % section", ss.coreBars.n + " HA" + ss.coreBars.phi]);
      sections.push({ h: nc("s_steel"), rows: st });
    } else {
      sections.push({ h: nc("s_load"), rows: [[nc("model"), "", nc("helix")], [nc("walk"), "rf × θ total", F(ss.span, 2) + " m"],
        [nc("G_stair"), "G", F(ss.G, 2) + " kN/m²"], [nc("ELU"), "pu", F(ss.pu, 2) + " kN/m²"]] });
      sections.push({ h: nc("s_eff"), rows: [[nc("Mu"), "M0 = pu L² / 8", F(ss.M0, 2) + " kN·m/m"]] });
      var st2 = bendRows(nc("main"), ss.M0, 1, inp.slab - 0.03, 25, 500);
      st2.push([nc("Aret"), "", F(ss.As, 2) + " cm²/m → HA" + ss.main.phi + " e = " + F(ss.main.spacing * 100, 0) + " cm"],
        [nc("dist"), "", F(ss.Ar, 2) + " cm²/m → HA" + ss.dist.phi + " e = " + F(ss.dist.spacing * 100, 0) + " cm"]);
      sections.push({ h: nc("s_steel"), rows: st2 });
    }
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: nc("t_spiral"), sections: sections };
  }


  // ===== Chaussées : dessin + note =====
  function fmtSci(v) {
    if (!(v > 0)) return "0";
    var e = Math.floor(Math.log10(v)), m = v / Math.pow(10, e);
    return fmt(m, 2) + " × 10" + String(e).split("").map(function (c) { return "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c] || c; }).join("");
  }
  function pvMatLabel(m) { return m === "sol" ? t("pv_soil") : m.toUpperCase(); }
  var PV_COL = { bbsg: "#3b3f46", gb2: "#5b5f66", gb3: "#6b6f76", eme2: "#4a4e55", gnt1: "#c9b38a", gnt2: "#d4c09a", gnt3: "#dccbab", sol: "#b9925e" };
  function drawPavement(inp, r) {
    var W = 640, x0 = 70, w = 380, y = 92, sc = 200 / Math.max(0.3, inp.layers.reduce(function (s, l) { return s + l.h; }, 0)), out = "";
    // wheels
    [x0 + w / 2 - 50, x0 + w / 2 + 50].forEach(function (cx) {
      out += R_(cx - 22, y - 46, 44, 34, "#2d3748", "#1a202c", 1, 6) + P_("M" + (cx - 12) + "," + (y - 8) + " L" + (cx + 12) + "," + (y - 8), "#c0392b", 3);
    });
    out += T_(x0 + w + 10, y - 26, t("pv_load13"), "start", "rf-lbl");
    var yy = y;
    inp.layers.forEach(function (l, k) {
      var hh = Math.max(16, l.h * sc), M = window.SMPave.MAT[l.mat], b = r.built.filter(function (x) { return x.layer === k; });
      out += R_(x0, yy, w, hh, PV_COL[l.mat] || "#ccc", "#2d3748", 1);
      var light = M.type === "bit";
      out += '<text x="' + (x0 + 10) + '" y="' + (yy + hh / 2 + 4) + '" class="rf-lbl" fill="' + (light ? "#fff" : "#1c2430") + '" style="fill:' + (light ? "#fff" : "#1c2430") + '">' + esc(l.mat.toUpperCase() + " — " + fmt(l.h * 100, 0) + " cm") + "</text>";
      out += T_(x0 + w + 10, yy + hh / 2 + 4, "E = " + b.map(function (x) { return fmt(x.E, 0); }).join(" / ") + " MPa", "start", "rf-lbl");
      yy += hh;
    });
    out += R_(x0, yy, w, 46, PV_COL.sol, "#2d3748", 1);
    out += T_(x0 + 10, yy + 27, t("pv_soil") + " — CBR " + fmt(inp.cbr, 0) + " → E = " + fmt(inp.E, 0) + " MPa (" + window.SMPave.pfClass(inp.E) + ")", "start", "rf-lbl");
    var used = {};
    r.checks.forEach(function (ch) {
      var py = Math.min(y + ch.pt.z * sc, yy), key = Math.round(py), dy = used[key] ? 13 : 0; used[key] = true;
      out += L_(x0 - 10, py, x0, py, ch.ok ? "#0e9f6e" : "#c0392b", 2);
      out += T_(x0 - 14, py + 4 + dy, ch.crit === "et" ? "εt" : "εz", "end", "rf-lbl " + (ch.ok ? "rf-green" : "rf-red"));
    });
    return rfWrap([rfSvg(W, yy + 70, t("pv_draw_t"), out)], t("pv_draw_note"), t("pv_draw_box"));
  }
  function notePavement(inp, r, extraHtml) {
    var P = window.SMPave, sections = [], E = inp.E, et = r.adm.et;
    var en = lang === "en";
    sections.push({ h: en ? "Purpose" : "Objet", text: en ? "This note justifies the design of the pavement structure using the rational method of the LCPC-SETRA 1994 guide (multilayer linear elastic model, as in Alizé-LCPC)." : "La présente note justifie le dimensionnement de la structure de chaussée par la méthode rationnelle du guide LCPC-SETRA 1994 (modèle multicouche élastique linéaire, principe du logiciel Alizé-LCPC)." });
    sections.push({ h: en ? "Subgrade (platform)" : "Données de base – plateforme", rows: [
      ["CBR", "", fmt(inp.cbr, 0) + " %"],
      [en ? "Platform modulus" : "Module de la plateforme", "E = 5 × CBR (" + (en ? "empirical correlation, CEBTP 1984 / LCPC-SETRA 1994" : "corrélation empirique, guide CEBTP 1984 / LCPC-SETRA 1994") + ")", fmt(E, 0) + " MPa"],
      [en ? "Platform class" : "Classe de plateforme", "PF1 20–50 ; PF2 50–120 ; PF3 120–200 ; PF4 > 200 MPa", P.pfClass(E)]
    ] });
    var f = inp.mode === "geo" ? "N = 365 × MJA × [(1 + i)ⁿ − 1] / i" : "N = 365 × MJA × [n + i × n × (n − 1) / 2]";
    sections.push({ h: en ? "Traffic" : "Données de base – trafic", rows: [
      [en ? "Heavy traffic (MJA)" : "Trafic poids lourds (MJA)", en ? "per day, per direction" : "PL/jour/sens", fmt(inp.mja, 0) + " PL/j"],
      [en ? "Growth rate" : "Taux de croissance", inp.mode === "geo" ? (en ? "geometric" : "géométrique") : (en ? "arithmetic" : "arithmétique"), fmt(inp.rate, 2) + " %"],
      [en ? "Design life" : "Durée de service", "n", fmt(inp.n, 0) + (en ? " years" : " ans")],
      [en ? "Traffic class" : "Classe de trafic", "LCPC-SETRA 1994", inp.cl.c],
      [en ? "Cumulated heavy vehicles" : "Trafic cumulé de poids lourds", f + " = 365 × " + fmt(inp.mja, 0) + " × " + fmt(inp.tr.factor, 3), fmtSci(inp.tr.N) + " PL"],
      ["CAM", en ? "aggressiveness coefficient" : "coefficient d'agressivité moyen", fmt(inp.cam, 2)],
      [en ? "Equivalent 13 t axles" : "Essieux équivalents de 13 t", "NE = N × CAM", fmtSci(inp.NE)]
    ] });
    sections.push({ h: en ? "Code and general assumptions" : "Référentiel et hypothèses générales", rows: [
      [en ? "Method" : "Méthode", "", en ? "rational design, LCPC-SETRA 1994 guide (Alizé-LCPC principle)" : "dimensionnement rationnel, guide LCPC-SETRA 1994 (principe Alizé-LCPC)"],
      [en ? "Reference load" : "Charge de référence", en ? "standard dual wheel 13 t axle" : "jumelage standard de l'essieu de 13 t", "q = 0,662 MPa ; a = 0,125 m ; d = 0,375 m"],
      [en ? "Design risk" : "Risque de calcul", "r ; u = Φ⁻¹(r)", fmt(inp.risk, 0) + " % (u = " + fmt(r.u, 3) + ")"],
      [en ? "Equivalent temperature" : "Température équivalente", "θeq", "15 °C"],
      [en ? "Interfaces" : "Interfaces entre couches", "", en ? "bonded" : "collées"]
    ] });
    var srows = [];
    inp.layers.forEach(function (l, k) {
      var M = P.MAT[l.mat], b = r.built.filter(function (x) { return x.layer === k; });
      srows.push([(k + 1) + ". " + M.name, (M.type === "gnt" ? "E = min(" + M.K + " × E" + (en ? "below" : "inf") + " ; " + M.Emax + ")" + (b.length > 1 ? " — " + b.length + (en ? " sublayers" : " sous-couches") : "") : "E(15 °C, 10 Hz)") + " ; ν = 0,35",
        fmt(l.h * 100, 0) + " cm — " + b.map(function (x) { return fmt(x.E, 0); }).join(" / ") + " MPa"]);
    });
    srows.push([(inp.layers.length + 1) + ". " + (en ? "Subgrade" : "Sol support"), "ν = 0,35", "∞ — " + fmt(E, 0) + " MPa"]);
    sections.push({ h: en ? "Studied structure" : "Structure étudiée", rows: srows });
    var arows = [];
    if (et) {
      arows.push(
        [(en ? "Material" : "Matériau"), "", et.mat.toUpperCase()],
        ["ε6 (10 °C, 25 Hz)", "", fmt(et.eps6, 0) + " µdéf"],
        ["−1/b", "", fmt(et.inv_b, 0)],
        ["E(10 °C) / E(θeq)", "kθ = √(E10 / Eθeq)", fmt(et.E10, 0) + " / " + fmt(et.E15, 0) + " → " + fmt(et.ktheta, 3)],
        [en ? "Bituminous structural thickness" : "Épaisseur bitumineuse structurelle", "h", fmt(et.hBit, 2) + " m"],
        [en ? "Std. dev. thickness Sh / fatigue SN" : "Écarts-types Sh / SN", "Sh = f(h)", fmt(et.Sh, 3) + " m / " + fmt(et.SN, 2)],
        ["kr", "kr = 10^(−u b δ) ; δ = √(SN² + (c/b)² Sh²) ; c = 0,02", fmt(et.kr, 3)],
        ["kc", en ? "calibration" : "calage", fmt(et.kc, 2)],
        ["ks", (en ? "underlying layer E = " : "couche sous-jacente E = ") + fmt(et.Eunder, 0) + " MPa", fmt(et.ks, 3)],
        [en ? "Allowable εt" : "εt admissible", "εt = ε6 (NE/10⁶)^b kθ kr kc ks", fmt(et.value, 1) + " µdéf"]
      );
    }
    arows.push([en ? "Allowable εz (unbound layers and subgrade)" : "εz admissible (GNT et sol)", "εz = A × NE^(−0,222) ; A = " + fmt(r.adm.ez.A, 0), fmt(r.adm.ez.value, 0) + " µdéf"]);
    sections.push({ h: en ? "Allowable values" : "Valeurs admissibles", rows: arows });
    sections.push({ h: en ? "Computed strains" : "Calcul des sollicitations", table: {
      head: ["Position", "Z (m)", "εt (µdéf)", "εz (µdéf)"],
      rows: r.pts.map(function (p) {
        return [(p.where === "top" ? (en ? "Top of " : "Sommet ") : (en ? "Base of " : "Base ")) + pvMatLabel(p.mat) + (p.sub !== undefined && r.built.filter(function (b) { return b.layer === p.layer; }).length > 1 ? " (" + (p.sub + 1) + ")" : ""),
          fmt(p.z, 3), fmt(p.et, 1), fmt(p.ez, 1)];
      })
    }, text: (en ? "Computed deflection: " : "Déflexion calculée : ") + fmt(r.defl, 1) + (en ? " hundredths of mm. Radius of curvature (centre of dual wheels): " : " centièmes de mm. Rayon de courbure (centre du jumelage) : ") + fmt(r.Rc, 0) + " m. " + (en ? "Convention: negative values = tension; absolute values are compared with allowable values." : "Convention : valeurs négatives = traction ; on compare les valeurs absolues aux valeurs admissibles.") });
    sections.push({ h: en ? "Verification" : "Vérification", table: {
      head: [en ? "Criterion" : "Critère", "Position", en ? "Computed" : "Calculé", en ? "Allowable" : "Admissible", en ? "Ratio" : "Rapport", "Conclusion"],
      rows: r.checks.map(function (c) {
        return [c.crit === "et" ? "εt" : "εz", (c.crit === "et" ? (en ? "Base of " : "Base ") : (en ? "Top of " : "Sommet ")) + pvMatLabel(c.pt.mat) + " (z = " + fmt(c.pt.z, 3) + " m)",
          fmt(c.calc, 1) + " µdéf", fmt(c.adm, 1) + " µdéf", fmt(c.ratio * 100, 0) + " %", c.ok ? (en ? "Satisfied" : "Vérifié") : (en ? "Not satisfied" : "Non vérifié")];
      })
    } });
    var gov = r.checks.slice().sort(function (a, b) { return b.ratio - a.ratio; })[0];
    var structTxt = inp.layers.map(function (l) { return l.mat.toUpperCase() + " " + fmt(l.h * 100, 0) + " cm"; }).join(" / ") + (en ? " on a " : " sur plateforme de ") + fmt(E, 0) + " MPa";
    sections.push({ h: "Conclusion", text: r.ok
      ? (en ? "The structure " + structTxt + " satisfies all criteria (fatigue εt and vertical strain εz). The governing criterion is " + (gov.crit === "et" ? "εt" : "εz") + " (" + fmt(gov.ratio * 100, 0) + " %, margin of " + fmt((1 - gov.ratio) * 100, 0) + " %)."
            : "La structure " + structTxt + " vérifie l'ensemble des critères (fatigue εt et déformation verticale εz). Le critère qui gouverne est " + (gov.crit === "et" ? "εt" : "εz") + " (" + fmt(gov.ratio * 100, 0) + " %, marge de " + fmt((1 - gov.ratio) * 100, 0) + " %).")
      : (en ? "The structure " + structTxt + " does not satisfy all criteria: the layer thicknesses or materials must be increased." : "La structure " + structTxt + " ne vérifie pas l'ensemble des critères : il faut augmenter les épaisseurs ou améliorer les matériaux.") });
    sections.push({ h: nc("s_draw"), html: extraHtml });
    return { title: en ? "Pavement design (LCPC-SETRA 1994)" : "Dimensionnement de la chaussée (LCPC-SETRA 1994)", sections: sections,
      warn: en ? "Design carried out in accordance with the LCPC-SETRA 1994 guide (rational method, multilayer linear elastic model, Alizé-LCPC material library), based on the input data stated in this note. Subgrade properties are those of the project geotechnical report. Note generated by StructuMate, civil engineering platform."
               : "Dimensionnement établi conformément au guide LCPC-SETRA 1994 (méthode rationnelle, modèle multicouche élastique linéaire, bibliothèque de matériaux Alizé-LCPC), à partir des données d'entrée indiquées dans la présente note. Les caractéristiques de la plateforme sont celles du rapport géotechnique du projet. Note générée par StructuMate, plateforme d'ingénierie civile." };
  }

  // ===== Dalot cadre : épures, ferraillage, note =====
  function dlSecName(s) {
    var p = s.label.split("|"), en = lang === "en";
    var el = { dalle: en ? "Top slab" : "Dalle", radier: en ? "Bottom slab" : "Radier", pd: en ? "Side wall" : "Pied-droit" }[p[0]];
    var pos = { travee: en ? "span" : "travée", appui_c: en ? "intermediate support" : "appui intermédiaire", appui_r: en ? "end support" : "appui de rive", tete: en ? "top" : "tête", mi: en ? "mid-height" : "mi-hauteur", pied: en ? "bottom" : "pied" }[p[1]];
    var face = { inf: en ? "bottom face" : "face inf.", sup: en ? "top face" : "face sup.", ext: en ? "outer face" : "face ext.", int: en ? "inner face" : "face int." }[p[2]];
    return el + " – " + pos + " (" + face + ")";
  }
  function dlBars(b) { return b ? "HA" + b.phi + " / " + fmt(b.e * 100, 1) : "—"; }
  function dlDiag(r, st, q) {
    var W = 660, Bx = r.xs[r.xs.length - 1], H = r.H, sc = Math.min((W - 170) / Bx, 230 / H), X0 = 85, Y0 = 70;
    function X(x) { return X0 + x * sc; } function Y(y) { return Y0 + (H - y) * sc; }
    var keyMax = q + "max", keyMin = q + "min", vmax = 1e-9;
    r.members.forEach(function (m) { m.pts.forEach(function (pt) { vmax = Math.max(vmax, Math.abs(pt[st][keyMax]), Math.abs(pt[st][keyMin])); }); });
    var k = 40 / vmax, out = "", unit = q === "M" ? "kN·m" : "kN";
    var col = q === "M" ? "#1e5fa8" : (q === "V" ? "#d9822b" : "#0e9f6e");
    // frame
    r.members.forEach(function (m) { var a = m.pts[0], b = m.pts[m.pts.length - 1]; out += L_(X(a.x), Y(a.y), X(b.x), Y(b.y), RF.ink, 2.2); });
    var labels = [];
    function lab(x, y, v) {
      for (var i = 0; i < labels.length; i++) if (Math.abs(labels[i][0] - x) < 40 && Math.abs(labels[i][1] - y) < 12) return;
      labels.push([x, y]); out += T_(x, y, fmt(v, 1), "middle", "diag-val");
    }
    r.members.forEach(function (m) {
      [keyMax, keyMin].forEach(function (key) {
        var d = "";
        m.pts.forEach(function (pt, i) {
          var v = pt[st][key], px = X(pt.x), py = Y(pt.y);
          if (m.kind === "h") py += -m.inner * v * k; else px += m.inner * v * k;
          d += (i ? " L" : "M") + px.toFixed(1) + "," + py.toFixed(1);
        });
        var a = m.pts[0], b = m.pts[m.pts.length - 1];
        d = "M" + X(a.x).toFixed(1) + "," + Y(a.y).toFixed(1) + " " + d.replace(/^M/, "L") + " L" + X(b.x).toFixed(1) + "," + Y(b.y).toFixed(1) + " Z";
        out += '<path d="' + d + '" fill="' + col + '" fill-opacity="0.18" stroke="' + col + '" stroke-width="1.3"/>';
      });
      // labels at ends and middle: value with largest magnitude
      [0, Math.floor(m.pts.length / 2), m.pts.length - 1].forEach(function (i) {
        var pt = m.pts[i], vM = pt[st][keyMax], vm = pt[st][keyMin], v = Math.abs(vM) >= Math.abs(vm) ? vM : vm;
        if (Math.abs(v) < 0.04 * vmax) return;
        var px = X(pt.x), py = Y(pt.y);
        if (m.kind === "h") py += -m.inner * v * k + (-m.inner * v > 0 ? -5 : 13); else px += m.inner * v * k + (m.inner * v > 0 ? 18 : -18);
        if (i === 0 && m.kind === "h") px += 18; if (i === m.pts.length - 1 && m.kind === "h") px -= 18;
        if (m.kind === "v") py += (i === 0 ? -10 : (i === m.pts.length - 1 ? 14 : 0));
        lab(px, py, v);
      });
    });
    var title = { M: t("dl_epM"), V: t("dl_epV"), N: t("dl_epN") }[q] + " — " + st;
    out = '<text x="12" y="20" class="diag-title">' + esc(title) + '</text><text x="' + (W - 12) + '" y="20" text-anchor="end" class="diag-unit">' + unit + "</text>" + out;
    return '<svg class="diag" viewBox="0 0 ' + W + " " + (Y0 + H * sc + 50) + '" role="img" aria-label="' + esc(title) + '">' + out + "</svg>";
  }
  function dlEpures(r) {
    var h = '<div class="epures"><h3>' + esc(t("ep_title")) + "</h3>";
    ["M", "V", "N"].forEach(function (q) { ["ELS", "ELU"].forEach(function (st) { h += dlDiag(r, st, q); }); });
    return h + '<p class="small">' + esc(t("dl_ep_note")) + "</p></div>";
  }
  function dlDraw(inp, r) {
    var S = {}; r.sections.forEach(function (s) { S[s.key] = s; });
    var Bx = r.xs[r.xs.length - 1], W = 660, sc = Math.min(430 / (Bx + inp.ep), 240 / (r.H + (inp.ed + inp.er) / 2)), X0 = 110, Y0 = 70;
    var tot = inp.hlib + inp.ed + inp.er;
    function X(x) { return X0 + (x + inp.ep / 2) * sc; } function Y(y) { return Y0 + (tot - y) * sc; }   // y from bottom of radier
    var out = "", xL = -inp.ep / 2, xR = Bx + inp.ep / 2, c = 0.04;
    out += R_(X(xL), Y(tot), (xR - xL) * sc, tot * sc, "#d5dbe3", RF.edge, 1.4);
    for (var i = 0; i < r.xs.length - 1; i++) {
      var a = r.xs[i] + (i === 0 ? inp.ep : inp.eref) / 2, b = r.xs[i + 1] - (i === r.xs.length - 2 ? inp.ep : inp.eref) / 2;
      out += R_(X(a), Y(inp.er + inp.hlib), (b - a) * sc, inp.hlib * sc, "#fff", RF.edge, 1.2);
      var L = r.Lspan[i];
      // dalle : nappe inf (travée), radier : nappe sup (travée)
      out += L_(X(a) + 4, Y(inp.er + inp.hlib + c), X(b) - 4, Y(inp.er + inp.hlib + c), RF.main, 2.2);
      out += L_(X(a) + 4, Y(inp.er - c), X(b) - 4, Y(inp.er - c), RF.main, 2.2);
      out += T_((X(a) + X(b)) / 2, Y(inp.er + inp.hlib + c) + 14, dlBars(S.dal_trav_in.bars), "middle", "rf-lbl rf-red");
      out += T_((X(a) + X(b)) / 2, Y(inp.er - c) - 6, dlBars(S.rad_trav_in.bars), "middle", "rf-lbl rf-red");
    }
    // nappes continues ext.
    out += L_(X(xL) + 4, Y(tot - c), X(xR) - 4, Y(tot - c), RF.sec, 1.5) + L_(X(xL) + 4, Y(c), X(xR) - 4, Y(c), RF.sec, 1.5);
    // chapeaux
    r.xs.forEach(function (x, i) {
      var inner = i > 0 && i < r.xs.length - 1, Lm = 0.3 * Math.max.apply(null, r.Lspan);
      var x0 = inner ? x - Lm : (i === 0 ? xL : x - Lm), x1 = inner ? x + Lm : (i === 0 ? x + Lm : xR);
      out += L_(X(x0) + 4, Y(tot - c - 0.03), X(x1) - 4, Y(tot - c - 0.03), "#b7791f", 2.4);
      out += L_(X(x0) + 4, Y(c + 0.03), X(x1) - 4, Y(c + 0.03), "#b7791f", 2.4);
    });
    // pieds-droits : face ext + int
    [xL, xR].forEach(function (xe, j) {
      var xo = j === 0 ? xe + c : xe - c, xi = j === 0 ? xe + inp.ep - c : xe - inp.ep + c;
      out += L_(X(xo), Y(tot) + 4, X(xo), Y(0) - 4, RF.main, 2.2) + L_(X(xi), Y(tot - inp.ed) + 2, X(xi), Y(inp.er) - 2, RF.sec, 1.4);
    });
    if (S.dal_app_c) out += T_(X(r.xs[1]), Y(tot) - 8, t("dl_chap") + " " + dlBars(S.dal_app_c.bars), "middle", "rf-lbl rf-orange");
    out += T_(X(xL), Y(tot) - 8, dlBars(S.dal_app_r.bars), "start", "rf-lbl rf-orange");
    if (S.rad_app_c) out += T_(X(r.xs[1]), Y(0) + 16, t("dl_chap") + " " + dlBars(S.rad_app_c.bars), "middle", "rf-lbl rf-orange");
    out += T_(X(xL), Y(0) + 16, dlBars(S.rad_app_r.bars), "start", "rf-lbl rf-orange");
    out += T_(X(xL) - 8, Y(tot) + 16, t("dl_head") + " " + dlBars(S.pd_tete.bars), "end", "rf-lbl rf-red");
    out += T_(X(xL) - 8, Y(tot / 2) + 4, t("dl_mid") + " " + dlBars(S.pd_mi.bars), "end", "rf-lbl rf-red");
    out += T_(X(xL) - 8, Y(0) - 8, t("dl_foot") + " " + dlBars(S.pd_pied.bars), "end", "rf-lbl rf-red");
    if (r.nc > 1) {
      r.xs.slice(1, -1).forEach(function (x) { out += L_(X(x - inp.eref / 2 + c), Y(tot - inp.ed) + 2, X(x - inp.eref / 2 + c), Y(inp.er) - 2, RF.sec, 1.4) + L_(X(x + inp.eref / 2 - c), Y(tot - inp.ed) + 2, X(x + inp.eref / 2 - c), Y(inp.er) - 2, RF.sec, 1.4); });
      out += T_(X(r.xs[1]), Y(tot / 2) + 4, t("dl_refend") + " HA10/20", "middle", "rf-lbl rf-blue");
    }
    out += T_(X(xR) + 8, Y(tot - c) + 4, t("dl_cont_top") + " " + dlBars(S.dal_trav_out.bars), "start", "rf-lbl rf-blue");
    out += T_(X(xR) + 8, Y(c) + 4, t("dl_cont_bot") + " " + dlBars(S.rad_trav_out.bars), "start", "rf-lbl rf-blue");
    out += dimH(X(xL), X(xR), Y(0) + 34, m2(xR - xL));
    return rfWrap([rfSvg(W + 120, Y(0) + 50, t("dl_draw_t"), out)], t("dl_draw_note"));
  }
  function noteDalot(inp, r, figs) {
    var en = lang === "en", c = r.coefs, ft = 0.6 + 0.06 * inp.fc, kN = function (v, n) { return fmt(v, n === undefined ? 1 : n); }, T9 = function (v) { return fmt(v / 9.81, 2); };
    var Bext = r.soil.Bext, Hext = inp.hlib + inp.ed + inp.er, S = [];
    S.push({ h: en ? "Purpose" : "Objet de la note", text: en ? "This note justifies the structural design of a closed reinforced concrete box culvert with " + inp.ncell + " cell(s) of " + fmt(inp.ouv, 2) + " m × " + fmt(inp.hlib, 2) + " m: assumptions, plane frame model, internal forces (bending moments, shear and normal forces) at SLS and ULS, reinforcement according to BAEL 91 revised 99 and soil pressure."
      : "La présente note justifie le dimensionnement structural d'un dalot cadre fermé en béton armé à " + inp.ncell + " cellule(s) de " + fmt(inp.ouv, 2) + " m × " + fmt(inp.hlib, 2) + " m de section libre. Elle présente les hypothèses, la modélisation en portique plan, les sollicitations (moments fléchissants, efforts tranchants et efforts normaux) à l'ELS et à l'ELU, le calcul des armatures selon le BAEL 91 modifié 99 et la contrainte transmise au sol." });
    S.push({ h: en ? "Codes" : "Règlements de référence", rows: [
      ["Fascicule 61, titre II", "", en ? "load programmes for road bridges" : "programmes de charges et épreuves des ponts-routes"],
      ["BAEL 91 révisé 99", "", en ? "reinforced concrete design at limit states" : "béton armé aux états limites"]] });
    S.push({ h: en ? "Description of the structure" : "Description de l'ouvrage", rows: [
      [en ? "Number of cells" : "Nombre de cellules", "", String(inp.ncell)],
      [en ? "Clear opening × clear height" : "Ouverture libre × hauteur libre", "", fmt(inp.ouv, 2) + " m × " + fmt(inp.hlib, 2) + " m"],
      [en ? "Top slab / bottom slab thickness" : "Épaisseur dalle / radier", "", fmt(inp.ed * 100, 0) + " cm / " + fmt(inp.er * 100, 0) + " cm"],
      [en ? "Side walls / intermediate wall" : "Pieds-droits / refend", "", fmt(inp.ep * 100, 0) + " cm" + (inp.ncell > 1 ? " / " + fmt(inp.eref * 100, 0) + " cm" : "")],
      [en ? "External dimensions" : "Dimensions extérieures", "", fmt(Bext, 2) + " m × " + fmt(Hext, 2) + " m"],
      [en ? "Fill on top slab" : "Remblai sur la dalle", "", inp.hremb > 0 ? fmt(inp.hremb, 2) + " m" : (en ? "none (traffic directly on the slab)" : "aucun (circulation directement sur la dalle)")],
      [en ? "Barrel length / carriageway width" : "Longueur du corps / largeur roulable", "", fmt(inp.lcorps, 2) + " m / " + fmt(inp.lroul, 2) + " m"]] });
    S.push({ h: en ? "Materials and assumptions" : "Matériaux et hypothèses de calcul", rows: [
      ["fc28", "", fmt(inp.fc, 0) + " MPa"], ["ft28 = 0,6 + 0,06 fc28", "", fmt(ft, 2) + " MPa"],
      ["fbu = 0,85 fc28 / 1,5", "", fmt(0.85 * inp.fc / 1.5, 2) + " MPa"], ["σbc = 0,6 fc28", "", fmt(0.6 * inp.fc, 1) + " MPa"],
      ["E28 = 11 000 fc28^(1/3)", "", fmt(r.E, 0) + " MPa"], ["fe / γs", "fe = " + fmt(inp.fe, 0) + " MPa", fmt(inp.fe / 1.15, 0) + " MPa"],
      [en ? "Cracking" : "Fissuration", "", { fp: en ? "harmful" : "préjudiciable", ftp: en ? "very harmful" : "très préjudiciable", fpp: en ? "not harmful" : "peu préjudiciable" }[inp.fiss]],
      ["σs (ELS)", inp.fiss === "fpp" ? "—" : "min[2/3 fe ; max(0,5 fe ; 110√(η ft28))]" + (inp.fiss === "ftp" ? " × 0,8" : ""), fmt(window.SMDalot.sigmaSlim(inp.fe, ft, inp.fiss), 0) + " MPa"],
      [en ? "Cover / effective depth" : "Enrobage / hauteur utile", "d = h − (c + 1 cm)", fmt(inp.cover * 100, 0) + " cm"],
      [en ? "Lateral fill" : "Terrain latéral", "γ ; φ", fmt(inp.gsol, 0) + " kN/m³ ; " + fmt(inp.phi, 0) + "°"],
      ["Ka = tan²(45° − φ/2) ; K0 = 1 − sin φ", en ? "envelope" : "en enveloppe", fmt(inp.Ka, 2) + " ; " + fmt(inp.K0, 2)],
      [en ? "Surcharge on lateral fill" : "Surcharge sur le terrain latéral", "K0 × q", fmt(inp.qsurch, 0) + " kN/m² → " + fmt(inp.K0 * inp.qsurch, 1) + " kN/m²"],
      [en ? "Subgrade reaction modulus" : "Module de réaction du sol", "kv", fmt(inp.kv, 0) + " kN/m³"]] });
    var z0 = inp.hremb + inp.ed / 2, zb = z0 + r.H;
    S.push({ h: en ? "Permanent loads" : "Charges permanentes", rows: [
      [en ? "Self-weight" : "Poids propre", "25 kN/m³", en ? "applied to all members" : "appliqué à toutes les barres"],
      [en ? "Fill on slab" : "Remblai sur dalle", "γr × hr", fmt((inp.grem || 20) * inp.hremb, 1) + " kN/m²"],
      [en ? "Earth pressure (top / bottom of side walls)" : "Poussée sur pieds-droits (haut / bas)", "p = K γ z ; z = " + fmt(z0, 2) + " / " + fmt(zb, 2) + " m",
        "Ka : " + fmt(inp.Ka * inp.gsol * z0, 2) + " / " + fmt(inp.Ka * inp.gsol * zb, 2) + " ; K0 : " + fmt(inp.K0 * inp.gsol * z0, 2) + " / " + fmt(inp.K0 * inp.gsol * zb, 2) + " kN/m²"]] });
    S.push({ h: en ? "Traffic loads (Fascicule 61 titre II)" : "Charges d'exploitation (Fascicule 61 titre II)", rows: [
      [en ? "Bridge class / lanes" : "Classe du pont / voies", "", c.cls + " / " + c.nv + " × " + fmt(c.v, 2) + " m"],
      ["a1 ; a2 = v0 / v", "", fmt(c.a1, 2) + " ; " + fmt(c.a2, 3)], ["bc ; bt", "", fmt(c.bc, 2) + " ; " + fmt(c.bt, 2)],
      ["A(l) = (2,30 + 360/(l+12)) a1 a2", "l = " + fmt(r.Lspan[0], 2) + " m / " + fmt(r.xs[r.xs.length - 1], 2) + " m", fmt((2.3 + 360 / (r.Lspan[0] + 12)) * c.a1 * c.a2, 2) + " / " + fmt((2.3 + 360 / (r.xs[r.xs.length - 1] + 12)) * c.a1 * c.a2, 2) + " kN/m²"],
      [en ? "Diffusion (fill + half slab)" : "Diffusion (remblai + demi-dalle)", "45°", fmt(c.hd, 2) + " m"],
      [en ? "Plate effect width" : "Effet de plaque", "b = 2,4 x (1 − x/L), x = L/4", fmt(c.bpl, 2) + " m"],
      [en ? "Effective widths Bc / Bt / Br / Mc120" : "Largeurs efficaces Bc / Bt / Br / Mc120", "", fmt(c.w.Bc, 2) + " / " + fmt(c.w.Bt, 2) + " / " + fmt(c.w.Br, 2) + " / " + fmt(c.w.Mc, 2) + " m"],
      [en ? "Coefficients per metre Bc / Bt / Br / Mc120" : "Coefficients par mètre Bc / Bt / Br / Mc120", "", fmt(c.kx.Bc, 3) + " / " + fmt(c.kx.Bt, 3) + " / " + fmt(c.kx.Br, 3) + " / " + fmt(c.kx.Mc, 3)],
      ["δ = 1 + 0,4/(1+0,2L) + 0,6/(1+4G/S)", "G = " + fmt(c.G * 9.81, 0) + " kN", "Bc " + fmt(c.delta.Bc, 3) + " ; Bt " + fmt(c.delta.Bt, 3) + " ; Br " + fmt(c.delta.Br, 3) + " ; Mc120 " + fmt(c.delta.Mc, 3)]] });
    S.push({ h: en ? "Load combinations" : "Combinaisons d'actions", rows: [
      ["ELU", "", "1,35 (G + P) + 1,605 Q(A, Bc, Bt, Br) ; 1,35 (G + P) + 1,35 Mc120"],
      ["ELS", "", "G + P + 1,20 Q(A, Bc, Bt, Br) ; G + P + 1,00 Mc120"],
      [en ? "Envelopes" : "Enveloppes", "", en ? "Ka/K0 earth pressure, G at 1,00 or 1,35, moving convoys (step 5 cm)" : "poussée Ka/K0, G à 1,00 ou 1,35 (ELU), convois déplacés au pas de 5 cm"]] });
    S.push({ h: en ? "Plane frame model" : "Modélisation", text: en ? "The culvert is modelled as a closed plane frame on a 1 m strip along the axis, at member centrelines (spans " + r.Lspan.map(function (x) { return fmt(x, 2); }).join(" ; ") + " m, height " + fmt(r.H, 2) + " m). Members are divided into finite elements; the bottom slab rests on distributed Winkler springs (kv), with a single horizontal restraint. Influence lines of the top slab are used to move the convoys."
      : "Le dalot est ramené à un portique plan fermé sur une bande de 1 m prise le long de l'axe, en fibres moyennes (portées " + r.Lspan.map(function (x) { return fmt(x, 2); }).join(" ; ") + " m, hauteur " + fmt(r.H, 2) + " m). Les barres sont découpées en éléments finis ; le radier repose sur des ressorts verticaux répartis (kv), avec un seul blocage horizontal. Les convois sont déplacés sur la dalle au moyen des lignes d'influence." });
    S.push({ h: en ? "Internal forces" : "Résultats : moments, efforts tranchants et efforts normaux", html: figs.ep, table: { head: ["Section", "M ELS (kN·m)", "M ELS (t·m)", "M ELU (kN·m)", "M ELU (t·m)"],
      rows: r.sections.map(function (s) { return [dlSecName(s), kN(Math.abs(s.Mels)), T9(Math.abs(s.Mels)), kN(Math.abs(s.Mel)), T9(Math.abs(s.Mel))]; }) },
      text: (en ? "Normal forces (compression +, kN/m) – SLS / ULS: top slab " : "Efforts normaux (compression +, kN/m) – ELS / ELU : dalle ") + kN(r.N.dalle.ELS) + " / " + kN(r.N.dalle.ELU) + (en ? "; bottom slab " : " ; radier ") + kN(r.N.radier.ELS) + " / " + kN(r.N.radier.ELU) + (en ? "; side wall top " : " ; pied-droit tête ") + kN(r.N.pdTete.ELS) + " / " + kN(r.N.pdTete.ELU) + (en ? ", bottom " : ", pied ") + kN(r.N.pdPied.ELS) + " / " + kN(r.N.pdPied.ELU) + "." });
    var g = r.sections.slice().sort(function (a, b) { return b.Areq - a.Areq; })[0];
    S.push({ h: en ? "Reinforcement – method and detailed example" : "Calcul des armatures – méthode et exemple détaillé", rows: [
      [en ? "Section" : "Section", "", dlSecName(g)], ["M ELS ; M ELU", "", kN(Math.abs(g.Mels)) + " ; " + kN(Math.abs(g.Mel)) + " kN·m"], ["h ; d", "", fmt(g.h * 100, 0) + " ; " + fmt(g.d * 100, 0) + " cm"],
      ["α1 = 15σbc / (15σbc + σs)", "", fmt(g.a1, 3)], ["z = d (1 − α1/3)", "", fmt(g.z1, 3) + " m"],
      ["Mrb = ½ α1 (1 − α1/3) b d² σbc", "", fmt(g.Mrb, 0) + " kN·m " + (g.okMrb ? "≥ M ELS ✓ (A' = 0)" : "< M ELS ✗")],
      ["A(ELS) = M / (z σs)", "", fmt(g.Aels, 2) + " cm²"], ["μ = M / (b d² fbu)", "", fmt(g.mu, 3) + (g.okMu ? " ≤ μl ✓" : " > μl ✗")],
      ["α = 1,25 (1 − √(1 − 2μ)) ; z = d (1 − 0,4α)", "", fmt(g.alpha, 3) + " ; " + fmt(g.zu, 3) + " m"], ["A(ELU) = M / (z fsu)", "", fmt(g.Aelu, 2) + " cm²"],
      ["Amin = 0,23 b d ft28 / fe", "", fmt(g.Amin, 2) + " cm²"], [en ? "Adopted" : "Retenu", "", dlBars(g.bars) + " = " + fmt(g.bars.A, 2) + " cm² ; x = " + fmt(g.x * 100, 1) + " cm ; σbc = " + fmt(g.sbc, 1) + " MPa ; σs = " + fmt(g.ss, 0) + " MPa"]] });
    S.push({ h: en ? "Reinforcement of all sections (cm²/m)" : "Armatures de toutes les sections (cm²/m)", table: { head: ["Section", "A ELS", "A ELU", "Amin", en ? "Bars" : "Armatures", "A", "σbc", "σs", en ? "Check" : "Vérif."],
      rows: r.sections.map(function (s) { return [dlSecName(s), fmt(s.Aels, 2), fmt(s.Aelu, 2), fmt(s.Amin, 2), dlBars(s.bars), s.bars ? fmt(s.bars.A, 2) : "—", s.bars ? fmt(s.sbc, 1) : "—", s.bars ? fmt(s.ss, 0) : "—", s.ok ? "OK" : "✗"]; }) } });
    S.push({ h: en ? "Shear (ULS)" : "Effort tranchant (ELU)", table: { head: [en ? "Member" : "Élément", "Vu (kN/m)", "Vu (t/m)", "d (m)", "τu (MPa)", en ? "Limit" : "Limite", en ? "Check" : "Vérif."],
      rows: r.shear.map(function (s) { return [{ dalle: en ? "Top slab" : "Dalle", radier: en ? "Bottom slab" : "Radier", pd: en ? "Side walls" : "Pieds-droits", refend: en ? "Intermediate wall" : "Refend" }[s.elem], kN(s.Vu), T9(s.Vu), fmt(s.d, 2), fmt(s.tau, 2), fmt(s.lim, 2), s.ok ? "OK" : "✗"]; }) },
      text: en ? "τu,lim = 0,07 fc28 / γb (slabs cast without construction joint): no shear reinforcement required when satisfied." : "τu,lim = 0,07 fc28 / γb (dalles bétonnées sans reprise) : aucune armature d'effort tranchant n'est nécessaire lorsque la condition est vérifiée." });
    S.push({ h: en ? "Distribution bars (≥ A/3)" : "Armatures de répartition (≥ A/3)", table: { head: [en ? "Layer" : "Nappe", en ? "Main A" : "A principale", "A/3", en ? "Distribution" : "Répartition"],
      rows: r.sections.map(function (s) { return [dlSecName(s), s.bars ? fmt(s.bars.A, 2) : "—", s.rep ? fmt(s.rep.req, 2) : "—", s.rep && s.rep.bars ? dlBars(s.rep.bars) + " (" + fmt(s.rep.bars.A, 2) + ")" : "—"]; }) } });
    if (r.refend) S.push({ h: en ? "Intermediate wall" : "Refend", rows: [
      ["Nu", "", kN(r.refend.N.ELU) + " kN/m (" + T9(r.refend.N.ELU) + " t/m)"], ["σ = Nu / (b e)", "", fmt(r.refend.sigma, 2) + " MPa"],
      ["λ = lf / i ; lf = " + fmt(r.refend.lf, 2) + " m", "", fmt(r.refend.lambda, 1)], ["α", "", fmt(r.refend.alpha, 3)],
      ["Nlim = α [Br fc28/(0,9 γb) + A fe/γs]", "HA10/20 " + (en ? "both faces" : "deux faces"), fmt(r.refend.Nlim, 0) + " kN/m " + (r.refend.ok ? "≥ Nu ✓" : "< Nu ✗")]] });
    S.push({ h: en ? "Soil pressure" : "Contrainte transmise au sol", rows: [
      [en ? "Sum of normal forces at wall bottoms" : "Somme des efforts normaux de pied", "", kN(r.soil.feet.ELS) + " / " + kN(r.soil.feet.ELU) + " kN/m (ELS / ELU)"],
      [en ? "Bottom slab weight" : "Poids du radier", "25 × er × B", kN(r.soil.Wr) + " kN/m"],
      [en ? "Mean pressure over " : "Contrainte moyenne sur ", fmt(r.soil.Bext, 2) + " m", fmt(r.soil.ELS, 0) + " kPa (ELS) ; " + fmt(r.soil.ELU, 0) + " kPa (ELU)"],
      [en ? "Allowable (SLS)" : "Contrainte admissible (ELS)", "", fmt(r.soil.adm, 0) + " kPa " + (r.soil.ok ? "✓" : "✗")]] });
    S.push({ h: "Conclusion", text: (r.ok ? (en ? "The box culvert is justified with the following reinforcement: " : "Le dalot est justifié avec le ferraillage suivant : ") : (en ? "Some checks are not satisfied; the thicknesses must be increased. Reinforcement: " : "Certaines vérifications ne sont pas satisfaites ; les épaisseurs doivent être augmentées. Ferraillage : ")) +
      r.sections.map(function (s) { return dlSecName(s) + " " + dlBars(s.bars); }).join(" ; ") + "." });
    S.push({ h: nc("s_draw"), html: figs.rf });
    return { title: (en ? "Box culvert " : "Dalot ") + inp.ncell + " × " + fmt(inp.ouv, 2) + " × " + fmt(inp.hlib, 2), sections: S,
      warn: en ? "Calculations carried out in accordance with Fascicule 61 titre II (traffic loads) and BAEL 91 revised 99 (reinforced concrete), on a closed plane frame model with the bottom slab on elastic springs, based on the input data stated in this note. Soil properties are those of the project geotechnical report. Note generated by StructuMate, civil engineering platform."
        : "Calculs établis conformément au Fascicule 61 titre II (charges routières) et au BAEL 91 révisé 99 (béton armé), sur un modèle de portique plan fermé avec radier sur appuis élastiques, à partir des données d'entrée indiquées dans la présente note. Les caractéristiques du sol sont celles du rapport géotechnique du projet. Note générée par StructuMate, plateforme d'ingénierie civile." };
  }

  // ===== Pont à poutres : dessins et note =====
  var T2K = 9.81;
  function brTM(v) { return fmt(v * T2K, 1) + " kN·m (" + fmt(v, 1) + " t·m)"; }
  function brT(v) { return fmt(v * T2K, 1) + " kN (" + fmt(v, 1) + " t)"; }
  function brCross(inp, r) {
    var D = r.D, gi = r.gov, W = 680, sc = 600 / inp.B, X0 = 40, Yd = 190, out = "";
    function X(y) { return X0 + y * sc; }
    // η curve (K = n η) of the governing girder
    var Kmax = 0; D.T.grid.forEach(function (y, k) { Kmax = Math.max(Kmax, Math.abs(D.T.tab[k][gi.i] * inp.n)); });
    var ks = 60 / Kmax, base = 110, d = "";
    D.T.grid.forEach(function (y, k) { d += (k ? " L" : "M") + X(y).toFixed(1) + "," + (base - D.T.tab[k][gi.i] * inp.n * ks).toFixed(1); });
    out += L_(X(0), base, X(inp.B), base, RF.edge, 0.8) + P_(d, "#1e5fa8", 2);
    out += T_(X(0), 36, t("br_K_curve") + " P" + (gi.i + 1) + " (K = n·η, max " + fmt(Kmax, 2) + ")", "start", "rf-lbl");
    // deck
    out += R_(X(0), Yd, inp.B * sc, inp.hf * sc * 2.2, "#cfd6df", RF.edge, 1);
    D.T.girderY.forEach(function (y, k) {
      out += R_(X(y) - inp.b0 * sc / 2, Yd + inp.hf * sc * 2.2, inp.b0 * sc, (inp.h - inp.hf) * sc * 2.2, k === gi.i ? "#f5b301" : "#cfd6df", RF.edge, 1);
      out += T_(X(y), Yd + inp.h * sc * 2.2 + 14, "P" + (k + 1), "middle", "rf-dim");
    });
    out += R_(X(0), Yd - 10, inp.tg * sc, 10, "#e9e2d0", RF.edge, 0.8) + R_(X(inp.B - inp.td), Yd - 10, inp.td * sc, 10, "#e9e2d0", RF.edge, 0.8);
    for (var vI = 0; vI <= D.nv; vI++) out += L_(X(D.lc0 + vI * D.v), Yd - 36, X(D.lc0 + vI * D.v), Yd - 4, RF.edge, 0.8, "4 3");
    // governing placement (Mc120 or Bc)
    var gm = gi.env.ELU.mc[14] >= gi.env.ELU.civ[14] ? "Mc" : "Bc";
    if (gm === "Mc") { [0, 3.3].forEach(function (o) { out += R_(X(gi.Mc.s + o), Yd - 26, 1.0 * sc, 14, "#c0392b", "#7f1d1d", 1, 2); }); out += T_(X(gi.Mc.s + 2.15), Yd - 32, "Mc120", "middle", "rf-lbl rf-red"); }
    else { for (var f = 0; f < gi.Bc.nf; f++) [0.25, 2.25].forEach(function (o) { var yw = gi.Bc.s + f * 2.5 + o; out += R_(X(yw) - 6, Yd - 26, 12, 14, "#c0392b", "#7f1d1d", 1, 2); }); out += T_(X(gi.Bc.s + 1.25 * gi.Bc.nf), Yd - 32, "Bc × " + gi.Bc.nf, "middle", "rf-lbl rf-red"); }
    out += dimH(X(0), X(inp.B), Yd + inp.h * sc * 2.2 + 34, m2(inp.B));
    return rfSvg(W, Yd + inp.h * sc * 2.2 + 50, t("br_cross_t"), out);
  }
  function brEpures(inp, r) {
    var g = r.gov, xs = r.D.xs, h = '<div class="epures"><h3>' + esc(t("ep_title")) + " — P" + (g.i + 1) + "</h3>";
    ["ELS", "ELU"].forEach(function (st) {
      var M = g.env[st].M.map(function (v) { return v * T2K; }), V = g.env[st].V.map(function (v, k) { return (k <= xs.length / 2 ? 1 : -1) * v * T2K; });
      h += diagramSVG({ L: inp.L, segs: [{ x: xs, hi: M, lo: M }], supports: [0, inp.L], title: t("ep_M") + " — " + st, unit: "kN·m", down: true, color: "#1e5fa8" });
      h += diagramSVG({ L: inp.L, segs: [{ x: xs, hi: V, lo: V }], supports: [0, inp.L], title: t("ep_T") + " — " + st, unit: "kN", down: false, color: "#d9822b", ends: true });
    });
    return h + '<p class="small">' + esc(t("br_ep_note")) + "</p></div>";
  }
  function brBeamPlan(inp, r) {
    var b = r.beam, L = inp.L, W = 700, sc = 560 / L, X0 = 70, Y0 = 70, H = 90, out = "", svgs = [];
    out += R_(X0, Y0, L * sc, H, RF.conc, RF.edge, 1.4) + R_(X0, Y0, L * sc, H * inp.hf / inp.h, "#dfe5ec", RF.edge, 1);
    out += P_("M" + (X0) + "," + (Y0 + H) + " l-8,12 l16,0 Z", RF.ink, 1, RF.ink) + P_("M" + (X0 + L * sc) + "," + (Y0 + H) + " l-8,12 l16,0 Z", RF.ink, 1, RF.ink);
    // layers
    var yb = Y0 + H - 8, nLay = b.lay.layers.length;
    for (var j = 0; j < nLay; j++) {
      var yy = yb - j * 7;
      // bars of this layer that stop: determine stop for this layer from stops list (pairs removed from top layer downwards)
      out += L_(X0 + 6, yy, X0 + L * sc - 6, yy, RF.main, 2);
    }
    // stops markers
    var rem = b.n, k = 0;
    b.stops.forEach(function (s, idx) {
      var x1 = X0 + s.xstop * sc, x2 = X0 + (L - s.xstop) * sc, yy = Y0 + H + 22 + idx * 14;
      out += L_(x1, yy, x2, yy, RF.main, 2) + L_(x1, yy - 4, x1, yy + 4, RF.main, 1.5) + L_(x2, yy - 4, x2, yy + 4, RF.main, 1.5);
      out += T_(x2 + 6, yy + 4, "2 HA" + b.phi + " — " + t("br_stop") + " " + fmt(s.xstop, 2) + " m", "start", "rf-lbl rf-red");
    });
    var yF = Y0 + H + 22 + b.stops.length * 14;
    out += L_(X0 + 2, yF, X0 + L * sc - 2, yF, RF.main, 2.6) + T_(X0 + L * sc + 6, yF + 4, b.nSup + " HA" + b.phi + " " + t("br_filantes"), "start", "rf-lbl rf-red");
    // stirrups zones
    var zone = Math.min(L / 4, 3.0), s1 = b.shear.sup.s, s2 = b.shear.mid.s;
    for (var x = 0.05; x < L; ) { var xx = X0 + x * sc; out += L_(xx, Y0 + 4, xx, Y0 + H - 4, RF.stir, 0.9); x += (x < zone || x > L - zone) ? s1 : s2; }
    out += L_(X0 + 4, Y0 + 12, X0 + L * sc - 4, Y0 + 12, RF.sec, 1.6, "6 4");
    out += T_(X0, Y0 - 10, t("br_stirrups") + " HA10 : e = " + cm(s1) + " (" + t("br_near_sup") + " " + m2(zone) + ") / " + cm(s2), "start", "rf-lbl rf-green");
    out += dimH(X0, X0 + L * sc, yF + 26, m2(L));
    svgs.push(rfSvg(W + 120, yF + 40, t("br_elev"), out));
    // sections
    function tsec(title, nb, mid) {
      var Wt = 330, s2c = 150 / Math.max(inp.e, inp.h), bx = 40 + (150 - inp.e * s2c) / 2, by = 34, o = "";
      var fw = inp.e * s2c, fh = inp.hf * s2c, ww = inp.b0 * s2c, wh = (inp.h - inp.hf) * s2c, wx = bx + (fw - ww) / 2;
      o += R_(bx, by, fw, fh, RF.conc, RF.edge, 1.2) + R_(wx, by + fh, ww, wh, RF.conc, RF.edge, 1.2);
      o += R_(wx + 3, by + 3, ww - 6, fh + wh - 6, "none", RF.stir, 1.4, 2);
      var lay = mid ? b.lay.layers : [b.nSup >= 4 ? 4 : b.nSup].concat(b.nSup > 4 ? [b.nSup - 4] : []);
      var r0 = Math.max(2.5, b.phi / 1000 * s2c / 2);
      lay.forEach(function (cnt, j) { for (var q = 0; q < cnt; q++) { var cx = wx + 8 + (ww - 16) * (cnt === 1 ? 0.5 : q / (cnt - 1)); o += C_(cx, by + fh + wh - 8 - j * (2 * r0 + 3), r0, RF.main); } });
      for (var q2 = 1; q2 <= b.skin.n; q2++) { var yy2 = by + fh + 6 + (wh - 30) * q2 / (b.skin.n + 1); o += C_(wx + 6, yy2, 2.2, "#7c3aed") + C_(wx + ww - 6, yy2, 2.2, "#7c3aed"); }
      o += C_(wx + 8, by + fh + 6, 2.6, RF.sec) + C_(wx + ww - 8, by + fh + 6, 2.6, RF.sec);
      var lx = bx + fw + 12;
      o += T_(lx, by + fh + wh - 6, (mid ? b.n : b.nSup) + " HA" + b.phi, "start", "rf-lbl rf-red");
      o += T_(lx, by + fh + wh / 2 - 4, b.skin.n + " HA10 / " + t("rf_face") + " (" + t("rf_skin") + ")", "start", "rf-lbl rf-purple");
      o += T_(lx, by + fh + 10, "2 HA12 " + t("br_hangers"), "start", "rf-lbl rf-blue");
      o += T_(lx, by + fh + wh / 2 + 18, t("br_stirrups") + " HA10", "start", "rf-lbl rf-green");
      o += dimH(bx, bx + fw, by + fh + wh + 16, m2(inp.e)) + dimV(bx - 10, by, by + fh + wh, m2(inp.h));
      return rfSvg(Wt + 150, by + fh + wh + 30, title, o, true);
    }
    svgs.push(tsec(t("br_secA"), b.n, true));
    svgs.push(tsec(t("br_secB"), b.nSup, false));
    // hourdis
    var s = r.slab, Wh = 640, sc3 = 420 / (2 * inp.e), hx = 90, hy = 40, ho = "";
    var thk = Math.max(18, inp.hf * sc3);
    ho += R_(hx, hy, 2 * inp.e * sc3, thk, RF.conc, RF.edge, 1.2);
    [0, 1, 2].forEach(function (k2) { var cx = hx + k2 * inp.e * sc3; ho += R_(cx - inp.b0 * sc3 / 2, hy + thk, inp.b0 * sc3, 60, RF.conc, RF.edge, 1.2); });
    ho += L_(hx, hy + thk - 6, hx + 2 * inp.e * sc3, hy + thk - 6, RF.main, 2) + L_(hx, hy + 6, hx + 2 * inp.e * sc3, hy + 6, RF.main, 2);
    for (var q3 = 0; q3 <= 10; q3++) { var xq = hx + 6 + (2 * inp.e * sc3 - 12) * q3 / 10; ho += C_(xq, hy + thk - 10, 2, RF.sec) + C_(xq, hy + 10, 2, RF.sec); }
    ho += T_(hx + 2 * inp.e * sc3 + 10, hy + thk - 2, "H1 " + dlBars(s.tr.bars) + " " + t("br_inf"), "start", "rf-lbl rf-red");
    ho += T_(hx + 2 * inp.e * sc3 + 10, hy + 8, "H2 " + dlBars(s.ap.bars) + " " + t("br_sup"), "start", "rf-lbl rf-red");
    ho += T_(hx + 2 * inp.e * sc3 + 10, hy + 26, "H3/H4 " + dlBars(s.rep) + " " + t("br_long"), "start", "rf-lbl rf-blue");
    ho += dimH(hx, hx + inp.e * sc3, hy + thk + 76, m2(inp.e));
    svgs.push(rfSvg(Wh + 140, hy + thk + 90, t("br_slab_t"), ho));
    return rfWrap(svgs, t("br_plan_note"), t("br_plans"));
  }
  function noteBridge(inp, r, figs) {
    var en = lang === "en", D = r.D, g = r.gov, b = r.beam, s = r.slab, S = [];
    S.push({ h: en ? "Presentation of the structure" : "Présentation de l'ouvrage", rows: [
      [en ? "Deck" : "Tablier", "", (en ? "simply supported span of " : "travée isostatique de ") + fmt(inp.L, 2) + " m ; " + (en ? "width " : "largeur ") + fmt(inp.B, 2) + " m ; " + inp.n + (en ? " girders" : " poutres")],
      [en ? "Girder" : "Poutre", "", (en ? "web " : "âme ") + fmt(inp.b0, 2) + " × " + fmt(inp.h - inp.hf, 2) + " m ; " + (en ? "slab " : "hourdis ") + fmt(inp.e, 2) + " × " + fmt(inp.hf, 2) + " m ; h = " + fmt(inp.h, 2) + " m ; " + (en ? "spacing " : "entraxe ") + fmt(inp.e, 2) + " m"],
      [en ? "Cross profile" : "Profil en travers", "", (en ? "carriageway " : "chaussée ") + fmt(D.lc1 - D.lc0, 2) + " m (" + D.nv + " × " + fmt(D.v, 2) + " m) ; " + (en ? "footways " : "trottoirs ") + fmt(inp.tg, 2) + " / " + fmt(inp.td, 2) + " m"],
      [en ? "Surfacing" : "Revêtement", "", fmt(inp.erev * 100, 0) + " cm × 22 kN/m³"]] });
    var ft = 0.6 + 0.06 * inp.fc;
    S.push({ h: en ? "Materials, codes and combinations" : "Matériaux, règlements et combinaisons", rows: [
      [en ? "Codes" : "Règlements", "", "BAEL 91 mod. 99 ; Fascicule 61 titre II"],
      ["fc28 ; ft28 ; fbu", "", fmt(inp.fc, 0) + " ; " + fmt(ft, 2) + " ; " + fmt(0.85 * inp.fc / 1.5, 2) + " MPa"],
      ["fe ; fsu", "", fmt(inp.fe, 0) + " ; " + fmt(inp.fe / 1.15, 0) + " MPa"],
      ["σs (ELS)", inp.fiss === "fp_oa" ? "110 √(η ft28)" : "BAEL", fmt(b.ssL, 1) + " MPa ; σbc = " + fmt(b.sbcL, 1) + " MPa"],
      [en ? "Cover" : "Enrobage", "", fmt(inp.cover * 100, 0) + " cm"],
      ["ELU", "", "1,35 G + 1,5 Q (1,35 Mc120)"], ["ELS", "", "G + 1,2 Q (G + Mc120)"]] });
    S.push({ h: en ? "Traffic loads (Fascicule 61 titre II)" : "Charges d'exploitation (Fascicule 61 titre II)", rows: [
      [en ? "Class / lanes" : "Classe / voies", "", D.cls + " / " + D.nv + " × " + fmt(D.v, 2) + " m ; a2 = " + fmt(D.a2, 3)],
      ["A(l) = 2,30 + 360 / (L + 12)", "L = " + fmt(inp.L, 2) + " m", fmt(D.Al * T2K, 2) + " kN/m²"],
      ["Bc", "6 / 12 / 12 t ; 4,50 + 1,50 m", "bc = " + fmt(g.Bc.bc, 2) + " ; δ = " + fmt(g.Bc.d, 3)],
      ["Bt", "2 × 16 t ; 1,35 m", "δ = " + fmt(g.Bt.d, 3)], ["Br", "10 t", "δ = " + fmt(g.Br.d, 3)],
      ["Mc120", "110 t ; 2 × 6,10 × 1,00 m ; " + (en ? "spacing" : "entraxe") + " 3,30 m", "δ = " + fmt(g.Mc.d, 3)],
      [en ? "Footway load (girders)" : "Surcharge de trottoir (poutres)", "", fmt(inp.qtr * T2K, 2) + " kN/m²"],
      ["δ = 1 + 0,4/(1+0,2L) + 0,6/(1+4G/S)", "G = " + fmt(D.Gdeck * T2K, 0) + " kN", ""]] });
    S.push({ h: en ? "Transverse distribution" : "Répartition transversale", text: (en ? "Harmonic method of Guyon-Massonnet applied to discrete girders: the slab is a transverse continuous beam (D = E hf³/12) supported by the girders (vertical stiffness EI (π/L)⁴ and torsional stiffness GJ (π/L)²). Bracing parameter θ = " : "Méthode harmonique de Guyon-Massonnet appliquée aux poutres discrètes : le hourdis est une poutre transversale continue (D = E hf³/12) appuyée sur les poutres (raideur verticale EI (π/L)⁴ et raideur de torsion GJ (π/L)²). Paramètre d'entretoisement θ = ") + fmt(D.T.theta, 3) + ", " + (en ? "torsion parameter α = " : "paramètre de torsion α = ") + fmt(D.T.alpha, 3) + ". " + (en ? "Each system is moved across the carriageway to maximise the share of each girder." : "Chaque système est déplacé transversalement sur la chaussée pour maximiser la part de chaque poutre."),
      table: { head: [en ? "Girder" : "Poutre", "y (m)", "G (kN/m)", "A", "Bc", "Bt", "Mc120", "M ELS (kN·m)", "M ELU (kN·m)"],
        rows: D.girders.map(function (q) { return ["P" + (q.i + 1), fmt(q.y, 2), fmt(q.g * T2K, 1), fmt(q.A.K, 3), fmt(q.Bc.T * q.Bc.bc, 3), fmt(q.Bt.T, 3), fmt(q.Mc.T, 3), fmt(q.Mmid.ELS * T2K, 0), fmt(q.Mmid.ELU * T2K, 0)]; }) }, html: figs.cross });
    S.push({ h: (en ? "Internal forces of the governing girder P" : "Sollicitations de la poutre la plus chargée P") + (g.i + 1), rows: [
      ["M G", "g L² / 8", brTM(g.MG[14])],
      ["M A / Bc / Bt / Br / Mc120", "", [g.sysM.A, g.sysM.Bc, g.sysM.Bt, g.sysM.Br, g.sysM.Mc].map(function (a) { return fmt(a[14] * T2K, 0); }).join(" / ") + " kN·m"],
      ["M ELS (civil / Mc120)", "", fmt(g.env.ELS.civ[14] * T2K, 0) + " / " + fmt(g.env.ELS.mc[14] * T2K, 0) + " kN·m"],
      ["M ELU (civil / Mc120)", "", fmt(g.env.ELU.civ[14] * T2K, 0) + " / " + fmt(g.env.ELU.mc[14] * T2K, 0) + " kN·m"],
      [en ? "Design moments" : "Moments de calcul", "", "Mser = " + brTM(g.Mmid.ELS) + " ; Mu = " + brTM(g.Mmid.ELU)],
      [en ? "Support shear (ULS)" : "Effort tranchant sur appui (ELU)", "", brT(g.V0.ELU)]], html: figs.ep });
    S.push({ h: (en ? "Girder reinforcement" : "Ferraillage de la poutre"), rows: [
      [en ? "Effective depth" : "Hauteur utile", "d = h − y(G aciers)", fmt(b.d, 3) + " m"],
      ["Mtu = b hf fbu (d − hf/2)", "", fmt(b.Mtu * 1000, 0) + " kN·m → " + (b.tableOk ? (en ? "neutral axis in the flange" : "axe neutre dans la table") : (en ? "T-section" : "section en T"))],
      ["μ ; α", "", fmt(b.mu, 4) + " ; " + fmt(b.alpha, 4)], ["A(ELU)", "", fmt(b.Aelu * 1e4, 2) + " cm²"],
      ["A(ELS)", "σs ≤ " + fmt(b.ssL, 1) + " MPa", fmt(b.Aels * 1e4, 2) + " cm²"], ["Amin = 0,23 b0 d ft28 / fe", "", fmt(b.Amin * 1e4, 2) + " cm²"],
      [en ? "Adopted" : "Retenu", "", b.n + " HA" + b.phi + " (" + b.lay.layers.join(" + ") + ") = " + fmt(b.A * 1e4, 2) + " cm²"],
      [en ? "SLS stresses" : "Contraintes ELS", "", "x = " + fmt(b.els.x * 100, 1) + " cm ; σbc = " + fmt(b.els.sbc, 1) + " MPa ; σs = " + fmt(b.els.ss, 0) + " MPa"],
      ["τu = Vu / (b0 d)", "≤ min(0,15 fc28/γb ; 4 MPa)", fmt(b.shear.tau, 2) + " ≤ " + fmt(b.shear.lim, 2) + " MPa"],
      [en ? "Stirrups" : "Cadres", "At/st ≥ (τu − " + (inp.reprise !== false ? "0" : "0,3 ft28") + ") b0 / (0,9 fe/γs)", "HA10 2 " + (en ? "legs" : "brins") + " : " + cm(b.shear.sup.s) + " / " + cm(b.shear.mid.s)],
      [en ? "Skin bars" : "Armatures de peau", "3 cm²/m × " + fmt(inp.h - inp.hf, 2) + " m", b.skin.n + " HA10 / " + (en ? "face" : "face")],
      [en ? "Bars to supports" : "Barres sur appui", "As ≥ Vu γs / fe = " + fmt(b.AreqSup * 1e4, 2) + " cm²", b.nSup + " HA" + b.phi + " = " + fmt(b.Asup * 1e4, 2) + " cm²"],
      [en ? "Anchorage" : "Ancrage", "ls = φ fe / (4 τs)", fmt(b.ls, 2) + " m"]].concat(b.stops.map(function (q) { return [(en ? "Stop of 2 bars (" : "Arrêt de 2 barres (") + q.nAfter + (en ? " remain)" : " restantes)"), (en ? "shifted envelope 0,8 h, + ls" : "courbe décalée de 0,8 h, + ls"), fmt(q.xstop, 2) + (en ? " m from supports" : " m des appuis")]; })) });
    S.push({ h: en ? "Deck slab" : "Hourdis transversal", rows: [
      [en ? "Design span" : "Portée de calcul", "e − b0 + hf", fmt(s.Lh, 2) + " m"], ["g", "", fmt(s.g * T2K, 2) + " kN/m²"],
      ["M0 (Bc / 2 Bc / Br / Mc120)", "δ = 1,25 ; b = u + 0,5 L", s.cases.map(function (c) { return fmt(c.M0 * T2K, 1); }).join(" / ") + " kN·m/m"],
      [en ? "Span / support" : "Travée / appui", "0,8 M0 / 0,5 M0", fmt(s.M.tr.u * T2K, 1) + " / " + fmt(s.M.ap.u * T2K, 1) + " kN·m/m (ELU)"],
      [en ? "Bars" : "Armatures", "", "H1 " + dlBars(s.tr.bars) + " (σs = " + fmt(s.tr.bars.ss, 0) + " MPa) ; H2 " + dlBars(s.ap.bars) + " ; H3/H4 " + dlBars(s.rep)],
      ["τu", "≤ 0,07 fc28 / γb", fmt(s.tau, 2) + " ≤ " + fmt(s.tlim, 2) + " MPa"]] });
    S.push({ h: en ? "Reinforcement drawings" : "Plans de ferraillage", html: figs.plans });
    return { title: (en ? "Girder bridge – deck " : "Pont à poutres – tablier ") + fmt(inp.L, 2) + " m", sections: S,
      warn: en ? "Calculations carried out in accordance with Fascicule 61 titre II (traffic loads) and BAEL 91 revised 99, with transverse distribution by the harmonic method of Guyon-Massonnet, based on the input data stated in this note. Note generated by StructuMate, civil engineering platform."
        : "Calculs établis conformément au Fascicule 61 titre II (charges routières) et au BAEL 91 révisé 99, avec répartition transversale par la méthode harmonique de Guyon-Massonnet, à partir des données d'entrée indiquées dans la présente note. Note générée par StructuMate, plateforme d'ingénierie civile." };
  }

  // ===== Pont : pile (chevêtre, fûts, semelle) =====
  function noteButtonL(note, label) { return noteButton(note).replace(esc(nc("open")), esc(label)); }
  function pyElev(inp, P, p) {
    var W = 700, sc = 560 / Math.max(p.Lch, p.Ls), X0 = 70, H = p.Hc + p.hch + p.hs, sv = Math.min(sc, 300 / H), Y0 = 40, o = "";
    var cx0 = X0 + (Math.max(p.Lch, p.Ls) - p.Lch) / 2 * sc, sx0 = X0 + (Math.max(p.Lch, p.Ls) - p.Ls) / 2 * sc;
    var yCh = Y0 + 14, yCol = yCh + p.hch * sv, ySem = yCol + p.Hc * sv;
    P.ch.gx.forEach(function (x) { o += R_(cx0 + x * sc - 6, yCh - 12, 12, 8, "#1c2430", "#1c2430", 1, 1); });
    o += R_(cx0, yCh, p.Lch * sc, p.hch * sv, RF.conc, RF.edge, 1.4);
    P.ch.xc.forEach(function (x, k) { o += R_(cx0 + x * sc - p.Dc * sc / 2, yCol, p.Dc * sc, p.Hc * sv, "#dfe5ec", RF.edge, 1.2); o += T_(cx0 + x * sc, yCol + p.Hc * sv / 2, "F" + (k + 1), "middle", "rf-dim"); });
    o += R_(sx0, ySem, p.Ls * sc, p.hs * sv, RF.conc, RF.edge, 1.4) + L_(sx0 - 10, ySem + p.hs * sv + 4, sx0 + p.Ls * sc + 10, ySem + p.hs * sv + 4, RF.edge, 0.8, "4 3");
    o += dimH(cx0, cx0 + p.Lch * sc, yCh - 22, m2(p.Lch));
    for (var k = 0; k < P.ch.xc.length - 1; k++) o += dimH(cx0 + P.ch.xc[k] * sc, cx0 + P.ch.xc[k + 1] * sc, yCol + 18, m2(p.ec));
    o += dimV(sx0 - 18, yCh, yCol, m2(p.hch)) + dimV(sx0 - 18, yCol, ySem, m2(p.Hc)) + dimV(sx0 - 18, ySem, ySem + p.hs * sv, m2(p.hs));
    o += dimH(sx0, sx0 + p.Ls * sc, ySem + p.hs * sv + 22, m2(p.Ls));
    o += T_(cx0 + p.Lch * sc + 8, yCh + 12, t("py_chev") + " " + m2(p.bch) + " × " + m2(p.hch), "start", "rf-lbl");
    o += T_(cx0 + p.Lch * sc + 8, yCol + 40, p.nc + " " + t("py_fut") + " Φ" + fmt(p.Dc * 1000, 0), "start", "rf-lbl");
    o += T_(sx0 + p.Ls * sc + 8, ySem + 14, t("py_sem") + " " + m2(p.Bs) + " × " + m2(p.Ls) + " × " + m2(p.hs), "start", "rf-lbl");
    return rfSvg(W + 160, ySem + p.hs * sv + 40, t("py_elev"), o);
  }
  function pyEpures(p, P) {
    var C = P.ch, h = '<div class="epures"><h3>' + esc(t("py_ep_t")) + "</h3>";
    ["ELS", "ELU"].forEach(function (st) {
      var E = C[st], M1 = E.Mmx.map(function (v) { return v * T2K; }), M2 = E.Mmn.map(function (v) { return v * T2K; });
      h += diagramSVG({ L: p.Lch, segs: [{ x: C.xs, hi: M1, lo: M2 }], supports: C.xc, title: t("ep_M") + " — " + st, unit: "kN·m", down: true, color: "#1e5fa8" });
      var vx = [], vhi = [], vlo = [];
      C.xs.forEach(function (x, k) { if (k > 0) { vx.push(x); vhi.push(E.Vlmx[k] * T2K); vlo.push(E.Vlmn[k] * T2K); } if (k < C.xs.length - 1) { vx.push(x); vhi.push(E.Vrmx[k] * T2K); vlo.push(E.Vrmn[k] * T2K); } });
      h += diagramSVG({ L: p.Lch, segs: [{ x: vx, hi: vhi, lo: vlo }], supports: C.xc, title: t("ep_T") + " — " + st, unit: "kN", down: false, color: "#d9822b" });
    });
    return h + '<p class="small">' + esc(t("py_ep_note")) + "</p></div>";
  }
  function pyPlans(p, P) {
    var svgs = [], ch = P.chev, cd = P.col.d, S = P.sem;
    // chevêtre élévation
    var W = 700, sc = 600 / p.Lch, X0 = 50, Y0 = 74, H = Math.max(60, p.hch * sc), o = "";
    o += R_(X0, Y0, p.Lch * sc, H, RF.conc, RF.edge, 1.4);
    P.ch.xc.forEach(function (x) { o += R_(X0 + x * sc - p.Dc * sc / 2, Y0 + H, p.Dc * sc, 30, "#dfe5ec", RF.edge, 1); });
    o += L_(X0 + 6, Y0 + 7, X0 + p.Lch * sc - 6, Y0 + 7, RF.main, 2.4) + L_(X0 + 6, Y0 + H - 7, X0 + p.Lch * sc - 6, Y0 + H - 7, RF.main, 2.4);
    o += L_(X0 + 6, Y0 + 7, X0 + 6, Y0 + 30, RF.main, 2) + L_(X0 + p.Lch * sc - 6, Y0 + 7, X0 + p.Lch * sc - 6, Y0 + 30, RF.main, 2) + L_(X0 + 6, Y0 + H - 7, X0 + 6, Y0 + H - 30, RF.main, 2) + L_(X0 + p.Lch * sc - 6, Y0 + H - 7, X0 + p.Lch * sc - 6, Y0 + H - 30, RF.main, 2);
    for (var q = 1; q <= ch.skinN; q++) { var yy = Y0 + 7 + (H - 14) * q / (ch.skinN + 1); o += L_(X0 + 10, yy, X0 + p.Lch * sc - 10, yy, "#0e9f6e", 1.2); }
    for (var x = 0.1; x < p.Lch; x += ch.st) o += L_(X0 + x * sc, Y0 + 3, X0 + x * sc, Y0 + H - 3, "#2b6cb0", 0.8);
    o += T_(X0, Y0 - 24, "① " + ch.sup.n + " HA" + ch.sup.phi + " " + t("py_top"), "start", "rf-lbl rf-red");
    o += T_(X0 + p.Lch * sc / 2, Y0 - 24, "③ " + t("rf_skin") + " " + ch.skinN + " HA12 / " + t("rf_face"), "middle", "rf-lbl");
    o += T_(X0 + p.Lch * sc, Y0 - 24, "④ " + t("br_stirrups") + " HA10 " + ch.legs + " " + t("py_legs") + " e = " + cm(ch.st), "end", "rf-lbl rf-blue");
    o += T_(X0, Y0 + H + 46, "② " + ch.tr.n + " HA" + ch.tr.phi + " " + t("py_bot"), "start", "rf-lbl rf-red");
    o += dimH(X0, X0 + p.Lch * sc, Y0 + H + 62, m2(p.Lch));
    svgs.push(rfSvg(W + 20, Y0 + H + 76, t("py_ch_plan"), o));
    // coupe chevêtre
    var s2 = 160 / Math.max(p.bch, p.hch), bw = p.bch * s2, bh = p.hch * s2, bx = 40, by = 30; o = "";
    o += R_(bx, by, bw, bh, RF.conc, RF.edge, 1.4) + R_(bx + 6, by + 6, bw - 12, bh - 12, "none", "#2b6cb0", 1.4, 3);
    if (ch.legs >= 4) o += L_(bx + bw / 3, by + 6, bx + bw / 3, by + bh - 6, "#2b6cb0", 1.2) + L_(bx + 2 * bw / 3, by + 6, bx + 2 * bw / 3, by + bh - 6, "#2b6cb0", 1.2);
    for (q = 0; q < ch.sup.n; q++) o += C_(bx + 10 + (bw - 20) * q / (ch.sup.n - 1), by + 10, 3, RF.main);
    for (q = 0; q < ch.tr.n; q++) o += C_(bx + 10 + (bw - 20) * q / (ch.tr.n - 1), by + bh - 10, 3, RF.main);
    for (q = 1; q <= ch.skinN; q++) { yy = by + 10 + (bh - 20) * q / (ch.skinN + 1); o += C_(bx + 9, yy, 2.4, "#0e9f6e") + C_(bx + bw - 9, yy, 2.4, "#0e9f6e"); }
    o += dimH(bx, bx + bw, by + bh + 16, m2(p.bch)) + dimV(bx - 10, by, by + bh, m2(p.hch));
    o += T_(bx + bw + 14, by + 14, "① " + ch.sup.n + " HA" + ch.sup.phi, "start", "rf-lbl rf-red") + T_(bx + bw + 14, by + bh - 6, "② " + ch.tr.n + " HA" + ch.tr.phi, "start", "rf-lbl rf-red");
    o += T_(bx + bw + 14, by + bh / 2 - 6, "③ " + ch.skinN + " HA12 / " + t("rf_face"), "start", "rf-lbl") + T_(bx + bw + 14, by + bh / 2 + 10, "④ HA10 " + ch.legs + " " + t("py_legs") + " / " + cm(ch.st), "start", "rf-lbl rf-blue");
    svgs.push(rfSvg(bw + 260, bh + 60, t("py_ch_sec"), o, true));
    // fût
    var Hv = 300, sv = Hv / (p.Hc + 0.8), fx = 80, fy = 30, fw = Math.max(40, p.Dc * sv * 1.6); o = "";
    o += R_(fx - 30, fy, fw + 60, 0.4 * sv, RF.conc, RF.edge, 1.2) + R_(fx, fy + 0.4 * sv, fw, p.Hc * sv, "#eef1f5", RF.edge, 1.2) + R_(fx - 30, fy + 0.4 * sv + p.Hc * sv, fw + 60, 0.4 * sv, RF.conc, RF.edge, 1.2);
    o += L_(fx + 8, fy + 6, fx + 8, fy + 0.8 * sv + p.Hc * sv - 6, RF.main, 2.2) + L_(fx + fw - 8, fy + 6, fx + fw - 8, fy + 0.8 * sv + p.Hc * sv - 6, RF.main, 2.2);
    var y0c = fy + 0.4 * sv;
    for (var z = 0.05; z < p.Hc; ) { o += L_(fx + 3, y0c + z * sv, fx + fw - 3, y0c + z * sv, "#2b6cb0", 0.9); z += (z < P.col.zone || z > p.Hc - P.col.zone) ? P.col.st1 : P.col.st2; }
    o += dimV(fx - 40, y0c, y0c + P.col.zone * sv, m2(P.col.zone)) + dimV(fx - 40, y0c + p.Hc * sv - P.col.zone * sv, y0c + p.Hc * sv, m2(P.col.zone)) + dimV(fx + fw + 40, y0c, y0c + p.Hc * sv, m2(p.Hc));
    o += T_(fx + fw + 52, y0c + 30, "① " + cd.nb + " HA" + cd.phi + " " + t("py_cont"), "start", "rf-lbl rf-red");
    o += T_(fx + fw + 52, y0c + 48, "② " + t("py_cerces") + " HA" + P.col.phit + " : " + cm(P.col.st1) + " / " + cm(P.col.st2), "start", "rf-lbl rf-blue");
    o += T_(fx + fw + 52, y0c + 66, "≈ " + P.col.nCerces + " " + t("py_cerces").toLowerCase() + " ; ls = " + m2(P.col.ls), "start", "rf-lbl");
    var R = 70, ccx = fx + fw + 170, ccy = y0c + p.Hc * sv / 2 + 40;
    o += '<circle cx="' + ccx + '" cy="' + ccy + '" r="' + R + '" fill="' + RF.conc + '" stroke="' + RF.edge + '" stroke-width="1.4"/>' + '<circle cx="' + ccx + '" cy="' + ccy + '" r="' + (R - 7) + '" fill="none" stroke="#2b6cb0" stroke-width="1.4"/>';
    for (q = 0; q < cd.nb; q++) { var a = 2 * Math.PI * q / cd.nb; o += C_(ccx + (R - 12) * Math.cos(a), ccy + (R - 12) * Math.sin(a), 3.2, RF.main); }
    o += T_(ccx, ccy + 4, "Φ" + fmt(p.Dc * 1000, 0), "middle", "rf-dim") + T_(ccx, ccy + R + 18, t("py_secA"), "middle", "rf-lbl");
    svgs.push(rfSvg(Math.max(700, ccx + R + 260), fy + 0.8 * sv + p.Hc * sv + 30, t("py_col_plan"), o));
    // semelle plan + coupe
    var sc3 = 520 / p.Ls, px = 60, py = 30, pw = p.Ls * sc3, ph = p.Bs * sc3; o = "";
    o += R_(px, py, pw, ph, RF.conc, RF.edge, 1.4);
    for (x = 0.1; x < p.Ls; x += S.bot.e) o += L_(px + x * sc3, py + 4, px + x * sc3, py + ph - 4, RF.main, 0.6);
    for (var yv = 0.1; yv < p.Bs; yv += S.bot.e) o += L_(px + 4, py + yv * sc3, px + pw - 4, py + yv * sc3, RF.main, 0.6);
    P.ch.xc.forEach(function (xc) { var cxp = px + (xc - p.Lch / 2 + p.Ls / 2) * sc3; o += '<circle cx="' + cxp.toFixed(1) + '" cy="' + (py + ph / 2).toFixed(1) + '" r="' + (p.Dc * sc3 / 2).toFixed(1) + '" fill="#cfd6df" stroke="' + RF.edge + '" stroke-width="1.2"/>'; });
    o += dimH(px, px + pw, py + ph + 16, m2(p.Ls)) + dimV(px - 12, py, py + ph, m2(p.Bs));
    o += T_(px, py + ph + 40, "① HA" + S.bot.phi + " e = " + cm(S.bot.e) + " " + t("py_bot2"), "start", "rf-lbl rf-red");
    o += T_(px, py + ph + 56, "② HA" + S.topL.phi + " e = " + cm(S.topL.e) + " " + t("py_topL") + " ; HA" + S.topT.phi + " e = " + cm(S.topT.e) + " " + t("py_topT"), "start", "rf-lbl rf-blue");
    o += T_(px, py + ph + 72, "③ " + t("py_att") + " " + cd.nb + " HA" + cd.phi + " (ls = " + m2(P.col.ls) + ") ; ④ " + t("rf_skin") + " " + S.skinN + " HA12 / " + t("rf_face") + " ; ⑤ " + t("py_chaises") + " ≈ " + S.nChaises, "start", "rf-lbl");
    svgs.push(rfSvg(pw + 140, py + ph + 86, t("py_sem_plan"), o));
    return rfWrap(svgs, t("py_plan_note"), t("br_plans") + " — " + t("py_title"));
  }
  function notePile(inp, p, P, figs) {
    var en = lang === "en", R = P.reac, C = P.ch, ch = P.chev, cl = P.col, cd = cl.d, S = P.sem, ft = 0.6 + 0.06 * inp.fc, Sx = [];
    Sx.push({ h: en ? "Presentation of the pier" : "Présentation de la pile", rows: [
      [en ? "Spans" : "Travées", "", (en ? "two independent spans of " : "deux travées indépendantes de ") + fmt(inp.L, 2) + " m ; " + inp.n + (en ? " girders per span" : " poutres par travée")],
      [en ? "Pier cap" : "Chevêtre", "", m2(p.Lch) + " × " + m2(p.bch) + " × " + m2(p.hch)],
      [en ? "Columns" : "Fûts", "", p.nc + " × Φ" + fmt(p.Dc * 1000, 0) + " ; " + (en ? "spacing " : "entraxe ") + m2(p.ec) + " ; " + (en ? "height " : "hauteur ") + m2(p.Hc)],
      [en ? "Footing" : "Semelle", "", m2(p.Bs) + " × " + m2(p.Ls) + " × " + m2(p.hs) + (p.hr > 0 ? " ; " + (en ? "fill " : "remblai ") + m2(p.hr) : "")],
      [en ? "Soil" : "Sol", "", "q_adm ELS " + fmt(p.qels, 2) + " MPa ; ELU " + fmt(p.qelu, 2) + " MPa ; tan δ = " + fmt(p.tand, 2)]] });
    Sx.push({ h: en ? "Materials, codes and combinations" : "Matériaux, règlements et combinaisons", rows: [
      [en ? "Codes" : "Règlements", "", "BAEL 91 mod. 99 ; Fascicule 61 titre II ; EN 1992-1-1 § 5.8 (" + (en ? "second order" : "second ordre") + ")"],
      ["fc28 ; ft28 ; fe", "", fmt(inp.fc, 0) + " ; " + fmt(ft, 2) + " ; " + fmt(inp.fe, 0) + " MPa"],
      ["σs (ELS)", "", fmt(R.ssL, 1) + " MPa"], [en ? "Cover" : "Enrobage", "", fmt(p.cov * 100, 0) + " cm"],
      ["ELU", "", "1,35 G + 1,605 Q ; 1,35 (G + Mc120) ; 1,35 G + 1,5 W"], ["ELS", "", "G + 1,2 Q ; G + Mc120 ; G + W"],
      [en ? "Braking" : "Freinage", "", fmt(p.Hfr * T2K, 0) + " kN " + (en ? "with A / Bc" : "avec A / Bc") + " ; " + (en ? "wind not combined with traffic" : "vent non cumulé avec le trafic")]] });
    Sx.push({ h: en ? "Loads on the pier" : "Descente de charges sur la pile", text: en ? "Girder reactions from both half-spans. Traffic: maximum reaction on the pier by the influence line of two simply supported spans; transverse placement scanned every 10 cm; load shares between girders by the lever rule (slab simply supported between girders)." : "Réactions des poutres des deux demi-travées. Trafic : réaction maximale sur la pile par la ligne d'influence des deux travées isostatiques ; position transversale balayée tous les 10 cm ; répartition entre poutres par la règle du levier (hourdis isostatique entre poutres).",
      table: { head: [en ? "Girder" : "Poutre", "y (m)", "R_G (kN)"], rows: R.RG.map(function (v, i) { return ["P" + (i + 1), fmt(P.ch.gx[i], 2), fmt(v * T2K, 1)]; }).concat([[en ? "Total" : "Total", "", fmt(R.RG.reduce(function (a, b) { return a + b; }, 0) * T2K, 0)]]) } });
    Sx.push({ h: en ? "Traffic reactions per line of load" : "Réactions d'exploitation par file", rows: [
      ["A(2L)", "2,30 + 360 / (2L + 12)", fmt(R.Al2 * T2K, 2) + " kN/m²"], ["Bc", (en ? "per file, δ = " : "par file, δ = ") + fmt(R.dBc1, 3), brT(R.RBc)],
      ["Bt", (en ? "per tandem, δ = " : "par tandem, δ = ") + fmt(R.dBt, 3), brT(R.RBt)], ["Mc120", "110 t (1 − 6,10/4L), δ = " + fmt(R.dMc, 3), brT(R.RMc)],
      [en ? "Wind on deck / cap / columns" : "Vent sur tablier / chevêtre / fûts", (en ? "exposed height " : "hauteur exposée ") + m2(R.hexp), fmt(R.Fdeck * T2K, 1) + " / " + fmt(R.Fch * T2K, 1) + " / " + fmt(R.Fcol * T2K, 1) + " kN"]] });
    Sx.push({ h: en ? "Pier cap" : "Chevêtre", text: en ? "Transverse frame: cap and columns fixed at the footing; envelopes over all load positions." : "Portique transversal : chevêtre et fûts encastrés sur la semelle ; enveloppes sur toutes les positions de charge.", rows: [
      [en ? "Moment over columns" : "Moment sur fûts", "ELU / ELS", brTM(C.ELU.Msup) + " / " + brTM(C.ELS.Msup)],
      [en ? "Span moment" : "Moment en travée", "ELU / ELS", brTM(C.ELU.Mtr) + " / " + brTM(C.ELS.Mtr)],
      [en ? "Shear" : "Effort tranchant", "ELU", brT(C.ELU.V)],
      [en ? "Top bars (supports)" : "Aciers sup. (appuis)", "A(ELU) = " + fmt(ch.sup.Au * 1e4, 1) + " cm² ; Amin = " + fmt(ch.sup.Amin * 1e4, 1) + " cm²", ch.sup.n + " HA" + ch.sup.phi + " = " + fmt(ch.sup.A * 1e4, 1) + " cm² ; σs = " + fmt(ch.sup.ss, 0) + " MPa"],
      [en ? "Bottom bars (span)" : "Aciers inf. (travée)", "A(ELU) = " + fmt(ch.tr.Au * 1e4, 1) + " cm² ; Amin = " + fmt(ch.tr.Amin * 1e4, 1) + " cm²", ch.tr.n + " HA" + ch.tr.phi + " = " + fmt(ch.tr.A * 1e4, 1) + " cm² ; σs = " + fmt(ch.tr.ss, 0) + " MPa"],
      ["τu = Vu / (b d)", "≤ " + fmt(ch.tlim, 2) + " MPa", fmt(ch.tau, 2) + " MPa"],
      [en ? "Stirrups" : "Cadres", "At/st ≥ max[(τu − 0,3 ft28) b/(0,9 fe/γs) ; 0,4 b/fe]", "HA10 " + ch.legs + (en ? " legs" : " brins") + " e = " + cm(ch.st) + " (" + fmt(ch.AtSt, 1) + " cm²/m)"],
      [en ? "Skin bars" : "Armatures de peau", "3 cm²/m × " + m2(p.hch), ch.skinN + " HA12 / " + (en ? "face" : "face")]], html: figs.ep });
    var w = cd.worst;
    Sx.push({ h: en ? "Columns" : "Fûts", table: { head: [en ? "Column" : "Fût", "N_G (kN)", "N ELS max (kN)", "N ELU max (kN)", "M_G (kN·m)", "M_W (kN·m)"], rows: cl.res.map(function (r, i) { return ["F" + (i + 1), fmt(r.NbaseG * T2K, 0), fmt(r.ELS.Nbase.mx * T2K, 0), fmt(r.ELU.Nbase.mx * T2K, 0), fmt(r.MG.base * T2K, 1), fmt(r.W.base * T2K, 1)]; }) },
      rows: [
        [en ? "Buckling length" : "Longueur de flambement", (en ? "free head on bearings, " : "tête libre sur appareils, ") + "l0 = 2 × " + m2(cl.arm), m2(cl.l0) + " ; λ = " + fmt(cl.lam, 1)],
        [en ? "Braking per column" : "Freinage par fût", "H / " + p.nc + " × " + m2(cl.arm), fmt(cl.Hb * T2K, 1) + " kN"],
        [en ? "Governing case" : "Cas déterminant", "F" + (w.cs.c + 1) + " — " + ({ civ: en ? "traffic + braking" : "trafic + freinage", Nmin: en ? "G alone + braking" : "G seul + freinage", mc: "Mc120", vent: en ? "wind" : "vent" })[w.cs.k], "N = " + fmt(w.NEd * 1000, 0) + " kN ; M0 = " + fmt(w.M0 * 1000, 0) + " kN·m"],
        [en ? "Imperfection" : "Imperfection", "ei = l0 / 400", fmt(w.ei * 1000, 0) + " mm"],
        [en ? "Nominal curvature" : "Courbure nominale", "e2 = Kr Kφ (εyd / 0,45 d) l0² / 10 ; Kr = " + fmt(w.Kr, 2) + " ; Kφ = " + fmt(w.Kphi, 2), fmt(w.e2 * 1000, 0) + " mm"],
        ["MEd = M0 + N (ei + e2)", "", fmt(w.MEd * 1000, 0) + " kN·m"],
        ["MRd (N)", en ? "parabola-rectangle, " : "parabole-rectangle, " + cd.nb + " HA" + cd.phi, fmt(w.MRd * 1000, 0) + " kN·m → " + (en ? "ratio " : "taux ") + fmt(w.ratio, 2)],
        [en ? "Longitudinal bars" : "Armatures longitudinales", "As,min = max(0,2 % Ac ; 0,1 NEd/fyd)", cd.nb + " HA" + cd.phi + " = " + fmt(cd.As * 1e4, 1) + " cm²"],
        [en ? "Hoops" : "Cerces", (en ? "end zones " : "zones d'extrémité ") + m2(cl.zone), "HA" + cl.phit + " : " + cm(cl.st1) + " / " + cm(cl.st2) + " (≈ " + cl.nCerces + ")"],
        [en ? "Anchorage" : "Ancrage", "ls = φ fe / (4 τs)", m2(cl.ls) + (cl.ls < p.hs - p.cov ? " < " + m2(p.hs) : "")]] });
    var e1 = S.ELS.s, e2 = S.ELU.s;
    Sx.push({ h: en ? "Footing" : "Semelle", rows: [
      [en ? "Permanent load at base" : "Charge permanente à la base", (en ? "deck + cap + columns + footing" : "tablier + chevêtre + fûts + semelle") + (p.hr > 0 ? (en ? " + fill" : " + remblai") : ""), brT(S.NGb)],
      ["ELS (" + S.ELS.tag + ")", "N = " + brT(S.ELS.N) + " ; eL = " + m2(e1.eL) + " ; eT = " + m2(e1.eT), "σmax = " + fmt(e1.smax, 3) + " ≤ " + fmt(p.qels, 2) + " MPa"],
      [en ? "ELS uplift" : "ELS décollement", "σmin", fmt(S.up.s.smin, 3) + " MPa ≥ 0"],
      ["ELU (" + S.ELU.tag + ")", "Meyerhof : B' = " + m2(e2.Bp) + " ; L' = " + m2(e2.Lp), "q = " + fmt(e2.qm, 3) + " ≤ " + fmt(p.qelu, 2) + " MPa"],
      [en ? "Overturning / sliding" : "Renversement / glissement", "G " + (en ? "alone" : "seul") + ", H = " + fmt(p.Hfr * T2K, 0) + " kN, " + (en ? "arm " : "bras ") + m2(S.armB), fmt(S.renv, 1) + " / " + fmt(S.gliss, 1) + " ≥ 1,5"],
      [en ? "Bending B direction" : "Flexion sens B", (en ? "cantilever to 0,35 D: " : "console au nu (0,35 D) : ") + "l = " + m2(S.lcons), "Mu = " + fmt(S.MuB * T2K, 1) + " kN·m/m ; A = " + fmt(S.AuB, 1) + " cm²/m (" + (en ? "struts " : "bielles ") + fmt(S.bielle, 1) + " cm²/" + (en ? "column" : "fût") + ")"],
      [en ? "Bending L direction" : "Flexion sens L", en ? "continuous beam on columns" : "poutre continue sur les fûts", (en ? "bottom " : "inf. ") + fmt(S.MuLbot * T2K, 1) + " ; " + (en ? "top " : "sup. ") + fmt(S.MuLtop * T2K, 1) + " kN·m/m"],
      ["As,min", "0,23 d ft28 / fe", fmt(S.Amin, 1) + " cm²/m"],
      [en ? "Bars" : "Armatures", "", "① HA" + S.bot.phi + " e = " + cm(S.bot.e) + " (" + (en ? "bottom, 2 ways" : "inf., 2 sens") + ") ; ② HA" + S.topL.phi + " e = " + cm(S.topL.e) + " + HA" + S.topT.phi + " e = " + cm(S.topT.e) + " (" + (en ? "top" : "sup.") + ")"],
      ["τu", "≤ 0,07 fc28 / γb", fmt(S.tau, 2) + " ≤ " + fmt(S.tlim, 2) + " MPa"],
      [en ? "Skin / chairs" : "Peau / chaises", "3 cm²/m × " + m2(p.hs), S.skinN + " HA12 / " + (en ? "face" : "face") + " ; " + (en ? "chairs " : "chaises ") + "≈ " + S.nChaises]] });
    Sx.push({ h: en ? "Reinforcement drawings" : "Plans de ferraillage", html: figs.elev + figs.plans });
    return { title: (en ? "Girder bridge – intermediate pier" : "Pont à poutres – pile intermédiaire"), sections: Sx,
      warn: en ? "Calculations carried out in accordance with Fascicule 61 titre II, BAEL 91 revised 99 and EN 1992-1-1 § 5.8 for second-order effects in the columns, based on the input data stated in this note. Note generated by StructuMate, civil engineering platform."
        : "Calculs établis conformément au Fascicule 61 titre II, au BAEL 91 révisé 99 et à l'EN 1992-1-1 § 5.8 pour le second ordre des fûts, à partir des données d'entrée indiquées dans la présente note. Note générée par StructuMate, plateforme d'ingénierie civile." };
  }

  // ===== Pont : culée, murs en retour, sommier, dalle de transition =====
  function cuSection(a, A) {
    var v = A.voile, S = A.sem, hw = A.hw, Htot = A.H, sc = Math.min(330 / Htot, 64), X0 = 150, Y0 = 40, o = "";
    function X(x) { return X0 + x * sc; } function Y(z) { return Y0 + (Htot - z) * sc; } // z depuis la base de la semelle
    var xv0 = a.lp, xv1 = a.lp + a.ev, zt = a.hs + a.hv, xs0 = xv1 - a.bsom;
    // remblai
    o += '<rect x="' + X(xv1).toFixed(1) + '" y="' + Y(Htot).toFixed(1) + '" width="' + (A.tal * sc + 60).toFixed(1) + '" height="' + (hw * sc).toFixed(1) + '" fill="#f4ead2" stroke="none"/>';
    o += T_(X(xv1) + A.tal * sc / 2 + 30, Y(a.hs + hw / 2), t("cu_fill"), "middle", "rf-dim");
    o += T_(X(xv1) + A.tal * sc / 2 + 30, Y(a.hs + hw / 2) + 14, "γ = " + fmt(a.gam * T2K, 0) + " kN/m³ ; φ = " + fmt(a.phi, 0) + "°", "middle", "rf-dim");
    o += R_(X(0), Y(a.hs), a.B * sc, a.hs * sc, RF.conc, RF.edge, 1.4) + R_(X(xv0), Y(zt), a.ev * sc, a.hv * sc, RF.conc, RF.edge, 1.4);
    o += R_(X(xs0), Y(zt + a.hsom), a.bsom * sc, a.hsom * sc, RF.conc, RF.edge, 1.4) + R_(X(xv1 - a.egg), Y(Htot), a.egg * sc, a.hgg * sc, RF.conc, RF.edge, 1.4);
    var zc = Htot - a.hrd - a.ed; o += R_(X(xv1), Y(zc), 0.15 * sc, 0.25 * sc, RF.conc, RF.edge, 1);
    o += R_(X(xv1 + 0.15) - 0.15 * sc, Y(zc + a.ed), Math.min(a.Ld, 3) * sc, a.ed * sc, "#dfe5ec", RF.edge, 1.1);
    o += T_(X(xv1) + Math.min(a.Ld, 3) * sc / 2, Y(zc + a.ed) - 4, t("cu_dalle"), "middle", "rf-dim");
    o += R_(X(xs0 + a.bsom / 2) - 0.2 * sc, Y(zt + a.hsom) - 6, 0.4 * sc, 6, "#1c2430", "#1c2430", 1);
    // aciers
    var cv = a.cov * sc + 3;
    o += L_(X(xv1) - cv, Y(a.hs) + 8, X(xv1) - cv, Y(zt) - 4, RF.main, 2.4) + L_(X(xv1) - cv, Y(a.hs) + 8, X(xv1) - cv - 22, Y(a.hs) + 8, RF.main, 2.4);
    if (v.stop) o += L_(X(xv1) - cv - 4, Y(a.hs) + 10, X(xv1) - cv - 4, Y(a.hs + v.stop.zStop), "#d9822b", 2);
    o += L_(X(xv0) + cv, Y(a.hs) + 8, X(xv0) + cv, Y(zt) - 4, "#2b6cb0", 1.8);
    for (var z = a.hs + 0.3; z < zt; z += 0.6) o += L_(X(xv0) + cv, Y(z), X(xv1) - cv, Y(z), "#0e9f6e", 0.8);
    o += L_(X(0) + 6, Y(0) - cv, X(a.B) - 6, Y(0) - cv, "#7c3aed", 2.2) + L_(X(0) + 6, Y(a.hs) + cv, X(a.B) - 6, Y(a.hs) + cv, "#0e9f6e", 2.2);
    o += L_(X(xv1) - 4, Y(Htot) + 4, X(xv1) - 4, Y(zt + a.hsom) + 30, RF.main, 1.6) + L_(X(xv1 - a.egg) + 4, Y(Htot) + 4, X(xv1 - a.egg) + 4, Y(zt + a.hsom) + 24, "#2b6cb0", 1.4);
    // repères
    var lx = X(a.B) + 70, lab = [
      ["① HA" + v.bars.phi + " e = " + cm(v.bars.e * (v.stop ? 2 : 1)) + " " + t("cu_back"), RF.main],
      v.stop ? ["② HA" + v.bars.phi + " e = " + cm(v.bars.e * 2) + " " + t("cu_inter") + " " + m2(v.stop.zStop), "#d9822b"] : null,
      ["③ HA" + v.front.phi + " e = " + cm(v.front.e) + " " + t("cu_front"), "#2b6cb0"],
      ["④ HA" + v.hor.phi + " e = " + cm(v.hor.e) + " " + t("cu_hor"), "#0e9f6e"],
      ["⑤ HA" + S.pat.phi + " e = " + cm(S.pat.e) + " " + t("py_bot") + " (" + t("cu_patin") + ")", "#7c3aed"],
      ["⑥ HA" + S.tal.phi + " e = " + cm(S.tal.e) + " " + t("py_top") + " (" + t("cu_talon") + ")", "#0e9f6e"],
      ["G1 HA" + A.gg.bars.phi + " e = " + cm(A.gg.bars.e) + " " + t("cu_gg"), RF.main]].filter(Boolean);
    lab.forEach(function (l, k) { o += T_(lx, Y0 + 20 + k * 18, l[0], "start", "rf-lbl").replace('class="rf-lbl"', 'class="rf-lbl" style="fill:' + l[1] + '"'); });
    o += dimH(X(0), X(a.lp), Y(0) + 18, m2(a.lp)) + dimH(X(xv0), X(xv1), Y(0) + 18, m2(a.ev)) + dimH(X(xv1), X(a.B), Y(0) + 18, m2(A.tal)) + dimH(X(0), X(a.B), Y(0) + 38, m2(a.B));
    o += dimV(X(0) - 20, Y(Htot), Y(0), m2(Htot)) + dimV(X(0) - 60, Y(a.hs), Y(0), m2(a.hs)) + dimV(X(0) - 60, Y(zt), Y(a.hs), m2(a.hv)) + dimV(X(0) - 60, Y(zt + a.hsom), Y(zt), m2(a.hsom)) + dimV(X(0) - 60, Y(Htot), Y(zt + a.hsom), m2(a.hgg));
    return rfSvg(lx + 330, Y(0) + 54, t("cu_sec_t"), o);
  }
  function cuVoileEp(a, A) {
    var n = 40, xs = [], mu = [], ms = []; for (var k = 0; k <= n; k++) { var z = A.hw * k / n; xs.push(z); mu.push(A.Mv(z, "ELU") * T2K); ms.push(A.Mv(z, "ELS") * T2K); }
    return '<div class="epures"><h3>' + esc(t("cu_ep_t")) + "</h3>" +
      diagramSVG({ L: A.hw, segs: [{ x: xs, hi: ms, lo: ms }], supports: [0], fixed: [0], title: t("ep_M") + " — ELS", unit: "kN·m/m", down: true, color: "#1e5fa8" }) +
      diagramSVG({ L: A.hw, segs: [{ x: xs, hi: mu, lo: mu }], supports: [0], fixed: [0], title: t("ep_M") + " — ELU", unit: "kN·m/m", down: true, color: "#1e5fa8" }) +
      '<p class="small">' + esc(t("cu_ep_note")) + "</p></div>";
  }
  function cuPlans(a, A) {
    var svgs = [], w = A.wing, hw = A.hw;
    // mur en retour
    var sc = Math.min(300 / hw, 420 / a.Lw1), X0 = 60, Y0 = 56, o = "";
    function X(x) { return X0 + x * sc; } function Y(z) { return Y0 + (hw - z) * sc; }
    var pts = [[0, 0], [a.Lw0, 0], [a.Lw0, a.zw], [a.Lw1, hw], [0, hw]];
    o += '<polygon points="' + pts.map(function (p) { return X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); }).join(" ") + '" fill="' + RF.conc + '" stroke="' + RF.edge + '" stroke-width="1.4"/>';
    o += R_(X(-0.3), Y(hw), 0.3 * sc, hw * sc, "#cfd6df", RF.edge, 1);
    function Lw(z) { return z <= a.zw ? a.Lw0 : a.Lw0 + (z - a.zw) / (hw - a.zw) * (a.Lw1 - a.Lw0); }
    for (var z = 0.1; z < hw; z += w.hB.e) o += L_(X(-0.2), Y(z), X(Lw(z) - 0.05), Y(z), RF.main, 0.8);
    for (var x = 0.1; x < a.Lw1; x += w.vB.e * 2) { var z0 = x <= a.Lw0 ? 0 : a.zw + (x - a.Lw0) / (a.Lw1 - a.Lw0) * (hw - a.zw); o += L_(X(x), Y(z0) - 2, X(x), Y(hw) + 2, "#2b6cb0", 0.8); }
    o += L_(X(0), Y(hw) + 5, X(a.Lw1 - 0.05), Y(hw) + 5, "#7c3aed", 2.4);
    o += dimH(X(0), X(a.Lw1), Y(hw) - 14, m2(a.Lw1)) + dimH(X(0), X(a.Lw0), Y(0) + 16, m2(a.Lw0)) + dimV(X(a.Lw1) + 20, Y(hw), Y(0), m2(hw)) + dimV(X(a.Lw0) + 20, Y(a.zw), Y(0), m2(a.zw));
    var lx = X(a.Lw1) + 60;
    o += T_(lx, Y0 + 20, "① HA" + w.hB.phi + " e = " + cm(w.hB.e) + " " + t("cu_wh"), "start", "rf-lbl rf-red");
    o += T_(lx, Y0 + 38, "② HA" + w.vB.phi + " e = " + cm(w.vB.e) + " " + t("cu_wv") + " " + m2(w.zVhalf) + ", " + t("cu_then") + " e = " + cm(w.vB.e * 2), "start", "rf-lbl rf-blue");
    o += T_(lx, Y0 + 56, "③ " + t("cu_chain") + " " + w.nCh + " HA16", "start", "rf-lbl rf-purple");
    o += T_(lx, Y0 + 74, t("cu_anch") + " : HA" + w.hB.phi + " ls = " + m2(w.lsH) + " ; HA" + w.vB.phi + " ls = " + m2(w.lsV), "start", "rf-lbl");
    svgs.push(rfSvg(lx + 380, Y(0) + 34, t("cu_wing_t") + " (e = " + m2(a.ew) + ")", o));
    // sommier + garde-grève + frettage
    var s2 = 150 / (a.hsom + a.hgg), bx = 60, by = 30, m = A.som, g = A.gg; o = "";
    var bw = a.bsom * s2, bh = a.hsom * s2, gw = a.egg * s2, gh = a.hgg * s2;
    o += R_(bx + bw - gw, by, gw, gh, RF.conc, RF.edge, 1.3) + R_(bx, by + gh, bw, bh, RF.conc, RF.edge, 1.3);
    o += R_(bx + 6, by + gh + 6, bw - 12, bh - 12, "none", "#2b6cb0", 1.3, 3);
    for (var k = 0; k < m.nS; k++) { var cx = bx + 10 + (bw - 20) * k / (m.nS - 1); o += C_(cx, by + gh + 10, 2.8, RF.main) + C_(cx, by + gh + bh - 10, 2.8, RF.main); }
    var fx = bx + bw / 2 - a.ap * s2 / 2; o += R_(fx, by + gh - 5, a.ap * s2, 5, "#1c2430", "#1c2430", 1);
    for (k = 1; k <= 4; k++) o += L_(fx + 2, by + gh + k * 0.08 * s2, fx + a.ap * s2 - 2, by + gh + k * 0.08 * s2, "#d9822b", 1.6);
    o += L_(bx + bw - 5, by + 4, bx + bw - 5, by + gh + 0.8 * s2, RF.main, 1.6) + L_(bx + bw - gw + 5, by + 4, bx + bw - gw + 5, by + gh + 0.6 * s2, "#2b6cb0", 1.4);
    o += dimH(bx, bx + bw, by + gh + bh + 16, m2(a.bsom)) + dimV(bx - 12, by + gh, by + gh + bh, m2(a.hsom)) + dimV(bx + bw + 12, by, by + gh, m2(a.hgg));
    var tx = bx + bw + 40;
    [["S1/S2 " + m.nS + " HA" + m.phi + " " + t("py_top") + " / " + t("py_bot"), "rf-red"], ["S3 " + t("rf_skin") + " " + m.skinN + " HA12 / " + t("rf_face"), ""], ["S4 " + t("br_stirrups") + " HA" + m.phiSt + " " + m.legs + " " + t("py_legs") + " e = " + cm(m.st), "rf-blue"],
     ["S5 " + t("cu_tie") + " HA12 e = " + cm(m.tieB.e), ""], ["S6 " + t("cu_fret") + " : 4 " + t("cu_frames") + " HA10", "rf-red"], ["G1 HA" + g.bars.phi + " e = " + cm(g.bars.e) + " " + t("cu_gg1"), "rf-red"], ["G2 HA12 e = 20 " + t("cu_gg2") + " ; G3 HA10 e = 20", "rf-blue"], ["G4 " + t("cu_att") + " HA14 e = 50", ""]]
      .forEach(function (l, k) { o += T_(tx, by + 12 + k * 17, l[0], "start", "rf-lbl " + l[1]); });
    svgs.push(rfSvg(tx + 330, by + gh + bh + 30, t("cu_som_t"), o, true));
    // dalle de transition
    var d = A.dal, s3 = 480 / a.Ld, dx0 = 50, dy0 = 30, dh = Math.max(16, a.ed * s3); o = "";
    o += R_(dx0, dy0, a.Ld * s3, dh, RF.conc, RF.edge, 1.3) + L_(dx0 + 4, dy0 + dh - 4, dx0 + a.Ld * s3 - 4, dy0 + dh - 4, RF.main, 2.2) + L_(dx0 + 4, dy0 + 4, dx0 + a.Ld * s3 - 4, dy0 + 4, "#2b6cb0", 1.4);
    o += L_(dx0 + 4, dy0 + dh - 4, dx0 + 4, dy0 + 4, RF.main, 2) + L_(dx0 + a.Ld * s3 - 4, dy0 + dh - 4, dx0 + a.Ld * s3 - 4, dy0 + 4, RF.main, 2);
    for (k = 0; k < 24; k++) { var px = dx0 + 8 + (a.Ld * s3 - 16) * k / 23; o += C_(px, dy0 + dh - 8, 1.8, "#0e9f6e") + C_(px, dy0 + 8, 1.8, "#0e9f6e"); }
    o += L_(dx0 - 30, dy0 + dh / 2, dx0 + 0.54 * s3, dy0 + dh / 2, "#7c3aed", 1.8);
    o += dimH(dx0, dx0 + a.Ld * s3, dy0 + dh + 16, m2(a.Ld)) + dimH(dx0, dx0 + a.Lcal * s3, dy0 + dh + 34, t("cu_lcal") + " " + m2(a.Lcal));
    o += T_(dx0 + a.Ld * s3 + 14, dy0 + dh - 2, "① HA" + d.bars.phi + " e = " + cm(d.bars.e) + " " + t("py_bot"), "start", "rf-lbl rf-red");
    o += T_(dx0 + a.Ld * s3 + 14, dy0 + dh + 14, "② HA" + d.rep.phi + " e = " + cm(d.rep.e) + " " + t("br_long"), "start", "rf-lbl rf-green");
    o += T_(dx0 + a.Ld * s3 + 14, dy0 + 6, "③④ HA12 e = 20 " + t("py_top"), "start", "rf-lbl rf-blue");
    o += T_(dx0 + a.Ld * s3 + 14, dy0 + dh + 30, "G4 " + d.nAtt + " HA14 e = 50 (" + t("cu_att2") + ")", "start", "rf-lbl rf-purple");
    svgs.push(rfSvg(dx0 + a.Ld * s3 + 330, dy0 + dh + 50, t("cu_dal_t") + " " + m2(a.bd) + " × " + m2(a.Ld) + " × " + m2(a.ed), o));
    return rfWrap(svgs, t("cu_plan_note"), t("br_plans") + " — " + t("cu_title"));
  }
  function noteAbut(inp, a, A, figs) {
    var en = lang === "en", Sx = [], v = A.voile, S = A.sem, g = A.gg, m = A.som, w = A.wing, d = A.dal, ft = 0.6 + 0.06 * inp.fc;
    function tm(x) { return fmt(x * T2K, 1) + " kN·m/m"; } function tf(x) { return fmt(x * T2K, 1) + " kN/m"; } function bars(b) { return b ? "HA" + b.phi + " e = " + cm(b.e) + " (" + fmt(b.A, 1) + " cm²/m" + (b.ss ? " ; σs = " + fmt(b.ss, 0) + " MPa" : "") + ")" : "—"; }
    Sx.push({ h: en ? "Presentation of the abutment" : "Présentation de la culée", rows: [
      [en ? "Abutment" : "Culée", "", (en ? "length " : "longueur ") + m2(a.Lc) + " ; " + (en ? "height " : "hauteur ") + m2(A.H) + (en ? " from footing base" : " depuis la base de la semelle")],
      [en ? "Footing" : "Semelle", "", m2(a.B) + " × " + m2(a.hs) + " ; " + (en ? "toe " : "patin ") + m2(a.lp) + " ; " + (en ? "heel " : "talon ") + m2(A.tal)],
      [en ? "Wall" : "Voile", "", m2(a.ev) + " × " + m2(a.hv)], [en ? "Bearing shelf / ballast wall" : "Sommier / garde-grève", "", m2(a.bsom) + " × " + m2(a.hsom) + " ; " + m2(a.egg) + " × " + m2(a.hgg)],
      [en ? "Wing walls" : "Murs en retour", "", "e = " + m2(a.ew) + " ; " + (en ? "length " : "longueur ") + m2(a.Lw0) + " → " + m2(a.Lw1) + " ; h = " + m2(A.hw)],
      [en ? "Approach slab" : "Dalle de transition", "", m2(a.bd) + " × " + m2(a.Ld) + " × " + m2(a.ed)]] });
    Sx.push({ h: en ? "Soil, materials and combinations" : "Sol, matériaux et combinaisons", rows: [
      [en ? "Fill" : "Remblai", "γ ; φ ; Ka = tan²(π/4 − φ/2)", fmt(a.gam * T2K, 0) + " kN/m³ ; " + fmt(a.phi, 0) + "° ; " + fmt(A.Ka, 3)],
      [en ? "Surcharge" : "Surcharge de remblai", "", fmt(a.q * T2K, 1) + " kN/m²"], [en ? "Foundation" : "Fondation", "", "q_adm ELS " + fmt(a.qels, 2) + " ; ELU " + fmt(a.qelu, 2) + " MPa ; tan δ = " + fmt(a.tand, 2)],
      ["fc28 ; fe ; σs", "", fmt(inp.fc, 0) + " ; " + fmt(inp.fe, 0) + " ; " + fmt(brSigmaLimUI(inp), 1) + " MPa"],
      ["ELU", "", "1,35 G + 1,35 P + 1,605 (Q + q + " + (en ? "braking" : "freinage") + ") ; 1,35 (G + P + Mc120)"], ["ELS", "", "G + P + 1,2 (Q + q + " + (en ? "braking" : "freinage") + ") ; G + P + Mc120"]] });
    Sx.push({ h: en ? "Loads per metre of abutment" : "Charges par mètre de culée", rows: [
      [en ? "Deck, permanent" : "Tablier, permanent", fmt(A.GT * T2K, 0) + " kN / " + m2(a.Lc), tf(A.gT)],
      [en ? "Deck, traffic (A / Bc / Bt / Mc120)" : "Tablier, trafic (A / Bc / Bt / Mc120)", [A.Qd.A, A.Qd.Bc, A.Qd.Bt, A.Qd.Mc].map(function (x) { return fmt(x * T2K, 0); }).join(" / ") + " kN", tf(A.qC) + " (civil) ; " + tf(A.qM) + " (Mc120)"],
      [en ? "Braking" : "Freinage", (en ? "arm " : "bras ") + m2(A.armBr), tf(A.hb)],
      [en ? "Earth thrust" : "Poussée des terres", "Ka γ H² / 2", tf(A.Pa)], [en ? "Surcharge thrust" : "Poussée de la surcharge", "Ka q H", tf(A.Pq)],
      [en ? "Self-weight + soil on heel" : "Poids propres + terres sur talon", "", tf(A.Wsum)]] });
    var e1 = A.sELS, e2 = A.sELU;
    Sx.push({ h: en ? "Stability" : "Stabilité", rows: [
      ["ELS", "N = " + tf(e1.N) + " ; xr = " + m2(e1.xr) + (e1.xr >= a.B / 3 ? " ≥ B/3" : " < B/3 (" + (en ? "partial uplift" : "décollement partiel") + ")"), "σmax = " + fmt(e1.smax, 3) + " ≤ " + fmt(a.qels, 2) + " MPa"],
      ["ELU", "N = " + tf(e2.N) + " ; xr = " + m2(e2.xr), "σmax = " + fmt(e2.smax, 3) + " ≤ " + fmt(a.qelu, 2) + " MPa"],
      [en ? "Overturning" : "Renversement", en ? "G alone, about the toe" : "G seul, autour de l'arête du patin", fmt(A.renv, 2) + " ≥ 1,5"],
      [en ? "Sliding" : "Glissement", "ΣV tan δ / ΣH", fmt(A.gliss, 2) + " ≥ 1,5"]] });
    Sx.push({ h: en ? "Wall" : "Voile", rows: [
      [en ? "Base moments" : "Moments en pied", "Ka γ h³/6 + Ka q h²/2 + H_fr × " + (en ? "arm" : "bras"), "Mu = " + tm(v.Mu) + " ; Ms = " + tm(v.Ms)],
      ["A(ELU) ; Amin", "", fmt(v.Au, 1) + " ; " + fmt(v.Amin, 1) + " cm²/m"], [en ? "Back face" : "Face arrière", "", bars(v.bars)],
      v.stop ? [en ? "Curtailment" : "Arrêt de barres", (en ? "half bars sufficient from z = " : "demi-section suffisante dès z = ") + m2(v.stop.z) + " + ls " + m2(v.stop.ls), (en ? "② stopped at " : "② arrêtées à ") + m2(v.stop.zStop)] : ["", "", ""],
      [en ? "Front face / horizontals" : "Face avant / horizontales", "0,12 % / 0,15 % b e", bars(v.front) + " ; " + bars(v.hor)],
      ["τu", "≤ 1,4 MPa", fmt(v.tau, 2) + " MPa"]], html: figs.ep });
    Sx.push({ h: en ? "Footing" : "Semelle", rows: [
      [en ? "Toe" : "Patin", "Mu = " + tm(S.MuP) + " ; Ms = " + tm(S.MsP), bars(S.pat)], [en ? "Heel" : "Talon", "Mu = " + tm(S.MuT) + " ; Ms = " + tm(S.MsT), bars(S.tal)],
      ["As,min", "0,23 d ft28 / fe", fmt(S.Amin, 1) + " cm²/m"], [en ? "Distribution" : "Répartition", "", bars(S.long)],
      ["τu", "≤ " + fmt(S.tlim, 2) + " MPa", fmt(S.tau, 2) + " MPa"], [en ? "Skin / chairs" : "Peau / chaises", "", S.skinN + " HA12 / " + (en ? "face" : "face") + " ; ≈ " + S.nCh]] });
    Sx.push({ h: en ? "Ballast wall, bearing shelf and bursting" : "Garde-grève, sommier et frettage", rows: [
      [en ? "Ballast wall" : "Garde-grève", (en ? "earth " : "terres ") + fmt(g.Mt * T2K, 1) + " ; " + (en ? "Bc wheel " : "roue Bc ") + fmt(g.Mbc * T2K, 1) + " ; " + (en ? "braking " : "freinage ") + fmt(g.Mf * T2K, 1) + " kN·m/m", "Mu = " + tm(g.Mu) + " ; " + bars(g.bars)],
      [en ? "Bearing pressure" : "Pression sous plaque", "Vu / a² = " + fmt(m.Vu * T2K, 0) + " kN / " + m2(a.ap) + "²", fmt(m.sigP, 2) + " ≤ " + fmt(m.fcd, 1) + " MPa"],
      [en ? "Bursting" : "Frettage", "F = 0,25 Vu (1 − a/b), b = " + m2(m.bF), fmt(m.F * T2K, 1) + " kN → " + fmt(m.AsF, 2) + " cm² ; " + (en ? "provided " : "posé ") + fmt(m.AsFp, 1) + " cm²"],
      [en ? "Shelf bars" : "Aciers du sommier", "", m.nS + " HA16 " + (en ? "top and bottom" : "sup. et inf.") + " ; " + (en ? "skin " : "peau ") + m.skinN + " HA12 / " + (en ? "face" : "face")],
      [en ? "Stirrups" : "Cadres", "At/st ≥ 0,4 b / fe = " + fmt(m.AtMin, 1) + " cm²/m", "HA" + m.phiSt + " " + m.legs + (en ? " legs" : " brins") + " e = " + cm(m.st) + " (" + fmt(m.At, 1) + " cm²/m)"],
      [en ? "Corbel tie" : "Tirant du corbeau", "0,4 Ru = " + fmt(m.tie * T2K, 1) + " kN/m", fmt(m.AsTie, 2) + " cm²/m → " + bars(m.tieB)]] });
    Sx.push({ h: en ? "Wing walls" : "Murs en retour", rows: [
      [en ? "Horizontal bending" : "Flexion horizontale", (en ? "full thrust, z = " : "poussée totale, z = ") + m2(w.zMh), "Mu = " + tm(w.MhU) + " ; Ms = " + tm(w.MhS) + " ; " + bars(w.hB)],
      [en ? "Vertical bending" : "Flexion verticale", en ? "50 % of the thrust" : "50 % de la poussée", "Mu = " + tm(w.MvU) + " ; Ms = " + tm(w.MvS) + " ; " + bars(w.vB)],
      [en ? "Spacing doubled from" : "Espacement doublé à partir de", "", m2(w.zVhalf)], ["τu", "≤ 1,4 MPa", fmt(w.tau, 2) + " MPa"],
      [en ? "Self-weight: top tie" : "Poids propre : chaînage en tête", "W = " + fmt(w.W * T2K, 0) + " kN ; xg = " + m2(w.xg) + " ; T = 1,35 W xg / 0,9 h", fmt(w.T * T2K, 0) + " kN → " + w.nCh + " HA16"]] });
    Sx.push({ h: en ? "Approach slab" : "Dalle de transition", rows: [
      [en ? "Model" : "Modèle", en ? "simply supported strip, span " : "poutre simple, portée ", m2(a.Lcal)],
      ["g", "2,5 e + 2,2 × " + m2(a.hrd), fmt(d.g * T2K, 1) + " kN/m² ; Mg = " + tm(d.Mg)],
      ["Bc / Mc120", en ? "45° spread, δ = 1,25" : "diffusion à 45°, δ = 1,25", tm(d.MBc) + " / " + tm(d.MMc)],
      ["Mu ; Mser", "", tm(d.Mu) + " ; " + tm(d.Ms) + " (" + d.gov + ")"], [en ? "Main bars" : "Armatures principales", "A(ELU) = " + fmt(d.Au, 1) + " cm²/m", bars(d.bars)],
      [en ? "Distribution" : "Répartition", "As / 4", bars(d.rep)], ["τu", "≤ " + fmt(d.tlim, 2) + " MPa", fmt(d.tau, 2) + " MPa"],
      [en ? "Hinge to the shelf" : "Liaison au sommier", "", d.nAtt + " HA14 e = 0,50 m ; ls = " + m2(d.ls14)]] });
    Sx.push({ h: en ? "Reinforcement drawings" : "Plans de ferraillage", html: figs.sec + figs.plans });
    return { title: en ? "Girder bridge – abutment" : "Pont à poutres – culée", sections: Sx,
      warn: en ? "Calculations carried out in accordance with Fascicule 61 titre II, Fascicule 62 titre V for foundations and BAEL 91 revised 99, based on the input data stated in this note. Note generated by StructuMate, civil engineering platform."
        : "Calculs établis conformément au Fascicule 61 titre II, au Fascicule 62 titre V pour les fondations et au BAEL 91 révisé 99, à partir des données d'entrée indiquées dans la présente note. Note générée par StructuMate, plateforme d'ingénierie civile." };
  }
  function brSigmaLimUI(inp) { return window.SMBridge.sigmaLim(inp.fe, 0.6 + 0.06 * inp.fc, inp.fiss); }

  // ===== Hypothèses, unités et matériaux locaux (sous chaque résultat) =====
  var HA_W = { 6: 0.222, 8: 0.395, 10: 0.617, 12: 0.888, 14: 1.208, 16: 1.578, 20: 2.466, 25: 3.854, 32: 6.313 };
  function hypBox(kind, r) {
    var en = lang === "en";
    function L(fr, e) { return en ? e : fr; }
    function v(id) { var e = document.getElementById(id); return e ? num(id) : NaN; }
    function sv(id) { var e = document.getElementById(id); return e ? e.value : ""; }
    function brou(m3) { return Math.ceil(m3 / 0.06); }
    var U = [], H = [], M = [];
    var barTable = L("Barres HA en longueurs de 12 m : ", "HA bars sold in 12 m lengths: ") + [8, 10, 12, 14, 16, 20, 25].map(function (d) { return "HA" + d + " = " + fmt(HA_W[d] * 12, 1) + " kg"; }).join(" · ");
    var tie = L("Fil d'attache recuit : ≈ 10 kg par tonne d'acier.", "Annealed tie wire: ≈ 10 kg per tonne of steel.");
    var beton = function (dos) { dos = dos || 350; return L("Béton dosé à " + fmt(dos, 0) + " kg/m³ : " + fmt(dos / 50, 1) + " sacs de 50 kg, 0,4 m³ de sable et 0,8 m³ de gravier 5/15 ou 15/25 par m³ (≈ " + brou(0.4) + " et " + brou(0.8) + " brouettes de 60 L).",
      "Concrete at " + fmt(dos, 0) + " kg/m³: " + fmt(dos / 50, 1) + " bags of 50 kg, 0.4 m³ of sand and 0.8 m³ of 5/15 or 15/25 gravel per m³ (≈ " + brou(0.4) + " and " + brou(0.8) + " 60 L wheelbarrows)."); };
    var rcUnits = [L("Efforts en kN, moments en kN·m, contraintes en MPa (1 MPa = 10 bars).", "Forces in kN, moments in kN·m, stresses in MPa (1 MPa = 10 bar)."), L("Sections d'acier en cm², dimensions en m (cm pour les espacements).", "Steel areas in cm², dimensions in m (cm for spacings).")];
    function rcHyp(fcId, feId, extra) {
      var fc = v(fcId), fe = sv(feId);
      return [L("Règlement BAEL 91 révisé 99 : ELU 1,35 G + 1,5 Q ; ELS G + Q.", "BAEL 91 revised 99: ULS 1.35 G + 1.5 Q; SLS G + Q."),
        (fc > 0 ? L("Béton fc28 = " + fmt(fc, 0) + " MPa", "Concrete fc28 = " + fmt(fc, 0) + " MPa") : L("Béton fc28 = 25 MPa", "Concrete fc28 = 25 MPa")) + (fe ? L(" ; acier Fe E" + fe + " (haute adhérence).", "; Fe E" + fe + " high-bond steel.") : "."),
        L("Poids volumique du béton armé : 25 kN/m³.", "Reinforced concrete unit weight: 25 kN/m³.")].concat(extra || []);
    }
    switch (kind) {
      case "concrete":
        U = [L("Volume en m³, ciment en kg, eau en litres.", "Volume in m³, cement in kg, water in litres.")];
        H = [L("Volume = longueur × largeur × épaisseur × nombre, majoré de " + fmt(v("cP"), 0) + " % de pertes.", "Volume = length × width × thickness × count, plus " + fmt(v("cP"), 0) + " % waste."),
          L("Dosage : " + fmt(v("cD"), 0) + " kg de ciment par m³ ; 0,4 m³ de sable et 0,8 m³ de gravier par m³ ; eau/ciment = 0,5.", "Mix: " + fmt(v("cD"), 0) + " kg of cement per m³; 0.4 m³ of sand and 0.8 m³ of gravel per m³; water/cement = 0.5.")];
        M = [L("Ciment : " + fmt(r.bags, 0) + " sacs de " + fmt(v("cB"), 0) + " kg.", "Cement: " + fmt(r.bags, 0) + " bags of " + fmt(v("cB"), 0) + " kg."),
          L("Sable : ≈ " + brou(r.sand) + " brouettes de 60 L ; gravier : ≈ " + brou(r.gravel) + " brouettes.", "Sand: ≈ " + brou(r.sand) + " wheelbarrows of 60 L; gravel: ≈ " + brou(r.gravel) + " wheelbarrows."),
          L("Agrégats : ≈ " + fmt((r.sand + r.gravel) / 6, 1) + " camion-benne de 6 m³.", "Aggregates: ≈ " + fmt((r.sand + r.gravel) / 6, 1) + " tipper trucks of 6 m³."),
          L("Eau : ≈ " + Math.ceil(r.water / 20) + " seaux de 20 L (" + fmt(r.water / 200, 1) + " fûts de 200 L).", "Water: ≈ " + Math.ceil(r.water / 20) + " buckets of 20 L (" + fmt(r.water / 200, 1) + " drums of 200 L).")];
        break;
      case "masonry":
        var B = window.SMCalc.BLOCKS[sv("mB")] || {};
        U = [L("Surface en m², blocs à l'unité, mortier en m³, ciment en kg.", "Area in m², blocks by unit, mortar in m³, cement in kg.")];
        H = [L("Surface = longueur × hauteur − ouvertures ; joints de " + fmt(v("mJ"), 1) + " cm ; pertes de " + fmt(v("mP"), 0) + " %.", "Area = length × height − openings; " + fmt(v("mJ"), 1) + " cm joints; " + fmt(v("mP"), 0) + " % waste."),
          L("Mortier de pose dosé à 350 kg/m³ ; sable ≈ 1,1 m³ par m³ de mortier.", "Laying mortar at 350 kg/m³; sand ≈ 1.1 m³ per m³ of mortar.")];
        M = [L("Bloc retenu : " + (B.label || "") + " (" + fmt(1 / ((B.l + v("mJ") / 100) * (B.h + v("mJ") / 100)), 1) + " blocs/m²).", "Selected block: " + (B.label || "") + " (" + fmt(1 / ((B.l + v("mJ") / 100) * (B.h + v("mJ") / 100)), 1) + " blocks/m²)."),
          L("Formats courants : parpaings creux 10, 15 et 20 × 20 × 40 cm ; briques pleines 10,5 × 22 cm.", "Common sizes: hollow blocks 10, 15 and 20 × 20 × 40 cm; solid bricks 10.5 × 22 cm."),
          L("Ciment : " + Math.ceil(r.mortarCement / 50) + " sacs de 50 kg ; sable : ≈ " + brou(r.mortar * 1.1) + " brouettes de 60 L.", "Cement: " + Math.ceil(r.mortarCement / 50) + " bags of 50 kg; sand: ≈ " + brou(r.mortar * 1.1) + " wheelbarrows of 60 L.")];
        break;
      case "steel":
        var d = v("sD");
        U = [L("Diamètre en mm, longueurs en m, masses en kg.", "Diameter in mm, lengths in m, weights in kg.")];
        H = [L("Masse linéique = 0,00617 × φ² kg/m (acier à 7 850 kg/m³).", "Unit weight = 0.00617 × φ² kg/m (steel at 7,850 kg/m³)."), L("Barres découpées dans des longueurs de 12 m ; les chutes ne sont pas réutilisées.", "Bars cut from 12 m lengths; offcuts are not reused.")];
        M = [L("Une barre HA" + fmt(d, 0) + " de 12 m pèse " + fmt(0.00617 * d * d * 12, 1) + " kg ; à commander : " + fmt(r.bars12, 0) + " barres.", "One 12 m HA" + fmt(d, 0) + " bar weighs " + fmt(0.00617 * d * d * 12, 1) + " kg; to order: " + fmt(r.bars12, 0) + " bars."),
          L("Fil d'attache : ≈ " + fmt(Math.max(0.5, r.total / 100), 1) + " kg.", "Tie wire: ≈ " + fmt(Math.max(0.5, r.total / 100), 1) + " kg."), barTable];
        break;
      case "geometry":
        U = [L("Dimensions en m, surfaces en m², volumes en m³.", "Dimensions in m, areas in m², volumes in m³.")];
        H = [L("Rectangle : S = L × l ; cercle : S = π D² / 4 ; volume = S × hauteur.", "Rectangle: A = L × W; circle: A = π D² / 4; volume = A × height.")];
        M = [L("1 m³ = 1 000 L ≈ 17 brouettes de 60 L.", "1 m³ = 1,000 L ≈ 17 wheelbarrows of 60 L.")];
        break;
      case "plaster":
        U = [L("Surface en m², mortier et sable en m³, ciment en kg.", "Area in m², mortar and sand in m³, cement in kg.")];
        H = [L("Mortier = surface × épaisseur (" + fmt(v("plT"), 1) + " cm), majoré de " + fmt(v("plP"), 0) + " % de pertes ; dosage " + fmt(v("plD"), 0) + " kg/m³ ; sable ≈ 1,1 m³ par m³.", "Mortar = area × thickness (" + fmt(v("plT"), 1) + " cm), plus " + fmt(v("plP"), 0) + " % waste; mix " + fmt(v("plD"), 0) + " kg/m³; sand ≈ 1.1 m³ per m³.")];
        M = [L("Ciment : " + fmt(r.bags, 0) + " sacs de " + fmt(v("plB"), 0) + " kg ; sable : ≈ " + brou(r.sand) + " brouettes de 60 L.", "Cement: " + fmt(r.bags, 0) + " bags of " + fmt(v("plB"), 0) + " kg; sand: ≈ " + brou(r.sand) + " wheelbarrows of 60 L."),
          L("Enduit courant : 1,5 à 2 cm en extérieur, 1 à 1,5 cm en intérieur.", "Usual render: 1.5 to 2 cm outside, 1 to 1.5 cm inside.")];
        break;
      case "tiling":
        U = [L("Surface en m², carreaux à l'unité, colle et joint en kg.", "Area in m², tiles by unit, adhesive and grout in kg.")];
        H = [L("Joints de " + fmt(v("tiJ"), 0) + " mm, carreaux de " + fmt(v("tiT"), 0) + " mm d'épaisseur, " + fmt(v("tiP"), 0) + " % de pertes pour les coupes.", fmt(v("tiJ"), 0) + " mm joints, " + fmt(v("tiT"), 0) + " mm thick tiles, " + fmt(v("tiP"), 0) + " % waste for cuts."),
          L("Colle : ≈ 5 kg/m² en simple encollage ; joint de masse volumique 1,6 kg/L.", "Adhesive: ≈ 5 kg/m² single buttering; grout density 1.6 kg/L.")];
        M = [L("Colle en sacs de 25 kg : " + fmt(r.adhesiveBags, 0) + " sacs.", "Adhesive in 25 kg bags: " + fmt(r.adhesiveBags, 0) + " bags."), L("Formats courants : 30 × 30, 40 × 40, 45 × 45 et 60 × 60 cm ; un carton couvre en général 1 à 1,5 m².", "Common sizes: 30 × 30, 40 × 40, 45 × 45 and 60 × 60 cm; a box usually covers 1 to 1.5 m².")];
        break;
      case "stairs": case "spiral":
        U = [L("Hauteurs et giron en cm, longueurs en m, charges en kN/m².", "Rise and going in cm, lengths in m, loads in kN/m².")];
        H = [L("Confort : loi de Blondel 2h + g = 60 à 64 cm ; hauteur de marche 16 à 18 cm.", "Comfort: Blondel rule 2r + g = 60 to 64 cm; rise 16 to 18 cm."), L("Paillasse calculée au BAEL 91 révisé 99 (ELU 1,35 G + 1,5 Q) ; charge d'exploitation " + fmt(v(kind === "stairs" ? "stQ" : "spQ"), 1) + " kN/m².", "Waist slab designed to BAEL 91 revised 99 (ULS 1.35 G + 1.5 Q); live load " + fmt(v(kind === "stairs" ? "stQ" : "spQ"), 1) + " kN/m².")];
        M = [beton(350), barTable];
        break;
      case "footing": H = rcHyp(null, "fdFe", [L("Contrainte admissible du sol : " + fmt(v("fdq"), 0) + " kPa (" + fmt(v("fdq") / 100, 2) + " bar).", "Allowable soil pressure: " + fmt(v("fdq"), 0) + " kPa (" + fmt(v("fdq") / 100, 2) + " bar)."), L("Béton de propreté de 5 cm dosé à 150 kg/m³ sous la semelle.", "5 cm blinding concrete at 150 kg/m³ under the footing.")]); U = rcUnits; M = [beton(350), barTable, tie]; break;
      case "beam": H = rcHyp("bmFc", "bmFe"); U = rcUnits; M = [beton(350), barTable, tie]; break;
      case "column": H = rcHyp("coFc", "coFe", [L("Longueur de flambement l0 = " + fmt(v("coL"), 2) + " m × coefficient k.", "Buckling length l0 = " + fmt(v("coL"), 2) + " m × factor k.")]); U = rcUnits; M = [beton(350), barTable, tie]; break;
      case "slab": H = rcHyp("slFc", "slFe", [L("Charges : G = " + fmt(v("slG"), 2) + " kN/m² (hors poids propre), Q = " + fmt(v("slQ"), 2) + " kN/m².", "Loads: G = " + fmt(v("slG"), 2) + " kN/m² (excl. self-weight), Q = " + fmt(v("slQ"), 2) + " kN/m².")]); U = rcUnits; M = [beton(350), barTable, L("Hourdis courants : 16 + 4 et 20 + 5 cm (corps creux + table de compression).", "Common hollow-block floors: 16 + 4 and 20 + 5 cm (hollow blocks + topping).")]; break;
      case "piles": H = rcHyp("piFc", null, [L("Capacité portante : pointe qp = " + fmt(v("piQp"), 1) + " MPa et frottement qs = " + fmt(v("piQs"), 0) + " kPa ; coefficients de sécurité du Fascicule 62 titre V.", "Bearing capacity: tip qp = " + fmt(v("piQp"), 1) + " MPa and skin friction qs = " + fmt(v("piQs"), 0) + " kPa; Fascicule 62 Title V safety factors.")]); U = rcUnits; M = [beton(400), barTable]; break;
      case "dalot": U = rcUnits.concat([L("Charges routières en tonnes (1 t = 9,81 kN).", "Traffic loads in tonnes (1 t = 9.81 kN).")]); H = [L("Charges routières du Fascicule 61 titre II (A, Bc, Bt, Br, Mc120) ; BAEL 91 révisé 99.", "Fascicule 61 Title II traffic loads (A, Bc, Bt, Br, Mc120); BAEL 91 revised 99."), L("Remblai γ = " + fmt(v("dlGs"), 0) + " kN/m³, φ = " + fmt(v("dlPhi"), 0) + "° ; béton fc28 = " + fmt(v("dlFc"), 0) + " MPa ; acier Fe E" + sv("dlFe") + ".", "Fill γ = " + fmt(v("dlGs"), 0) + " kN/m³, φ = " + fmt(v("dlPhi"), 0) + "°; concrete fc28 = " + fmt(v("dlFc"), 0) + " MPa; Fe E" + sv("dlFe") + " steel.")]; M = [beton(400), barTable, tie]; break;
      case "pavement": U = [L("Épaisseurs en cm, modules en MPa, trafic en poids lourds par jour et en essieux de 13 t.", "Thicknesses in cm, moduli in MPa, traffic in heavy vehicles per day and 13 t axles.")]; H = [L("Méthode LCPC-SETRA 1994 (Alizé) : modèle multicouche élastique de Burmister ; durée de vie et risque de calcul selon les données saisies.", "LCPC-SETRA 1994 method (Alizé): Burmister multilayer elastic model; design life and risk as entered."), L("Plate-forme : CBR = " + fmt(v("pvCbr"), 0) + " %.", "Subgrade: CBR = " + fmt(v("pvCbr"), 0) + " %.")]; M = [L("Matériaux courants en Afrique de l'Ouest : graveleux latéritique (fondation), grave concassée 0/31,5 (base), béton bitumineux 0/10 ou 0/14 (roulement).", "Common West African materials: lateritic gravel (subbase), 0/31.5 crushed stone (base), 0/10 or 0/14 asphalt concrete (wearing course)."), L("Graveleux latéritique : CBR ≥ 30 % en fondation, ≥ 80 % en base s'il est amélioré au ciment.", "Lateritic gravel: CBR ≥ 30 % for subbase, ≥ 80 % for base when cement-improved.")]; break;
      case "bridge": U = rcUnits.concat([L("Charges routières en tonnes (1 t = 9,81 kN).", "Traffic loads in tonnes (1 t = 9.81 kN).")]); H = [L("Charges du Fascicule 61 titre II ; BAEL 91 révisé 99 ; EN 1992-1-1 § 5.8 pour le second ordre des fûts.", "Fascicule 61 Title II loads; BAEL 91 revised 99; EN 1992-1-1 § 5.8 for second-order effects in columns."), L("Béton fc28 = " + fmt(v("brFc"), 0) + " MPa ; acier Fe E" + sv("brFe") + " ; enrobage " + fmt(v("brCv") * 100, 0) + " cm.", "Concrete fc28 = " + fmt(v("brFc"), 0) + " MPa; Fe E" + sv("brFe") + " steel; " + fmt(v("brCv") * 100, 0) + " cm cover.")]; M = [beton(400), barTable, tie]; break;
    }
    var SCOPE = {
      beam: L("Flexion simple à l'ELU (μ, α, As) et contraintes à l'ELS (σbc, σs selon la fissuration) ; effort tranchant (τu, armatures transversales) ; non-fragilité ; flèche ; armatures de peau pour h ≥ 50 cm ; poutre continue par le théorème des trois moments.", "Simple bending at ULS (μ, α, As) and SLS stresses (σbc, σs per cracking class); shear (τu, links); minimum steel; deflection; skin reinforcement for h ≥ 50 cm; continuous beams by the three-moment theorem."),
      column: L("Compression centrée : élancement λ, coefficient α, section réduite Br, armatures minimales et maximales, cadres ; flexion composée pour le poteau fléchi.", "Axial compression: slenderness λ, factor α, reduced section Br, minimum and maximum steel, links; combined bending for columns with moments."),
      slab: L("Dalle portant dans un ou deux sens (coefficients μx, μy), flexion ELU et ELS, effort tranchant sans armatures transversales, espacements maximaux, non-fragilité.", "One-way or two-way slab (μx, μy factors), ULS and SLS bending, shear without links, maximum spacing, minimum steel."),
      footing: L("Contrainte sur le sol, méthode des bielles, armatures inférieures, hauteur utile et débords.", "Soil pressure, strut-and-tie method, bottom reinforcement, effective depth and overhangs."),
      piles: L("Capacité portante (pointe et frottement, Fascicule 62 titre V), armatures longitudinales et cerces.", "Bearing capacity (tip and skin friction, Fascicule 62 Title V), longitudinal bars and hoops."),
      stairs: L("Paillasse et palier en flexion simple ELU/ELS, armatures de répartition, effort tranchant.", "Waist slab and landing in simple bending at ULS/SLS, distribution steel, shear."),
      spiral: L("Hélicoïde en flexion simple ELU/ELS, armatures principales et de répartition.", "Helicoid in simple bending at ULS/SLS, main and distribution steel."),
      dalot: L("Portique fermé sous charges routières du Fascicule 61, flexion ELU/ELS en fissuration préjudiciable, effort tranchant, armatures minimales.", "Closed frame under Fascicule 61 traffic loads, ULS/SLS bending with harmful cracking, shear, minimum steel."),
      bridge: L("Tablier (Guyon-Massonnet), poutres en T, hourdis ; pile (chevêtre, fûts au second ordre, semelle) ; culée (stabilité, voile, semelle, garde-grève, frettage, murs en retour, dalle de transition).", "Deck (Guyon-Massonnet), T-girders, deck slab; pier (cap, columns with second order, footing); abutment (stability, wall, footing, ballast wall, bursting, wing walls, approach slab).")
    };
    var QTY_KINDS = { concrete: 1, masonry: 1, steel: 1, geometry: 1, plaster: 1, tiling: 1, pavement: 1 };
    if (SCOPE[kind]) H.push(L("Portée BAEL 91 : ", "BAEL 91 scope: ") + SCOPE[kind]);
    if (!U.length && !H.length && !M.length) return "";
    var badge = '<div class="est-badge"><span class="eb-tag">⚡ ' + esc(QTY_KINDS[kind] ? L("Estimation instantanée", "Instant estimate") : L("Calcul instantané BAEL 91", "Instant BAEL 91 design")) + "</span> " +
      esc(L("Résultat calculé automatiquement par StructuMate à partir de vos données. Pour une étude complète vérifiée et signée par l'ingénieur (note de calcul et plans visés), utilisez « Demander une étude ».",
        "Result computed automatically by StructuMate from your inputs. For a complete study reviewed and signed by the engineer (stamped calculation note and drawings), use “Request a study”.")) + "</div>";
    function sec(title, arr) { return arr.length ? "<h4>" + esc(title) + "</h4><ul>" + arr.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : ""; }
    return badge + '<details class="hyp" open><summary>📐 ' + esc(L("Hypothèses, unités et matériaux locaux", "Assumptions, units and local materials")) + "</summary>" +
      sec(L("Unités", "Units"), U) + sec(L("Hypothèses de calcul", "Design assumptions"), H) + sec(L("Matériaux et formats locaux", "Local materials and sizes"), M) + "</details>";
  }

  // ===== Projets de chantier : enregistrer et mettre à jour les calculs =====
  var lastR = {}, editing = null, pendingLoad = null, pendingEstimate = null;
  var KIND_SERVICE = { c: "es", m: "es", s: "es", g: "es", pl: "es", ti: "es", st: "ba", sp: "ba", fd: "ba", bm: "ba", co: "ba", sl: "ba", pi: "ba", br: "oa", dl: "oa", pv: "ch" };
  function startRequest(est) {
    pendingEstimate = est;
    window.location.hash = "#/request/" + (KIND_SERVICE[est.kind] || "ba");
  }
  function saveBar(k) {
    var h = '<div class="proj-save"><button type="button" class="btn-secondary" data-proj-save="' + k + '">💾 ' + esc(t("pj_save")) + '</button><button type="button" class="btn-secondary" data-proj-req="' + k + '">📨 ' + esc(t("est_request")) + "</button>";
    if (editing && editing.kind === k) h += ' <span class="small">✏️ ' + esc(t("pj_editing", { l: editing.label, p: editing.projectName })) + "</span>";
    return h + "</div>";
  }
  function calcCard(k) { var r = document.getElementById(k + "Res"); return r && r.closest(".card"); }
  function captureInputs(k) {
    var card = calcCard(k), out = {};
    if (!card) return out;
    var h2 = card.querySelector("h2");
    out.__title = h2 ? h2.textContent.trim().slice(0, 120) : k;
    var labels = {};
    card.querySelectorAll("input[id], select[id], textarea[id]").forEach(function (e) {
      if (e.closest(".result") || e.type === "file" || !/^[A-Za-z0-9_]{1,40}$/.test(e.id)) return;
      out[e.id] = e.type === "checkbox" ? e.checked : String(e.value).slice(0, 200);
      var lab = e.closest("label") || card.querySelector('label[for="' + e.id + '"]'), txt = "";
      if (lab) lab.childNodes.forEach(function (n) { if (n.nodeType === 3) txt += n.textContent; });
      txt = txt.trim();
      if (txt) labels[e.id] = txt.slice(0, 80);
      if (e.tagName === "SELECT" && e.selectedIndex >= 0) out[e.id + "__t"] = e.options[e.selectedIndex].text.slice(0, 200);
    });
    out.__labels = labels;
    return out;
  }
  function captureSummary(k) {
    var box = document.getElementById(k + "Res"), rows = [];
    if (!box) return rows;
    box.querySelectorAll("table tr").forEach(function (tr) {
      if (rows.length >= 60 || tr.closest(".hyp") || tr.closest(".epures")) return;
      var td = tr.querySelectorAll("td");
      if (td.length === 2) rows.push([td[0].textContent.trim().slice(0, 160), td[1].textContent.trim().slice(0, 240)]);
    });
    return rows;
  }
  function captureQty(k) {
    var r = lastR[k] || {}, q = {};
    function put(key, v) { if (isFinite(v) && v > 0) q[key] = v; }
    if (k === "c") { put("concrete_m3", r.volume); put("cement_kg", r.cement); put("sand_m3", r.sand); put("gravel_m3", r.gravel); put("water_l", r.water); }
    if (k === "m") { put("blocks", r.blocks); put("mortar_m3", r.mortar); put("cement_kg", r.mortarCement); put("sand_m3", r.mortar * 1.1); }
    if (k === "s") { put("steel_kg", r.total); put("bars12", r.bars12); }
    if (k === "pl") { put("mortar_m3", r.mortar); put("cement_kg", r.cement); put("sand_m3", r.sand); }
    if (k === "ti") { put("tiles", r.tiles); put("adhesive_kg", r.adhesive); put("grout_kg", r.grout); }
    return q;
  }
  function closeModal() { var m = document.getElementById("pjModal"); if (m) m.remove(); document.body.classList.remove("nc-open-body"); }
  function saveToProject(k) {
    var inputs = captureInputs(k), summary = captureSummary(k), qty = captureQty(k);
    login().then(function () {
      var res = document.getElementById(k + "Res");
      if (res && !res.classList.contains("show")) { pendingLoad = { kind: k, inputs: inputs, label: "", silent: true }; applyPendingLoad(); }
      return api("myProjects");
    }).then(function (list) {
      closeModal();
      var upd = editing && editing.kind === k;
      var defLabel = upd ? editing.label : (inputs.__title.replace(/^[^\wÀ-ÿ]+/, "") + " – " + fmtDate(new Date().toISOString()));
      var opts = list.map(function (p) { return '<option value="' + p.id + '"' + (upd && p.id === editing.projectId ? " selected" : "") + ">" + esc(p.name) + (p.location ? " (" + esc(p.location) + ")" : "") + "</option>"; }).join("");
      var m = document.createElement("div");
      m.id = "pjModal"; m.className = "pj-modal";
      m.innerHTML = '<div class="pj-box card"><h3>💾 ' + esc(t("pj_save")) + "</h3>" +
        '<label for="pjSel">' + esc(t("pj_project")) + '<select id="pjSel">' + opts + '<option value="__new"' + (list.length ? "" : " selected") + ">➕ " + esc(t("pj_new")) + "</option></select></label>" +
        '<div id="pjNewBox"><label for="pjName">' + esc(t("pj_name")) + '<input id="pjName" maxlength="120" placeholder="' + esc(t("pj_name_ph")) + '"></label>' +
        '<label for="pjLoc">' + esc(t("f_location")) + '<input id="pjLoc" maxlength="120" placeholder="' + esc(t("f_location_ph")) + '"></label></div>' +
        '<label for="pjLabel">' + esc(t("pj_label")) + '<input id="pjLabel" maxlength="120" value="' + esc(defLabel) + '"></label>' +
        (upd ? '<label class="check"><input type="checkbox" id="pjUpd" checked> ' + esc(t("pj_update", { l: editing.label })) + "</label>" : "") +
        '<p class="small">' + esc(t("pj_hint")) + "</p>" +
        '<div class="pj-actions"><button type="button" class="btn-primary" id="pjGo">' + esc(t("pj_save_btn")) + '</button><button type="button" class="btn-secondary" id="pjCancel">' + esc(t("cancel")) + "</button></div></div>";
      document.body.appendChild(m);
      var sel = m.querySelector("#pjSel"), nb = m.querySelector("#pjNewBox");
      function sync() { nb.style.display = sel.value === "__new" ? "" : "none"; }
      sel.onchange = sync; sync();
      m.querySelector("#pjCancel").onclick = closeModal;
      m.onclick = function (e) { if (e.target === m) closeModal(); };
      m.querySelector("#pjGo").onclick = function () {
        var btn = this, label = m.querySelector("#pjLabel").value.trim(), pid = sel.value, pname;
        if (!label) return toast(t("err_missing_field"));
        btn.disabled = true;
        var p0 = pid === "__new" ? api("createProject", { name: m.querySelector("#pjName").value, location: m.querySelector("#pjLoc").value }) : Promise.resolve(list.filter(function (x) { return x.id === pid; })[0]);
        p0.then(function (pr) {
          pname = pr.name;
          var itemId = upd && m.querySelector("#pjUpd") && m.querySelector("#pjUpd").checked && pr.id === editing.projectId ? editing.itemId : null;
          return api("saveItem", { projectId: pr.id, itemId: itemId, kind: k, label: label, inputs: inputs, summary: summary, qty: qty }).then(function (row) {
            editing = { kind: k, itemId: row.id, projectId: pr.id, projectName: pr.name, label: row.label };
            closeModal();
            toast(t("pj_saved", { p: pname }));
            var bar = document.querySelector('[data-proj-save="' + k + '"]');
            if (bar) bar.parentNode.outerHTML = saveBar(k);
          });
        }).catch(function (e) { apiError(e); btn.disabled = false; });
      };
    }).catch(function () {});
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-proj-save]");
    if (b) { e.preventDefault(); saveToProject(b.getAttribute("data-proj-save")); return; }
    var q = e.target.closest && e.target.closest("[data-proj-req]");
    if (q) {
      e.preventDefault();
      var k = q.getAttribute("data-proj-req"), inp = captureInputs(k);
      startRequest({ kind: k, title: inp.__title, label: editing && editing.kind === k ? editing.label : "", summary: captureSummary(k), projectId: editing && editing.kind === k ? editing.projectId : null, itemId: editing && editing.kind === k ? editing.itemId : null });
    }
  });
  function applyPendingLoad() {
    if (!pendingLoad) return;
    var it = pendingLoad; pendingLoad = null;
    var inp = it.inputs || {}, ids = Object.keys(inp).filter(function (id) { return id.indexOf("__") === -1 && document.getElementById(id); });
    function setAll(onlySelects) {
      ids.forEach(function (id) {
        var e = document.getElementById(id);
        if (onlySelects && e.tagName !== "SELECT" && e.type !== "checkbox") return;
        if (e.type === "checkbox") e.checked = !!inp[id]; else e.value = inp[id];
      });
    }
    setAll(true);
    ids.forEach(function (id) { var e = document.getElementById(id); if (e.tagName === "SELECT" || e.type === "checkbox") e.dispatchEvent(new Event("change")); });
    setAll(false);
    var go = document.getElementById(it.kind + "Go"), card = calcCard(it.kind);
    if (card) card.scrollIntoView({ block: "start" });
    if (go) go.click();
    if (!it.silent) toast(t("pj_loaded", { l: it.label }));
  }
  var QTY_ROWS = [
    ["concrete_m3", "pj_q_concrete", function (v) { return fmt(v, 2) + " m³"; }],
    ["cement_kg", "pj_q_cement", function (v) { return fmt(v, 0) + " kg (" + Math.ceil(v / 50) + " × 50 kg)"; }],
    ["sand_m3", "pj_q_sand", function (v) { return fmt(v, 2) + " m³ (≈ " + Math.ceil(v / 0.06) + " " + t("pj_wb") + ")"; }],
    ["gravel_m3", "pj_q_gravel", function (v) { return fmt(v, 2) + " m³ (≈ " + Math.ceil(v / 0.06) + " " + t("pj_wb") + ")"; }],
    ["water_l", "pj_q_water", function (v) { return fmt(v, 0) + " L"; }],
    ["mortar_m3", "pj_q_mortar", function (v) { return fmt(v, 3) + " m³"; }],
    ["blocks", "pj_q_blocks", function (v) { return fmt(v, 0); }],
    ["steel_kg", "pj_q_steel", function (v) { return fmt(v, 1) + " kg"; }],
    ["bars12", "pj_q_bars", function (v) { return fmt(v, 0); }],
    ["tiles", "pj_q_tiles", function (v) { return fmt(v, 0); }],
    ["adhesive_kg", "pj_q_adhesive", function (v) { return fmt(v, 0) + " kg (" + Math.ceil(v / 25) + " × 25 kg)"; }],
    ["grout_kg", "pj_q_grout", function (v) { return fmt(v, 1) + " kg"; }]
  ];
  function compareTable(v, cur) {
    var labels = Object.assign({}, (v.inputs && v.inputs.__labels) || {}, (cur.inputs && cur.inputs.__labels) || {});
    function val(inp, id) { if (!inp) return "—"; var x = inp[id + "__t"] !== undefined ? inp[id + "__t"] : inp[id]; if (x === undefined) return "—"; if (x === true) return "✓"; if (x === false) return "✗"; return String(x); }
    var rows = [], ndiff = 0;
    var ids = Object.keys(Object.assign({}, v.inputs || {}, cur.inputs || {})).filter(function (id) { return id.indexOf("__") === -1 && labels[id]; });
    ids.forEach(function (id) { var a = val(v.inputs, id), b = val(cur.inputs, id); if (a !== b) ndiff++; rows.push([labels[id], a, b, a !== b]); });
    var res = [], mapA = {}; (v.summary || []).forEach(function (r) { mapA[r[0]] = r[1]; });
    var seen = {};
    (cur.summary || []).forEach(function (r) { seen[r[0]] = 1; var a = mapA[r[0]] === undefined ? "—" : mapA[r[0]]; if (a !== r[1]) ndiff++; res.push([r[0], a, r[1], a !== r[1]]); });
    (v.summary || []).forEach(function (r) { if (!seen[r[0]]) { ndiff++; res.push([r[0], r[1], "—", true]); } });
    function tbl(title, arr) {
      if (!arr.length) return "";
      return '<tr class="cmp-sec"><th colspan="3">' + esc(title) + "</th></tr>" + arr.map(function (r) { return "<tr" + (r[3] ? ' class="diff"' : "") + "><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td><td>" + esc(r[2]) + "</td></tr>"; }).join("");
    }
    return '<p class="small">' + esc(t("cmp_n", { n: ndiff })) + '</p><div class="cmp-wrap"><table class="cmp"><thead><tr><th></th><th>' + esc(fmtDate(v.at)) + "</th><th>" + esc(t("cmp_current")) + "</th></tr></thead><tbody>" +
      tbl(t("cmp_inputs"), rows) + tbl(t("cmp_results"), res) + "</tbody></table></div>";
  }
  function viewProjects(el) {
    el.innerHTML = "<h1>" + esc(t("pj_title")) + '</h1><p class="lead">' + esc(t("pj_lead")) + '</p><div id="pjBox"></div>';
    var box = el.querySelector("#pjBox");
    if (needLogin(box)) return;
    loading(box);
    api("myProjects").then(function (list) {
      var h = '<div class="card"><h3>➕ ' + esc(t("pj_new")) + '</h3><div class="form-row"><label for="npName">' + esc(t("pj_name")) + '<input id="npName" maxlength="120" placeholder="' + esc(t("pj_name_ph")) + '"></label>' +
        '<label for="npLoc">' + esc(t("f_location")) + '<input id="npLoc" maxlength="120" placeholder="' + esc(t("f_location_ph")) + '"></label></div><button type="button" class="btn-primary" id="npGo">' + esc(t("pj_create")) + "</button></div>";
      if (!list.length) h += '<div class="card"><p>' + esc(t("pj_empty")) + '</p><a class="btn-secondary" style="display:inline-block;text-decoration:none" href="#/calc">🧮 ' + esc(t("nav_calc")) + "</a></div>";
      else h += '<div class="calc-list">' + list.map(function (p) {
        return '<a class="card pj-card" href="#/project/' + p.id + '"><h3>📁 ' + esc(p.name) + "</h3>" + (p.location ? '<p class="small">📍 ' + esc(p.location) + "</p>" : "") +
          '<p class="small">' + esc(t("pj_count", { n: p.items })) + " · " + esc(t("pj_updated")) + " " + esc(fmtDate(p.updated_at || p.created_at)) + "</p></a>";
      }).join("") + "</div>";
      box.innerHTML = h;
      box.querySelector("#npGo").onclick = function () {
        var btn = this; btn.disabled = true;
        api("createProject", { name: box.querySelector("#npName").value, location: box.querySelector("#npLoc").value })
          .then(function (p) { window.location.hash = "#/project/" + p.id; })
          .catch(function (e) { apiError(e); btn.disabled = false; });
      };
    }).catch(function (e) { apiError(e); box.innerHTML = ""; });
  }
  function viewProject(el, id) {
    el.innerHTML = '<p><a href="#/projects">← ' + esc(t("pj_title")) + '</a></p><div id="pjBox"></div>';
    var box = el.querySelector("#pjBox");
    if (needLogin(box)) return;
    loading(box);
    api("getProject", { id: id }).then(function (d) {
      var p = d.project, items = d.items, tot = {};
      items.forEach(function (it) { Object.keys(it.qty || {}).forEach(function (k) { tot[k] = (tot[k] || 0) + Number(it.qty[k]); }); });
      var h = '<div class="card pj-head"><h1>📁 ' + esc(p.name) + "</h1>" + (p.location ? '<p class="small">📍 ' + esc(p.location) + "</p>" : "") +
        '<p class="small">' + esc(t("pj_count", { n: items.length })) + " · " + esc(t("pj_updated")) + " " + esc(fmtDate(p.updated_at || p.created_at)) + "</p>" +
        '<div class="pj-actions"><a class="btn-primary" style="text-decoration:none" href="#/calc">➕ ' + esc(t("pj_add")) + '</a><button type="button" class="btn-secondary" id="pjRen">✏️ ' + esc(t("pj_rename")) + '</button><button type="button" class="btn-secondary" id="pjDel">🗑️ ' + esc(t("pj_delete")) + "</button></div>" +
        '<div id="pjRenBox" style="display:none"><div class="form-row"><label for="rnName">' + esc(t("pj_name")) + '<input id="rnName" maxlength="120" value="' + esc(p.name) + '"></label><label for="rnLoc">' + esc(t("f_location")) + '<input id="rnLoc" maxlength="120" value="' + esc(p.location || "") + '"></label></div><button type="button" class="btn-primary" id="rnGo">' + esc(t("pj_save_btn")) + "</button></div></div>";
      var qrows = QTY_ROWS.filter(function (q) { return tot[q[0]] > 0; });
      if (qrows.length) h += '<div class="card"><h3>🧱 ' + esc(t("pj_recap")) + "</h3>" + resultTable(qrows.map(function (q) { return [t(q[1]), q[2](tot[q[0]])]; })) + '<p class="small">' + esc(t("pj_recap_hint")) + "</p></div>";
      if (d.requests && d.requests.length) h += '<div class="card"><h3>📨 ' + esc(t("pj_requests")) + '</h3><div class="calc-list">' + d.requests.map(function (r) { return requestCard(r, false); }).join("") + "</div></div>";
      if (!items.length) h += '<div class="card"><p>' + esc(t("pj_items_empty")) + "</p></div>";
      h += items.map(function (it) {
        var title = (it.inputs && it.inputs.__title) || it.kind, hist = Array.isArray(it.history) ? it.history : [];
        var sum = it.summary || [];
        return '<div class="card pj-item"><h3>' + esc(it.label) + '</h3><p class="small">' + esc(title) + " · " + esc(t("pj_updated")) + " " + esc(fmtDate(it.updated_at || it.created_at)) + "</p>" +
          resultTable(sum.slice(0, 10)) + (sum.length > 10 ? "<details><summary>" + esc(t("pj_more", { n: sum.length - 10 })) + "</summary>" + resultTable(sum.slice(10)) + "</details>" : "") +
          (hist.length ? '<details class="pj-hist"><summary>🕓 ' + esc(t("pj_history", { n: hist.length })) + "</summary>" + hist.slice().reverse().map(function (v) {
            return '<div class="pj-ver"><p class="small"><b>' + esc(fmtDate(v.at)) + "</b> — " + esc(v.label || "") + "</p>" + resultTable((v.summary || []).slice(0, 8)) + "</div>";
          }).join("") + "</details>" : "") +
          (hist.length ? '<div class="pj-cmp" data-cmp-box="' + it.id + '" hidden></div>' : "") +
          '<div class="pj-actions"><button type="button" class="btn-primary" data-load="' + it.id + '">✏️ ' + esc(t("pj_load")) + "</button>" +
          (hist.length ? '<button type="button" class="btn-secondary" data-cmp="' + it.id + '">⇄ ' + esc(t("cmp_btn")) + "</button>" : "") + '<button type="button" class="btn-secondary" data-req-item="' + it.id + '">📨 ' + esc(t("est_request")) + '</button><button type="button" class="btn-secondary" data-del="' + it.id + '">🗑️ ' + esc(t("pj_del_item")) + "</button></div></div>";
      }).join("");
      box.innerHTML = h;
      box.querySelector("#pjRen").onclick = function () { var b = box.querySelector("#pjRenBox"); b.style.display = b.style.display === "none" ? "" : "none"; };
      box.querySelector("#rnGo").onclick = function () {
        api("updateProject", { id: p.id, name: box.querySelector("#rnName").value, location: box.querySelector("#rnLoc").value }).then(function () { toast(t("pj_saved", { p: box.querySelector("#rnName").value })); render(); }).catch(apiError);
      };
      box.querySelector("#pjDel").onclick = function () {
        if (!window.confirm(t("pj_del_confirm", { p: p.name }))) return;
        api("deleteProject", { id: p.id }).then(function () { if (editing && editing.projectId === p.id) editing = null; window.location.hash = "#/projects"; }).catch(apiError);
      };
      box.querySelectorAll("[data-load]").forEach(function (b) {
        b.onclick = function () {
          var it = items.filter(function (x) { return x.id === b.getAttribute("data-load"); })[0];
          editing = { kind: it.kind, itemId: it.id, projectId: p.id, projectName: p.name, label: it.label };
          pendingLoad = it;
          window.location.hash = "#/calc";
        };
      });
      box.querySelectorAll("[data-cmp]").forEach(function (b) {
        b.onclick = function () {
          var it = items.filter(function (x) { return x.id === b.getAttribute("data-cmp"); })[0], panel = box.querySelector('[data-cmp-box="' + it.id + '"]');
          if (!panel.hidden) { panel.hidden = true; return; }
          panel.hidden = false;
          var hist = it.history || [];
          function draw(vi) {
            var v = hist[vi];
            panel.innerHTML = '<label for="cmpSel' + it.id + '">' + esc(t("cmp_with")) + '<select id="cmpSel' + it.id + '">' + hist.map(function (h, i) { return '<option value="' + i + '"' + (i === vi ? " selected" : "") + ">" + esc(fmtDate(h.at)) + " – " + esc(h.label || "") + "</option>"; }).slice().reverse().join("") + "</select></label>" +
              compareTable(v, it) +
              (v.inputs ? '<button type="button" class="btn-secondary" data-reopen="' + vi + '">↩️ ' + esc(t("cmp_reopen")) + "</button>" : '<p class="small">' + esc(t("cmp_no_inputs")) + "</p>");
            panel.querySelector("select").onchange = function () { draw(Number(this.value)); };
            var ro = panel.querySelector("[data-reopen]");
            if (ro) ro.onclick = function () {
              editing = { kind: it.kind, itemId: it.id, projectId: p.id, projectName: p.name, label: it.label };
              pendingLoad = { kind: it.kind, inputs: v.inputs, label: it.label + " (" + fmtDate(v.at) + ")" };
              window.location.hash = "#/calc";
            };
          }
          draw(hist.length - 1);
        };
      });
      box.querySelectorAll("[data-req-item]").forEach(function (b) {
        b.onclick = function () {
          var it = items.filter(function (x) { return x.id === b.getAttribute("data-req-item"); })[0];
          startRequest({ kind: it.kind, title: (it.inputs && it.inputs.__title) || "", label: it.label, summary: it.summary || [], projectId: p.id, itemId: it.id, projectName: p.name, location: p.location });
        };
      });
      box.querySelectorAll("[data-del]").forEach(function (b) {
        b.onclick = function () {
          if (!window.confirm(t("pj_del_item_confirm"))) return;
          var iid = b.getAttribute("data-del");
          api("deleteItem", { id: iid }).then(function () { if (editing && editing.itemId === iid) editing = null; render(); }).catch(apiError);
        };
      });
    }).catch(function (e) { apiError(e); box.innerHTML = ""; });
  }

  function viewCalc(el) {
    var dosages = [150, 250, 300, 350, 400];
    el.innerHTML =
      "<h1>" + esc(t("calc_title")) + "</h1>" +
      '<p class="lead">' + esc(t("calc_lead")) + "</p>" +
      '<div class="notice">📐 ' + esc(t("calc_disclaimer")) + "</div>" +
      '<div class="calc-index" id="calcIndex"></div>' +
      '<div class="calc-list">' +

      // Béton
      '<div class="card"><h2>🏗️ ' + esc(t("c_concrete_t")) + "</h2><p>" + esc(t("c_concrete_d")) + "</p>" +
        '<div class="form-row">' +
          field("cL", "length_m", "5") + field("cW", "width_m", "4") + field("cT", "thick_m", "0.15") +
          field("cN", "count", "1", 'step="1"') +
          '<label for="cD">' + esc(t("dosage")) + '<select id="cD">' +
            dosages.map(function (d) { return '<option value="' + d + '"' + (d === 350 ? " selected" : "") + ">" + esc(t("dosage_" + d)) + "</option>"; }).join("") +
          "</select></label>" +
          field("cP", "waste", "5") +
          '<label for="cB">' + esc(t("bag_kg")) + '<select id="cB"><option value="50" selected>50 kg</option><option value="25">25 kg</option></select></label>' +
        "</div>" +
        '<button class="btn-primary" id="cGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="cRes"></div></div>' +

      // Maçonnerie
      '<div class="card"><h2>🧱 ' + esc(t("c_block_t")) + "</h2><p>" + esc(t("c_block_d")) + "</p>" +
        '<div class="form-row">' +
          field("mL", "wall_len", "10") + field("mH", "wall_h", "3") + field("mO", "openings", "2") +
          '<label for="mB">' + esc(t("block_type")) + '<select id="mB">' +
            Object.keys(window.SMCalc.BLOCKS).map(function (k) { return '<option value="' + k + '"' + (k === "p15" ? " selected" : "") + ">" + esc(window.SMCalc.BLOCKS[k].label) + "</option>"; }).join("") +
          "</select></label>" +
          field("mJ", "joint_cm", "1") + field("mP", "waste", "5") +
        "</div>" +
        '<button class="btn-primary" id="mGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="mRes"></div></div>' +

      // Acier
      '<div class="card"><h2>🔩 ' + esc(t("c_steel_t")) + "</h2><p>" + esc(t("c_steel_d")) + "</p>" +
        '<div class="form-row">' +
          '<label for="sD">' + esc(t("diameter")) + '<select id="sD">' +
            [6, 8, 10, 12, 14, 16, 20, 25, 32].map(function (d) { return '<option value="' + d + '"' + (d === 12 ? " selected" : "") + ">HA " + d + "</option>"; }).join("") +
          "</select></label>" +
          field("sL", "bar_len", "3.5") + field("sN", "bar_count", "20", 'step="1"') +
        "</div>" +
        '<button class="btn-primary" id="sGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="sRes"></div></div>' +

      // Géométrie
      '<div class="card"><h2>📐 ' + esc(t("c_geo_t")) + "</h2><p>" + esc(t("c_geo_d")) + "</p>" +
        '<div class="form-row">' +
          '<label for="gS">' + esc(t("shape")) + '<select id="gS"><option value="rect">' + esc(t("shape_rect")) + '</option><option value="circle">' + esc(t("shape_circle")) + "</option></select></label>" +
          '<span id="gRect" style="display:contents">' + field("gL", "length_m", "4") + field("gW", "width_m", "3") + "</span>" +
          '<span id="gCirc" style="display:none">' + field("gD", "diameter_m", "0.3") + "</span>" +
          field("gH", "height_m", "3") +
        "</div>" +
        '<button class="btn-primary" id="gGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="gRes"></div></div>' +

      // Escalier
      '<div class="card"><h2>📶 ' + esc(t("c_st_t")) + "</h2><p>" + esc(t("c_st_d")) + "</p>" +
        '<div class="form-row">' +
          field("stH", "st_height", "3") + field("stW", "st_width", "1.2") + field("stS", "st_slab", "0.15") +
        "</div>" +
        '<div class="form-row">' +
          '<label for="stShape">' + esc(t("st_shape")) + '<select id="stShape">' +
            '<option value="straight">' + esc(t("st_shape_straight")) + '</option>' +
            '<option value="landing">' + esc(t("st_shape_landing")) + '</option>' +
            '<option value="L">' + esc(t("st_shape_L")) + '</option>' +
            '<option value="U">' + esc(t("st_shape_U")) + '</option>' +
          '</select></label>' +
          '<span id="stLdBox" style="display:none">' + field("stLdD", "st_landing_depth", "1.2") + '</span>' +
          '<span id="stGapBox" style="display:none">' + field("stGap", "st_gap", "0.1") + '</span>' +
          field("stQ", "st_q", "2.5") +
        "</div>" +
        '<p class="small" id="stHint">' + esc(t("st_hint_straight")) + "</p>" +
        '<button class="btn-primary" id="stGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="stRes"></div></div>' +

      // Escalier hélicoïdal
      '<div class="card"><h2>🌀 ' + esc(t("c_sp_t")) + "</h2><p>" + esc(t("c_sp_d")) + "</p>" +
        '<div class="form-row">' +
          field("spH", "st_height", "3") + field("spD", "sp_outer", "2.4") + field("spI", "sp_inner", "0.3") + field("spS", "st_slab", "0.15") + field("spQ", "st_q", "2.5") +
        "</div>" +
        '<label class="check"><input type="checkbox" id="spCore" checked> ' + esc(t("sp_core")) + "</label>" +
        '<p class="small">' + esc(t("sp_hint")) + "</p>" +
        '<button class="btn-primary" id="spGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="spRes"></div></div>' +

      // Semelles de fondation
      '<div class="card"><h2>🏛️ ' + esc(t("c_fd_t")) + "</h2><p>" + esc(t("c_fd_d")) + "</p>" +
        '<div class="form-row">' +
          '<label for="fdT">' + esc(t("fd_type")) + '<select id="fdT"><option value="pad">' + esc(t("fd_pad")) + '</option><option value="strip">' + esc(t("fd_strip")) + "</option></select></label>" +
          field("fdG", "fd_G", "400") + field("fdQ", "fd_Q", "150") + field("fdq", "fd_q", "200") +
        "</div>" +
        '<div class="form-row">' +
          '<span id="fdABox" style="display:contents">' + field("fda", "fd_a", "0.3") + "</span>" +
          field("fdb", "fd_b", "0.3") +
          '<span id="fdLBox" style="display:none">' + field("fdL", "fd_len", "10") + "</span>" +
          '<label for="fdFe">' + esc(t("fd_fe")) + '<select id="fdFe"><option value="500" selected>HA Fe E500</option><option value="400">HA Fe E400</option></select></label>' +
        "</div>" +
        '<p class="small" id="fdHint">' + esc(t("fd_hint_pad")) + "</p>" +
        '<button class="btn-primary" id="fdGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="fdRes"></div></div>' +

      // Poutre BA
      '<div class="card"><h2>📏 ' + esc(t("c_bm_t")) + "</h2><p>" + esc(t("c_bm_d")) + "</p>" +
        '<div class="form-row">' +
          '<label for="bmS">' + esc(t("bm_support")) + '<select id="bmS"><option value="simple">' + esc(t("bm_simple")) + '</option><option value="fixed">' + esc(t("bm_fixed")) + '</option><option value="cantilever">' + esc(t("bm_cant")) + '</option><option value="continuous">' + esc(t("bm_cont")) + "</option></select></label>" +
          '<span id="bmLBox" style="display:contents">' + field("bmL", "bm_L", "5") + "</span>" +
          '<span id="bmSpBox" style="display:none"><label for="bmSp">' + esc(t("bm_spans")) + '<input id="bmSp" type="text" inputmode="decimal" value="5 ; 4,5 ; 5"></label></span>' +
          field("bmB", "bm_b", "0.2") + field("bmH", "bm_h", "0.5") +
        "</div>" +
        '<div class="form-row">' +
          field("bmG", "bm_g", "15") + field("bmQ", "bm_q", "8") + field("bmFc", "pi_fc", "25") +
          '<label for="bmFe">' + esc(t("fd_fe")) + '<select id="bmFe"><option value="500" selected>HA Fe E500</option><option value="400">HA Fe E400</option></select></label>' +
        "</div>" +
        '<p class="small" id="bmHint">' + esc(t("bm_hint")) + "</p>" +
        '<button class="btn-primary" id="bmGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="bmRes"></div></div>' +

      // Poteau BA
      '<div class="card"><h2>🏢 ' + esc(t("c_co_t")) + "</h2><p>" + esc(t("c_co_d")) + "</p>" +
        '<div class="form-row">' +
          '<label for="coM">' + esc(t("co_mode")) + '<select id="coM"><option value="axial">' + esc(t("co_axial")) + '</option><option value="bend">' + esc(t("co_bend")) + "</option></select></label>" +
          '<label for="coS">' + esc(t("shape")) + '<select id="coS"><option value="rect">' + esc(t("co_rect")) + '</option><option value="circle">' + esc(t("co_circle")) + "</option></select></label>" +
          '<span id="coRect" style="display:contents">' + field("coA", "co_a", "0.25") + field("coB", "co_b", "0.25") + "</span>" +
          '<span id="coCirc" style="display:none">' + field("coD", "co_D", "0.3") + "</span>" +
          field("coL", "co_l0", "3") +
          '<label for="coK">' + esc(t("co_k")) + '<select id="coK"><option value="0.7" selected>' + esc(t("co_k07")) + '</option><option value="1">' + esc(t("co_k1")) + '</option><option value="2">' + esc(t("co_k2")) + "</option></select></label>" +
        "</div>" +
        '<div class="form-row">' +
          '<span id="coGQ" style="display:contents">' + field("coG", "fd_G", "600") + field("coQ", "fd_Q", "200") + "</span>" +
          '<span id="coNM" style="display:none">' + field("coNu", "co_Nu", "600") + field("coMu", "co_Mu", "120") + "</span>" +
          field("coFc", "pi_fc", "25") +
          '<label for="coFe">' + esc(t("fd_fe")) + '<select id="coFe"><option value="500" selected>HA Fe E500</option><option value="400">HA Fe E400</option></select></label>' +
        "</div>" +
        '<p class="small" id="coHint">' + esc(t("co_hint")) + "</p>" +
        '<button class="btn-primary" id="coGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="coRes"></div></div>' +

      // Dalle BA
      '<div class="card"><h2>⬜ ' + esc(t("c_sl_t")) + "</h2><p>" + esc(t("c_sl_d")) + "</p>" +
        '<div class="form-row">' +
          field("slX", "sl_Lx", "4") + field("slY", "sl_Ly", "5") + field("slH", "sl_h", "0.15") +
          '<label for="slC">' + esc(t("sl_cont")) + '<select id="slC"><option value="0">' + esc(t("sl_iso")) + '</option><option value="1">' + esc(t("sl_contin")) + "</option></select></label>" +
        "</div>" +
        '<div class="form-row">' +
          field("slG", "sl_g", "1.5") + field("slQ", "sl_q", "2.5") + field("slFc", "pi_fc", "25") +
          '<label for="slFe">' + esc(t("fd_fe")) + '<select id="slFe"><option value="500" selected>HA Fe E500</option><option value="400">HA Fe E400</option></select></label>' +
        "</div>" +
        '<p class="small">' + esc(t("sl_hint")) + "</p>" +
        '<button class="btn-primary" id="slGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="slRes"></div></div>' +

      // Pieux
      '<div class="card"><h2>⬇️ ' + esc(t("c_pi_t")) + "</h2><p>" + esc(t("c_pi_d")) + "</p>" +
        '<div class="form-row">' +
          field("piN", "pi_N", "1500") + field("piD", "pi_D", "0.6") + field("piL", "pi_L", "12") + field("piFc", "pi_fc", "25") +
        "</div>" +
        '<div class="form-row">' +
          field("piQp", "pi_qp", "3") + field("piQs", "pi_qs", "50") + field("piFp", "pi_Fp", "3") + field("piFs", "pi_Fs", "2") +
        "</div>" +
        '<p class="small">' + esc(t("pi_hint")) + "</p>" +
        '<button class="btn-primary" id="piGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="piRes"></div></div>' +

      // Pont à poutres
      '<div class="card"><h2>🌁 ' + esc(t("c_br_t")) + "</h2><p>" + esc(t("c_br_d")) + "</p>" +
        "<h4>" + esc(t("dl_geo")) + "</h4>" +
        '<div class="form-row">' + field("brL", "br_L", "14") + field("brB", "br_B", "10.04") + field("brN", "br_n", "10") + field("brE", "br_e", "1.08") + "</div>" +
        '<div class="form-row">' + field("brH", "br_h", "1.00") + field("brB0", "br_b0", "0.32") + field("brHf", "br_hf", "0.23") + field("brRev", "br_rev", "0.08") + "</div>" +
        '<div class="form-row">' + field("brTg", "br_tg", "1.25") + field("brTd", "br_td", "1.25") + field("brWtr", "br_wtr", "11.4") + field("brQtr", "br_qtr", "1.5") + "</div>" +
        "<h4>" + esc(t("dl_mat")) + "</h4>" +
        '<div class="form-row">' + field("brFc", "pi_fc", "30") +
          '<label for="brFe">' + esc(t("fd_fe")) + '<select id="brFe"><option value="500" selected>HA Fe E500</option><option value="400">HA Fe E400</option></select></label>' +
          '<label for="brFi">' + esc(t("dl_fiss")) + '<select id="brFi"><option value="fp_oa" selected>' + esc(t("br_fp_oa")) + '</option><option value="fp">' + esc(t("dl_fp")) + " (BAEL 99)</option><option value=\"ftp\">" + esc(t("dl_ftp")) + "</option></select></label>" +
          field("brCv", "dl_cover", "0.03") + "</div>" +
        '<label class="check"><input type="checkbox" id="brRp" checked> ' + esc(t("br_reprise")) + "</label>" +
        '<label class="check"><input type="checkbox" id="pyOn" checked> ' + esc(t("py_on")) + "</label>" +
        '<div id="pyBox"><h4>' + esc(t("py_title")) + "</h4>" +
        '<div class="form-row">' + field("pyNc", "py_nc", "3") + field("pyD", "py_D", "1.10") + field("pyEc", "py_ec", "3.78") + field("pyHc", "py_Hc", "6.30") + "</div>" +
        '<div class="form-row">' + field("pyLch", "py_Lch", "10.62") + field("pyBch", "py_bch", "1.80") + field("pyHch", "py_hch", "1.20") + field("pyHb", "py_hb", "0.15") + "</div>" +
        '<div class="form-row">' + field("pyBs", "py_Bs", "5.00") + field("pyLs", "py_Ls", "10.00") + field("pyHs", "py_hs", "1.30") + field("pyHr", "py_hr", "0") + "</div>" +
        '<div class="form-row">' + field("pyQs", "py_qels", "0.30") + field("pyQu", "py_qelu", "0.45") + field("pyTd", "py_tand", "0.5") + field("pyFr", "py_Hfr", "294") + "</div>" +
        '<div class="form-row">' + field("pyW", "py_w", "1.25") + field("pyCv", "py_cov", "0.05") + field("pyPh", "py_phief", "1.1") + "</div>" +
        '<p class="small">' + esc(t("py_hint")) + "</p></div>" +
        '<label class="check"><input type="checkbox" id="cuOn" checked> ' + esc(t("cu_on")) + "</label>" +
        '<div id="cuBox"><h4>' + esc(t("cu_title")) + "</h4>" +
        '<div class="form-row">' + field("cuLc", "cu_Lc", "11.40") + field("cuB", "cu_B", "5.00") + field("cuHs", "cu_hs", "1.30") + field("cuLp", "cu_lp", "2.10") + "</div>" +
        '<div class="form-row">' + field("cuEv", "cu_ev", "0.80") + field("cuHv", "cu_hv", "6.40") + field("cuBs", "cu_bsom", "1.20") + field("cuHso", "cu_hsom", "1.20") + "</div>" +
        '<div class="form-row">' + field("cuHg", "cu_hgg", "1.15") + field("cuEg", "cu_egg", "0.30") + field("cuAp", "cu_ap", "0.40") + field("cuCv", "py_cov", "0.05") + "</div>" +
        '<div class="form-row">' + field("cuGam", "cu_gam", "18") + field("cuPhi", "cu_phi", "35") + field("cuQ", "cu_q", "10") + field("cuFr", "py_Hfr", "294") + "</div>" +
        '<div class="form-row">' + field("cuQs", "py_qels", "0.45") + field("cuQu", "py_qelu", "0.675") + field("cuTd", "py_tand", "0.6") + "</div>" +
        "<h4>" + esc(t("cu_wing_h")) + "</h4>" +
        '<div class="form-row">' + field("cuEw", "cu_ew", "0.50") + field("cuLw1", "cu_Lw1", "6.00") + field("cuLw0", "cu_Lw0", "2.10") + field("cuZw", "cu_zw", "3.50") + "</div>" +
        "<h4>" + esc(t("cu_dal_h")) + "</h4>" +
        '<div class="form-row">' + field("cuLd", "cu_Ld", "5.00") + field("cuBd", "cu_bd", "8.50") + field("cuEd", "cu_ed", "0.30") + field("cuHrd", "cu_hrd", "0.60") + field("cuLcal", "cu_Lcal", "3.00") + "</div>" +
        '<p class="small">' + esc(t("cu_hint")) + "</p></div>" +
        '<p class="small">' + esc(t("br_hint")) + "</p>" +
        '<button class="btn-primary" id="brGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="brRes"></div></div>' +

      // Dalot
      '<div class="card"><h2>🌉 ' + esc(t("c_dl_t")) + "</h2><p>" + esc(t("c_dl_d")) + "</p>" +
        "<h4>" + esc(t("dl_geo")) + "</h4>" +
        '<div class="form-row">' +
          '<label for="dlN">' + esc(t("dl_ncell")) + '<select id="dlN"><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option></select></label>' +
          field("dlO", "dl_ouv", "3") + field("dlH", "dl_hlib", "2") + field("dlRem", "dl_rem", "0") +
        "</div>" +
        '<div class="form-row">' + field("dlEd", "dl_ed", "0.30") + field("dlEr", "dl_er", "0.30") + field("dlEp", "dl_ep", "0.25") + field("dlErf", "dl_eref", "0.25") + "</div>" +
        '<div class="form-row">' + field("dlLc", "dl_lcorps", "7.5") + field("dlLr", "dl_lroul", "7.5") + "</div>" +
        "<h4>" + esc(t("dl_mat")) + "</h4>" +
        '<div class="form-row">' + field("dlFc", "pi_fc", "27") +
          '<label for="dlFe">' + esc(t("fd_fe")) + '<select id="dlFe"><option value="500" selected>HA Fe E500</option><option value="400">HA Fe E400</option></select></label>' +
          '<label for="dlFi">' + esc(t("dl_fiss")) + '<select id="dlFi"><option value="fp" selected>' + esc(t("dl_fp")) + '</option><option value="ftp">' + esc(t("dl_ftp")) + '</option><option value="fpp">' + esc(t("dl_fpp")) + "</option></select></label>" +
          field("dlCv", "dl_cover", "0.03") + "</div>" +
        "<h4>" + esc(t("dl_soil")) + "</h4>" +
        '<div class="form-row">' + field("dlGs", "dl_gsol", "18") + field("dlPhi", "dl_phi", "30") + field("dlQs", "dl_qs", "10") + field("dlKv", "dl_kv", "10000") + field("dlSa", "dl_sadm", "0.10") + "</div>" +
        "<h4>" + esc(t("dl_loads")) + "</h4>" +
        '<div class="form-row">' + [["A", "A(l)"], ["Bc", "Bc"], ["Bt", "Bt"], ["Br", "Br"], ["Mc", "Mc120"]].map(function (q) {
          return '<label class="check"><input type="checkbox" id="dlS' + q[0] + '" checked> ' + q[1] + "</label>"; }).join("") + "</div>" +
        '<p class="small">' + esc(t("dl_hint")) + "</p>" +
        '<button class="btn-primary" id="dlGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="dlRes"></div></div>' +

      // Chaussée
      '<div class="card"><h2>🛣️ ' + esc(t("c_pv_t")) + "</h2><p>" + esc(t("c_pv_d")) + "</p>" +
        "<h4>" + esc(t("pv_traffic")) + "</h4>" +
        '<div class="form-row">' +
          field("pvMja", "pv_mja", "94") + field("pvN", "pv_years", "20") + field("pvI", "pv_rate", "2.5") +
          '<label for="pvMode">' + esc(t("pv_mode")) + '<select id="pvMode"><option value="arith">' + esc(t("pv_arith")) + '</option><option value="geo">' + esc(t("pv_geo")) + "</option></select></label>" +
        "</div>" +
        '<div class="form-row">' +
          field("pvCam", "pv_cam", "0.8") + field("pvRisk", "pv_risk", "25") +
          '<label for="pvA">' + esc(t("pv_A")) + '<select id="pvA"><option value="12000">A = 12 000 (' + esc(t("pv_strong")) + ')</option><option value="16000">A = 16 000 (' + esc(t("pv_weak")) + ")</option></select></label>" +
        "</div>" +
        "<h4>" + esc(t("pv_platform")) + "</h4>" +
        '<div class="form-row">' + field("pvCbr", "pv_cbr", "20") + field("pvE", "pv_E", "100") + "</div>" +
        "<h4>" + esc(t("pv_structure")) + "</h4>" +
        [["bbsg", "0.08"], ["gb3", "0.12"], ["gnt3", "0.20"], ["", "0.15"]].map(function (d, k) {
          var opts = '<option value="">—</option>' + Object.keys(window.SMPave.MAT).map(function (m) {
            return '<option value="' + m + '"' + (m === d[0] ? " selected" : "") + ">" + esc(window.SMPave.MAT[m].name) + "</option>";
          }).join("");
          return '<div class="form-row"><label for="pvM' + k + '">' + esc(t("pv_layer")) + " " + (k + 1) + '<select id="pvM' + k + '">' + opts + "</select></label>" +
            field("pvH" + k, "pv_h", d[1]) + "</div>";
        }).join("") +
        '<p class="small">' + esc(t("pv_hint")) + "</p>" +
        '<button class="btn-primary" id="pvGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="pvRes"></div></div>' +

      // Enduit
      '<div class="card"><h2>🧽 ' + esc(t("c_pl_t")) + "</h2><p>" + esc(t("c_pl_d")) + "</p>" +
        '<div class="form-row">' +
          field("plA", "pl_area", "40") + field("plT", "pl_thick", "1.5") +
          '<label for="plD">' + esc(t("dosage")) + '<select id="plD"><option value="250">250</option><option value="300" selected>300</option><option value="350">350</option><option value="400">400</option></select></label>' +
          field("plP", "waste", "10") +
          '<label for="plB">' + esc(t("bag_kg")) + '<select id="plB"><option value="50" selected>50 kg</option><option value="25">25 kg</option></select></label>' +
        "</div>" +
        '<button class="btn-primary" id="plGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="plRes"></div></div>' +

      // Carrelage
      '<div class="card"><h2>🔲 ' + esc(t("c_ti_t")) + "</h2><p>" + esc(t("c_ti_d")) + "</p>" +
        '<div class="form-row">' +
          field("tiA", "ti_area", "20") + field("tiL", "ti_len", "60") + field("tiW", "ti_wid", "60") +
          field("tiJ", "ti_joint", "3") + field("tiT", "ti_thick", "9") + field("tiP", "waste", "10") +
          field("tiB", "ti_box", "1.44") +
        "</div>" +
        '<button class="btn-primary" id="tiGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="tiRes"></div></div>' +

      "</div>";

    var idxBox = document.getElementById("calcIndex");
    Array.prototype.forEach.call(el.querySelectorAll(".calc-list > .card"), function (c, k) {
      var h2 = c.querySelector("h2");
      if (!h2) return;
      c.id = "calc-" + k;
      var chip = document.createElement("button");
      chip.type = "button"; chip.className = "chip"; chip.textContent = h2.textContent;
      chip.onclick = function () { c.scrollIntoView({ behavior: "smooth", block: "start" }); };
      idxBox.appendChild(chip);
    });

    document.getElementById("cGo").onclick = function () {
      var r = window.SMCalc.concrete({
        length: num("cL"), width: num("cW"), thick: num("cT"), count: num("cN"),
        dosage: num("cD"), waste: num("cP"), bag: num("cB")
      });
      if (!r) return toast(t("invalid"));
      showResult("cRes", resultTable([
        [t("r_volume"), fmt(r.volume, 3) + " m³"],
        [t("r_cement"), fmt(r.cement, 0) + " kg"],
        [t("r_bags"), fmt(r.bags, 0)],
        [t("r_sand"), fmt(r.sand, 2) + " m³"],
        [t("r_gravel"), fmt(r.gravel, 2) + " m³"],
        [t("r_water"), fmt(r.water, 0) + " L"]
      ]), r);
    };

    document.getElementById("mGo").onclick = function () {
      var r = window.SMCalc.masonry({
        wallLen: num("mL"), wallH: num("mH"), openings: num("mO"),
        block: document.getElementById("mB").value, joint: num("mJ"), waste: num("mP")
      });
      if (!r) return toast(t("invalid"));
      showResult("mRes", resultTable([
        [t("r_area"), fmt(r.area, 2) + " m²"],
        [t("r_blocks"), fmt(r.blocks, 0)],
        [t("r_mortar"), fmt(r.mortar, 3) + " m³"],
        [t("r_mortar_cement"), fmt(r.mortarCement, 0) + " kg"]
      ]), r);
    };

    document.getElementById("sGo").onclick = function () {
      var r = window.SMCalc.steel({ diameter: num("sD"), length: num("sL"), count: num("sN") });
      if (!r) return toast(t("invalid"));
      showResult("sRes", resultTable([
        [t("r_unit_w"), fmt(r.unit, 3) + " kg/m"],
        [t("r_total_len"), fmt(r.totalLen, 2) + " m"],
        [t("r_total_w"), fmt(r.total, 1) + " kg"],
        [t("r_bars12"), fmt(r.bars12, 0)]
      ]), r);
    };

    var gS = document.getElementById("gS");
    gS.onchange = function () {
      var circle = gS.value === "circle";
      document.getElementById("gRect").style.display = circle ? "none" : "contents";
      document.getElementById("gCirc").style.display = circle ? "contents" : "none";
    };
    document.getElementById("gGo").onclick = function () {
      var r = window.SMCalc.geometry({
        shape: gS.value, length: num("gL"), width: num("gW"), diameter: num("gD"), height: num("gH")
      });
      if (!r) return toast(t("invalid"));
      var rows = [[t("r_surface"), fmt(r.surface, 3) + " m²"]];
      if (r.volume !== null) rows.push([t("r_vol"), fmt(r.volume, 3) + " m³"]);
      showResult("gRes", resultTable(rows));
    };

    var stShape = document.getElementById("stShape");
    stShape.onchange = function () {
      var v = stShape.value;
      document.getElementById("stLdBox").style.display = (v === "landing" || v === "U") ? "contents" : "none";
      document.getElementById("stGapBox").style.display = v === "U" ? "contents" : "none";
      document.getElementById("stHint").textContent = t("st_hint_" + v);
      document.getElementById("stRes").innerHTML = "";
      document.getElementById("stRes").classList.remove("show");
    };
    document.getElementById("stGo").onclick = function () {
      var v = stShape.value;
      var r = window.SMCalc.stairs({
        height: num("stH"), width: num("stW"), slab: num("stS"),
        shape: v, landingDepth: num("stLdD"), gap: num("stGap")
      });
      if (!r) return toast(t("invalid"));
      var rows = [[t("r_st_risers"), fmt(r.risers, 0)]];
      if (r.landing) rows.push([t("r_st_flights"), fmt(r.flight1, 0) + " + " + fmt(r.flight2, 0)]);
      rows.push(
        [t("r_st_riser"), fmt(r.riser * 100, 1) + " cm"],
        [t("r_st_tread"), fmt(r.tread * 100, 1) + " cm"],
        [t("r_st_blondel"), fmt(r.blondel * 100, 1) + " cm"]
      );
      if (v === "straight" || v === "landing") rows.push([t("r_st_run"), fmt(r.run, 2) + " m"]);
      else {
        rows.push([t("r_st_footprint"), fmt(r.footA, 2) + " × " + fmt(r.footB, 2) + " m"]);
        rows.push([t("r_st_walk"), fmt(r.walk, 2) + " m"]);
      }
      rows.push([t("r_st_angle"), fmt(r.angle, 1) + "°"]);
      if (r.landing) {
        rows.push([t("r_st_landing_h"), fmt(r.landingHeight, 2) + " m"]);
        rows.push([t("r_st_landing_dim"), fmt(r.landingLength, 2) + " × " + fmt(r.landingWidth, 2) + " m"]);
        rows.push([t("r_st_landing_v"), fmt(r.landingVolume, 3) + " m³"]);
      }
      rows.push([t(r.landing ? "r_st_volume_total" : "r_st_volume"), fmt(r.volume, 3) + " m³"]);
      var span = (v === "straight" || v === "landing") ? r.run : Math.max(r.run1, r.run2) + r.landingLength;
      var ss = window.SMCalc.stairSteel({ span: span, riser: r.riser, tread: r.tread, slab: num("stS"), q: num("stQ"), fc: 25, fe: 500 });
      var extra = "";
      if (ss && ss.ok) {
        rows.push(
          [t("r_st_span"), fmt(span, 2) + " m"],
          [t("r_st_emin"), cm(ss.eMin) + (num("stS") >= ss.eMin - 1e-9 ? " ✅" : " ⚠️")],
          [t("r_st_M0"), fmt(ss.M0, 1) + " kN·m/m"],
          [t("r_st_main"), fmt(ss.As, 2) + " cm²/m → HA" + ss.main.phi + " e = " + cm(ss.main.spacing)],
          [t("r_st_dist"), fmt(ss.Ar, 2) + " cm²/m → HA" + ss.dist.phi + " e = " + cm(ss.dist.spacing)],
          [t("r_st_top"), "HA" + ss.top.phi + " e = " + cm(ss.top.spacing)]
        );
        extra = drawStairs({
          n1: r.landing ? r.flight1 : r.risers, n2: r.landing ? r.flight2 : 0, riser: r.riser, tread: r.tread,
          landing: r.landing ? r.landingLength : 0, slab: num("stS"), main: ss.main, dist: ss.dist, top: ss.top, width: num("stW"),
          shapeTxt: (v === "L" || v === "U") ? t("rf_unfolded") : ""
        });
        extra += noteButton(noteStairs({ shapeTxt: t("st_shape_" + v), height: num("stH"), width: num("stW"), slab: num("stS"), q: num("stQ") }, r, ss, extra));
      } else if (ss) {
        extra = '<p class="small">⚠️ ' + esc(t("st_too_thin")) + " " + cm(ss.eMin) + ".</p>";
      }
      showResult("stRes", resultTable(rows) + extra);
    };

    document.getElementById("spGo").onclick = function () {
      var r = window.SMCalc.spiral({
        height: num("spH"), outer: num("spD"), inner: num("spI"), slab: num("spS"),
        solidCore: document.getElementById("spCore").checked
      });
      if (!r) return toast(t("sp_invalid"));
      var clear = r.headroom - num("spS");
      var rows = [
        [t("r_st_risers"), fmt(r.risers, 0)],
        [t("r_st_riser"), fmt(r.riser * 100, 1) + " cm"],
        [t("r_sp_tread"), fmt(r.tread * 100, 1) + " cm"],
        [t("r_st_blondel"), fmt(r.blondel * 100, 1) + " cm"],
        [t("r_sp_tread_io"), fmt(r.treadInner * 100, 1) + " / " + fmt(r.treadOuter * 100, 1) + " cm"],
        [t("r_sp_step_angle"), fmt(r.stepAngle, 1) + "°"],
        [t("r_sp_rotation"), fmt(r.rotation, 0) + "° (" + fmt(r.turns, 2) + " " + t("r_sp_turns") + ")"],
        [t("r_sp_clear"), fmt(clear, 2) + " m" + (clear < 2 ? " ⚠️" : " ✅")],
        [t("r_sp_vol_stair"), fmt(r.stairVolume, 3) + " m³"]
      ];
      if (r.coreVolume > 0) rows.push([t("r_sp_vol_core"), fmt(r.coreVolume, 3) + " m³"]);
      rows.push([t("r_st_volume_total"), fmt(r.volume, 3) + " m³"]);
      var html = resultTable(rows);
      if (clear < 2) html += '<p class="small">⚠️ ' + esc(t("sp_warn_clear")) + "</p>";
      var ss = window.SMCalc.spiralSteel(Object.assign({}, r, { slab: num("spS"), q: num("spQ"), fc: 25, fe: 500 }));
      if (ss && ss.ok) {
        var srows = ss.mode === "core" ? [
          [t("r_sp_model"), t("r_sp_model_core")],
          [t("r_sp_Mstep"), fmt(ss.M, 2) + " kN·m"],
          [t("r_sp_As_step"), fmt(ss.As, 2) + " cm² → " + barLbl(ss.bars)],
          [t("r_sp_core_bars"), barLbl(ss.coreBars) + " " + t("rf_min")]
        ] : [
          [t("r_sp_model"), t("r_sp_model_helix")],
          [t("r_st_span"), fmt(ss.span, 2) + " m"],
          [t("r_st_M0"), fmt(ss.M0, 1) + " kN·m/m"],
          [t("r_st_main"), fmt(ss.As, 2) + " cm²/m → HA" + ss.main.phi + " e = " + cm(ss.main.spacing)],
          [t("r_st_dist"), fmt(ss.Ar, 2) + " cm²/m → HA" + ss.dist.phi + " e = " + cm(ss.dist.spacing)]
        ];
        var spd = drawSpiral({ R: r.R, r0: r.r0, theta: r.theta, n: r.risers - 1, solidCore: r.solidCore, ss: ss, slab: num("spS"), riser: r.riser });
        html += resultTable(srows) + spd + noteButton(noteSpiral({ height: num("spH"), slab: num("spS"), q: num("spQ") }, r, ss, spd));
      } else if (ss) {
        html += '<p class="small">⚠️ ' + esc(t("sp_steel_fail")) + "</p>";
      }
      showResult("spRes", html);
    };

    function setLabel(id, key) {
      var lab = document.querySelector('label[for="' + id + '"]');
      if (lab && lab.firstChild) lab.firstChild.nodeValue = t(key);
    }
    var fdT = document.getElementById("fdT");
    fdT.onchange = function () {
      var strip = fdT.value === "strip";
      document.getElementById("fdABox").style.display = strip ? "none" : "contents";
      document.getElementById("fdLBox").style.display = strip ? "contents" : "none";
      setLabel("fdG", strip ? "fd_G_m" : "fd_G");
      setLabel("fdQ", strip ? "fd_Q_m" : "fd_Q");
      setLabel("fdb", strip ? "fd_wall" : "fd_b");
      document.getElementById("fdG").value = strip ? "80" : "400";
      document.getElementById("fdQ").value = strip ? "30" : "150";
      document.getElementById("fdb").value = strip ? "0.2" : "0.3";
      document.getElementById("fdHint").textContent = t(strip ? "fd_hint_strip" : "fd_hint_pad");
      document.getElementById("fdRes").innerHTML = "";
      document.getElementById("fdRes").classList.remove("show");
    };
    function barTxt(b) {
      return b ? b.n + " HA" + b.phi + " (e ≈ " + fmt(b.spacing * 100, 0) + " cm)" : "—";
    }
    document.getElementById("fdGo").onclick = function () {
      var strip = fdT.value === "strip";
      var r = window.SMCalc.footing({
        type: fdT.value, G: num("fdG"), Q: num("fdQ"), q: num("fdq"),
        a: num("fda"), b: num("fdb"), length: num("fdL"), fe: num("fdFe")
      });
      if (!r) return toast(t("invalid"));
      var u = strip ? " kN/m" : " kN";
      var rows = [
        [t("r_fd_Ns"), fmt(r.Ns, 1) + u],
        [t("r_fd_Nu"), fmt(r.Nu, 1) + u]
      ];
      if (!strip) {
        rows.push([t("r_fd_dims"), fmt(r.A, 2) + " × " + fmt(r.B, 2) + " × " + fmt(r.h, 2) + " m"]);
      } else {
        rows.push([t("r_fd_width"), fmt(r.B, 2) + " m"], [t("r_fd_h"), fmt(r.h, 2) + " m"]);
      }
      rows.push(
        [t("r_fd_d"), fmt(r.d * 100, 0) + " cm"],
        [t("r_fd_sigma"), fmt(r.sigma, 0) + " kPa ≤ " + fmt(num("fdq"), 0) + " kPa ✅"]
      );
      if (!strip) {
        rows.push(
          [t("r_fd_Ax"), fmt(r.Ax, 2) + " cm² → " + barTxt(r.barsX)],
          [t("r_fd_Ay"), fmt(r.Ay, 2) + " cm² → " + barTxt(r.barsY)],
          [t("r_fd_vol"), fmt(r.volume, 3) + " m³"]
        );
      } else {
        rows.push(
          [t("r_fd_As"), fmt(r.As, 2) + " cm²/m → HA" + r.bars.phi + " e = " + fmt(r.bars.spacing * 100, 0) + " cm"],
          [t("r_fd_Ar"), fmt(r.Ar, 2) + " cm²/m → HA" + r.barsR.phi + " e = " + fmt(r.barsR.spacing * 100, 0) + " cm"],
          [t("r_fd_vol_m"), fmt(r.volumePerM, 3) + " m³/m"],
          [t("r_fd_vol"), fmt(r.volume, 3) + " m³"]
        );
      }
      rows.push([t("r_fd_blind"), fmt(r.blinding, 3) + " m³"]);
      var drw = strip ?
        drawFooting({ type: "strip", B: r.B, h: r.h, bw: num("fdb"), main: r.bars, dist: r.barsR }) :
        drawFooting({ type: "pad", A: r.A, B: r.B, h: r.h, a: num("fda"), b: num("fdb"), barsX: r.barsX, barsY: r.barsY });
      showResult("fdRes", resultTable(rows) + drw + noteButton(noteFooting({ G: num("fdG"), Q: num("fdQ"), q: num("fdq"), fe: num("fdFe") }, r, drw)));
    };

    function skinTxt(sk) {
    return sk.n + " HA" + sk.phi + " / " + t("rf_face") + " (" + (2 * sk.n) + " HA" + sk.phi + ", e ≈ " + fmt(sk.spacing * 100, 0) + " cm)";
  }
  function skinRow(sk) {
    return sk ? [t("r_bm_skin"), fmt(sk.Aface, 2) + " cm² / " + t("rf_face") + " → " + skinTxt(sk)] : [t("r_bm_skin"), t("r_bm_skin_no")];
  }
  function barsTxt(b) {
      return b.n + " HA" + b.phi + (b.layers === 2 ? " " + t("r_bm_2layers") : "");
    }
    var bmS = document.getElementById("bmS");
    bmS.onchange = function () {
      var c = bmS.value === "continuous";
      document.getElementById("bmLBox").style.display = c ? "none" : "contents";
      document.getElementById("bmSpBox").style.display = c ? "contents" : "none";
      document.getElementById("bmHint").textContent = t(c ? "bm_hint_cont" : "bm_hint");
      document.getElementById("bmRes").innerHTML = "";
      document.getElementById("bmRes").classList.remove("show");
    };
    function parseSpans(str) {
      var parts = String(str || "").split(/[;\s\/]+/).filter(function (x) { return x !== ""; });
      return parts.map(function (x) { return Number(x.replace(",", ".")); });
    }
    function contBeam() {
      var sp = parseSpans(document.getElementById("bmSp").value);
      var r = window.SMCalc.continuousBeam({
        spans: sp, b: num("bmB"), h: num("bmH"), g: num("bmG"), q: num("bmQ"), fc: num("bmFc"), fe: num("bmFe")
      });
      if (!r) return toast(t("bm_spans_invalid"));
      var rows = [
        [t("r_bm_pp"), fmt(r.pp, 2) + " kN/m"],
        [t("r_bm_pu"), fmt(r.pu, 2) + " kN/m"]
      ];
      r.spans.forEach(function (s, i) {
        var label = t("r_bm_span") + " " + (i + 1) + " (" + fmt(s.L, 2) + " m)";
        rows.push([label + " : M+", fmt(s.M, 1) + " kN·m" + (s.ok ? " → " + fmt(s.As, 2) + " cm² → " + barsTxt(s.bars) : " ⚠️")]);
      });
      r.sups.forEach(function (s) {
        rows.push([t("r_bm_support") + " " + (s.j + 1) + " : M−", fmt(-s.M, 1) + " kN·m" + (s.ok ? " → " + fmt(s.As, 2) + " cm² → " + barsTxt(s.bars) + " " + t("r_bm_top") : " ⚠️")]);
      });
      rows.push(skinRow(r.skin));
      rows.push([t("r_bm_Vmax"), fmt(r.Vmax, 1) + " kN"]);
      rows.push([t("r_bm_tau"), fmt(r.tau, 2) + " MPa " + (r.shearOk ? "≤ " : "> ") + fmt(r.tauLim, 2) + (r.shearOk ? " ✅" : " ⚠️")]);
      rows.push([t("r_bm_st"), "HA8 " + t("r_bm_legs") + " e = " + fmt(r.st * 100, 0) + " cm " + t("r_bm_near_sup")]);
      rows.push([t("r_bm_R"), r.R.map(function (x) { return fmt(x, 0); }).join(" / ") + " kN"]);
      var allDefl = r.spans.every(function (s) { return s.ok && s.deflOk; });
      rows.push([t("r_bm_defl"), allDefl ? t("r_bm_defl_ok") + " ✅" : t("r_bm_defl_check") + " ⚠️"]);
      rows.push([t("r_fd_vol"), fmt(r.volume, 3) + " m³ (" + fmt(r.length, 2) + " m)"]);
      var html = resultTable(rows);
      if (!r.ok) html += '<p class="small">⚠️ ' + esc(t("bm_too_small")) + "</p>";
      if (!r.shearOk) html += '<p class="small">⚠️ ' + esc(t("bm_shear_warn")) + "</p>";
      var cExtra = beamEpures("continuous", sp, num("bmG") + r.pp, num("bmQ"));
      if (r.ok) cExtra += drawBeam({
        type: "continuous", spans: sp, b: num("bmB"), h: num("bmH"),
        bottom: r.spans.map(function (s0) { return s0.bars; }), supTop: r.sups.map(function (s0) { return s0.bars; }), endTop: [],
        st: r.st, stTxt: t("r_bm_st") + " HA8 e = " + cm(r.st), skin: r.skin
      });
      html += cExtra;
      if (r.ok) html += noteButton(noteContBeam({ spans: sp, b: num("bmB"), h: num("bmH"), g: num("bmG"), q: num("bmQ"), fc: num("bmFc"), fe: num("bmFe") }, r, cExtra));
      showResult("bmRes", html);
    }
    document.getElementById("bmGo").onclick = function () {
      var sup = document.getElementById("bmS").value;
      if (sup === "continuous") return contBeam();
      var r = window.SMCalc.beam({
        L: num("bmL"), b: num("bmB"), h: num("bmH"), g: num("bmG"), q: num("bmQ"),
        support: sup, fc: num("bmFc"), fe: num("bmFe")
      });
      if (!r) return toast(t("invalid"));
      var rows = [
        [t("r_bm_pp"), fmt(r.pp, 2) + " kN/m"],
        [t("r_bm_pu"), fmt(r.pu, 2) + " kN/m"],
        [t(sup === "cantilever" ? "r_bm_Mcant" : "r_bm_Mu"), fmt(r.Mu, 1) + " kN·m"]
      ];
      if (r.Mua > 0) rows.push([t("r_bm_Mua"), fmt(r.Mua, 1) + " kN·m"]);
      rows.push([t("r_bm_Vu"), fmt(r.Vu, 1) + " kN"]);
      if (!r.ok) {
        rows.push([t("r_bm_mu"), fmt(r.mu, 3) + " > " + fmt(r.muLim, 3) + " ⚠️"]);
        var h1 = resultTable(rows) + '<p class="small">⚠️ ' + esc(t("bm_too_small")) + "</p>" + beamEpures(sup, [num("bmL")], num("bmG") + r.pp, num("bmQ"));
        return showResult("bmRes", h1);
      }
      rows.push([t("r_bm_mu"), fmt(r.mu, 3) + " ≤ " + fmt(r.muLim, 3) + " ✅"]);
      rows.push([t(sup === "cantilever" ? "r_bm_As_top" : "r_bm_As"), fmt(r.As, 2) + " cm² → " + barsTxt(r.bars) + " (" + fmt(r.bars.area, 2) + " cm²)"]);
      if (r.Asa) rows.push([t("r_bm_Asa"), fmt(r.Asa, 2) + " cm² → " + barsTxt(r.barsA) + " (" + fmt(r.barsA.area, 2) + " cm²)"]);
      rows.push([t("r_bm_Amin"), fmt(r.Amin, 2) + " cm²"]);
      rows.push(skinRow(r.skin));
      rows.push([t("r_bm_tau"), fmt(r.tau, 2) + " MPa " + (r.shearOk ? "≤ " : "> ") + fmt(r.tauLim, 2) + (r.shearOk ? " ✅" : " ⚠️")]);
      rows.push([t("r_bm_st"), "HA8 " + t("r_bm_legs") + " e = " + fmt(r.st * 100, 0) + " cm"]);
      if (r.deflExempt) rows.push([t("r_bm_defl"), t("r_bm_defl_ok") + " ✅"]);
      else rows.push([t("r_bm_defl"), "≈ " + fmt(r.deflection * 100, 2) + " cm " + (r.deflection <= r.limit ? "≤ " : "> ") + fmt(r.limit * 100, 2) + " cm" + (r.deflection <= r.limit ? " ✅" : " ⚠️")]);
      rows.push([t("r_fd_vol"), fmt(r.volume, 3) + " m³"]);
      var html = resultTable(rows);
      if (!r.shearOk) html += '<p class="small">⚠️ ' + esc(t("bm_shear_warn")) + "</p>";
      if (!r.deflExempt && r.deflection > r.limit) html += '<p class="small">⚠️ ' + esc(t("bm_defl_warn")) + "</p>";
      var bExtra = beamEpures(sup, [num("bmL")], num("bmG") + r.pp, num("bmQ"));
      bExtra += drawBeam({
        type: sup, spans: [num("bmL")], b: num("bmB"), h: num("bmH"),
        bottom: sup === "cantilever" ? [{ n: 2, phi: 10, layers: 1, area: 1.57 }] : [r.bars],
        supTop: [], endTop: sup === "cantilever" ? [r.bars] : (r.barsA ? [r.barsA] : []),
        st: r.st, stTxt: t("r_bm_st") + " HA8 e = " + cm(r.st), skin: r.skin
      });
      html += bExtra + noteButton(noteBeam({ support: sup, L: num("bmL"), b: num("bmB"), h: num("bmH"), g: num("bmG"), q: num("bmQ"), fc: num("bmFc"), fe: num("bmFe") }, r, bExtra));
      showResult("bmRes", html);
    };

    var coS = document.getElementById("coS"), coM = document.getElementById("coM");
    function coRefresh() {
      var bend = coM.value === "bend";
      if (bend) coS.value = "rect";
      coS.disabled = bend;
      var c = coS.value === "circle";
      document.getElementById("coRect").style.display = c ? "none" : "contents";
      document.getElementById("coCirc").style.display = c ? "contents" : "none";
      document.getElementById("coGQ").style.display = bend ? "none" : "contents";
      document.getElementById("coNM").style.display = bend ? "contents" : "none";
      setLabel("coA", bend ? "co_bw" : "co_a");
      setLabel("coB", bend ? "co_hb" : "co_b");
      if (bend) { document.getElementById("coA").value = "0.3"; document.getElementById("coB").value = "0.4"; }
      else { document.getElementById("coA").value = "0.25"; document.getElementById("coB").value = "0.25"; }
      document.getElementById("coHint").textContent = t(bend ? "co_hint_bend" : "co_hint");
      document.getElementById("coRes").innerHTML = "";
      document.getElementById("coRes").classList.remove("show");
    }
    coS.onchange = coRefresh;
    coM.onchange = coRefresh;
    function coBend() {
      var r = window.SMCalc.columnBending({
        b: num("coA"), h: num("coB"), l0: num("coL"), k: num("coK"),
        Nu: num("coNu"), Mu: num("coMu"), fc: num("coFc"), fe: num("coFe")
      });
      if (!r) return toast(t("co_invalid"));
      var simple = r.Nu === 0;
      var rows = [
        [t("r_co_case"), t(simple ? "r_co_simple" : "r_co_composed")],
        [t("r_co_lf"), fmt(r.lf, 2) + " m"],
        [t("r_co_lambda"), fmt(r.lambda, 1) + (r.lambda <= 70 ? " ≤ 70 ✅" : " > 70 ⚠️")]
      ];
      if (!simple) rows.push(
        [t("r_co_e1"), fmt(r.e1 * 100, 1) + " cm"],
        [t("r_co_ea"), fmt(r.ea * 100, 1) + " cm"],
        [t("r_co_e2"), fmt(r.e2 * 100, 2) + " cm"]
      );
      rows.push([t("r_co_Mtot"), fmt(r.Mtot, 1) + " kN·m"]);
      if (!r.ok) {
        var msg = r.reason === "slender" ? t("co_slender_bend") : t("co_steel");
        return showResult("coRes", resultTable(rows) + '<p class="small">⚠️ ' + esc(msg) + "</p>");
      }
      rows.push(
        [t("r_co_Aface_calc"), r.Acalc > 0 ? fmt(r.Acalc, 2) + " cm²" : t("r_co_none")],
        [t("r_co_Amin"), fmt(r.AminTot, 2) + " cm² " + t("r_co_total")],
        [t("r_co_Aface"), barsTxt(r.bars) + " (" + fmt(r.bars.area, 2) + " cm²) " + t("r_co_each_face")],
        [t("r_co_As"), (2 * r.bars.n) + " HA" + r.bars.phi + " (" + fmt(r.Atot, 2) + " cm², " + fmt(r.ratio, 2) + " %)"],
        [t("r_co_ties"), "HA" + r.phiT + " e = " + fmt(r.st * 100, 0) + " cm"],
        [t("r_fd_vol"), fmt(r.volume, 3) + " m³"],
        [t("r_co_kg"), "≈ " + fmt(r.steelKg, 1) + " kg"]
      );
      var cbx = drawColumn({
        circle: false, a: num("coB"), b: num("coA"), l0: num("coL"),
        bars: { n: 2 * r.bars.n, phi: r.bars.phi }, faceBars: r.bars, phiT: r.phiT, st: r.st
      });
      showResult("coRes", resultTable(rows) + cbx + noteButton(noteColumnBend({ b: num("coA"), h: num("coB"), l0: num("coL"), fc: num("coFc"), fe: num("coFe") }, r, cbx)));
    }
    document.getElementById("coGo").onclick = function () {
      if (coM.value === "bend") return coBend();
      var r = window.SMCalc.column({
        shape: coS.value, a: num("coA"), b: num("coB"), D: num("coD"), l0: num("coL"), k: num("coK"),
        G: num("coG"), Q: num("coQ"), fc: num("coFc"), fe: num("coFe")
      });
      if (!r) return toast(t("co_invalid"));
      var rows = [
        [t("r_fd_Nu"), fmt(r.Nu, 1) + " kN"],
        [t("r_co_lf"), fmt(r.lf, 2) + " m"],
        [t("r_co_lambda"), fmt(r.lambda, 1) + (r.lambda <= 70 ? " ≤ 70 ✅" : " > 70 ⚠️")]
      ];
      if (!r.ok) {
        var msg = r.reason === "slender" ? t("co_slender") : t("co_steel");
        if (r.reason === "steel") rows.push([t("r_co_Acalc"), fmt(r.As, 2) + " cm² > " + fmt(r.Amax, 2) + " cm² (5 %) ⚠️"]);
        return showResult("coRes", resultTable(rows) + '<p class="small">⚠️ ' + esc(msg) + "</p>");
      }
      rows.push(
        [t("r_co_alpha"), fmt(r.alpha, 3)],
        [t("r_co_Br"), fmt(r.Br * 1e4, 0) + " cm²"],
        [t("r_co_Acalc"), r.concreteOnly ? t("r_co_none") : fmt(r.Acalc, 2) + " cm²"],
        [t("r_co_Amin"), fmt(r.Amin, 2) + " cm²"],
        [t("r_co_As"), r.bars.n + " HA" + r.bars.phi + " (" + fmt(r.bars.area, 2) + " cm², " + fmt(r.ratio, 2) + " %)"],
        [t("r_co_ties"), "HA" + r.phiT + " e = " + fmt(r.st * 100, 0) + " cm"],
        [t("r_fd_vol"), fmt(r.volume, 3) + " m³"],
        [t("r_co_kg"), "≈ " + fmt(r.steelKg, 1) + " kg"]
      );
      var ppCol = 25 * r.B;
      var cax = columnEpureN(num("coL"), r.Nu, num("coG") + num("coQ"), 1.35 * ppCol, ppCol) +
        drawColumn({ circle: r.circle, a: num("coA"), b: num("coB"), D: num("coD"), l0: num("coL"), bars: r.bars, phiT: r.phiT, st: r.st });
      showResult("coRes", resultTable(rows) + cax + noteButton(noteColumn({ a: num("coA"), b: num("coB"), D: num("coD"), l0: num("coL"), k: num("coK"), G: num("coG"), Q: num("coQ"), fc: num("coFc"), fe: num("coFe") }, r, cax)));
    };

    document.getElementById("slGo").onclick = function () {
      var r = window.SMCalc.slab({
        Lx: num("slX"), Ly: num("slY"), h: num("slH"), g: num("slG"), q: num("slQ"),
        cont: document.getElementById("slC").value === "1", fc: num("slFc"), fe: num("slFe")
      });
      if (!r) return toast(t("invalid"));
      if (!r.ok) {
        return showResult("slRes", '<p class="small">⚠️ ' + esc(t("sl_too_thin")) + " " + fmt(r.hMin * 100, 0) + " cm.</p>");
      }
      function m(x) { return "HA" + x.phi + " e = " + fmt(x.spacing * 100, 0) + " cm"; }
      var rows = [
        [t("r_sl_type"), t(r.twoWay ? "r_sl_two" : "r_sl_one") + " (α = " + fmt(r.alpha, 2) + ")"],
        [t("r_sl_hmin"), fmt(r.hMin * 100, 0) + " cm " + (num("slH") >= r.hMin - 1e-9 ? "✅" : "⚠️")],
        [t("r_bm_pp"), fmt(r.pp, 2) + " kN/m²"],
        [t("r_bm_pu"), fmt(r.pu, 2) + " kN/m²"],
        [t("r_sl_Mx"), fmt(r.Mx, 2) + " kN·m/m"]
      ];
      if (r.twoWay) rows.push([t("r_sl_My"), fmt(r.My, 2) + " kN·m/m"]);
      rows.push(
        [t("r_sl_Ma"), fmt(r.Ma, 2) + " kN·m/m"],
        [t("r_sl_Ax"), fmt(r.Ax, 2) + " cm²/m → " + m(r.mX)],
        [t(r.twoWay ? "r_sl_Ay" : "r_sl_Ar"), fmt(r.Ay, 2) + " cm²/m → " + m(r.mY)],
        [t("r_sl_Aa"), fmt(r.Aa, 2) + " cm²/m → " + m(r.mA)],
        [t("r_fd_vol"), fmt(r.volume, 3) + " m³"],
        [t("r_sl_steel"), "≈ " + fmt(r.steel, 0) + " kg (" + fmt(r.ratio, 0) + " kg/m³)"]
      );
      var sdr = drawSlab({ Lx: r.Lx, Ly: r.Ly, h: num("slH"), twoWay: r.twoWay, mX: r.mX, mY: r.mY, mA: r.mA });
      showResult("slRes", resultTable(rows) + sdr + noteButton(noteSlab({ h: num("slH"), g: num("slG"), q: num("slQ"), cont: document.getElementById("slC").value === "1", fc: num("slFc"), fe: num("slFe") }, r, sdr)));
    };

    document.getElementById("piGo").onclick = function () {
      var r = window.SMCalc.piles({
        N: num("piN"), D: num("piD"), L: num("piL"), qp: num("piQp"), qs: num("piQs"),
        Fp: num("piFp"), Fs: num("piFs"), fc: num("piFc")
      });
      if (!r) return toast(t("invalid"));
      var rows = [
        [t("r_pi_Qp"), fmt(r.Qp, 0) + " kN"],
        [t("r_pi_Qs"), fmt(r.Qs, 0) + " kN"],
        [t("r_pi_Qu"), fmt(r.Qu, 0) + " kN"],
        [t("r_pi_Qadm"), fmt(r.Qadm, 0) + " kN"],
        [t("r_pi_Qstr"), fmt(r.Qstruct, 0) + " kN"],
        [t("r_pi_Qd"), fmt(r.Qd, 0) + " kN (" + t(r.structGoverns ? "r_pi_by_conc" : "r_pi_by_soil") + ")"],
        [t("r_pi_n"), fmt(r.n, 0)],
        [t("r_pi_load"), fmt(r.load, 0) + " kN"],
        [t("r_pi_stress"), fmt(r.stress, 2) + " MPa"],
        [t("r_pi_As"), fmt(r.Asmin, 1) + " cm² → " + r.bars.n + " HA" + r.bars.phi],
        [t("r_pi_spacing"), fmt(r.spacing, 2) + " m"],
        [t("r_pi_vol1"), fmt(r.volume1, 3) + " m³"],
        [t("r_pi_vol"), fmt(r.volume, 3) + " m³"]
      ];
      var html = resultTable(rows);
      if (r.n > 1) html += '<p class="small">ℹ️ ' + esc(t("pi_cap")) + "</p>";
      var cage = window.SMCalc.pileCage({ D: num("piD"), bars: r.bars, L: num("piL") });
      var pdr = drawPile({ D: num("piD"), L: num("piL"), bars: r.bars, cage: cage, n: r.n });
      html += pdr + noteButton(notePiles({ N: num("piN"), D: num("piD"), L: num("piL"), qp: num("piQp"), qs: num("piQs"), Fp: num("piFp"), Fs: num("piFs"), fc: num("piFc") }, r, cage, pdr));
      showResult("piRes", html);
    };

    // ----- Pont à poutres -----
    document.getElementById("cuOn").onchange = function () { document.getElementById("cuBox").style.display = this.checked ? "" : "none"; };
    document.getElementById("pyOn").onchange = function () { document.getElementById("pyBox").style.display = this.checked ? "" : "none"; };
    document.getElementById("brGo").onclick = function () {
      var inp = { L: num("brL"), B: num("brB"), n: Math.round(num("brN")), e: num("brE"), h: num("brH"), b0: num("brB0"), hf: num("brHf"), erev: num("brRev"),
        tg: num("brTg"), td: num("brTd"), wtr: num("brWtr") / T2K, qtr: num("brQtr") / T2K, fc: num("brFc"), fe: num("brFe"), fiss: document.getElementById("brFi").value, cover: num("brCv"),
        reprise: document.getElementById("brRp").checked };
      var pyOn = document.getElementById("pyOn").checked, pyInp = null;
      if (pyOn) {
        pyInp = { nc: Math.round(num("pyNc")), Dc: num("pyD"), ec: num("pyEc"), Hc: num("pyHc"), Lch: num("pyLch"), bch: num("pyBch"), hch: num("pyHch"), hb: num("pyHb"),
          Bs: num("pyBs"), Ls: num("pyLs"), hs: num("pyHs"), hr: num("pyHr"), qels: num("pyQs"), qelu: num("pyQu"), tand: num("pyTd"), Hfr: num("pyFr") / T2K, wv: num("pyW"), cov: num("pyCv"), phief: num("pyPh") };
        var pb = [pyInp.Dc, pyInp.ec, pyInp.Hc, pyInp.Lch, pyInp.bch, pyInp.hch, pyInp.Bs, pyInp.Ls, pyInp.hs, pyInp.qels, pyInp.qelu, pyInp.tand, pyInp.cov].some(function (v) { return !(v > 0); }) ||
          !(pyInp.nc >= 2 && pyInp.nc <= 6) || (pyInp.nc - 1) * pyInp.ec + pyInp.Dc > pyInp.Lch || pyInp.Lch < inp.B - 2 * inp.e || pyInp.Ls < (pyInp.nc - 1) * pyInp.ec + pyInp.Dc || pyInp.Bs < pyInp.Dc ||
          !(pyInp.hb >= 0) || !(pyInp.hr >= 0) || !(pyInp.Hfr >= 0) || !(pyInp.wv >= 0) || !(pyInp.phief >= 0) || pyInp.Hc > 30;
        if (pb) return toast(t("invalid"));
        inp.pile = pyInp;
      }
      if (document.getElementById("cuOn").checked) {
        var ca = { Lc: num("cuLc"), B: num("cuB"), hs: num("cuHs"), lp: num("cuLp"), ev: num("cuEv"), hv: num("cuHv"), bsom: num("cuBs"), hsom: num("cuHso"), hgg: num("cuHg"), egg: num("cuEg"), ap: num("cuAp"), cov: num("cuCv"),
          gam: num("cuGam") / T2K, phi: num("cuPhi"), q: num("cuQ") / T2K, Hfr: num("cuFr") / T2K, qels: num("cuQs"), qelu: num("cuQu"), tand: num("cuTd"),
          ew: num("cuEw"), Lw1: num("cuLw1"), Lw0: num("cuLw0"), zw: num("cuZw"), Ld: num("cuLd"), bd: num("cuBd"), ed: num("cuEd"), hrd: num("cuHrd"), Lcal: num("cuLcal") };
        var cb = ["Lc", "B", "hs", "lp", "ev", "hv", "bsom", "hsom", "hgg", "egg", "ap", "cov", "gam", "phi", "qels", "qelu", "tand", "ew", "Lw1", "Lw0", "Ld", "bd", "ed", "Lcal"].some(function (k) { return !(ca[k] > 0); }) ||
          !(ca.q >= 0) || !(ca.Hfr >= 0) || !(ca.zw >= 0) || !(ca.hrd >= 0) || ca.lp + ca.ev >= ca.B || ca.bsom < ca.egg || ca.bsom > ca.lp + ca.ev || ca.phi >= 50 || ca.zw >= ca.hv + ca.hsom + ca.hgg || ca.Lcal > ca.Ld || ca.ap >= ca.bsom || ca.egg >= 0.8 * ca.bsom + 0.2;
        if (cb) return toast(t("invalid"));
        inp.a = ca;
      }
      var bad = [inp.L, inp.B, inp.e, inp.h, inp.b0, inp.hf, inp.fc, inp.cover].some(function (v) { return !(v > 0); }) || !(inp.n >= 2 && inp.n <= 20) ||
        inp.L > 40 || inp.L < 4 || (inp.n - 1) * inp.e > inp.B || inp.b0 >= inp.e || inp.hf >= inp.h || inp.tg < 0 || inp.td < 0 || inp.B - inp.tg - inp.td < 3 || !(inp.erev >= 0) || !(inp.wtr >= 0) || !(inp.qtr >= 0);
      if (bad) return toast(t("invalid"));
      var btn = document.getElementById("brGo"), box = document.getElementById("brRes"); btn.disabled = true;
      box.innerHTML = '<p class="small">⏳ ' + esc(t("br_computing")) + "</p>"; box.classList.add("show");
      setTimeout(function () {
        try {
          var r = window.SMBridge.compute(inp), g = r.gov, b = r.beam, s = r.slab;
          if (b.ok === false && !b.n) { showResult("brRes", '<p class="small">⚠️ ' + esc(t("br_fail")) + "</p>"); return; }
          var rows = [
            [t("dl_class"), r.D.cls + " — " + r.D.nv + " × " + fmt(r.D.v, 2) + " m"],
            [t("br_theta"), "θ = " + fmt(r.D.T.theta, 3) + " ; α = " + fmt(r.D.T.alpha, 3)],
            [t("br_gov"), "P" + (g.i + 1) + " (y = " + fmt(g.y, 2) + " m)"],
            [t("br_Ms"), brTM(g.Mmid.ELS)], [t("br_Mu"), brTM(g.Mmid.ELU)], [t("br_Vu"), brT(g.V0.ELU)],
            [t("br_bars"), b.n + " HA" + b.phi + " (" + b.lay.layers.join(" + ") + ") = " + fmt(b.A * 1e4, 1) + " cm² — σs " + fmt(b.els.ss, 0) + " ≤ " + fmt(b.ssL, 0) + " MPa ✅"],
            [t("br_stirr"), "HA10 : " + cm(b.shear.sup.s) + " / " + cm(b.shear.mid.s) + " — τu " + fmt(b.shear.tau, 2) + " ≤ " + fmt(b.shear.lim, 2) + " MPa" + (b.shear.ok ? " ✅" : " ❌")],
            [t("br_skin"), b.skin.n + " HA10 / " + t("rf_face")],
            [t("br_stops"), b.stops.map(function (q) { return fmt(q.xstop, 2) + " m"; }).join(" · ") + " (" + b.nSup + " HA" + b.phi + " " + t("br_filantes") + ")"],
            [t("br_slab"), "H1 " + dlBars(s.tr.bars) + " · H2 " + dlBars(s.ap.bars) + " · " + t("br_long") + " " + dlBars(s.rep)],
            [t("pv_verdict"), r.ok ? t("pv_ok") + " ✅" : t("pv_nok") + " ❌"]
          ];
          var cross = rfWrap([brCross(inp, r)], t("br_cross_note"), t("br_cross_box")), ep = brEpures(inp, r), plans = brBeamPlan(inp, r);
          var html = resultTable(rows) + cross + ep + plans + noteButtonL(noteBridge(inp, r, { cross: cross, ep: ep, plans: plans }), t("br_note_deck"));
          if (r.pile) {
            var P = r.pile, p = inp.pile, cw = P.col.d;
            if (!cw || !P.chev.sup || !P.chev.tr || !P.sem.bot) { html += '<h3 class="py-h">' + esc(t("py_title")) + '</h3><p class="small">⚠️ ' + esc(t("py_fail")) + "</p>"; }
            else {
              var S = P.sem, prow = [
                [t("py_r_ch"), brTM(P.ch.ELU.Msup) + " / " + brTM(P.ch.ELU.Mtr)],
                [t("py_r_chb"), P.chev.sup.n + " HA" + P.chev.sup.phi + " " + t("py_top") + " · " + P.chev.tr.n + " HA" + P.chev.tr.phi + " " + t("py_bot") + " · HA10 " + P.chev.legs + " " + t("py_legs") + " / " + cm(P.chev.st)],
                [t("py_r_col"), "λ = " + fmt(P.col.lam, 1) + " ; e2 = " + fmt(cw.worst.e2 * 1000, 0) + " mm ; MEd = " + fmt(cw.worst.MEd * 1000, 0) + " ≤ MRd = " + fmt(cw.worst.MRd * 1000, 0) + " kN·m"],
                [t("py_r_colb"), cw.nb + " HA" + cw.phi + " · " + t("py_cerces") + " HA" + P.col.phit + " " + cm(P.col.st1) + " / " + cm(P.col.st2)],
                [t("py_r_sol"), "ELS " + fmt(S.ELS.s.smax, 3) + " ≤ " + fmt(p.qels, 2) + " · ELU " + fmt(S.ELU.s.qm, 3) + " ≤ " + fmt(p.qelu, 2) + " MPa"],
                [t("py_r_stab"), fmt(S.renv, 1) + " / " + fmt(S.gliss, 1)],
                [t("py_r_semb"), "HA" + S.bot.phi + " / " + fmt(S.bot.e * 100, 0) + " " + t("py_bot2") + " · HA" + S.topL.phi + " / " + fmt(S.topL.e * 100, 0) + " + HA" + S.topT.phi + " / " + fmt(S.topT.e * 100, 0) + " " + t("py_top")],
                [t("pv_verdict"), P.ok ? t("pv_ok") + " ✅" : t("pv_nok") + " ❌"]];
              var pel = rfWrap([pyElev(inp, P, p)], t("py_elev_note"), t("py_title")), pep = pyEpures(p, P), ppl = pyPlans(p, P);
              html += '<h3 class="py-h">' + esc(t("py_title")) + "</h3>" + resultTable(prow) + pel + pep + ppl + noteButtonL(notePile(inp, p, P, { ep: pep, plans: ppl, elev: pel }), t("br_note_pile"));
            }
          }
          if (r.abut) {
            var A = r.abut, ca2 = inp.a;
            if (!A.voile.bars || !A.sem.pat || !A.sem.tal || !A.gg.bars || !A.wing.hB || !A.wing.vB || !A.dal.bars) { html += '<h3 class="py-h">' + esc(t("cu_title")) + '</h3><p class="small">⚠️ ' + esc(t("cu_fail")) + "</p>"; }
            else {
              var crow = [
                [t("cu_r_stab"), "ELS " + fmt(A.sELS.smax, 3) + " ≤ " + fmt(ca2.qels, 2) + " · ELU " + fmt(A.sELU.smax, 3) + " ≤ " + fmt(ca2.qelu, 2) + " MPa"],
                [t("py_r_stab"), fmt(A.renv, 2) + " / " + fmt(A.gliss, 2)],
                [t("cu_r_voile"), "Mu " + fmt(A.voile.Mu * T2K, 0) + " kN·m/m — HA" + A.voile.bars.phi + " / " + fmt(A.voile.bars.e * 100, 0) + (A.voile.stop ? " (½ " + t("cu_stopat") + " " + m2(A.voile.stop.zStop) + ")" : "")],
                [t("cu_r_sem"), t("cu_patin") + " HA" + A.sem.pat.phi + " / " + fmt(A.sem.pat.e * 100, 0) + " · " + t("cu_talon") + " HA" + A.sem.tal.phi + " / " + fmt(A.sem.tal.e * 100, 0)],
                [t("cu_r_gg"), "HA" + A.gg.bars.phi + " / " + fmt(A.gg.bars.e * 100, 0) + " · " + t("cu_fret") + " " + fmt(A.som.AsF, 2) + " cm² → 4 " + t("cu_frames") + " HA10"],
                [t("cu_r_wing"), "H : HA" + A.wing.hB.phi + " / " + fmt(A.wing.hB.e * 100, 0) + " · V : HA" + A.wing.vB.phi + " / " + fmt(A.wing.vB.e * 100, 0) + " · " + A.wing.nCh + " HA16 " + t("cu_chain").toLowerCase()],
                [t("cu_r_dal"), "HA" + A.dal.bars.phi + " / " + fmt(A.dal.bars.e * 100, 1).replace(/[,.]0$/, "") + " · " + t("br_long") + " HA" + A.dal.rep.phi + " / " + fmt(A.dal.rep.e * 100, 0) + " (" + A.dal.gov + ")"],
                [t("pv_verdict"), A.ok ? t("pv_ok") + " ✅" : t("pv_nok") + " ❌"]];
              var csec = rfWrap([cuSection(ca2, A)], t("cu_sec_note"), t("cu_title")), cep = cuVoileEp(ca2, A), cpl = cuPlans(ca2, A);
              html += '<h3 class="py-h">' + esc(t("cu_title")) + "</h3>" + resultTable(crow) + csec + cep + cpl + noteButtonL(noteAbut(inp, ca2, A, { ep: cep, plans: cpl, sec: csec }), t("br_note_abut"));
            }
          }
          showResult("brRes", html);
        } catch (e) { console.error(e); toast(t("invalid")); }
        finally { btn.disabled = false; }
      }, 30);
    };

    // ----- Dalot -----
    document.getElementById("dlGo").onclick = function () {
      var phi = num("dlPhi"), nc0 = Number(document.getElementById("dlN").value);
      var inp = { ncell: nc0, ouv: num("dlO"), hlib: num("dlH"), hremb: num("dlRem") || 0, ed: num("dlEd"), er: num("dlEr"), ep: num("dlEp"), eref: num("dlErf"),
        lcorps: num("dlLc"), lroul: num("dlLr"), fc: num("dlFc"), fe: num("dlFe"), fiss: document.getElementById("dlFi").value, cover: num("dlCv"),
        gsol: num("dlGs"), phi: phi, Ka: Math.pow(Math.tan((45 - phi / 2) * Math.PI / 180), 2), K0: 1 - Math.sin(phi * Math.PI / 180), qsurch: num("dlQs"), kv: num("dlKv"), sadm: num("dlSa"), grem: 20,
        systems: { A: document.getElementById("dlSA").checked, Bc1: document.getElementById("dlSBc").checked, Bc2: document.getElementById("dlSBc").checked, Bt: document.getElementById("dlSBt").checked, Br: document.getElementById("dlSBr").checked, Mc: document.getElementById("dlSMc").checked } };
      inp.Ka = Math.round(inp.Ka * 100) / 100; inp.K0 = Math.round(inp.K0 * 100) / 100;
      var bad = [inp.ouv, inp.hlib, inp.ed, inp.er, inp.ep, inp.lcorps, inp.lroul, inp.fc, inp.cover, inp.gsol, inp.kv, inp.sadm].some(function (v) { return !(v > 0); }) ||
        (nc0 > 1 && !(inp.eref > 0)) || !(phi > 10 && phi < 50) || inp.ouv > 8 || inp.hlib > 6 || inp.ed > 1 || inp.er > 1 || inp.hremb > 10 || !(inp.qsurch >= 0);
      if (bad) return toast(t("invalid"));
      var btn = document.getElementById("dlGo"), box = document.getElementById("dlRes"); btn.disabled = true;
      box.innerHTML = '<p class="small">⏳ ' + esc(t("dl_computing")) + "</p>"; box.classList.add("show");
      setTimeout(function () {
        try {
          var r = window.SMDalot.compute(inp), c = r.coefs;
          var rows = [[t("dl_class"), c.cls + " — " + c.nv + " × " + fmt(c.v, 2) + " m (a2 = " + fmt(c.a2, 3) + ", bc = " + fmt(c.bc, 2) + ")"],
            [t("dl_delta"), "Bc " + fmt(c.delta.Bc, 3) + " · Bt " + fmt(c.delta.Bt, 3) + " · Br " + fmt(c.delta.Br, 3) + " · Mc120 " + fmt(c.delta.Mc, 3)]];
          r.sections.forEach(function (s) {
            rows.push([dlSecName(s), fmt(Math.abs(s.Mels), 1) + " / " + fmt(Math.abs(s.Mel), 1) + " kN·m → " + dlBars(s.bars) + (s.ok ? " ✅" : " ❌")]);
          });
          r.shear.forEach(function (s) { rows.push(["τu " + t("dl_el_" + s.elem), fmt(s.tau, 2) + " ≤ " + fmt(s.lim, 2) + " MPa" + (s.ok ? " ✅" : " ❌")]); });
          if (r.refend) rows.push([t("dl_refend") + " Nu", fmt(r.refend.N.ELU, 0) + " ≤ " + fmt(r.refend.Nlim, 0) + " kN/m" + (r.refend.ok ? " ✅" : " ❌")]);
          rows.push([t("dl_soilp"), fmt(r.soil.ELS, 0) + " kPa (ELS) ≤ " + fmt(r.soil.adm, 0) + " kPa" + (r.soil.ok ? " ✅" : " ⚠️")]);
          rows.push([t("pv_verdict"), r.ok ? t("pv_ok") + " ✅" : t("pv_nok") + " ❌"]);
          var ep = dlEpures(r), rf = dlDraw(inp, r);
          var html = '<p class="small">' + esc(t("dl_res_head")) + "</p>" + resultTable(rows) + ep + rf + noteButton(noteDalot(inp, r, { ep: ep, rf: rf }));
          showResult("dlRes", html);
        } catch (e) { console.error(e); toast(t("invalid")); }
        finally { btn.disabled = false; }
      }, 30);
    };

    // ----- Chaussée -----
    var pvUserRisk = false;
    function pvAuto() {
      var cl = window.SMPave.paveClass(num("pvMja"));
      if (!pvUserRisk && cl) document.getElementById("pvRisk").value = String(cl.risk);
      document.getElementById("pvA").value = (cl && (cl.c === "T4" || cl.c === "T5")) ? "16000" : "12000";
    }
    document.getElementById("pvMja").addEventListener("input", pvAuto);
    document.getElementById("pvRisk").addEventListener("input", function () { pvUserRisk = true; });
    document.getElementById("pvCbr").addEventListener("input", function () {
      var c = num("pvCbr"); if (c > 0) document.getElementById("pvE").value = String(Math.round(5 * c));
    });
    document.getElementById("pvGo").onclick = function () {
      var P = window.SMPave, mja = num("pvMja"), n = num("pvN"), rate = num("pvI"), cam = num("pvCam"), risk = num("pvRisk"), E = num("pvE");
      var layers = [0, 1, 2, 3].map(function (k) {
        var m = document.getElementById("pvM" + k).value, h = num("pvH" + k);
        return m ? { mat: m, h: h } : null;
      }).filter(Boolean);
      if (!(mja > 0) || !(n > 0) || !(rate >= 0) || !(cam > 0) || !(risk > 0 && risk < 50) || !(E > 0) || !layers.length || layers.some(function (l) { return !(l.h > 0 && l.h <= 1); })) return toast(t("invalid"));
      var btn = document.getElementById("pvGo"); btn.disabled = true;
      document.getElementById("pvRes").innerHTML = '<p class="small">⏳ ' + esc(t("pv_computing")) + "</p>"; document.getElementById("pvRes").classList.add("show");
      setTimeout(function () {
        try {
          var tr = P.cumulTraffic(mja, n, rate, document.getElementById("pvMode").value), cl = P.paveClass(mja), NE = tr.N * cam;
          var r = P.design({ layers: layers, soilE: E, NE: NE, risk: risk, A: Number(document.getElementById("pvA").value) });
          if (!r) { toast(t("invalid")); return; }
          var inp = { mja: mja, n: n, rate: rate, mode: document.getElementById("pvMode").value, cam: cam, risk: risk, cbr: num("pvCbr"), E: E, A: Number(document.getElementById("pvA").value), layers: layers, tr: tr, cl: cl, NE: NE };
          var rows = [
            [t("pv_class"), cl.c + " (" + fmt(mja, 0) + " PL/j)"],
            [t("pv_Ncum"), fmtSci(tr.N) + " PL"],
            [t("pv_NE"), fmtSci(NE) + " (CAM = " + fmt(cam, 2) + ")"],
            [t("pv_pf"), fmt(E, 0) + " MPa (" + P.pfClass(E) + ")"]
          ];
          if (r.adm.et) rows.push([t("pv_et_adm") + " (" + r.adm.et.mat.toUpperCase() + ")", fmt(r.adm.et.value, 1) + " µdéf"]);
          rows.push([t("pv_ez_adm"), fmt(r.adm.ez.value, 0) + " µdéf"]);
          r.checks.forEach(function (ch) {
            rows.push([(ch.crit === "et" ? "εt " + t("pv_at_base") + " " : "εz " + t("pv_at_top") + " ") + pvMatLabel(ch.pt.mat),
              fmt(ch.calc, 1) + " / " + fmt(ch.adm, 1) + " µdéf (" + fmt(ch.ratio * 100, 0) + " %) " + (ch.ok ? "✅" : "❌")]);
          });
          rows.push([t("pv_defl"), fmt(r.defl, 1) + " /100 mm"]);
          rows.push([t("pv_verdict"), r.ok ? t("pv_ok") + " ✅" : t("pv_nok") + " ❌"]);
          var drw = drawPavement(inp, r);
          var html = resultTable(rows) + (r.ok ? "" : '<p class="small">⚠️ ' + esc(t("pv_nok_help")) + "</p>") + drw;
          html += noteButton(notePavement(inp, r, drw));
          showResult("pvRes", html);
        } catch (e) { console.error(e); toast(t("invalid")); }
        finally { btn.disabled = false; }
      }, 30);
    };

    document.getElementById("plGo").onclick = function () {
      var r = window.SMCalc.plaster({ area: num("plA"), thick: num("plT"), dosage: num("plD"), waste: num("plP"), bag: num("plB") });
      if (!r) return toast(t("invalid"));
      showResult("plRes", resultTable([
        [t("r_mortar"), fmt(r.mortar, 3) + " m³"],
        [t("r_cement"), fmt(r.cement, 0) + " kg"],
        [t("r_bags"), fmt(r.bags, 0)],
        [t("r_sand"), fmt(r.sand, 2) + " m³"]
      ]), r);
    };

    document.getElementById("tiGo").onclick = function () {
      var box = num("tiB");
      var r = window.SMCalc.tiling({ area: num("tiA"), tileL: num("tiL"), tileW: num("tiW"), joint: num("tiJ"), thick: num("tiT"), waste: num("tiP"), boxM2: isNaN(box) ? 0 : box });
      if (!r) return toast(t("invalid"));
      var rows = [[t("r_ti_tiles"), fmt(r.tiles, 0)]];
      if (r.boxes !== null) rows.push([t("r_ti_boxes"), fmt(r.boxes, 0)]);
      rows.push([t("r_ti_adhesive"), fmt(r.adhesive, 0) + " kg (" + fmt(r.adhesiveBags, 0) + " × 25 kg)"]);
      rows.push([t("r_ti_grout"), fmt(r.grout, 1) + " kg"]);
      showResult("tiRes", resultTable(rows), r);
    };
    setTimeout(applyPendingLoad, 50);
  }

  // ----- Partager -----
  function shareApp() {
    var url = window.location.origin;
    var msg = t("share_msg") + " " + url;
    try {
      if (piReady && window.Pi && typeof window.Pi.openShareDialog === "function") {
        window.Pi.openShareDialog("StructuMate", msg);
        return;
      }
    } catch (e) { /* on passe aux solutions de repli */ }
    if (navigator.share) {
      navigator.share({ title: "StructuMate", text: t("share_msg"), url: url }).catch(function () {});
      return;
    }
    try {
      navigator.clipboard.writeText(url).then(function () { toast(t("share_copied")); });
    } catch (e) {
      toast(url);
    }
  }

  // ----- Services -----
  function viewGetPi(el) {
    var steps = t("getpi_steps");
    el.innerHTML =
      '<p><a href="#/services">← ' + esc(t("nav_services")) + "</a></p>" +
      "<h1>" + esc(t("getpi_title")) + "</h1>" +
      '<p class="lead">' + esc(t("getpi_lead")) + "</p>" +
      '<div class="grid">' +
      steps.map(function (s) {
        return '<div class="card"><div class="icon">' + s.icon + "</div><h3>" + esc(s.t) + "</h3><p>" + esc(s.d) + "</p>" +
          (s.l ? "<ul>" + s.l.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") + "</div>";
      }).join("") +
      "</div>" +
      '<div class="card" style="margin-top:14px"><h3>💳 ' + esc(t("getpi_sched_t")) + "</h3><p>" + esc(t("getpi_sched_d")) + "</p>" +
      resultTable(t("getpi_sched_rows")).replace("<table>", '<table class="plain">') + "</div>" +
      '<div class="notice" style="margin-top:14px">🔐 ' + esc(t("getpi_safety")) + "</div>" +
      '<p style="margin-top:14px"><a class="btn-primary" style="display:inline-block;text-decoration:none" href="#/services">' + esc(t("hero_cta_services")) + "</a></p>";
  }

  function viewServices(el) {
    el.innerHTML =
      "<h1>" + esc(t("services_title")) + "</h1>" +
      '<p class="lead">' + esc(t("services_lead")) + "</p>" +
      '<div class="notice pay-info">💳 ' + esc(t("pay_info")) + ' <a href="#/get-pi">' + esc(t("getpi_link")) + " →</a></div>" +
      '<div class="grid">' +
      SERVICES.map(function (s) {
        var items = t("s_" + s.id + "_l");
        return '<div class="card">' +
          '<div class="icon">' + s.icon + "</div>" +
          "<h3>" + esc(t("s_" + s.id + "_t")) + "</h3>" +
          "<p>" + esc(t("s_" + s.id + "_d")) + "</p>" +
          '<div class="sw">' + esc(t("software")) + " : " + esc(s.sw) + "</div>" +
          "<strong>" + esc(t("deliverables")) + "</strong>" +
          "<ul>" + items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" +
          '<button class="btn-primary small" type="button" data-quote="' + s.id + '">' + esc(t("request_quote")) + "</button>" +
          "</div>";
      }).join("") +
      "</div>";

    Array.prototype.forEach.call(el.querySelectorAll("[data-quote]"), function (b) {
      b.onclick = function () {
        window.location.hash = "#/request/" + b.getAttribute("data-quote");
      };
    });
  }

  // ----- Ingénieur -----
  function viewExpert(el) {
    function list(key) {
      return "<ul>" + t(key).map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>";
    }
    var tools = ["Robot Structural Analysis", "ST1", "Alizé", "Gratec", "AutoCAD", "Revit", "ArchiCAD", "Covadis", "Epanet", "MS Project", "BAEL / Eurocodes"];
    el.innerHTML =
      "<h1>" + esc(t("expert_title")) + "</h1>" +
      '<div class="card">' +
        '<div class="icon">👷</div>' +
        "<h2>" + esc(t("expert_name")) + "</h2>" +
        '<p class="sw">' + esc(t("expert_role")) + "</p>" +
        "<p>" + esc(t("expert_bio")) + "</p>" +
        "<p>📍 " + esc(t("expert_zone")) + "</p>" +
      "</div>" +
      '<div class="grid" style="margin-top:14px">' +
        '<div class="card"><h3>🎓 ' + esc(t("expert_edu_t")) + "</h3>" + list("expert_edu") + "</div>" +
        '<div class="card"><h3>🏗️ ' + esc(t("expert_proj_t")) + "</h3>" + list("expert_proj") + "</div>" +
      "</div>" +
      '<div class="card" style="margin-top:14px"><h3>🛠️ ' + esc(t("expert_tools")) + "</h3><p>" +
        tools.map(function (x) { return '<span class="badge">' + esc(x) + "</span>"; }).join(" ") +
      "</p></div>" +
      '<div id="revBox"></div>';
    var revBox = el.querySelector("#revBox");
    api("reviews").then(function (list) {
      if (!list || !list.length) return;
      var avg = list.reduce(function (s, r) { return s + r.rating; }, 0) / list.length;
      revBox.innerHTML = '<div class="card" style="margin-top:14px"><h3>⭐ ' + esc(t("reviews_title")) + " – " + esc(fmt(avg, 1)) + "/5 (" + list.length + ")</h3>" +
        list.map(function (r) {
          return '<div class="review"><div>' + stars(r.rating) + ' <span class="small">' + esc(r.user) + " · " + esc(fmtDate(r.created_at)) + "</span></div>" +
            (r.comment ? '<p class="pre">' + esc(r.comment) + "</p>" : "") + "</div>";
        }).join("") + "</div>";
    }).catch(function () { /* avis facultatifs */ });
  }

  // ----- Partenariats -----
  function viewPartner(el) {
    el.innerHTML =
      "<h1>" + esc(t("partner_title")) + "</h1>" +
      '<p class="lead">' + esc(t("partner_lead")) + "</p>" +
      '<div class="card"><ul>' + t("partner_l").map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul></div>" +
      '<div id="pForm" style="margin-top:14px"></div>';
    var box = el.querySelector("#pForm");
    if (needLogin(box)) return;
    box.innerHTML =
      '<div class="card"><h2>' + esc(t("partner_cta")) + "</h2>" +
      '<label for="pOrg">' + esc(t("f_org")) + '<input id="pOrg" maxlength="120"></label>' +
      '<label for="pProj">' + esc(t("f_project")) + '<input id="pProj" maxlength="200"></label>' +
      '<label for="pMsg">' + esc(t("f_message")) + '<textarea id="pMsg" rows="5" maxlength="3000"></textarea></label>' +
      '<p class="small">' + esc(t("privacy_hint")) + "</p>" +
      '<button class="btn-primary" id="pGo" type="button">' + esc(t("send")) + "</button></div>";
    el.querySelector("#pGo").onclick = function () {
      var btn = this;
      var project = el.querySelector("#pProj").value.trim();
      var message = el.querySelector("#pMsg").value.trim();
      if (!project || !message) return toast(t("err_missing_field"));
      btn.disabled = true;
      api("createPartner", { organization: el.querySelector("#pOrg").value, project: project, message: message })
        .then(function () {
          toast(t("partner_sent"));
          el.querySelector("#pOrg").value = "";
          el.querySelector("#pProj").value = "";
          el.querySelector("#pMsg").value = "";
        })
        .catch(apiError)
        .finally(function () { btn.disabled = false; });
    };
  }

  // ----- Fichiers -----
  function uploadFile(requestId, file, kind) {
    if (file.size > MAX_FILE) return Promise.reject({ code: "file_too_large" });
    return api("uploadUrl", { requestId: requestId, name: file.name, size: file.size, kind: kind })
      .then(function (u) {
        var fd = new FormData();
        fd.append("cacheControl", "3600");
        fd.append("", file);
        return fetch(u.uploadUrl, { method: "PUT", body: fd, headers: { "x-upsert": "false" } }).then(function (r) {
          if (!r.ok) throw { code: "upload_failed" };
          return api("addFile", { requestId: requestId, path: u.path, name: file.name, size: file.size, kind: kind });
        });
      });
  }

  function uploadAll(requestId, files, kind, statusEl) {
    var list = Array.prototype.slice.call(files || []);
    var i = 0;
    function next() {
      if (i >= list.length) return Promise.resolve();
      var f = list[i++];
      if (statusEl) statusEl.textContent = t("uploading", { n: i, total: list.length, name: f.name });
      return uploadFile(requestId, f, kind).then(next);
    }
    return next();
  }

  function download(fileId) {
    api("downloadUrl", { fileId: fileId })
      .then(function (d) { window.location.href = d.url; })
      .catch(apiError);
  }

  function fileSize(n) {
    if (n > 1024 * 1024) return fmt(n / 1024 / 1024, 1) + " Mo";
    return fmt(Math.max(1, Math.round(n / 1024)), 0) + " Ko";
  }

  // ----- Formulaire de demande de devis -----
  function viewRequestForm(el, svc) {
    if (!SERVICES.some(function (s) { return s.id === svc; })) {
      window.location.hash = "#/services";
      return;
    }
    el.innerHTML =
      "<h1>" + esc(t("req_title")) + "</h1>" +
      '<p class="lead">' + esc(serviceName(svc)) + "</p>" +
      '<div id="rBox"></div>';
    var box = el.querySelector("#rBox");
    if (needLogin(box)) return;
    var est = pendingEstimate;
    var offer = '<div class="card offer"><h3>🧾 ' + esc(t("est_offer_t")) + "</h3><p><b>" + esc(t("est_scope")) + "</b></p><ul>" + t("s_" + svc + "_l").map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" +
      "<ol class=\"steps\"><li>" + esc(t("est_step1")) + "</li><li>" + esc(t("est_step2")) + "</li><li>" + esc(t("est_step3")) + "</li></ol></div>";
    var estCard = est ? '<div class="card est"><h3>📎 ' + esc(t("est_attached")) + "</h3><p class=\"small\">" + esc((est.title || "") + (est.label ? " – " + est.label : "")) + "</p>" + resultTable((est.summary || []).slice(0, 20)) +
      (est.summary && est.summary.length > 20 ? '<p class="small">' + esc(t("pj_more", { n: est.summary.length - 20 })) + "</p>" : "") +
      '<label for="rProj">' + esc(t("est_link_project")) + '<select id="rProj"><option value="">— ' + esc(t("est_no_project")) + " —</option></select></label>" +
      '<button type="button" class="btn-secondary small" id="rEstDrop">✖ ' + esc(t("est_drop")) + "</button></div>" : "";
    box.innerHTML = offer + estCard +
      '<div class="card">' +
      '<label for="rTitle">' + esc(t("f_req_title")) + '<input id="rTitle" maxlength="120" placeholder="' + esc(t("f_req_title_ph")) + '"></label>' +
      '<label for="rDesc">' + esc(t("f_req_desc")) + '<textarea id="rDesc" rows="7" maxlength="4000" placeholder="' + esc(t("f_req_desc_ph")) + '"></textarea></label>' +
      '<label for="rLoc">' + esc(t("f_location")) + '<input id="rLoc" maxlength="120" placeholder="' + esc(t("f_location_ph")) + '"></label>' +
      '<label for="rFiles">' + esc(t("f_files")) + '<input id="rFiles" type="file" multiple></label>' +
      '<p class="small">' + esc(t("files_hint")) + "</p>" +
      '<p class="small">' + esc(t("privacy_hint")) + "</p>" +
      '<button class="btn-primary" id="rGo" type="button">' + esc(t("req_send")) + '</button> <span class="small" id="rStatus"></span>' +
      "</div>";
    if (est) {
      var defTitle = (est.label || (est.title || "").replace(/^[^\wÀ-ÿ]+/, "")).slice(0, 120);
      el.querySelector("#rTitle").value = defTitle;
      el.querySelector("#rDesc").value = t("est_desc", { c: (est.title || "").replace(/^[^\wÀ-ÿ]+/, "") });
      if (est.location) el.querySelector("#rLoc").value = est.location;
      api("myProjects").then(function (list) {
        var sel = el.querySelector("#rProj");
        if (!sel) return;
        sel.innerHTML += list.map(function (p) { return '<option value="' + p.id + '"' + (p.id === est.projectId ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("");
      }).catch(function () {});
      el.querySelector("#rEstDrop").onclick = function () { pendingEstimate = null; est = null; el.querySelector(".card.est").remove(); };
    }
    el.querySelector("#rGo").onclick = function () {
      var btn = this;
      var title = el.querySelector("#rTitle").value.trim();
      var desc = el.querySelector("#rDesc").value.trim();
      if (!title || !desc) return toast(t("err_missing_field"));
      var files = el.querySelector("#rFiles").files;
      var status = el.querySelector("#rStatus");
      btn.disabled = true;
      var created;
      var extra = {};
      if (est) {
        extra.estimate = { kind: est.kind, title: est.title, label: est.label, itemId: est.itemId, summary: (est.summary || []).slice(0, 60) };
        var ps = el.querySelector("#rProj");
        if (ps && ps.value) extra.projectId = ps.value;
      }
      api("createRequest", Object.assign({ service: svc, title: title, description: desc, location: el.querySelector("#rLoc").value }, extra))
        .then(function (req) {
          created = req;
          return uploadAll(req.id, files, "client", status);
        })
        .then(function () {
          pendingEstimate = null;
          toast(t("req_sent"));
          window.location.hash = "#/req/" + created.id;
        })
        .catch(function (e) {
          apiError(e);
          if (created) window.location.hash = "#/req/" + created.id;
        })
        .finally(function () { btn.disabled = false; });
    };
  }

  // ----- Mes demandes -----
  // ----- Reçu de paiement en Pi -----
  function receiptRef(p) { var dt = new Date(p.created_at); return "SM-R-" + dt.getFullYear() + pad2(dt.getMonth() + 1) + pad2(dt.getDate()) + "-" + String(p.id || p.pi_payment_id || "").replace(/-/g, "").slice(0, 8).toUpperCase(); }
  function receiptButton(r, p, paidSoFar) {
    var en = lang === "en", total = Number(r.quote_amount) || 0, ref = receiptRef(p);
    var dt = new Date(p.created_at), when = dt.toLocaleString(en ? "en-GB" : "fr-FR", { dateStyle: "long", timeStyle: "short" });
    var note = {
      receipt: true, ref: ref, at: p.created_at, docLabel: t("rc_doc"), title: ref,
      sections: [
        { h: t("rc_payment"), rows: [
          [t("rc_date"), "", when],
          [t("rc_type"), "", t("pay_memo_" + p.kind)],
          [t("rc_amount"), "", fmt(p.amount) + " π"],
          [t("rc_method"), "", t("rc_method_v")],
          [t("rc_status"), "", t("rc_status_v")]] },
        { h: t("rc_request"), rows: [
          [t("rc_req_title"), "", r.title],
          [t("rc_req_ref"), "", "#" + String(r.id).slice(0, 8).toUpperCase()],
          [t("rc_service"), "", t("s_" + r.service + "_t")],
          [t("rc_client"), "", "@" + r.username],
          [t("rc_payee"), "", t("rc_payee_v")],
          [t("rc_total"), "", fmt(total) + " π"],
          [t("rc_paid"), "", fmt(paidSoFar) + " π"],
          [t("rc_left"), "", fmt(Math.max(0, total - paidSoFar)) + " π"]] },
        { h: t("rc_chain"), rows: [
          [t("rc_pi_id"), "", p.pi_payment_id || "—"],
          [t("rc_txid"), "", p.txid || "—"]] }
      ],
      warn: t("rc_foot")
    };
    return noteButton(note).replace('class="nc-open"', 'class="nc-open rc-open"').replace("📄 " + esc(nc("open")), "🧾 " + esc(t("rc_btn")));
  }

  // ----- Frise d'avancement d'une demande -----
  var ST_ORDER = ["new", "quoted", "deposit_paid", "milestone_due", "milestone_paid", "delivered", "completed"];
  function reqSteps(r, payments, files) {
    var pos = ST_ORDER.indexOf(r.status), hasMil = r.milestone_pct > 0;
    function paid(kind) { var p = (payments || []).filter(function (x) { return x.kind === kind && x.status === "completed"; })[0]; return p ? p.created_at : null; }
    var dlv = (files || []).filter(function (f) { return f.kind === "deliverable"; })[0];
    var steps = [
      { k: "tl_sent", done: true, at: r.created_at },
      { k: "tl_offer", done: pos >= 1, info: r.quote_amount ? fmt(r.quote_amount) + " π" + (r.quote_days ? " · " + t("est_days_v", { n: r.quote_days }) : "") : "" },
      { k: "tl_deposit", done: pos >= 2, at: paid("deposit"), info: r.deposit_amount ? fmt(r.deposit_amount) + " π" : "" }
    ];
    if (hasMil) steps.push({ k: "tl_milestone", done: pos >= 4, at: paid("milestone"), info: r.milestone_amount ? fmt(r.milestone_amount) + " π" : "" });
    steps.push({ k: "tl_delivered", done: pos >= 5, at: dlv ? dlv.created_at : null });
    steps.push({ k: "tl_balance", done: pos >= 6, at: paid("balance"), info: r.balance_amount ? fmt(r.balance_amount) + " π" : "" });
    var cur = -1; steps.forEach(function (st, i) { if (st.done) cur = i; });
    return { steps: steps, cur: cur, cancelled: r.status === "cancelled" };
  }
  function timelineHtml(r, payments, files) {
    var d = reqSteps(r, payments, files);
    return '<ol class="timeline' + (d.cancelled ? " cancelled" : "") + '">' + d.steps.map(function (st, i) {
      var cls = st.done ? "done" : (i === d.cur + 1 && !d.cancelled ? "next" : "");
      return '<li class="' + cls + '"><span class="dot">' + (st.done ? "✓" : i + 1) + '</span><div><b>' + esc(t(st.k)) + "</b>" +
        (st.at ? '<span class="small"> · ' + esc(fmtDate(st.at)) + "</span>" : "") + (st.info ? '<div class="small">' + esc(st.info) + "</div>" : "") + "</div></li>";
    }).join("") + "</ol>" + (d.cancelled ? '<p class="small">✖ ' + esc(t("st_cancelled")) + "</p>" : "");
  }
  function progressMini(r) {
    var d = reqSteps(r, [], []);
    if (d.cancelled) return "";
    var n = d.steps.length, k = d.cur + 1;
    return '<div class="progress-mini"><span style="width:' + Math.round(100 * k / n) + '%"></span></div><div class="small">' +
      esc(t("tl_step", { k: k, n: n })) + " · " + esc(k >= n ? t("tl_done") : t("tl_next", { s: t(d.steps[k].k) })) + "</div>";
  }

  function requestCard(r, showUser) {
    return '<a class="card req-card" href="#/req/' + esc(r.id) + '">' +
      '<div class="req-head"><strong>' + esc(r.title) + "</strong>" + statusBadge(r.status) + "</div>" +
      '<div class="small">' + esc(serviceName(r.service)) + " · " + esc(fmtDate(r.created_at)) +
      (showUser ? " · @" + esc(r.username) : "") +
      (r.quote_amount ? " · " + esc(fmt(r.quote_amount)) + " π" : "") + "</div>" + progressMini(r) + "</a>";
  }

  function viewMy(el) {
    el.innerHTML = "<h1>" + esc(t("my_title")) + '</h1><div id="mBox"></div>';
    var box = el.querySelector("#mBox");
    if (needLogin(box)) return;
    loading(box);
    api("myRequests").then(function (list) {
      if (!list.length) {
        box.innerHTML = '<div class="card"><p>' + esc(t("my_empty")) + '</p><a class="btn-primary" style="display:inline-block;text-decoration:none" href="#/services">' + esc(t("hero_cta_services")) + "</a></div>";
        return;
      }
      box.innerHTML = '<div class="calc-list">' + list.map(function (r) { return requestCard(r, false); }).join("") + "</div>";
    }).catch(function (e) { apiError(e); box.innerHTML = ""; });
  }

  // ----- Paiement Pi -----
  function pay(req, kind) {
    var amount = kind === "deposit" ? req.deposit_amount : (kind === "milestone" ? req.milestone_amount : req.balance_amount);
    if (!(amount > 0)) return;
    return new Promise(function (resolve) {
      try {
        window.Pi.createPayment({
          amount: amount,
          memo: "StructuMate - " + t("pay_memo_" + kind) + " - " + req.title.slice(0, 40),
          metadata: { requestId: req.id, kind: kind }
        }, {
          onReadyForServerApproval: function (paymentId) {
            api("payApprove", { paymentId: paymentId }).catch(apiError);
          },
          onReadyForServerCompletion: function (paymentId, txid) {
            api("payComplete", { paymentId: paymentId, txid: txid })
              .then(function () { toast(t("pay_done")); render(); })
              .catch(apiError)
              .finally(resolve);
          },
          onCancel: function () { toast(t("pay_cancelled")); resolve(); },
          onError: function () { toast(t("pay_error")); resolve(); }
        });
      } catch (e) {
        toast(t("pay_error"));
        resolve();
      }
    });
  }

  // ----- Détail d'une demande -----
  function viewRequest(el, id) {
    el.innerHTML = '<div id="dBox"></div>';
    var box = el.querySelector("#dBox");
    if (needLogin(box)) return;
    loading(box);
    api("getRequest", { id: id }).then(function (d) {
      renderRequest(box, d);
    }).catch(function (e) {
      apiError(e);
      box.innerHTML = '<p><a href="#/my">← ' + esc(t("nav_my")) + "</a></p>";
    });
  }

  function renderRequest(box, d) {
    var r = d.request;
    var clientFiles = d.files.filter(function (f) { return f.kind === "client"; });
    var deliverables = d.files.filter(function (f) { return f.kind === "deliverable"; });
    var unlocked = r.status === "completed" || d.isAdmin;
    var html = "";

    html += '<p><a href="' + (d.isAdmin && !d.isOwner ? "#/admin" : "#/my") + '">← ' + esc(t(d.isAdmin && !d.isOwner ? "nav_admin" : "nav_my")) + "</a></p>";
    html += "<h1>" + esc(r.title) + "</h1>";
    html += '<p class="lead">' + esc(serviceName(r.service)) +
      (r.location ? " · 📍 " + esc(r.location) : "") + " · " + esc(fmtDate(r.created_at)) +
      (d.isAdmin ? " · @" + esc(r.username) : "") + "</p>";
    html += '<div class="card"><div class="req-head">' + statusBadge(r.status) + "</div><p>" + esc(t("st_" + r.status + "_help")) + "</p>" +
      '<h3 style="margin-top:12px">🗂️ ' + esc(t("tl_title")) + "</h3>" + timelineHtml(r, d.payments, d.files) + "</div>";

    if (r.project_id && d.isOwner) html += '<p class="small" style="margin-top:10px">📁 <a href="#/project/' + esc(r.project_id) + '">' + esc(t("est_open_project")) + "</a></p>";
    html += '<div class="card" style="margin-top:14px"><h3>' + esc(t("d_description")) + '</h3><p class="pre">' + esc(r.description) + "</p></div>";
    if (r.estimate && r.estimate.summary && r.estimate.summary.length) {
      html += '<div class="card est" style="margin-top:14px"><h3>📎 ' + esc(t("est_attached")) + '</h3><p class="small">' + esc((r.estimate.title || "") + (r.estimate.label ? " – " + r.estimate.label : "")) + "</p>" + resultTable(r.estimate.summary.slice(0, 20)) +
        (r.estimate.summary.length > 20 ? "<details><summary>" + esc(t("pj_more", { n: r.estimate.summary.length - 20 })) + "</summary>" + resultTable(r.estimate.summary.slice(20)) + "</details>" : "") + "</div>";
    }

    if (r.quote_amount) {
      html += '<div class="card" style="margin-top:14px"><h3>💳 ' + esc(t("d_quote")) + "</h3>" +
        (r.quote_scope ? "<p><b>" + esc(t("est_scope")) + '</b></p><p class="pre">' + esc(r.quote_scope) + "</p>" : "") +
        resultTable((r.quote_days ? [[t("est_days"), t("est_days_v", { n: r.quote_days })]] : []).concat([
          [t("d_total"), fmt(r.quote_amount) + " π"],
          [t("d_deposit", { p: r.deposit_pct }), fmt(r.deposit_amount) + " π"]
        ].concat(r.milestone_pct > 0 ? [[t("d_milestone", { p: r.milestone_pct }), fmt(r.milestone_amount) + " π"]] : [])
         .concat([[t("d_balance", { p: 100 - r.deposit_pct - (r.milestone_pct || 0) }), fmt(r.balance_amount) + " π"]]))).replace("<table>", '<table class="plain">') +
        (r.quote_note ? '<p class="pre">' + esc(r.quote_note) + "</p>" : "");
      if (d.isOwner && ["quoted", "milestone_due", "delivered"].indexOf(r.status) !== -1) {
        html += '<p class="small">' + esc(t("getpi_hint")) + ' <a href="#/get-pi">' + esc(t("getpi_link")) + "</a></p>";
      }
      var payOk = !user || user.paymentsEnabled !== false;
      if (!payOk && d.isOwner && ["quoted", "milestone_due", "delivered"].indexOf(r.status) !== -1) {
        html += '<div class="notice">⏳ ' + esc(t("pay_soon")) + "</div>";
      }
      if (payOk && d.isOwner && r.status === "quoted") {
        html += '<button class="btn-primary" type="button" data-pay="deposit">' + esc(t("pay_deposit", { a: fmt(r.deposit_amount) })) + "</button>";
      }
      if (payOk && d.isOwner && r.status === "milestone_due") {
        html += '<button class="btn-primary" type="button" data-pay="milestone">' + esc(t("pay_milestone", { a: fmt(r.milestone_amount) })) + "</button>";
      }
      if (payOk && d.isOwner && r.status === "delivered") {
        html += '<button class="btn-primary" type="button" data-pay="balance">' + esc(t("pay_balance", { a: fmt(r.balance_amount) })) + "</button>";
      }
      html += "</div>";
    }

    // Fichiers
    html += '<div class="card" style="margin-top:14px"><h3>📎 ' + esc(t("d_files")) + "</h3>";
    html += clientFiles.length
      ? "<ul>" + clientFiles.map(function (f) {
          return '<li><a href="#" data-dl="' + esc(f.id) + '">' + esc(f.name) + "</a> <span class=\"small\">(" + esc(fileSize(f.size)) + ")</span></li>";
        }).join("") + "</ul>"
      : '<p class="small">' + esc(t("d_no_files")) + "</p>";
    if (d.isOwner && ["new", "quoted", "deposit_paid", "milestone_due", "milestone_paid"].indexOf(r.status) !== -1) {
      html += '<label for="addFiles">' + esc(t("f_add_files")) + '<input id="addFiles" type="file" multiple></label>' +
        '<button class="btn-secondary small" type="button" id="addGo">' + esc(t("upload")) + '</button> <span class="small" id="addStatus"></span>';
    }
    html += "</div>";

    html += '<div class="card" style="margin-top:14px"><h3>📐 ' + esc(t("d_deliverables")) + "</h3>";
    if (deliverables.length) html += '<div class="est-badge verified"><span class="eb-tag">✅ ' + esc(t("ver_tag")) + "</span> " + esc(t("ver_txt")) + "</div>";
    if (!deliverables.length) {
      html += '<p class="small">' + esc(t("d_no_deliverables")) + "</p>";
    } else if (unlocked) {
      html += "<ul>" + deliverables.map(function (f) {
        return '<li><a href="#" data-dl="' + esc(f.id) + '">' + esc(f.name) + "</a> <span class=\"small\">(" + esc(fileSize(f.size)) + ")</span></li>";
      }).join("") + "</ul>";
    } else {
      html += "<p>🔒 " + esc(t("d_locked", { n: deliverables.length })) + "</p>";
    }
    html += "</div>";

    // Paiements et reçus
    if (d.payments.length) {
      var paidSoFar = 0;
      html += '<div class="card" style="margin-top:14px"><h3>🧾 ' + esc(t("d_payments")) + '</h3><ul class="pay-list">' +
        d.payments.map(function (p) {
          var rc = "";
          if (p.status === "completed") { paidSoFar += Number(p.amount) || 0; rc = receiptButton(r, p, paidSoFar); }
          return "<li><div>" + esc(t("pay_memo_" + p.kind)) + " – <b>" + esc(fmt(p.amount)) + " π</b> – " + esc(t("pst_" + p.status)) +
            ' <span class="small">· ' + esc(fmtDate(p.created_at)) + "</span>" + (p.txid ? '<div class="small mono">tx ' + esc(p.txid.slice(0, 16)) + "…</div>" : "") + "</div>" + rc + "</li>";
        }).join("") + "</ul></div>";
    }

    // Avis
    if (d.review) {
      html += '<div class="card" style="margin-top:14px"><h3>⭐ ' + esc(t("d_review")) + "</h3><p>" + stars(d.review.rating) + "</p>" +
        (d.review.comment ? '<p class="pre">' + esc(d.review.comment) + "</p>" : "") + "</div>";
    } else if (d.isOwner && r.status === "completed") {
      html += '<div class="card" style="margin-top:14px"><h3>⭐ ' + esc(t("d_review_ask")) + "</h3>" +
        '<label for="rvRating">' + esc(t("f_rating")) + '<select id="rvRating"><option value="5">★★★★★</option><option value="4">★★★★</option><option value="3">★★★</option><option value="2">★★</option><option value="1">★</option></select></label>' +
        '<label for="rvComment">' + esc(t("f_comment")) + '<textarea id="rvComment" rows="3" maxlength="1000"></textarea></label>' +
        '<button class="btn-primary small" type="button" id="rvGo">' + esc(t("send")) + "</button></div>";
    }

    // Espace ingénieur
    if (d.isAdmin) {
      html += '<div class="card admin" style="margin-top:14px"><h3>🛠️ ' + esc(t("adm_actions")) + "</h3>";
      if (["new", "quoted"].indexOf(r.status) !== -1) {
        html += '<div class="form-row">' +
          '<label for="qAmount">' + esc(t("f_quote_amount")) + '<input id="qAmount" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(r.quote_amount || "") + '"></label>' +
          '<label for="qPct">' + esc(t("f_deposit_pct")) + '<input id="qPct" type="number" min="10" max="100" step="5" value="' + esc(r.deposit_pct) + '"></label>' +
          '<label for="qMil">' + esc(t("f_milestone_pct")) + '<input id="qMil" type="number" min="0" max="80" step="5" value="' + esc(r.milestone_pct || 0) + '"></label>' +
          "</div>" +
          '<p class="small">' + esc(t("f_schedule_hint")) + "</p>" +
          '<label for="qDays">' + esc(t("f_quote_days")) + '<input id="qDays" type="number" min="1" max="365" step="1" value="' + esc(r.quote_days || "") + '"></label>' +
          '<label for="qScope">' + esc(t("f_quote_scope")) + '<textarea id="qScope" rows="4" maxlength="2000">' + esc(r.quote_scope || t("s_" + r.service + "_l").map(function (i) { return "• " + i; }).join("\n")) + "</textarea></label>" +
          '<label for="qNote">' + esc(t("f_quote_note")) + '<textarea id="qNote" rows="4" maxlength="3000">' + esc(r.quote_note || "") + "</textarea></label>" +
          '<button class="btn-primary small" type="button" id="qGo">' + esc(t("adm_send_quote")) + "</button> " +
          '<button class="btn-secondary small" type="button" id="cGo2">' + esc(t("adm_cancel")) + "</button>";
      }
      if (["deposit_paid", "milestone_due", "milestone_paid", "delivered"].indexOf(r.status) !== -1) {
        html += '<label for="dlvFiles">' + esc(t("f_deliverables")) + '<input id="dlvFiles" type="file" multiple></label>' +
          '<button class="btn-secondary small" type="button" id="dlvGo">' + esc(t("upload")) + '</button> <span class="small" id="dlvStatus"></span>';
      }
      if (r.status === "deposit_paid" && r.milestone_pct > 0) {
        html += '<p><button class="btn-primary small" type="button" id="milGo">' + esc(t("adm_request_milestone", { a: fmt(r.milestone_amount) })) + "</button></p>";
      }
      if (r.status === "milestone_due") {
        html += '<p class="small">⏳ ' + esc(t("adm_wait_milestone")) + "</p>";
      }
      if ((r.status === "deposit_paid" && !(r.milestone_pct > 0)) || r.status === "milestone_paid") {
        html += '<p><button class="btn-primary small" type="button" id="markGo">' + esc(t("adm_mark_delivered")) + "</button></p>";
      }
      if (["completed", "cancelled"].indexOf(r.status) !== -1) {
        html += '<p class="small">' + esc(t("adm_nothing")) + "</p>";
      }
      html += "</div>";
    }

    box.innerHTML = html;

    // ----- événements -----
    Array.prototype.forEach.call(box.querySelectorAll("[data-dl]"), function (a) {
      a.onclick = function (ev) { ev.preventDefault(); download(a.getAttribute("data-dl")); };
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-pay]"), function (b) {
      b.onclick = function () {
        b.disabled = true;
        Promise.resolve(pay(r, b.getAttribute("data-pay"))).finally(function () { b.disabled = false; });
      };
    });
    function bindUpload(btnId, inputId, statusId, kind) {
      var b = box.querySelector("#" + btnId);
      if (!b) return;
      b.onclick = function () {
        var files = box.querySelector("#" + inputId).files;
        if (!files || !files.length) return toast(t("err_no_file"));
        b.disabled = true;
        uploadAll(r.id, files, kind, box.querySelector("#" + statusId))
          .then(function () { toast(t("upload_done")); render(); })
          .catch(apiError)
          .finally(function () { b.disabled = false; });
      };
    }
    bindUpload("addGo", "addFiles", "addStatus", "client");
    bindUpload("dlvGo", "dlvFiles", "dlvStatus", "deliverable");

    var rv = box.querySelector("#rvGo");
    if (rv) rv.onclick = function () {
      rv.disabled = true;
      api("addReview", { requestId: r.id, rating: Number(box.querySelector("#rvRating").value), comment: box.querySelector("#rvComment").value })
        .then(function () { toast(t("review_thanks")); render(); })
        .catch(apiError)
        .finally(function () { rv.disabled = false; });
    };
    var qGo = box.querySelector("#qGo");
    if (qGo) qGo.onclick = function () {
      var amount = Number(String(box.querySelector("#qAmount").value).replace(",", "."));
      var pct = Number(box.querySelector("#qPct").value);
      var mil = Number(box.querySelector("#qMil").value) || 0;
      if (!(amount > 0)) return toast(t("err_invalid_amount"));
      if (mil < 0 || mil > 80 || pct + mil > 100) return toast(t("err_invalid_pct"));
      qGo.disabled = true;
      var days = Number(box.querySelector("#qDays").value) || 0;
      if (days < 0 || days > 365) { qGo.disabled = false; return toast(t("err_invalid_days")); }
      api("adminQuote", { id: r.id, amount: amount, depositPct: pct, milestonePct: mil, note: box.querySelector("#qNote").value, days: days, scope: box.querySelector("#qScope").value })
        .then(function () { toast(t("adm_quote_sent")); render(); })
        .catch(apiError)
        .finally(function () { qGo.disabled = false; });
    };
    var cGo = box.querySelector("#cGo2");
    if (cGo) cGo.onclick = function () {
      if (!window.confirm || !window.confirm(t("adm_cancel_confirm"))) return;
      api("adminCancel", { id: r.id }).then(function () { render(); }).catch(apiError);
    };
    var milGo = box.querySelector("#milGo");
    if (milGo) milGo.onclick = function () {
      milGo.disabled = true;
      api("adminMilestone", { id: r.id })
        .then(function () { toast(t("adm_milestone_sent")); render(); })
        .catch(apiError)
        .finally(function () { milGo.disabled = false; });
    };
    var mGo = box.querySelector("#markGo");
    if (mGo) mGo.onclick = function () {
      mGo.disabled = true;
      api("adminDeliver", { id: r.id })
        .then(function () { toast(t("adm_delivered")); render(); })
        .catch(apiError)
        .finally(function () { mGo.disabled = false; });
    };
  }

  function stars(n) {
    return '<span class="stars">' + "★★★★★".slice(0, n) + '<span class="off">' + "★★★★★".slice(0, 5 - n) + "</span></span>";
  }

  // ----- Espace ingénieur -----
  function viewAdmin(el) {
    el.innerHTML = "<h1>" + esc(t("adm_title")) + '</h1><div id="aBox"></div>';
    var box = el.querySelector("#aBox");
    if (needLogin(box)) return;
    if (!user.admin) { window.location.hash = "#/"; return; }
    loading(box);
    Promise.all([api("adminList"), api("adminPartners")]).then(function (res) {
      var list = res[0];
      var partners = res[1];
      var statuses = ["all", "new", "quoted", "deposit_paid", "milestone_due", "milestone_paid", "delivered", "completed", "cancelled"];
      box.innerHTML =
        '<label for="aFilter">' + esc(t("adm_filter")) + '<select id="aFilter">' +
        statuses.map(function (s) {
          var count = s === "all" ? list.length : list.filter(function (r) { return r.status === s; }).length;
          return '<option value="' + s + '">' + esc(s === "all" ? t("adm_all") : t("st_" + s)) + " (" + count + ")</option>";
        }).join("") + "</select></label>" +
        '<div class="calc-list" id="aList" style="margin-top:12px"></div>' +
        "<h2 style=\"margin-top:24px\">🤝 " + esc(t("adm_partners")) + "</h2>" +
        (partners.length
          ? '<div class="calc-list">' + partners.map(function (p) {
              return '<div class="card"><div class="req-head"><strong>' + esc(p.project) + "</strong><span class=\"small\">" + esc(fmtDate(p.created_at)) + "</span></div>" +
                '<div class="small">@' + esc(p.username) + (p.organization ? " · " + esc(p.organization) : "") + "</div>" +
                '<p class="pre">' + esc(p.message) + "</p></div>";
            }).join("") + "</div>"
          : '<p class="small">' + esc(t("adm_no_partners")) + "</p>");
      function show() {
        var f = box.querySelector("#aFilter").value;
        var items = list.filter(function (r) { return f === "all" || r.status === f; });
        box.querySelector("#aList").innerHTML = items.length
          ? items.map(function (r) { return requestCard(r, true); }).join("")
          : '<p class="small">' + esc(t("adm_empty")) + "</p>";
      }
      box.querySelector("#aFilter").onchange = show;
      show();
    }).catch(function (e) { apiError(e); box.innerHTML = ""; });
  }

  // ----- Pages légales -----
  function viewLegal(kind) {
    return function (el) {
      el.innerHTML = '<div class="legal" id="legal">…</div>';
      fetch("/" + kind + "-" + lang + ".html")
        .then(function (r) { return r.text(); })
        .then(function (html) { document.getElementById("legal").innerHTML = html; })
        .catch(function () { document.getElementById("legal").textContent = ""; });
    };
  }

  // ---------- Démarrage ----------
  document.getElementById("langBtn").onclick = function () {
    lang = lang === "fr" ? "en" : "fr";
    saveLang(lang);
    render();
  };
  document.getElementById("loginBtn").onclick = function () {
    if (!user) login().catch(function () {});
  };
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest ? ev.target.closest("[data-share]") : null;
    if (!el) return;
    ev.preventDefault();
    shareApp();
  });
  window.addEventListener("hashchange", render);
  render();
})();
