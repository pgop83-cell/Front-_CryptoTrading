/**
 * CryptoTrading · Socios (v4.0)
 *
 * Cuentas de socio sobre el bot del PC:
 *   - Entrar con usuario y contraseña, o registrarse con una invitación.
 *   - Asistente de bienvenida: cartera de Solana del bot (solo la dirección pública), capital
 *     ficticio de partida, perfil de riesgo y encendido.
 *   - Pestaña Ajustes: perfiles y reglas propias de cada socio, cartera, avisos, cuenta,
 *     reinicio de la simulación y, para el administrador, invitaciones y socios.
 *
 * La sesión se guarda en el mismo sitio que la antigua clave del PC, así que app.js la usa sin
 * cambios para leer el estado y para los botones del bot. La clave del PC sigue valiendo para el
 * operador.
 */
(function () {
  "use strict";

  const STORAGE_PC_KEY = "cryptotrading_pc_v33";
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const st = {
    health: null,        // respuesta de /api/health (accounts: true = versión con socios)
    me: null,            // { user, catalog, notify, paused } | { user: null, operator: true, … }
    draft: null,         // ajustes en edición
    wizard: null,        // { step, wallet, capital, profile }
    offline: false
  };

  // ---------------------------------------------------------------- utilidades
  function cfg() { try { return JSON.parse(localStorage.getItem(STORAGE_PC_KEY) || "{}"); } catch (_) { return {}; } }
  function saveCfg(patch) { localStorage.setItem(STORAGE_PC_KEY, JSON.stringify(Object.assign(cfg(), patch))); }
  function base() {
    const d = window.CTDesk;
    return d ? d.pcUrl() : String(cfg().url || "").replace(/\/+$/, "");
  }
  function toast(msg) { if (window.CTDesk) window.CTDesk.toast(msg); else alert(msg); }
  function device() { return /iPhone|Android/.test(navigator.userAgent) ? "móvil" : "navegador"; }

  async function api(method, path, body, { auth = true, timeout = 12000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const headers = { "Content-Type": "application/json" };
      if (auth && cfg().token) headers.Authorization = `Bearer ${cfg().token}`;
      const res = await fetch(`${base()}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store", signal: ctrl.signal });
      let json = {};
      try { json = await res.json(); } catch (_) {}
      return { status: res.status, ok: res.ok, body: json };
    } finally { clearTimeout(timer); }
  }

  function isSolanaAddress(addr) {
    const s = String(addr || "").trim();
    if (s.length < 32 || s.length > 44) return false;
    let n = 0n;
    for (const ch of s) { const i = B58.indexOf(ch); if (i < 0) return false; n = n * 58n + BigInt(i); }
    let bytes = 0;
    while (n > 0n) { n >>= 8n; bytes++; }
    for (const ch of s) { if (ch === "1") bytes++; else break; }
    return bytes === 32;
  }

  function fmtSetting(def, v) {
    if (def.kind === "pct" && def.step < 0.01) return `${(Math.round(Number(v) * 1000) / 10).toLocaleString("es-ES")} %`;
    if (def.kind === "pct") return `${nf0.format(Math.round(Number(v) * 100))} %`;
    if (def.kind === "usd") return `${nf0.format(Number(v))} $`;
    if (def.kind === "min") return Number(v) >= 60 && Number(v) % 60 === 0 ? `${Number(v) / 60} h` : `${nf0.format(Number(v))} min`;
    if (def.kind === "hours") return v ? v : "24 h";
    return nf0.format(Number(v));
  }

  function currentValues() {
    const me = st.me;
    if (!me || !me.user) return {};
    const c = me.catalog;
    return Object.assign({}, c.profiles[me.user.profile || c.defaultProfile] ? c.profiles[me.user.profile || c.defaultProfile].values : c.profiles[c.defaultProfile].values, me.user.settings || {});
  }

  function matchProfile(values) {
    const c = st.me.catalog;
    for (const [name, p] of Object.entries(c.profiles)) {
      if (c.settings.every(d => String(p.values[d.key]) === String(values[d.key]))) return name;
    }
    return null;
  }

  // ---------------------------------------------------------------- pantallas
  function sheet(id) { return $(id); }
  function show(id) { ["authSheet", "wizardSheet", "ajustesSheet", "reglasSheet", "fiscalSheet"].forEach(x => { const el = $(x); if (el) el.hidden = x !== id; }); document.body.classList.toggle("sheet-open", !!id); }

  function renderAuth(mode = "login", msg = "", invite = "") {
    const el = sheet("authSheet");
    if (mode === "reset") return renderReset(msg);
    const reg = mode === "register";
    el.innerHTML = `
      <div class="sheet-card auth-card">
        <div class="auth-brand"><span class="auth-logo">◆</span><div><b>CryptoTrading</b><div class="muted small">Bot de socios · simulado</div></div></div>
        <h2>${reg ? "Crear mi cuenta" : "Entrar"}</h2>
        ${reg ? `<label class="fld"><span>Invitación</span><input id="aInvite" class="inp mono" value="${esc(invite)}" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off" /></label>` : ""}
        <label class="fld"><span>Usuario</span><input id="aUser" class="inp" autocapitalize="none" autocomplete="username" placeholder="tu usuario" /></label>
        <label class="fld"><span>Contraseña</span><input id="aPass" class="inp" type="password" autocomplete="${reg ? "new-password" : "current-password"}" placeholder="${reg ? "al menos 12 caracteres" : "tu contraseña"}" /></label>
        ${reg ? `<label class="fld"><span>Repite la contraseña</span><input id="aPass2" class="inp" type="password" autocomplete="new-password" /></label>` : ""}
        <div class="auth-msg ${msg ? "show" : ""}" id="aMsg">${esc(msg)}</div>
        <button class="big-btn" id="aGo">${reg ? "Crear cuenta" : "Entrar"}</button>
        <button class="link-btn" id="aSwitch">${reg ? "Ya tengo cuenta: entrar" : "Tengo una invitación"}</button>
        ${reg ? "" : `<button class="link-btn" id="aForgot">Tengo un código para cambiar la contraseña</button>`}
        <button class="link-btn subtle" id="aOperator">Soy el operador: usar la clave del PC</button>
      </div>`;
    show("authSheet");
    $("aSwitch").onclick = () => renderAuth(reg ? "login" : "register");
    if ($("aForgot")) $("aForgot").onclick = () => renderAuth("reset");
    $("aOperator").onclick = () => { show(null); if (window.CTDesk) window.CTDesk.openRules(); };
    const go = async () => {
      const username = $("aUser").value.trim(), password = $("aPass").value;
      const m = $("aMsg");
      const say = (t) => { m.textContent = t; m.classList.add("show"); };
      if (reg && password !== $("aPass2").value) return say("Las contraseñas no coinciden.");
      $("aGo").disabled = true;
      try {
        const r = await api("POST", reg ? "/api/auth/register" : "/api/auth/login", { username, password, invite: reg ? $("aInvite").value : undefined, device: device() }, { auth: false });
        if (!r.ok) return say(r.body.error || `Error ${r.status}`);
        saveCfg({ token: r.body.token, user: r.body.user.username });
        st.me = r.body;
        afterLogin();
      } catch (_) {
        say("No hay conexión con el PC del bot. Prueba en un momento.");
      } finally { $("aGo").disabled = false; }
    };
    $("aGo").onclick = go;
    el.querySelectorAll("input").forEach(i => i.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }));
  }

  /** Contraseña olvidada: usuario + código de un solo uso (del PC o del admin) + contraseña nueva. */
  function renderReset(msg = "") {
    const el = sheet("authSheet");
    el.innerHTML = `
      <div class="sheet-card auth-card">
        <div class="auth-brand"><span class="auth-logo">◆</span><div><b>CryptoTrading</b><div class="muted small">Bot de socios · simulado</div></div></div>
        <h2>Contraseña nueva</h2>
        <p class="muted small">Pide un código al administrador. Si eres el administrador, sácalo en el PC del bot con <span class="mono">node scripts\\reset-password.js tu-usuario</span>. Vale 24 h y una sola vez.</p>
        <label class="fld"><span>Usuario</span><input id="rUser" class="inp" autocapitalize="none" autocomplete="username" placeholder="tu usuario" /></label>
        <label class="fld"><span>Código</span><input id="rCode" class="inp mono" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="one-time-code" /></label>
        <label class="fld"><span>Contraseña nueva</span><input id="rPass" class="inp" type="password" autocomplete="new-password" placeholder="al menos 12 caracteres" /></label>
        <label class="fld"><span>Repite la contraseña</span><input id="rPass2" class="inp" type="password" autocomplete="new-password" /></label>
        <div class="auth-msg ${msg ? "show" : ""}" id="rMsg">${esc(msg)}</div>
        <button class="big-btn" id="rGo">Cambiar y entrar</button>
        <button class="link-btn" id="rBack">Volver a entrar</button>
      </div>`;
    show("authSheet");
    $("rBack").onclick = () => renderAuth("login");
    const go = async () => {
      const m = $("rMsg");
      const say = (t) => { m.textContent = t; m.classList.add("show"); };
      if ($("rPass").value !== $("rPass2").value) return say("Las contraseñas no coinciden.");
      $("rGo").disabled = true;
      try {
        const r = await api("POST", "/api/auth/reset", { username: $("rUser").value.trim(), code: $("rCode").value, password: $("rPass").value, device: device() }, { auth: false });
        if (!r.ok) return say(r.status === 404 ? "El bot del PC aún no tiene esta función: hay que actualizarlo." : (r.body.error || `Error ${r.status}`));
        saveCfg({ token: r.body.token, user: r.body.user.username });
        st.me = r.body;
        toast("Contraseña cambiada.");
        afterLogin();
      } catch (_) {
        say("No hay conexión con el PC del bot. Prueba en un momento.");
      } finally { $("rGo").disabled = false; }
    };
    $("rGo").onclick = go;
    el.querySelectorAll("input").forEach(i => i.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }));
  }

  function afterLogin() {
    const u = st.me && st.me.user;
    if (window.CTDesk) window.CTDesk.resetPc();
    renderUserChip();
    if (u && !u.setupDone) { st.wizard = { step: 0, wallet: (u.wallet && u.wallet.address) || "", capital: 200, profile: st.me.catalog.defaultProfile }; renderWizard(); return; }
    show(null);
  }

  // ---------------------------------------------------------------- asistente de bienvenida
  function wizardSteps() {
    const u = st.me.user;
    return u.legacy ? ["hola", "cartera", "perfil", "listo"] : ["hola", "cartera", "capital", "perfil", "listo"];
  }

  function renderWizard(msg = "") {
    const w = st.wizard, u = st.me.user, c = st.me.catalog;
    const steps = wizardSteps();
    const id = steps[w.step];
    const dots = steps.map((_, i) => `<i class="${i < w.step ? "done" : i === w.step ? "on" : ""}"></i>`).join("");
    let body = "";
    if (id === "hola") {
      body = `<h2>Hola, ${esc(u.username)}</h2>
        <p>Vamos a dejar tu bot listo en ${steps.length - 1} pasos.</p>
        <ul class="ticks">
          <li>Tu bot opera <b>solo con tu capital</b> y <b>tus reglas</b>.</li>
          <li>De momento <b>todo es simulado</b>: precios reales, dinero ficticio.</li>
          <li>Dejaremos tu cartera de Solana preparada para cuando paséis a real.</li>
        </ul>
        ${u.legacy ? `<p class="note">Te quedas con la simulación que ya estaba en marcha, sin perder nada.</p>` : ""}`;
    } else if (id === "cartera") {
      body = `<h2>Tu cartera de Solana</h2>
        <p>Crea una cartera <b>nueva y solo para el bot</b>. Así, el día que paséis a real, solo tendrás que enviarle fondos.</p>
        <ol class="steps-list">
          <li>Instala <b>Phantom</b> desde Google Play.</li>
          <li>Crea una cartera nueva. Apunta en papel sus palabras de recuperación y guárdalas.</li>
          <li>Pulsa en tu cuenta → <b>Copiar dirección</b> de Solana y pégala aquí.</li>
        </ol>
        <label class="fld"><span>Dirección pública de Solana</span><input id="wWallet" class="inp mono" value="${esc(w.wallet)}" placeholder="p. ej. 4Nd1mBQt…" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
        <div class="warn-box">Nunca pegues aquí tus palabras de recuperación ni tu clave privada. El bot solo necesita la dirección pública.</div>`;
    } else if (id === "capital") {
      const presets = c.capital.presets.map(v => `<button class="preset ${Number(w.capital) === v ? "on" : ""}" data-v="${v}">${nf0.format(v)} $</button>`).join("");
      body = `<h2>¿Con cuánto dinero ficticio empiezas?</h2>
        <p>Es dinero de mentira para probar la estrategia. Podrás reiniciarlo cuando quieras desde Ajustes.</p>
        <div class="presets">${presets}</div>
        <label class="fld"><span>Otra cantidad (de ${nf0.format(c.capital.min)} a ${nf0.format(c.capital.max)} $)</span><input id="wCapital" class="inp big mono" inputmode="decimal" value="${esc(w.capital)}" /></label>`;
    } else if (id === "perfil") {
      body = `<h2>¿Cuánto quieres arriesgar?</h2>
        <p>Elige un perfil. Podrás afinar cada regla después en Ajustes.</p>
        <div class="profiles">${profileCards(w.profile)}</div>`;
    } else {
      const p = c.profiles[w.profile];
      body = `<h2>Todo listo</h2>
        <div class="summary">
          <div><span>Usuario</span><b>${esc(u.username)}</b></div>
          ${u.legacy ? "" : `<div><span>Capital ficticio</span><b>${nf2.format(Number(w.capital))} $</b></div>`}
          <div><span>Perfil</span><b>${esc(p.label)}</b></div>
          <div><span>Cartera</span><b class="mono">${w.wallet ? esc(w.wallet.slice(0, 6) + "…" + w.wallet.slice(-4)) : "pendiente"}</b></div>
        </div>
        <p class="muted">Al pulsar el botón, tu bot empieza a buscar y comprar en simulado con tus reglas.</p>`;
    }
    const last = w.step === steps.length - 1;
    sheet("wizardSheet").innerHTML = `
      <div class="sheet-card wizard-card">
        <div class="wiz-top"><div class="wiz-dots">${dots}</div><button class="link-btn subtle" id="wOut">Salir</button></div>
        <div class="wiz-body">${body}</div>
        <div class="auth-msg ${msg ? "show" : ""}">${esc(msg)}</div>
        <div class="wiz-nav">
          ${w.step > 0 ? `<button class="ghost-btn" id="wBack">Atrás</button>` : "<span></span>"}
          ${id === "cartera" ? `<button class="link-btn" id="wLater">Más tarde</button>` : ""}
          <button class="big-btn" id="wNext">${last ? "Encender mi bot" : "Siguiente"}</button>
        </div>
      </div>`;
    show("wizardSheet");
    $("wOut").onclick = logout;
    if ($("wBack")) $("wBack").onclick = () => { collectWizard(); w.step--; renderWizard(); };
    if ($("wLater")) $("wLater").onclick = () => { w.wallet = ""; w.step++; renderWizard(); };
    sheet("wizardSheet").querySelectorAll(".preset").forEach(b => b.onclick = () => { w.capital = Number(b.dataset.v); renderWizard(); });
    sheet("wizardSheet").querySelectorAll(".profile-card").forEach(b => b.onclick = () => { w.profile = b.dataset.p; renderWizard(); });
    $("wNext").onclick = async () => {
      collectWizard();
      if (id === "cartera" && w.wallet && !isSolanaAddress(w.wallet)) return renderWizard("Esa dirección no parece de Solana. Cópiala otra vez desde Phantom.");
      if (id === "capital" && !(Number(w.capital) >= c.capital.min && Number(w.capital) <= c.capital.max)) return renderWizard(`Elige una cantidad entre ${nf0.format(c.capital.min)} y ${nf0.format(c.capital.max)} $.`);
      if (!last) { w.step++; renderWizard(); return; }
      $("wNext").disabled = true;
      try {
        const r = await api("POST", "/api/me/setup", { initialCapital: Number(w.capital), profile: w.profile, wallet: w.wallet || null });
        if (!r.ok) return renderWizard(r.body.error || `Error ${r.status}`);
        st.me = r.body;
        st.wizard = null;
        show(null);
        renderUserChip();
        toast("¡Tu bot está en marcha (simulado)!");
        if (window.CTDesk) window.CTDesk.resetPc();
      } catch (_) { renderWizard("No hay conexión con el PC del bot."); }
    };
  }

  function collectWizard() {
    const w = st.wizard;
    if ($("wWallet")) w.wallet = $("wWallet").value.trim();
    if ($("wCapital")) w.capital = Number(String($("wCapital").value).replace(/\./g, "").replace(",", ".")) || 0;
  }

  function profileCards(selected) {
    const c = st.me.catalog;
    const icon = { prudente: "🛡", medio: "⚖", arriesgado: "🚀" };
    return Object.entries(c.profiles).map(([k, p]) => {
      const v = p.values;
      return `<button class="profile-card ${selected === k ? "on" : ""}" data-p="${k}">
        <div class="pc-head"><span class="pc-icon">${icon[k] || "•"}</span><b>${esc(p.label)}</b></div>
        <div class="pc-help">${esc(p.help)}</div>
        <div class="pc-facts mono">${nf0.format(v.allocPct * 100)} % por compra · stop ${nf0.format(v.stopLossPct * 100)} % · tormenta al −${nf0.format(v.drawdownLimitPct * 100)} %</div>
      </button>`;
    }).join("");
  }

  // ---------------------------------------------------------------- pestaña Ajustes
  async function openAjustes() {
    if (st.me && st.me.operator && !st.me.legacyClaimed) {
      // El operador (clave del PC) crea su cuenta de administrador y se queda con la simulación actual.
      if (window.confirm("Crea tu cuenta de administrador: te quedas con la simulación que ya está en marcha y podrás invitar a los socios. ¿Seguimos?")) {
        try {
          const r = await api("POST", "/api/admin/invites", { legacy: true });
          if (r.ok) { renderAuth("register", "Elige tu usuario y contraseña de administrador.", r.body.code); return; }
          toast(r.body.error || `Error ${r.status}`);
        } catch (_) { toast("No hay conexión con el PC del bot."); }
      }
      return;
    }
    if (!st.me || !st.me.user) {
      if (st.health && st.health.accounts) { renderAuth("login", "Entra con tu usuario para ver tus ajustes."); return; }
      if (window.CTDesk) window.CTDesk.openRules();
      return;
    }
    try { const r = await api("GET", "/api/me"); if (r.ok) st.me = r.body; else if (r.status === 401) return sessionLost(); } catch (_) {}
    st.draft = currentValues();
    renderAjustes();
  }

  function renderAjustes() {
    const me = st.me, u = me.user, c = me.catalog;
    const d = st.draft;
    const dirty = c.settings.some(def => String(d[def.key]) !== String(currentValues()[def.key]));
    const prof = matchProfile(d);
    const tiersOn = !!(u.rules && u.rules.active && c.tiers);
    const tierKeys = tiersOn ? c.tiers.settings.map(x => x.key).filter(k => k !== "maxOpenPositions") : [];
    const groups = c.groups.map(g => {
      const defs = c.settings.filter(s => s.group === g.id && !tierKeys.includes(s.key));
      const note = tiersOn && c.settings.some(s => s.group === g.id && tierKeys.includes(s.key))
        ? `<p class="muted small">Con las reglas por niveles encendidas, el tamaño de compra, los filtros de entrada, el stop y el trailing se ajustan en <b>☰ Reglas</b>, uno por nivel.${g.id === "compras" ? " Aquí queda el total de compras abiertas a la vez." : ""}</p>` : "";
      if (!defs.length) return `<section class="set-group"><h3>${esc(g.label)}</h3>${note}</section>`;
      const rows = note + defs.map(def => {
        const v = d[def.key];
        if (def.kind === "hours") {
          return `<div class="set-row"><div class="set-top"><span class="set-label">${esc(def.label)}</span><b class="set-val mono">${esc(fmtSetting(def, v))}</b></div>
            <input class="inp mono" data-k="${def.key}" value="${esc(v || "")}" placeholder="vacío = 24 h · p. ej. 08:00-23:00" />
            <div class="set-help">${esc(def.help)}</div></div>`;
        }
        const changed = String(v) !== String(currentValues()[def.key]);
        return `<div class="set-row ${changed ? "changed" : ""}"><div class="set-top"><span class="set-label">${esc(def.label)}</span><b class="set-val mono" id="val_${def.key}">${esc(fmtSetting(def, v))}</b></div>
          <input type="range" class="slider" data-k="${def.key}" min="${def.min}" max="${def.max}" step="${def.step}" value="${v}" />
          <div class="set-range mono"><span>${esc(fmtSetting(def, def.min))}</span><span>${esc(fmtSetting(def, def.max))}</span></div>
          <div class="set-help">${esc(def.help)}</div></div>`;
      }).join("");
      return `<section class="set-group"><h3>${esc(g.label)}</h3>${rows}</section>`;
    }).join("");

    const wallet = u.wallet && u.wallet.address;
    const n = me.notify;
    const admin = u.role === "admin";
    sheet("ajustesSheet").innerHTML = `
      <div class="aj-wrap">
        <header class="aj-head">
          <div><div class="muted small">Ajustes de</div><h2>${esc(u.username)} ${admin ? `<span class="tag">admin</span>` : ""}</h2></div>
          <button class="ghost-btn" id="ajClose">Cerrar</button>
        </header>

        <section class="set-group">
          <h3>Perfil de riesgo <span class="tag ${prof ? "" : "amber"}">${prof ? esc(c.profiles[prof].label) : "A medida"}</span></h3>
          <div class="profiles">${profileCards(prof)}</div>
          <p class="muted small">Los cambios se aplican a las compras nuevas. Lo que ya está abierto sigue con las reglas con las que se compró.</p>
        </section>

        ${groups}

        <section class="set-group">
          <h3>Mi cartera de Solana</h3>
          ${wallet
            ? `<div class="wallet-box mono">${esc(wallet)}</div>
               <div class="row-btns"><button class="ghost-btn" id="ajCopyWallet">Copiar</button><a class="ghost-btn" href="https://solscan.io/account/${esc(wallet)}" target="_blank" rel="noopener">Ver en Solscan</a><button class="ghost-btn" id="ajEditWallet">Cambiar</button></div>`
            : `<p class="warn-box">Aún no has añadido la cartera del bot. Créala en Phantom y pega aquí su dirección pública.</p>
               <div class="row-btns"><button class="big-btn" id="ajEditWallet">Añadir cartera</button></div>`}
          <p class="muted small">Solo se guarda la dirección pública. Mientras todo sea simulado, el bot no la usa para operar.</p>
        </section>

        <section class="set-group">
          <h3>Avisos al móvil</h3>
          ${n && n.topic
            ? `<p class="small">Instala la app gratuita <b>ntfy</b> y suscríbete a tu canal. Te avisará cuando salte o termine tu modo tormenta y cuando se encienda o apague tu bot.</p>
               <div class="wallet-box mono">${esc(n.topic)}</div>
               <div class="row-btns"><button class="ghost-btn" id="ajCopyTopic">Copiar canal</button><a class="ghost-btn" href="ntfy://${esc(String(n.server || "").replace(/^https?:\/\//, ""))}/${esc(n.topic)}">Abrir en ntfy</a></div>`
            : `<p class="muted small">Los avisos no están activados en el PC.</p>`}
        </section>

        <section class="set-group">
          <h3>Simulación</h3>
          <p class="small">Empezaste con <b>${u.initialCapital != null ? nf2.format(u.initialCapital) + " $" : "el capital de siempre"}</b> ficticios. Reiniciar borra tus posiciones y operaciones simuladas (se guarda una copia en el PC) y vuelve a empezar.</p>
          <div class="row-btns"><input id="ajCapital" class="inp mono" inputmode="decimal" placeholder="nuevo capital, p. ej. 500" /><button class="ghost-btn danger" id="ajReset">Reiniciar simulación</button></div>
        </section>

        <section class="set-group">
          <h3>Impuestos (Renta) <span class="tag amber">simulado</span></h3>
          <p class="small">Lo que habría que declarar a Hacienda si tus operaciones fueran reales: cada compra y cada venta valoradas en euros, con ganancias y pérdidas por moneda listas para la Renta.</p>
          <div class="row-btns"><button class="big-btn" id="ajFiscal">Ver informe fiscal ${new Date().getFullYear()}</button></div>
        </section>

        <section class="set-group">
          <h3>Cuenta</h3>
          <div class="row-btns stack">
            <input id="ajPassOld" class="inp" type="password" placeholder="contraseña actual" autocomplete="current-password" />
            <input id="ajPassNew" class="inp" type="password" placeholder="nueva (al menos 12 caracteres)" autocomplete="new-password" />
            <button class="ghost-btn" id="ajPass">Cambiar contraseña</button>
          </div>
          <div class="row-btns"><button class="ghost-btn danger" id="ajLogout">Cerrar sesión</button></div>
        </section>

        ${admin ? `<section class="set-group">
          <h3>Socios <span class="tag">admin</span></h3>
          <div id="ajUsers" class="muted small">Cargando…</div>
          <div class="row-btns"><button class="big-btn" id="ajInvite">Crear invitación</button></div>
          <div id="ajInviteOut"></div>
        </section>` : ""}

        <p class="muted small aj-foot">Todo es simulado: no se mueve dinero real.</p>
      </div>
      <div class="save-bar ${dirty ? "show" : ""}">
        <button class="ghost-btn" id="ajUndo">Deshacer</button>
        <button class="big-btn" id="ajSave">Guardar cambios</button>
      </div>`;
    show("ajustesSheet");
    bindAjustes();
    if (admin) loadUsers();
  }

  function bindAjustes() {
    const sh = sheet("ajustesSheet");
    const c = st.me.catalog;
    $("ajClose").onclick = closeAjustes;
    sh.querySelectorAll(".profile-card").forEach(b => b.onclick = () => { st.draft = Object.assign({}, c.profiles[b.dataset.p].values); renderAjustes(); });
    sh.querySelectorAll(".slider").forEach(inp => {
      const def = c.settings.find(s => s.key === inp.dataset.k);
      inp.addEventListener("input", () => { st.draft[def.key] = Number(inp.value); $(`val_${def.key}`).textContent = fmtSetting(def, inp.value); });
      inp.addEventListener("change", () => { const y = window.scrollY, top = sh.scrollTop; renderAjustes(); sh.scrollTop = top; window.scrollTo(0, y); });
    });
    sh.querySelectorAll("input.inp[data-k]").forEach(inp => inp.addEventListener("change", () => { st.draft[inp.dataset.k] = inp.value.trim(); const top = sh.scrollTop; renderAjustes(); sh.scrollTop = top; }));
    $("ajFiscal").onclick = () => openFiscal(new Date().getFullYear());
    $("ajUndo").onclick = () => { st.draft = currentValues(); const top = sh.scrollTop; renderAjustes(); sh.scrollTop = top; };
    $("ajSave").onclick = async () => {
      $("ajSave").disabled = true;
      try {
        const r = await api("POST", "/api/me/settings", { settings: st.draft });
        if (!r.ok) { toast(r.body.error || `Error ${r.status}`); $("ajSave").disabled = false; return; }
        st.me = r.body;
        st.draft = currentValues();
        toast(r.body.changes && r.body.changes.length ? `Guardado: ${r.body.changes.length} cambio(s). Se aplican a las compras nuevas.` : "Sin cambios.");
        const top = sh.scrollTop; renderAjustes(); sh.scrollTop = top;
        if (window.CTDesk) window.CTDesk.resetPc();
      } catch (_) { toast("No hay conexión con el PC del bot."); $("ajSave").disabled = false; }
    };
    const copy = (text, ok) => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(ok), () => toast(text));
    if ($("ajCopyWallet")) $("ajCopyWallet").onclick = () => copy(st.me.user.wallet.address, "Dirección copiada.");
    if ($("ajCopyTopic")) $("ajCopyTopic").onclick = () => copy(st.me.notify.topic, "Canal copiado.");
    $("ajEditWallet").onclick = async () => {
      const addr = window.prompt("Pega la dirección pública de Solana de la cartera del bot (nunca las palabras de recuperación):", (st.me.user.wallet && st.me.user.wallet.address) || "");
      if (addr == null) return;
      if (addr.trim() && !isSolanaAddress(addr)) return toast("Esa dirección no parece de Solana.");
      const r = await api("POST", "/api/me/wallet", { address: addr.trim() || null });
      if (!r.ok) return toast(r.body.error || `Error ${r.status}`);
      st.me = r.body; renderAjustes(); toast("Cartera guardada.");
    };
    $("ajReset").onclick = async () => {
      const v = Number(String($("ajCapital").value).replace(/\./g, "").replace(",", "."));
      if (!(v >= c.capital.min && v <= c.capital.max)) return toast(`Escribe un capital entre ${nf0.format(c.capital.min)} y ${nf0.format(c.capital.max)} $.`);
      if (!window.confirm(`¿Reiniciar tu simulación con ${nf2.format(v)} $ ficticios? Se cerrará todo lo simulado y empezarás de cero.`)) return;
      const r = await api("POST", "/api/me/reset", { initialCapital: v });
      if (!r.ok) return toast(r.body.error || `Error ${r.status}`);
      st.me = r.body; renderAjustes(); toast("Simulación reiniciada.");
      if (window.CTDesk) window.CTDesk.resetPc();
    };
    $("ajPass").onclick = async () => {
      const r = await api("POST", "/api/me/password", { current: $("ajPassOld").value, next: $("ajPassNew").value, device: device() });
      if (!r.ok) return toast(r.body.error || `Error ${r.status}`);
      saveCfg({ token: r.body.token });
      toast("Contraseña cambiada. Se han cerrado tus otras sesiones.");
      $("ajPassOld").value = $("ajPassNew").value = "";
    };
    $("ajLogout").onclick = logout;
    if ($("ajInvite")) $("ajInvite").onclick = async () => {
      const r = await api("POST", "/api/admin/invites", {});
      if (!r.ok) return toast(r.body.error || `Error ${r.status}`);
      const msg = `Te invito al bot de CryptoTrading. Abre ${location.origin}${location.pathname} → «Tengo una invitación» y usa este código: ${r.body.code} (caduca en 7 días).`;
      $("ajInviteOut").innerHTML = `<div class="wallet-box mono big">${esc(r.body.code)}</div><div class="row-btns"><button class="ghost-btn" id="ajCopyInv">Copiar mensaje</button>${navigator.share ? `<button class="ghost-btn" id="ajShareInv">Compartir</button>` : ""}</div><p class="muted small">Se usa una sola vez y caduca en 7 días.</p>`;
      $("ajCopyInv").onclick = () => copy(msg, "Mensaje copiado.");
      if ($("ajShareInv")) $("ajShareInv").onclick = () => navigator.share({ text: msg }).catch(() => null);
    };
  }

  // ---------------------------------------------------------------- Reglas por niveles
  const TIER_INFO = {
    estricta: { tag: "Prioritaria · siempre encendida", help: "La regla principal. El bot la mira primero en cada búsqueda. Es la más exigente y la que mejor salió en el análisis nocturno, pero aún no está probada en vivo." },
    intermedia: { tag: "Segunda", help: "Solo se mira si la estricta no ha llenado los huecos. Busca monedas que ya han subido mucho en 6 h sin estar en mitad de un pico. Se afina en el análisis nocturno." },
    laxa: { tag: "Última", help: "Las reglas de antes, solo volumen y liquidez. Se mira la última, con compras pequeñas. En el último mes perdieron dinero: mejor encenderla solo para que el bot no esté parado." }
  };
  const TIER_GROUPS = [
    { label: "Compra", keys: ["allocPct", "maxOpenPositions"] },
    { label: "Cuándo compra", keys: ["minVolumeH1", "minLiquidityUsd", "minRise6hPct", "minRise1hPct", "maxTradeDensity60", "maxRise5mPct"] },
    { label: "Cuándo vende", keys: ["stopLossPct", "trailActivatePct", "trailRetracePct"] }
  ];
  const TIER_LABEL_OVERRIDE = { maxOpenPositions: "Compras abiertas de este nivel (máx.)", allocPct: "Tamaño de cada compra" };

  function savedRules() {
    const u = st.me && st.me.user;
    return u && u.rules ? JSON.parse(JSON.stringify(u.rules)) : null;
  }

  /** Resultado por nivel con las operaciones cerradas del estado (solo las reales de la simulación). */
  function tierStats() {
    const s = window.CTDesk && window.CTDesk.getState ? window.CTDesk.getState() : null;
    const out = {};
    for (const t of (s && s.trades) || []) {
      if (t.fictional) continue;
      const id = t.ruleId || "antes";
      const o = out[id] || (out[id] = { n: 0, win: 0, pnl: 0 });
      o.n += 1; if (Number(t.pnlNet) > 0) o.win += 1; o.pnl += Number(t.pnlNet) || 0;
    }
    const open = {};
    for (const p of (s && s.positions) || []) { const id = p.ruleId || "antes"; open[id] = (open[id] || 0) + 1; }
    return { closed: out, open };
  }

  async function openReglas() {
    if (!st.me || !st.me.user) {
      if (st.health && st.health.accounts) { renderAuth("login", "Entra con tu usuario para ver tus reglas."); return; }
      toast("Las reglas por niveles necesitan el bot del PC actualizado y entrar con tu usuario.");
      return;
    }
    try { const r = await api("GET", "/api/me"); if (r.ok) st.me = r.body; else if (r.status === 401) return sessionLost(); } catch (_) {}
    if (!st.me.user.rules || !st.me.catalog.tiers) { toast("El bot del PC aún no tiene las reglas por niveles: hay que instalar la nueva versión."); return; }
    st.rulesDraft = savedRules();
    renderReglas();
  }

  function renderReglas() {
    const c = st.me.catalog, d = st.rulesDraft, saved = savedRules();
    const dirty = JSON.stringify(d) !== JSON.stringify(saved);
    const stats = tierStats();
    const fmtUsd = (x) => `${x >= 0 ? "+" : ""}${nf2.format(x)} $`;
    const statLine = (id) => {
      const o = stats.closed[id], op = stats.open[id] || 0;
      if (!o && !op) return `<span class="muted">Sin compras todavía.</span>`;
      return `${o ? `${o.n} cerradas · ${o.win} ganadas · <b class="${o.pnl >= 0 ? "pos" : "neg"}">${fmtUsd(o.pnl)}</b>` : "0 cerradas"}${op ? ` · ${op} abierta${op > 1 ? "s" : ""}` : ""}`;
    };
    const cards = d.tiers.map((t, i) => {
      const info = TIER_INFO[t.id] || {};
      const fixed = t.id === "estricta";
      const groups = TIER_GROUPS.map(g => `<div class="tier-sub">${esc(g.label)}</div>` + g.keys.map(k => {
        const def = c.tiers.settings.find(x => x.key === k);
        if (!def) return "";
        const v = t[k];
        const changed = saved && String(v) !== String(saved.tiers[i][k]);
        const off = ["minRise6hPct", "minRise1hPct", "maxTradeDensity60", "maxRise5mPct"].includes(k) && !(Number(v) > 0);
        return `<div class="set-row ${changed ? "changed" : ""}"><div class="set-top"><span class="set-label">${esc(TIER_LABEL_OVERRIDE[k] || def.label)}</span><b class="set-val mono" id="tv_${t.id}_${k}">${off ? "no se mira" : esc(fmtSetting(def, v))}</b></div>
          <input type="range" class="slider" data-t="${i}" data-k="${k}" min="${def.min}" max="${def.max}" step="${def.step}" value="${v}" ${t.enabled ? "" : "disabled"} />
          <div class="set-help">${esc(def.help)}</div></div>`;
      }).join("")).join("");
      return `<section class="set-group tier ${t.enabled ? "" : "tier-off"}">
        <h3><span class="tier-n">${i + 1}</span> Regla ${esc(t.label)} <span class="tag ${fixed ? "" : "amber"}">${esc(info.tag || "")}</span>
          ${fixed ? "" : `<label class="sw"><input type="checkbox" data-en="${i}" ${t.enabled ? "checked" : ""} /><span></span><b>${t.enabled ? "Encendida" : "Apagada"}</b></label>`}</h3>
        <p class="small">${esc(info.help || "")}</p>
        <p class="small mono">${statLine(t.id)}</p>
        <details ${fixed || t.enabled ? "open" : ""}><summary>Valores de esta regla</summary>${groups}</details>
      </section>`;
    }).join("");
    const prev = stats.closed.antes;
    sheet("reglasSheet").innerHTML = `
      <div class="aj-wrap">
        <header class="aj-head">
          <div><div class="muted small">Reglas de compra de</div><h2>${esc(st.me.user.username)}</h2></div>
          <button class="ghost-btn" id="rgClose">Cerrar</button>
        </header>
        <section class="set-group">
          <h3>Reglas por niveles <label class="sw"><input type="checkbox" id="rgActive" ${d.active ? "checked" : ""} /><span></span><b>${d.active ? "Encendidas" : "Apagadas"}</b></label></h3>
          <p class="small">En cada búsqueda el bot mira primero la regla <b>estricta</b>. Si no encuentra nada o le quedan huecos, pasa a la <b>intermedia</b> y luego a la <b>laxa</b>, si están encendidas. Cada regla tiene su tamaño de compra, su tope de compras abiertas y su stop y trailing. Una compra conserva siempre las ventas de la regla que la abrió.</p>
          <p class="muted small">${d.active ? "" : "Apagadas: el bot compra como hasta ahora, con los valores de ⚙ Ajustes. Enciéndelas y guarda para usar los niveles. "}El total de compras abiertas a la vez se fija en ⚙ Ajustes (${esc(String((st.me.user.settings || {}).maxOpenPositions ?? "–"))}).${prev ? ` Compras de antes de los niveles: ${prev.n} cerradas, ${fmtUsd(prev.pnl)}.` : ""}</p>
        </section>
        <div class="${d.active ? "" : "tiers-off"}">${cards}</div>
        <p class="muted small aj-foot">Los cambios se aplican a las compras nuevas. Todo es simulado: no se mueve dinero real.</p>
      </div>
      <div class="save-bar ${dirty ? "show" : ""}">
        <button class="ghost-btn" id="rgUndo">Deshacer</button>
        <button class="big-btn" id="rgSave">Guardar reglas</button>
      </div>`;
    show("reglasSheet");
    bindReglas();
  }

  function bindReglas() {
    const sh = sheet("reglasSheet");
    const c = st.me.catalog;
    const rerender = () => { const top = sh.scrollTop; renderReglas(); sh.scrollTop = top; };
    $("rgClose").onclick = closeAjustes;
    $("rgActive").onchange = (e) => { st.rulesDraft.active = e.target.checked; rerender(); };
    sh.querySelectorAll("input[data-en]").forEach(inp => inp.onchange = () => { st.rulesDraft.tiers[Number(inp.dataset.en)].enabled = inp.checked; rerender(); });
    sh.querySelectorAll(".slider[data-t]").forEach(inp => {
      const t = st.rulesDraft.tiers[Number(inp.dataset.t)], k = inp.dataset.k;
      const def = c.tiers.settings.find(x => x.key === k);
      inp.addEventListener("input", () => {
        t[k] = Number(inp.value);
        const off = ["minRise6hPct", "minRise1hPct", "maxTradeDensity60", "maxRise5mPct"].includes(k) && !(t[k] > 0);
        $(`tv_${t.id}_${k}`).textContent = off ? "no se mira" : fmtSetting(def, inp.value);
      });
      inp.addEventListener("change", rerender);
    });
    $("rgUndo").onclick = () => { st.rulesDraft = savedRules(); rerender(); };
    $("rgSave").onclick = async () => {
      $("rgSave").disabled = true;
      try {
        const r = await api("POST", "/api/me/rules", { active: st.rulesDraft.active, tiers: st.rulesDraft.tiers });
        if (!r.ok) { toast(r.body.error || `Error ${r.status}`); $("rgSave").disabled = false; return; }
        st.me = r.body;
        st.rulesDraft = savedRules();
        toast(r.body.changes && r.body.changes.length ? `Reglas guardadas (${r.body.changes.length} cambio(s)). Se aplican a las compras nuevas.` : "Sin cambios.");
        rerender();
        if (window.CTDesk) window.CTDesk.resetPc();
      } catch (_) { toast("No hay conexión con el PC del bot."); $("rgSave").disabled = false; }
    };
  }

  function closeAjustes() {
    show(null);
    const view = document.body.classList.contains("view-log") ? "log" : "resumen";
    document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x.dataset.tab === view));
  }

  async function loadUsers() {
    try {
      const r = await api("GET", "/api/admin/users");
      if (!r.ok || !$("ajUsers")) return;
      $("ajUsers").innerHTML = `<div class="users">${r.body.users.map(u => `
        <div class="user-row"><b>${esc(u.username)}</b>${u.role === "admin" ? ` <span class="tag">admin</span>` : ""} <button class="ghost-btn small-btn" data-reset="${esc(u.username)}" title="Código de un solo uso para que ponga una contraseña nueva">🔑 Código</button>
          <span class="muted">${u.setupDone ? (u.desk ? `${nf2.format(u.desk.current)} $ · ${u.desk.open} abiertas${u.desk.storm ? " · ⛈" : ""}${u.desk.paused ? " · apagado" : ""}` : "") : "bienvenida pendiente"}${u.walletSet ? "" : " · sin cartera"}</span></div>`).join("") || "Aún no hay socios."}</div>`;
      $("ajUsers").querySelectorAll("[data-reset]").forEach(b => b.onclick = async () => {
        const name = b.dataset.reset;
        if (!window.confirm(`¿Crear un código para que ${name} ponga una contraseña nueva? Vale 24 h y una vez; el anterior deja de valer.`)) return;
        const rr = await api("POST", "/api/admin/reset-codes", { username: name });
        if (!rr.ok) return toast(rr.body.error || `Error ${rr.status}`);
        const msg = `Código para cambiar tu contraseña de CryptoTrading: ${rr.body.code} (usuario ${rr.body.username}, caduca en 24 h). En la web: Entrar → «Tengo un código para cambiar la contraseña».`;
        $("ajInviteOut").innerHTML = `<div class="muted small">Código para <b>${esc(rr.body.username)}</b>:</div><div class="wallet-box mono big">${esc(rr.body.code)}</div><div class="row-btns"><button class="ghost-btn" id="ajCopyReset">Copiar mensaje</button></div><p class="muted small">Se usa una sola vez y caduca en 24 h.</p>`;
        $("ajCopyReset").onclick = () => (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject()).then(() => toast("Mensaje copiado."), () => toast(msg));
      });
    } catch (_) {}
  }

  // ---------------------------------------------------------------- informe fiscal (Renta)
  const eur = (x) => `${nf2.format(Number(x) || 0)} €`;
  const signEur = (x) => `${Number(x) > 0 ? "+" : ""}${eur(x)}`;
  const cls = (x) => (Number(x) > 0 ? "pos" : Number(x) < 0 ? "neg" : "");
  const fdate = (iso) => (iso ? new Date(iso).toLocaleString("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–");

  async function openFiscal(year) {
    const sh = sheet("fiscalSheet");
    sh.innerHTML = `<div class="aj-wrap"><header class="aj-head"><div><div class="muted small">Informe fiscal</div><h2>Renta ${year}</h2></div><button class="ghost-btn" id="fsClose">Volver</button></header>
      <section class="set-group"><p class="muted">Calculando cada operación en euros… La primera vez tarda unos segundos porque descarga el precio del SOL de cada minuto.</p></section></div>`;
    show("fiscalSheet");
    $("fsClose").onclick = () => openAjustes();
    let r;
    try { r = await api("GET", `/api/fiscal?year=${year}`, null, { timeout: 90000 }); }
    catch (_) { r = { ok: false, status: 0, body: { error: "No hay conexión con el PC del bot." } }; }
    if (!$("fsClose")) return;
    if (r.status === 404) r.body.error = "El bot del PC aún no tiene el informe fiscal: hay que actualizarlo.";
    if (!r.ok) {
      sh.querySelector(".set-group").innerHTML = `<p class="warn-box">${esc(r.body.error || `Error ${r.status}`)}</p>`;
      return;
    }
    renderFiscal(r.body);
  }

  function renderFiscal(rep) {
    const s = rep.summary;
    const y = rep.year, now = new Date().getFullYear();
    const years = [now - 1, now].filter((v, i, a) => a.indexOf(v) === i);
    const rows = rep.renta.map(g => `
      <div class="fs-op"><div><b>${esc(g.moneda)}</b>${g.recompras ? ` <span class="tag amber" title="Pérdidas con recompra del mismo token en dos meses">${g.recompras} recompra${g.recompras > 1 ? "s" : ""}</span>` : ""}
        <div class="muted small">${g.operaciones} op. · transmisión ${eur(g.valorTransmision)} · adquisición ${eur(g.valorAdquisicion)}</div></div>
        <div class="num ${cls(g.resultado)}"><b>${signEur(g.resultado)}</b></div></div>`).join("");
    const ops = rep.operations.slice().reverse().map(o => `
      <div class="fs-op"><div><b>${esc(o.tipo)}</b> · ${esc(o.moneda)}${o.recompra ? ` <span class="tag amber">recompra</span>` : ""}<div class="muted small">${esc(fdate(o.fecha))} · SOL a ${nf2.format(o.solEur)} €</div></div>
        <div class="num"><span class="${cls(o.resultado)}">${signEur(o.resultado)}</span><div class="muted small">${eur(o.valorTransmision)} − ${eur(o.valorAdquisicion)}</div></div></div>`).join("");
    const hold = rep.holdings.map(h => `<div class="fs-op"><div><b>${esc(h.moneda)}</b><div class="muted small">${esc(String(h.cantidad).replace(".", ","))} unidades</div></div><div class="num">${eur(h.costeEur)}<div class="muted small">coste FIFO</div></div></div>`).join("");
    sheet("fiscalSheet").innerHTML = `
      <div class="aj-wrap">
        <header class="aj-head">
          <div><div class="muted small">Informe fiscal${rep.desk ? ` · ${esc(rep.desk)}` : ""}</div><h2>Renta ${y}</h2></div>
          <button class="ghost-btn" id="fsClose">Volver</button>
        </header>
        ${rep.simulated ? `<p class="warn-box">Simulación: son operaciones ficticias valoradas como si fueran reales, para practicar. No se presenta a Hacienda. Al pasar a dinero real se empieza de cero.</p>` : ""}
        <div class="seg mono fs-years">${years.map(v => `<button data-y="${v}" class="${v === y ? "on" : ""}">${v}</button>`).join("")}</div>

        <section class="set-group">
          <h3>Resultado del año</h3>
          <div class="fs-big mono ${cls(s.neto)}">${signEur(s.neto)}</div>
          <div class="fs-kpis">
            <div><span class="muted small">Ganancias</span><b class="pos">${signEur(s.ganancias)}</b></div>
            <div><span class="muted small">Pérdidas</span><b class="neg">${signEur(s.perdidas)}</b></div>
            <div><span class="muted small">Permutas</span><b>${nf0.format(s.transmisiones)}</b></div>
          </div>
          <p class="muted small">De ello, ${signEur(s.resultadoTokens)} por los tokens y ${signEur(s.resultadoSol)} por el SOL entregado al comprar. Va a la base del ahorro: las pérdidas restan de las ganancias del año.</p>
        </section>

        <section class="set-group">
          <h3>Para la Renta · casillas 1800 y siguientes</h3>
          ${rep.renta.length ? `${rows}<div class="fs-op fs-total"><div><b>Total</b><div class="muted small">transmisión ${eur(s.valorTransmision)} · adquisición ${eur(s.valorAdquisicion)}</div></div><div class="num ${cls(s.neto)}"><b>${signEur(s.neto)}</b></div></div>`
            : `<p class="muted">No hay operaciones en ${y}.</p>`}
          <p class="muted small">En Renta Web, una línea por moneda: denominación, tipo de contraprestación «Otra moneda virtual», valor de transmisión y valor de adquisición. Método FIFO; comisiones incluidas.</p>
          <div class="row-btns"><button class="ghost-btn" data-dl="renta">⇩ Resumen para la Renta (CSV)</button><button class="ghost-btn" data-dl="csv">⇩ Detalle de cada operación (CSV)</button><button class="ghost-btn" data-dl="full">⇩ JSON completo</button></div>
        </section>

        ${rep.warnings.length ? `<section class="set-group"><h3>Avisos</h3>${rep.warnings.map(w => `<p class="small warn-box">${esc(w)}</p>`).join("")}</section>` : ""}
        ${s.recompras ? `<section class="set-group"><h3>Recompras</h3><p class="small">${s.recompras} pérdida(s) de tokens que el bot volvió a comprar en menos de dos meses. Hacienda puede aplazar esas pérdidas hasta vender lo recomprado; aquí se cuentan, pero conviene revisarlas con el asesor.</p></section>` : ""}

        <section class="set-group">
          <h3>Últimas operaciones${rep.operationsTotal > rep.operations.length ? ` · ${rep.operations.length} de ${nf0.format(rep.operationsTotal)}` : ""}</h3>
          ${ops || `<p class="muted">Ninguna.</p>`}
        </section>

        <section class="set-group">
          <h3>Lo que queda en la wallet</h3>
          <p class="muted small">No tributa hasta que se vende o se cambia.</p>
          ${hold || `<p class="muted">Nada.</p>`}
        </section>

        <p class="muted small aj-foot">Precios: ${esc(rep.priceSource)}. Calculado el ${esc(fdate(rep.generatedAt))}. No sustituye a un asesor fiscal.</p>
      </div>`;
    const sh = sheet("fiscalSheet");
    $("fsClose").onclick = () => openAjustes();
    sh.querySelectorAll("[data-y]").forEach(b => b.onclick = () => openFiscal(Number(b.dataset.y)));
    sh.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => downloadFiscal(y, b.dataset.dl, b));
  }

  async function downloadFiscal(year, format, btn) {
    btn.disabled = true;
    try {
      const headers = {};
      if (cfg().token) headers.Authorization = `Bearer ${cfg().token}`;
      const res = await fetch(`${base()}/api/fiscal?year=${year}&format=${format}`, { headers, cache: "no-store" });
      if (!res.ok) { let e = {}; try { e = await res.json(); } catch (_) {} toast(e.error || `Error ${res.status}`); return; }
      const cd = res.headers.get("Content-Disposition") || "";
      const name = (/filename="([^"]+)"/.exec(cd) || [])[1] || `informe-fiscal-${year}.${format === "full" ? "json" : "csv"}`;
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    } catch (_) { toast("No hay conexión con el PC del bot."); }
    finally { btn.disabled = false; }
  }

  // ---------------------------------------------------------------- sesión
  async function logout() {
    try { await api("POST", "/api/auth/logout"); } catch (_) {}
    saveCfg({ token: "", user: "" });
    st.me = null;
    renderUserChip();
    if (window.CTDesk) window.CTDesk.resetPc();
    renderAuth("login");
  }

  function sessionLost() {
    if (!document.getElementById("authSheet").hidden) return;
    saveCfg({ token: "", user: "" });
    st.me = null;
    renderUserChip();
    renderAuth("login", "Tu sesión ha caducado. Vuelve a entrar.");
  }

  function renderUserChip() {
    const chip = $("userChip");
    if (!chip) return;
    const u = st.me && st.me.user;
    chip.hidden = !(st.me && (u || st.me.operator));
    chip.textContent = u ? `👤 ${u.username}` : "🔑 operador";
  }

  /** ¿Hay que esconder la foto pública (la del operador) cuando el PC no responde? */
  function blockFallback() {
    const u = st.me && st.me.user;
    return !!(u && !u.legacy);
  }

  async function boot() {
    // Espera a conocer la dirección del PC (la publica el propio PC en state/endpoint.json).
    for (let i = 0; i < 20 && !base(); i++) await new Promise(r => setTimeout(r, 500));
    if (!base()) { st.offline = true; return; }
    try {
      const h = await api("GET", "/api/health", null, { auth: false, timeout: 8000 });
      st.health = h.body;
    } catch (_) { st.offline = true; }
    if (!st.health || !st.health.accounts) return;   // PC con la versión antigua: todo como antes
    if (!cfg().token) { renderAuth("login"); return; }
    try {
      const r = await api("GET", "/api/me");
      if (r.status === 401) { sessionLost(); return; }
      if (r.ok) { st.me = r.body; afterLogin(); }
    } catch (_) {}
  }

  window.CTSocios = { openAjustes, openReglas, openFiscal, blockFallback, logout, sessionLost };
  window.addEventListener("DOMContentLoaded", () => {
    const b = $("btnAjustes");
    if (b) b.addEventListener("click", openAjustes);
    const rg = $("btnReglas");
    if (rg) rg.addEventListener("click", openReglas);
    document.querySelectorAll("[data-tab]").forEach(t => t.addEventListener("click", () => {
      const tab = t.dataset.tab;
      document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x === t));
      if (tab === "ajustes") { openAjustes(); return; }
      if (tab === "reglas") { openReglas(); return; }
      show(null);
      if (window.CTDesk) window.CTDesk.setView(tab);
    }));
    setTimeout(boot, 300);
  });
})();
