/**
 * CryptoTrading Autonomous Desk v2.1 - Full Telemetry & One-Click Log Build (2026-12-14)
 * Controlador principal de la PWA CryptoTrading Autonomous Desk v2.1
 */
(function () {
  "use strict";

  const APP_VERSION = "3.0.0";
  const STORAGE_GH_KEY = "cryptotrading_gh_config_v21";
  const STORAGE_GEMINI_KEY = "cryptotrading_gemini_key_v21";

  let currentState = null;
  let sourceMode = "INICIALIZANDO";
  let lastFetchMeta = null;
  let currency = "EUR";
  let autoSimTimer = null;
  const diagLogs = [];

  function pushDiag(step, detail) {
    diagLogs.push({
      ts: new Date().toISOString(),
      step,
      detail
    });
    if (diagLogs.length > 400) diagLogs.shift();
    updateDiagBox();
  }

  function fmtMoney(valEur) {
    const factor = currency === "USD" ? 1.08 : 1;
    const sym = currency === "USD" ? "$" : "€";
    const num = (Number(valEur) || 0) * factor;
    return `${num.toFixed(2).replace(".", ",")} ${sym}`;
  }

  function buildFullDiagnosticReport() {
    return {
      reportGeneratedAt: new Date().toISOString(),
      frontendVersion: APP_VERSION,
      locationHref: window.location.href,
      userAgent: navigator.userAgent,
      sourceMode,
      lastFetchMeta,
      state: currentState,
      workerTelemetry: (currentState && currentState.workerTelemetry) || null,
      diagLogs
    };
  }

  function updateDiagBox() {
    const box = document.getElementById("diagJsonBox");
    if (!box) return;
    box.value = JSON.stringify(buildFullDiagnosticReport(), null, 2);
  }

  function downloadFullLogFile() {
    const report = buildFullDiagnosticReport();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `cryptotrading-v${APP_VERSION}-full-log-${stamp}.json`;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback(`LOG completo descargado: ${filename}`);
    pushDiag("DOWNLOAD_FULL_LOG", { filename, bytes: blob.size });
  }

  // Todo texto que viene de fuera (nombres de token de DexScreener, logs del worker)
  // se escapa antes de insertarlo con innerHTML: un token puede llamarse "<img onerror=...>".
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtPrice(p) {
    const n = Number(p) || 0;
    if (n === 0) return "0";
    if (n >= 1) return n.toFixed(4);
    return n.toPrecision(4);
  }

  function renderPositions(s) {
    const body = document.getElementById("positionsTableBody");
    if (!body) return;
    const cfg = (s.meta && s.meta.config) || {};
    const sl = Number(cfg.stopLossPct || 0.08), trail = Number(cfg.trailRetracePct || 0.1);
    const fee = Number(cfg.feePct || 0.0035), slip = Number(cfg.slippagePct || 0.004);
    const rows = [...s.positions, ...s.fictionalPositions];
    document.getElementById("positionsSummary").textContent =
      `${s.positions.length} abiertas${s.fictionalPositions.length ? ` · ${s.fictionalPositions.length} ficticias (Bot 7)` : ""}`;
    body.innerHTML = rows.length ? rows.map(p => {
      const value = Number(p.qty) * Number(p.lastPrice) * (1 - slip) * (1 - fee);
      const pnl = value - Number(p.cost);
      const pct = Number(p.cost) > 0 ? (pnl / Number(p.cost)) * 100 : 0;
      const exitLvl = p.trailingActive
        ? `Trailing ${fmtPrice(p.highPrice * (1 - trail))}`
        : `Stop ${fmtPrice(p.entryPrice * (1 - sl))}`;
      const link = p.url && /^https:\/\//.test(p.url) ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.pair)}</a>` : esc(p.pair);
      return `
        <tr>
          <td>${esc((p.openedAt || "").slice(5, 16).replace("T", " "))}</td>
          <td>${link}</td>
          <td>${p.fictional ? "BOT7 FICTICIA" : "SIMULADA"}</td>
          <td>${fmtMoney(p.cost)}</td>
          <td>${fmtPrice(p.entryPrice)}</td>
          <td>${fmtPrice(p.lastPrice)}</td>
          <td>${fmtPrice(p.highPrice)}</td>
          <td class="${pnl >= 0 ? "pos" : "neg"}">${pnl >= 0 ? "+" : ""}${fmtMoney(pnl)} (${pct.toFixed(1).replace(".", ",")} %)</td>
          <td>${esc(exitLvl)}</td>
        </tr>`;
    }).join("") : `<tr><td colspan="9" class="muted">Sin posiciones abiertas.</td></tr>`;
  }

  function setFeedback(msg) {
    const el = document.getElementById("actionFeedback");
    if (el) el.textContent = msg;
  }

  function renderChart(state) {
    const canvas = document.getElementById("equityCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const curve = (state.equityCurve && state.equityCurve.length)
      ? state.equityCurve
      : [{ equity: state.capital.current, protectionFloor: state.capital.protectionFloor }];

    const values = curve.flatMap(p => [Number(p.equity || 200), Number(p.protectionFloor || 180)]);
    const minV = Math.min(...values) * 0.96;
    const maxV = Math.max(...values) * 1.04;
    const span = Math.max(1, maxV - minV);

    const padL = 64, padR = 20, padT = 20, padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const toX = (i) => curve.length === 1 ? padL + plotW / 2 : padL + (i / (curve.length - 1)) * plotW;
    const toY = (v) => padT + plotH - ((v - minV) / span) * plotH;

    // Ejes y etiquetas
    ctx.fillStyle = "#8b9bb4";
    ctx.font = "11px monospace";
    ctx.fillText(fmtMoney(maxV), 8, padT + 6);
    ctx.fillText(fmtMoney(minV), 8, padT + plotH);

    // Línea discontinua de suelo de protección
    ctx.save();
    ctx.strokeStyle = "#f59e0b";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = toX(idx);
      const y = toY(Number(pt.protectionFloor || state.capital.protectionFloor));
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (curve.length === 1) {
      const y = toY(Number(curve[0].protectionFloor || state.capital.protectionFloor));
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
    }
    ctx.stroke();
    ctx.restore();

    // Línea sólida de saldo
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = toX(idx);
      const y = toY(Number(pt.equity || state.capital.current));
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (curve.length === 1) {
      const y = toY(Number(curve[0].equity || state.capital.current));
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
    }
    ctx.stroke();
  }

  function renderState(rawState) {
    currentState = window.CryptoTradingEngine.ensureDefaults(rawState);
    const s = currentState;

    document.getElementById("sessionLabel").textContent = s.meta.sessionLabel;
    const stormBadge = document.getElementById("stormBadge");
    stormBadge.textContent = s.stormMode.active ? "TORMENTA: ON (BOT 7)" : "TORMENTA: OFF";
    stormBadge.className = s.stormMode.active ? "status-pill storm" : "status-pill";

    const sourceBadge = document.getElementById("sourceBadge");
    sourceBadge.textContent = `ORIGEN: ${sourceMode}`;

    document.getElementById("lastUpdateTime").textContent = (s.meta.updatedAt || new Date().toISOString()).slice(11, 19);
    document.getElementById("currentBalance").textContent = fmtMoney(s.capital.current);

    const pnlEl = document.getElementById("periodPnl");
    const sign = s.capital.totalPnlUsd >= 0 ? "+" : "";
    pnlEl.textContent = `${sign}${fmtMoney(s.capital.totalPnlUsd)} (${sign}${s.capital.totalPnlPct.toFixed(2).replace(".", ",")} %)`;
    pnlEl.className = `pnl-line mono ${s.capital.totalPnlUsd >= 0 ? "pos" : "neg"}`;

    document.getElementById("initialCapital").textContent = fmtMoney(s.capital.initial);
    document.getElementById("augmentedCapital").textContent = fmtMoney(s.capital.augmentedCapital);
    document.getElementById("protectionFloor").textContent = fmtMoney(s.capital.protectionFloor);

    document.getElementById("bot7StatusHeader").textContent = s.stormMode.active ? "BOT 7 ACTIVO" : "BOT 7 EN ESPERA";
    document.getElementById("kpiWinRate").textContent = `${Number(s.counters.winRate || 0).toFixed(1).replace(".", ",")} %`;
    document.getElementById("kpiWinLoss").textContent = `${s.counters.wins}G / ${s.counters.losses}P`;
    document.getElementById("kpiTrades").textContent = `${s.counters.closedTrades} / ${s.counters.openTrades}`;
    document.getElementById("kpiBot7Window").textContent = `Bot 7: ${s.stormMode.fictionalWins}/${s.stormMode.windowSize} (${Number(s.stormMode.fictionalWinRate || 0).toFixed(1).replace(".", ",")}%)`;
    document.getElementById("kpiPairs").textContent = `${s.counters.scannedPairs} / ${s.counters.filteredPairs}`;
    document.getElementById("kpiFees").textContent = fmtMoney(s.counters.feesUsd);
    document.getElementById("kpiSlippage").textContent = fmtMoney(s.counters.slippageUsd);

    // Log de agentes
    const agentFilter = document.getElementById("agentFilter").value;
    const query = (document.getElementById("logSearchInput").value || "").toLowerCase();
    const filteredLogs = s.logs.filter(item => {
      const matchAgent = agentFilter === "TODOS" || item.agent === agentFilter;
      const matchText = !query || JSON.stringify(item).toLowerCase().includes(query);
      return matchAgent && matchText;
    });
    document.getElementById("logCountLabel").textContent = `${filteredLogs.length} LÍNEAS`;
    const logList = document.getElementById("agentLogList");
    logList.innerHTML = filteredLogs.map(l => {
      const hhmmss = (l.timestamp || "").slice(11, 19) || "--:--:--";
      return `<div>[${esc(hhmmss)}] [${esc(l.agent)}] ${esc(l.message)}</div>`;
    }).join("");

    // Recap
    if (s.morningRecap) {
      document.getElementById("recapHeadline").textContent = s.morningRecap.headline || "Resumen";
      const ul = document.getElementById("recapHighlights");
      ul.innerHTML = (s.morningRecap.highlights || []).map(h => `<li>${esc(h)}</li>`).join("");
    }

    // Pipeline de bots
    const botsGrid = document.getElementById("botsGrid");
    botsGrid.innerHTML = s.agents.map(bot => `
      <div class="bot-card">
        <div class="bot-card-top">
          <span>${esc(bot.name)}</span>
          <span class="muted">${esc(bot.status)}</span>
        </div>
        <div class="bot-count mono">${esc(bot.count)}</div>
        <div class="bot-summary">${esc(bot.summary)}</div>
      </div>
    `).join("");

    // Tabla de operaciones
    document.getElementById("tradesTableSummary").textContent = `${s.trades.length} operaciones registradas`;
    const tbody = document.getElementById("tradesTableBody");
    tbody.innerHTML = s.trades.length
      ? s.trades.slice(0, 30).map(t => `
          <tr>
            <td>${esc((t.time || "").slice(5, 16).replace("T", " "))}</td>
            <td>${esc(t.pair)}</td>
            <td>${esc(t.mode)}</td>
            <td>${fmtMoney(t.entryAmount)}</td>
            <td>${fmtMoney(t.exitAmount)}</td>
            <td class="${Number(t.pnlNet) >= 0 ? "pos" : "neg"}">${Number(t.pnlNet) >= 0 ? "+" : ""}${fmtMoney(t.pnlNet)}</td>
            <td>${esc(t.reason)}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="7" class="muted">Sin operaciones registradas todavía. Pulsa "Arrancar worker" o usa los botones de simulación.</td></tr>`;

    renderPositions(s);
    renderChart(s);
    updateDiagBox();
    pushDiag("RENDER_DONE", { current: s.capital.current, stormActive: s.stormMode.active });
  }

  async function fetchRemoteLatestJson() {
    const nonce = Math.random().toString(36).slice(2, 7);
    const relUrl = `./state/latest.json?v=${Date.now()}&r=${nonce}`;
    pushDiag("FETCH_START", relUrl);
    try {
      const res = await fetch(relUrl, { cache: "no-store" });
      const text = await res.text();
      lastFetchMeta = {
        status: res.status,
        ok: res.ok,
        url: res.url,
        bytes: text.length,
        etag: res.headers.get("etag"),
        lastModified: res.headers.get("last-modified")
      };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = JSON.parse(text);
      sourceMode = "JSON_REMOTO_LIVE";
      renderState(parsed);
      pushDiag("FETCH_OK", {
        updatedAt: parsed.meta && parsed.meta.updatedAt,
        current: parsed.capital && parsed.capital.current,
        hasWorkerTelemetry: Boolean(parsed.workerTelemetry)
      });
      setFeedback(`Estado remoto cargado (HTTP ${res.status}, ${text.length} bytes).`);
    } catch (err) {
      sourceMode = "SIMULACION_LOCAL";
      pushDiag("FETCH_ERROR", String(err));
      if (!currentState) {
        renderState({});
      }
      setFeedback(`No se pudo leer latest.json remoto (${err.message}). Modo local activo.`);
    }
  }

  async function triggerGitHubWorker() {
    const repo = document.getElementById("ghRepoInput").value.trim();
    const workflow = document.getElementById("ghWorkflowInput").value.trim() || "worker-pipeline.yml";
    const token = document.getElementById("ghTokenInput").value.trim();
    if (!repo || !token) {
      setFeedback("Introduce usuario/repo y tu GitHub Fine-grained PAT antes de arrancar el worker.");
      return;
    }
    const url = `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`;
    pushDiag("GH_DISPATCH_START", { repo, workflow });
    setFeedback("Enviando orden workflow_dispatch a GitHub Actions...");
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Accept": "application/vnd.github+json",
          "Authorization": `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ ref: "main" })
      });
      const bodyText = await res.text();
      pushDiag("GH_DISPATCH_RESULT", { status: res.status, ok: res.ok, body: bodyText.slice(0, 300) });
      if (res.status === 204 || res.ok) {
        setFeedback("Worker lanzado en GitHub Actions (HTTP 204). Espera ~25s y pulsa Actualizar.");
      } else {
        setFeedback(`GitHub devolvió HTTP ${res.status}: ${bodyText || "revisa permisos Actions: Read and write"}`);
      }
    } catch (err) {
      pushDiag("GH_DISPATCH_ERROR", String(err));
      setFeedback(`Error de red llamando a GitHub Actions: ${err.message}`);
    }
  }

  function bindEvents() {
    document.getElementById("btnDownloadFullLog").addEventListener("click", downloadFullLogFile);
    document.getElementById("btnDownloadFullLog2").addEventListener("click", downloadFullLogFile);
    document.getElementById("btnRefresh").addEventListener("click", fetchRemoteLatestJson);
    document.getElementById("btnResetRemote").addEventListener("click", fetchRemoteLatestJson);

    document.getElementById("btnSimNormal").addEventListener("click", () => {
      sourceMode = "SIMULACION_LOCAL";
      const next = window.CryptoTradingEngine.simulateNormalCycle(currentState);
      pushDiag("SIM_STEP", { mode: "NORMAL", current: next.capital.current, stormActive: next.stormMode.active });
      renderState(next);
    });

    document.getElementById("btnSimStorm").addEventListener("click", () => {
      sourceMode = "SIMULACION_LOCAL";
      const next = window.CryptoTradingEngine.simulateStormDrop(currentState);
      pushDiag("SIM_STORM", { current: next.capital.current, floor: next.capital.protectionFloor });
      renderState(next);
    });

    document.getElementById("btnSimBot7").addEventListener("click", () => {
      sourceMode = "SIMULACION_LOCAL";
      const next = window.CryptoTradingEngine.simulateBot7FictionalTrade(currentState, true);
      pushDiag("SIM_BOT7", { wins: next.stormMode.fictionalWins, count: next.stormMode.fictionalCount });
      renderState(next);
    });

    document.getElementById("btnToggleAutoSim").addEventListener("click", (e) => {
      if (autoSimTimer) {
        clearInterval(autoSimTimer);
        autoSimTimer = null;
        e.target.textContent = "Auto-ciclo: OFF";
      } else {
        autoSimTimer = setInterval(() => {
          sourceMode = "SIMULACION_LOCAL";
          renderState(window.CryptoTradingEngine.simulateNormalCycle(currentState));
        }, 3500);
        e.target.textContent = "Auto-ciclo: ON";
      }
    });

    document.getElementById("btnSaveGhConfig").addEventListener("click", () => {
      const cfg = {
        repo: document.getElementById("ghRepoInput").value.trim(),
        workflow: document.getElementById("ghWorkflowInput").value.trim(),
        token: document.getElementById("ghTokenInput").value.trim()
      };
      localStorage.setItem(STORAGE_GH_KEY, JSON.stringify(cfg));
      setFeedback("Configuración de GitHub Actions guardada en este navegador.");
    });

    document.getElementById("btnTriggerWorker").addEventListener("click", triggerGitHubWorker);

    document.getElementById("btnApplyJson").addEventListener("click", () => {
      try {
        const parsed = JSON.parse(document.getElementById("diagJsonBox").value);
        const st = parsed.state ? parsed.state : parsed;
        sourceMode = "JSON_IMPORTADO";
        renderState(st);
        setFeedback("JSON aplicado manualmente a la pantalla.");
      } catch (err) {
        setFeedback(`JSON inválido: ${err.message}`);
      }
    });

    document.getElementById("btnCopyDiag").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById("diagJsonBox").value);
        setFeedback("Informe diagnóstico copiado al portapapeles.");
      } catch (_) {
        setFeedback("No se pudo copiar automáticamente; usa Descargar LOG completo (.json).");
      }
    });

    document.getElementById("btnAskMarketPulse").addEventListener("click", async () => {
      const key = document.getElementById("geminiApiKeyInput").value.trim();
      if (key) localStorage.setItem(STORAGE_GEMINI_KEY, key);
      const banner = document.getElementById("marketPulseBanner");
      const s = currentState;
      if (!key) {
        banner.textContent = `Pulso local v2.1: Saldo ${fmtMoney(s.capital.current)} | Cap. aumentado ${fmtMoney(s.capital.augmentedCapital)} | Suelo -10% ${fmtMoney(s.capital.protectionFloor)} | Tormenta: ${s.stormMode.active ? "ON" : "OFF"}.`;
        return;
      }
      banner.textContent = "Consultando resumen breve a Gemini...";
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `Resume en 2 frases en español el estado de este desk de trading: ${JSON.stringify(s.capital)} ${JSON.stringify(s.stormMode)}` }] }]
          })
        });
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || "Sin respuesta de Gemini.";
        banner.textContent = reply;
      } catch (err) {
        banner.textContent = `Error consultando Gemini: ${err.message}`;
      }
    });

    document.querySelectorAll("#currencySwitch .seg-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#currencySwitch .seg-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currency = btn.dataset.curr;
        if (currentState) renderState(currentState);
      });
    });

    document.getElementById("agentFilter").addEventListener("change", () => currentState && renderState(currentState));
    document.getElementById("logSearchInput").addEventListener("input", () => currentState && renderState(currentState));
  }

  function restoreSavedConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_GH_KEY);
      if (raw) {
        const cfg = JSON.parse(raw);
        if (cfg.repo) document.getElementById("ghRepoInput").value = cfg.repo;
        if (cfg.workflow) document.getElementById("ghWorkflowInput").value = cfg.workflow;
        if (cfg.token) document.getElementById("ghTokenInput").value = cfg.token;
      }
      const gKey = localStorage.getItem(STORAGE_GEMINI_KEY);
      if (gKey) document.getElementById("geminiApiKeyInput").value = gKey;
    } catch (_) {}
  }

  window.addEventListener("DOMContentLoaded", () => {
    restoreSavedConfig();
    bindEvents();
    fetchRemoteLatestJson();
  });
})();
