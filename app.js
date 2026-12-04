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
      case "req": return { tab: "/my", render: function (el) { viewRequest(el, parts[1]); } };
      case "expert": return { tab: "/expert", render: viewExpert };
      case "partner": return { tab: "/partner", render: viewPartner };
      case "admin": return { tab: "/admin", render: viewAdmin };
      case "privacy": return { tab: "", render: viewLegal("privacy") };
      case "terms": return { tab: "", render: viewLegal("terms") };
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

  function showResult(id, html) {
    var box = document.getElementById(id);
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

  function viewCalc(el) {
    var dosages = [150, 250, 300, 350, 400];
    el.innerHTML =
      "<h1>" + esc(t("calc_title")) + "</h1>" +
      '<p class="lead">' + esc(t("calc_lead")) + "</p>" +
      '<div class="notice">⚠️ ' + esc(t("calc_disclaimer")) + "</div>" +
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
        "</div>" +
        '<p class="small" id="stHint">' + esc(t("st_hint_straight")) + "</p>" +
        '<button class="btn-primary" id="stGo" type="button">' + esc(t("compute")) + '</button><div class="result" id="stRes"></div></div>' +

      // Escalier hélicoïdal
      '<div class="card"><h2>🌀 ' + esc(t("c_sp_t")) + "</h2><p>" + esc(t("c_sp_d")) + "</p>" +
        '<div class="form-row">' +
          field("spH", "st_height", "3") + field("spD", "sp_outer", "2.4") + field("spI", "sp_inner", "0.3") + field("spS", "st_slab", "0.15") +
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
      ]));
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
      ]));
    };

    document.getElementById("sGo").onclick = function () {
      var r = window.SMCalc.steel({ diameter: num("sD"), length: num("sL"), count: num("sN") });
      if (!r) return toast(t("invalid"));
      showResult("sRes", resultTable([
        [t("r_unit_w"), fmt(r.unit, 3) + " kg/m"],
        [t("r_total_len"), fmt(r.totalLen, 2) + " m"],
        [t("r_total_w"), fmt(r.total, 1) + " kg"],
        [t("r_bars12"), fmt(r.bars12, 0)]
      ]));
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
      showResult("stRes", resultTable(rows));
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
      showResult("fdRes", resultTable(rows));
    };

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
      html += beamEpures("continuous", sp, num("bmG") + r.pp, num("bmQ"));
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
      rows.push([t("r_bm_tau"), fmt(r.tau, 2) + " MPa " + (r.shearOk ? "≤ " : "> ") + fmt(r.tauLim, 2) + (r.shearOk ? " ✅" : " ⚠️")]);
      rows.push([t("r_bm_st"), "HA8 " + t("r_bm_legs") + " e = " + fmt(r.st * 100, 0) + " cm"]);
      if (r.deflExempt) rows.push([t("r_bm_defl"), t("r_bm_defl_ok") + " ✅"]);
      else rows.push([t("r_bm_defl"), "≈ " + fmt(r.deflection * 100, 2) + " cm " + (r.deflection <= r.limit ? "≤ " : "> ") + fmt(r.limit * 100, 2) + " cm" + (r.deflection <= r.limit ? " ✅" : " ⚠️")]);
      rows.push([t("r_fd_vol"), fmt(r.volume, 3) + " m³"]);
      var html = resultTable(rows);
      if (!r.shearOk) html += '<p class="small">⚠️ ' + esc(t("bm_shear_warn")) + "</p>";
      if (!r.deflExempt && r.deflection > r.limit) html += '<p class="small">⚠️ ' + esc(t("bm_defl_warn")) + "</p>";
      html += beamEpures(sup, [num("bmL")], num("bmG") + r.pp, num("bmQ"));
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
      showResult("coRes", resultTable(rows));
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
      showResult("coRes", resultTable(rows) + columnEpureN(num("coL"), r.Nu, num("coG") + num("coQ"), 1.35 * ppCol, ppCol));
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
      showResult("slRes", resultTable(rows));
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
      showResult("piRes", html);
    };

    document.getElementById("plGo").onclick = function () {
      var r = window.SMCalc.plaster({ area: num("plA"), thick: num("plT"), dosage: num("plD"), waste: num("plP"), bag: num("plB") });
      if (!r) return toast(t("invalid"));
      showResult("plRes", resultTable([
        [t("r_mortar"), fmt(r.mortar, 3) + " m³"],
        [t("r_cement"), fmt(r.cement, 0) + " kg"],
        [t("r_bags"), fmt(r.bags, 0)],
        [t("r_sand"), fmt(r.sand, 2) + " m³"]
      ]));
    };

    document.getElementById("tiGo").onclick = function () {
      var box = num("tiB");
      var r = window.SMCalc.tiling({ area: num("tiA"), tileL: num("tiL"), tileW: num("tiW"), joint: num("tiJ"), thick: num("tiT"), waste: num("tiP"), boxM2: isNaN(box) ? 0 : box });
      if (!r) return toast(t("invalid"));
      var rows = [[t("r_ti_tiles"), fmt(r.tiles, 0)]];
      if (r.boxes !== null) rows.push([t("r_ti_boxes"), fmt(r.boxes, 0)]);
      rows.push([t("r_ti_adhesive"), fmt(r.adhesive, 0) + " kg (" + fmt(r.adhesiveBags, 0) + " × 25 kg)"]);
      rows.push([t("r_ti_grout"), fmt(r.grout, 1) + " kg"]);
      showResult("tiRes", resultTable(rows));
    };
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
  function viewServices(el) {
    el.innerHTML =
      "<h1>" + esc(t("services_title")) + "</h1>" +
      '<p class="lead">' + esc(t("services_lead")) + "</p>" +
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
    box.innerHTML =
      '<div class="card">' +
      '<label for="rTitle">' + esc(t("f_req_title")) + '<input id="rTitle" maxlength="120" placeholder="' + esc(t("f_req_title_ph")) + '"></label>' +
      '<label for="rDesc">' + esc(t("f_req_desc")) + '<textarea id="rDesc" rows="7" maxlength="4000" placeholder="' + esc(t("f_req_desc_ph")) + '"></textarea></label>' +
      '<label for="rLoc">' + esc(t("f_location")) + '<input id="rLoc" maxlength="120" placeholder="' + esc(t("f_location_ph")) + '"></label>' +
      '<label for="rFiles">' + esc(t("f_files")) + '<input id="rFiles" type="file" multiple></label>' +
      '<p class="small">' + esc(t("files_hint")) + "</p>" +
      '<p class="small">' + esc(t("privacy_hint")) + "</p>" +
      '<button class="btn-primary" id="rGo" type="button">' + esc(t("req_send")) + '</button> <span class="small" id="rStatus"></span>' +
      "</div>";
    el.querySelector("#rGo").onclick = function () {
      var btn = this;
      var title = el.querySelector("#rTitle").value.trim();
      var desc = el.querySelector("#rDesc").value.trim();
      if (!title || !desc) return toast(t("err_missing_field"));
      var files = el.querySelector("#rFiles").files;
      var status = el.querySelector("#rStatus");
      btn.disabled = true;
      var created;
      api("createRequest", { service: svc, title: title, description: desc, location: el.querySelector("#rLoc").value })
        .then(function (req) {
          created = req;
          return uploadAll(req.id, files, "client", status);
        })
        .then(function () {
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
  function requestCard(r, showUser) {
    return '<a class="card req-card" href="#/req/' + esc(r.id) + '">' +
      '<div class="req-head"><strong>' + esc(r.title) + "</strong>" + statusBadge(r.status) + "</div>" +
      '<div class="small">' + esc(serviceName(r.service)) + " · " + esc(fmtDate(r.created_at)) +
      (showUser ? " · @" + esc(r.username) : "") +
      (r.quote_amount ? " · " + esc(fmt(r.quote_amount)) + " π" : "") + "</div></a>";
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
    var amount = kind === "deposit" ? req.deposit_amount : req.balance_amount;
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
    html += '<div class="card"><div class="req-head">' + statusBadge(r.status) + "</div><p>" + esc(t("st_" + r.status + "_help")) + "</p></div>";

    html += '<div class="card" style="margin-top:14px"><h3>' + esc(t("d_description")) + '</h3><p class="pre">' + esc(r.description) + "</p></div>";

    if (r.quote_amount) {
      html += '<div class="card" style="margin-top:14px"><h3>💳 ' + esc(t("d_quote")) + "</h3>" +
        resultTable([
          [t("d_total"), fmt(r.quote_amount) + " π"],
          [t("d_deposit", { p: r.deposit_pct }), fmt(r.deposit_amount) + " π"],
          [t("d_balance"), fmt(r.balance_amount) + " π"]
        ]).replace("<table>", '<table class="plain">') +
        (r.quote_note ? '<p class="pre">' + esc(r.quote_note) + "</p>" : "");
      var payOk = !user || user.paymentsEnabled !== false;
      if (!payOk && d.isOwner && (r.status === "quoted" || r.status === "delivered")) {
        html += '<div class="notice">⏳ ' + esc(t("pay_soon")) + "</div>";
      }
      if (payOk && d.isOwner && r.status === "quoted") {
        html += '<button class="btn-primary" type="button" data-pay="deposit">' + esc(t("pay_deposit", { a: fmt(r.deposit_amount) })) + "</button>";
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
    if (d.isOwner && ["new", "quoted", "deposit_paid"].indexOf(r.status) !== -1) {
      html += '<label for="addFiles">' + esc(t("f_add_files")) + '<input id="addFiles" type="file" multiple></label>' +
        '<button class="btn-secondary small" type="button" id="addGo">' + esc(t("upload")) + '</button> <span class="small" id="addStatus"></span>';
    }
    html += "</div>";

    html += '<div class="card" style="margin-top:14px"><h3>📐 ' + esc(t("d_deliverables")) + "</h3>";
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

    // Paiements
    if (d.payments.length) {
      html += '<div class="card" style="margin-top:14px"><h3>🧾 ' + esc(t("d_payments")) + "</h3><ul>" +
        d.payments.map(function (p) {
          return "<li>" + esc(t("pay_memo_" + p.kind)) + " – " + esc(fmt(p.amount)) + " π – " + esc(t("pst_" + p.status)) +
            (p.txid ? ' <span class="small">(tx ' + esc(p.txid.slice(0, 10)) + "…)</span>" : "") + "</li>";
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
          "</div>" +
          '<label for="qNote">' + esc(t("f_quote_note")) + '<textarea id="qNote" rows="4" maxlength="3000">' + esc(r.quote_note || "") + "</textarea></label>" +
          '<button class="btn-primary small" type="button" id="qGo">' + esc(t("adm_send_quote")) + "</button> " +
          '<button class="btn-secondary small" type="button" id="cGo2">' + esc(t("adm_cancel")) + "</button>";
      }
      if (["deposit_paid", "delivered"].indexOf(r.status) !== -1) {
        html += '<label for="dlvFiles">' + esc(t("f_deliverables")) + '<input id="dlvFiles" type="file" multiple></label>' +
          '<button class="btn-secondary small" type="button" id="dlvGo">' + esc(t("upload")) + '</button> <span class="small" id="dlvStatus"></span>';
      }
      if (r.status === "deposit_paid") {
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
      if (!(amount > 0)) return toast(t("err_invalid_amount"));
      qGo.disabled = true;
      api("adminQuote", { id: r.id, amount: amount, depositPct: pct, note: box.querySelector("#qNote").value })
        .then(function () { toast(t("adm_quote_sent")); render(); })
        .catch(apiError)
        .finally(function () { qGo.disabled = false; });
    };
    var cGo = box.querySelector("#cGo2");
    if (cGo) cGo.onclick = function () {
      if (!window.confirm || !window.confirm(t("adm_cancel_confirm"))) return;
      api("adminCancel", { id: r.id }).then(function () { render(); }).catch(apiError);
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
      var statuses = ["all", "new", "quoted", "deposit_paid", "delivered", "completed", "cancelled"];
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
