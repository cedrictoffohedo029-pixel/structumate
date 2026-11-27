/* StructuMate – application (version 1) */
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

  var user = null; // { uid, username }

  function onIncompletePaymentFound(payment) {
    // Les paiements arriveront dans la version 2 de StructuMate.
    if (window.console) console.log("Incomplete payment found", payment && payment.identifier);
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise(function (_, reject) { setTimeout(function () { reject(new Error("timeout")); }, ms); })
    ]);
  }

  function login() {
    if (user) return Promise.resolve(user);
    if (!piReady) {
      toast(t("login_fail"));
      return Promise.reject(new Error("no-sdk"));
    }
    var btn = document.getElementById("loginBtn");
    btn.disabled = true;
    return withTimeout(window.Pi.authenticate(["username", "payments"], onIncompletePaymentFound), 60000)
      .then(function (auth) {
        return fetch("/api/me", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: auth.accessToken })
        });
      })
      .then(function (r) {
        if (!r.ok) throw new Error("verify");
        return r.json();
      })
      .then(function (me) {
        user = { uid: me.uid, username: me.username };
        renderLogin();
        toast(t("login_ok", { u: user.username }));
        return user;
      })
      .catch(function (err) {
        toast(t("login_fail"));
        throw err;
      })
      .finally(function () { btn.disabled = false; });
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

  // ---------- Vues ----------
  var ROUTES = [
    { path: "/", key: "nav_home", render: viewHome },
    { path: "/calc", key: "nav_calc", render: viewCalc },
    { path: "/services", key: "nav_services", render: viewServices },
    { path: "/expert", key: "nav_expert", render: viewExpert },
    { path: "/partner", key: "nav_partner", render: viewPartner }
  ];
  var HIDDEN_ROUTES = [
    { path: "/privacy", render: viewLegal("privacy") },
    { path: "/terms", render: viewLegal("terms") }
  ];

  function currentPath() {
    var h = window.location.hash.replace(/^#/, "");
    return h || "/";
  }

  function render() {
    var path = currentPath();
    var route = ROUTES.concat(HIDDEN_ROUTES).filter(function (r) { return r.path === path; })[0] || ROUTES[0];

    document.documentElement.lang = lang;
    document.getElementById("langBtn").textContent = lang === "fr" ? "EN" : "FR";
    renderLogin();

    document.getElementById("tabs").innerHTML = ROUTES.map(function (r) {
      return '<a href="#' + r.path + '"' + (r.path === route.path ? ' class="active"' : "") + ">" + esc(t(r.key)) + "</a>";
    }).join("");

    var view = document.getElementById("view");
    view.innerHTML = "";
    route.render(view);

    document.getElementById("footer").innerHTML =
      "<div>" + esc(t("footer_text")) + "</div>" +
      '<div><a href="#/privacy">' + esc(t("footer_privacy")) + '</a>·<a href="#/terms">' + esc(t("footer_terms")) + "</a></div>";

    window.scrollTo(0, 0);
  }

  function viewHome(el) {
    el.innerHTML =
      '<section class="hero">' +
        "<h1>" + esc(t("hero_title")) + "</h1>" +
        "<p>" + esc(t("hero_text")) + "</p>" +
        '<a class="btn-primary" style="display:inline-block;text-decoration:none;margin:0 8px 8px 0" href="#/calc">' + esc(t("hero_cta_calc")) + "</a>" +
        '<a class="btn-secondary" style="display:inline-block;text-decoration:none" href="#/services">' + esc(t("hero_cta_services")) + "</a>" +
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

  function viewCalc(el) {
    var dosages = [150, 250, 300, 350, 400];
    el.innerHTML =
      "<h1>" + esc(t("calc_title")) + "</h1>" +
      '<p class="lead">' + esc(t("calc_lead")) + "</p>" +
      '<div class="notice">⚠️ ' + esc(t("calc_disclaimer")) + "</div>" +
      '<div class="calc-list">' +

      // Béton
      '<div class="card"><h2>🪣 ' + esc(t("c_concrete_t")) + "</h2><p>" + esc(t("c_concrete_d")) + "</p>" +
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

      "</div>";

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
        login().then(function () { toast(t("soon_orders")); }).catch(function () {});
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
      "</p></div>";
  }

  // ----- Partenariats -----
  function viewPartner(el) {
    el.innerHTML =
      "<h1>" + esc(t("partner_title")) + "</h1>" +
      '<p class="lead">' + esc(t("partner_lead")) + "</p>" +
      '<div class="card"><ul>' + t("partner_l").map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" +
      '<button class="btn-primary" id="pGo" type="button">' + esc(t("partner_cta")) + "</button></div>";
    document.getElementById("pGo").onclick = function () {
      login().then(function () { toast(t("soon_partner")); }).catch(function () {});
    };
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
  window.addEventListener("hashchange", render);
  render();
})();
