const SessionState = {
  token: null,
  operatorUser: null,
  readOnly: false,
  tradeFilter: "ALL",
  agentFilter: "ALL",
  searchQuery: "",
  latestState: null,
  config: {
    owner: "pgop83-cell",
    repo: "CryptoTrading",
    workflow: "worker-pipeline.yml",
    branch: "main"
  }
};

function fmtEur(n) {
  return Number(n || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function setBanner(msg) {
  document.getElementById("actionBanner").textContent = msg;
}

function syncSessionUI() {
  const chip = document.getElementById("sessionStatusChip");
  const badge = document.getElementById("repoBadge");
  badge.textContent = `${SessionState.config.owner}/${SessionState.config.repo}@${SessionState.config.branch}`;

  if (SessionState.token) {
    chip.className = "chip chip-unlocked";
    chip.textContent = "🔓 Conectado (en memoria)";
  } else if (SessionState.readOnly) {
    chip.className = "chip chip-readonly";
    chip.textContent = "👁️ Solo lectura";
  } else {
    chip.className = "chip chip-locked";
    chip.textContent = "🔒 Bloqueado";
  }
}

function openVaultModal(tab = "unlock") {
  const meta = VaultEngine.getStoredMeta();
  if (meta?.config) {
    SessionState.config = { ...SessionState.config, ...meta.config };
  }
  document.getElementById("cfgOwner").value = SessionState.config.owner;
  document.getElementById("cfgRepo").value = SessionState.config.repo;
  document.getElementById("cfgWorkflow").value = SessionState.config.workflow;
  document.getElementById("cfgBranch").value = SessionState.config.branch;
  if (meta?.operatorUser) {
    document.getElementById("unlockUser").value = meta.operatorUser;
    document.getElementById("setupUser").value = meta.operatorUser;
  }

  switchVaultTab(!VaultEngine.hasStoredVault() ? "setup" : tab);
  document.getElementById("vaultModal").classList.remove("hidden");
  syncSessionUI();
}

function closeVaultModal() {
  document.getElementById("vaultModal").classList.add("hidden");
}

function switchVaultTab(tab) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.vaultTab === tab));
  document.getElementById("vaultTabUnlock").classList.toggle("active", tab === "unlock");
  document.getElementById("vaultTabSetup").classList.toggle("active", tab === "setup");
}

function lockSession() {
  SessionState.token = null;
  SessionState.readOnly = false;
  document.getElementById("unlockPass").value = "";
  syncSessionUI();
  setBanner("Sesión bloqueada y token borrado de memoria.");
  openVaultModal("unlock");
}

function renderLogs(logs) {
  const container = document.getElementById("agentsLogList");
  const list = Array.isArray(logs) ? logs : [];
  const filtered = list.filter((item) => {
    const agOk = SessionState.agentFilter === "ALL" || (item.agent || "").toUpperCase() === SessionState.agentFilter;
    const q = SessionState.searchQuery.trim().toLowerCase();
    const qOk = !q || `${item.agent || ""} ${item.message || ""} ${item.time || ""}`.toLowerCase().includes(q);
    return agOk && qOk;
  });

  document.getElementById("logLineCount").textContent = `${filtered.length} LÍNEAS`;

  if (!filtered.length) {
    container.innerHTML = `<div class="muted center" style="padding:14px;">Sin líneas que coincidan con el filtro.</div>`;
    return;
  }

  container.innerHTML = filtered.map((item) => `
    <div class="log-entry">
      <div class="log-meta"><strong>${item.agent || "LOGGER"}</strong> · ${item.time || "—"}</div>
      <div>${item.message || ""}</div>
    </div>
  `).join("");
}

function renderTrades(trades) {
  const tbody = document.getElementById("tradesTableBody");
  const list = Array.isArray(trades) ? trades : [];
  const filtered = list.filter((t) => {
    if (SessionState.tradeFilter === "WIN") return Number(t.net_eur || 0) > 0;
    if (SessionState.tradeFilter === "LOSS") return Number(t.net_eur || 0) < 0;
    if (SessionState.tradeFilter === "OPEN") return (t.status || "").toUpperCase() === "OPEN";
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="muted center">Sin operaciones en este filtro.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((t) => {
    const net = Number(t.net_eur || 0);
    const cls = net > 0 ? "pos" : net < 0 ? "neg" : "";
    return `
      <tr>
        <td class="mono">${t.id || "—"}</td>
        <td class="mono">${t.symbol || "—"}</td>
        <td>${t.side || "LONG"}</td>
        <td>${fmtEur(t.size_eur)} €</td>
        <td class="${cls}"><strong>${net >= 0 ? "+" : ""}${fmtEur(net)} €</strong></td>
        <td class="${cls}">${Number(t.pnl_pct || 0) >= 0 ? "+" : ""}${Number(t.pnl_pct || 0).toFixed(2)}%</td>
        <td class="amber">${fmtEur(t.costs_eur)} €</td>
        <td>${t.status || "CLOSED"}</td>
        <td>${t.reason || "Simulación PAPER"}</td>
      </tr>
    `;
  }).join("");
}

function renderState(st, runs = []) {
  if (!st) return;
  SessionState.latestState = st;

  const cap = Number(st.capital_total ?? 200);
  const pnl = Number(st.pnl_eur ?? 0);
  const pnlPct = Number(st.pnl_pct ?? 0);
  const play = Number(st.play_capital ?? 120);
  const reserve = Number(st.reserve_capital ?? 80);
  const peak = Number(st.peak_capital ?? cap);

  document.getElementById("kpiBalance").innerHTML = `${fmtEur(cap)} <small>EUR</small>`;
  const pnlBox = document.getElementById("kpiPnlBox");
  pnlBox.textContent = `${pnl >= 0 ? "▲" : "▼"} ${pnl >= 0 ? "+" : ""}${fmtEur(pnl)} EUR · ${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)} %`;
  document.getElementById("kpiPlayReserve").textContent = `${fmtEur(play)} / ${fmtEur(reserve)} EUR`;
  document.getElementById("kpiPeak").textContent = `200,00 / ${fmtEur(peak)} EUR`;
  document.getElementById("runMetaBadge").textContent = `RUN #${st.run_id || "—"} · CICLO ${st.cycle ?? 0}`;

  const wr = Number(st.win_rate ?? 0);
  document.getElementById("kpiWinRate").textContent = `${wr.toFixed(1)} %`;
  const closed = Number(st.trades_closed ?? 0);
  const openCount = Array.isArray(st.positions) ? st.positions.length : 0;
  document.getElementById("kpiClosedOpen").textContent = `${closed} cerradas · ${openCount} abiertas`;

  document.getElementById("cntScanned").textContent = st.pairs_scanned ?? 0;
  document.getElementById("cntPassed").textContent = st.pairs_passed ?? 0;
  document.getElementById("cntClosed").textContent = closed;
  document.getElementById("cntWinLoss").innerHTML = `<span class="pos">${st.wins ?? 0}</span> / <span class="neg">${st.losses ?? 0}</span>`;
  document.getElementById("cntFees").textContent = `${fmtEur(st.fees_eur)} EUR`;
  document.getElementById("cntSlippage").textContent = `${fmtEur(st.slippage_eur)} EUR`;

  const sen = st.sentinel || {};
  document.getElementById("sentinelStateLabel").textContent = `ESTADO: ${sen.state || "VIGILANCIA PREVENTIVA"}`;
  document.getElementById("sentinelTrades").textContent = `${sen.shadow_trades ?? 0} / 4 mín`;
  document.getElementById("sentinelWinRate").textContent = `${Number(sen.shadow_win_rate ?? 0).toFixed(1)} %`;
  document.getElementById("sentinelPnl").textContent = `${Number(sen.shadow_pnl_eur ?? 0) >= 0 ? "+" : ""}${fmtEur(sen.shadow_pnl_eur)} EUR`;
  document.getElementById("sentinelStability").textContent = `${sen.stability_index ?? 0} / 100`;

  const stages = st.stages || {};
  document.getElementById("agScout").textContent = stages.scout || "OK";
  document.getElementById("agFilter").textContent = stages.filter || "OK";
  document.getElementById("agAnalyst").textContent = stages.analyst || "OK";
  document.getElementById("agRisk").textContent = stages.risk || "OK";
  document.getElementById("agExecutor").textContent = stages.executor || "OK";
  document.getElementById("agLogger").textContent = stages.logger || "OK";
  document.getElementById("agSentinel").textContent = stages.sentinel || "OK";

  const curve = Array.isArray(st.equity_curve) ? st.equity_curve : [];
  document.getElementById("equityCurveBox").innerHTML = curve.map((pt) => `
    <div class="curve-point"><span>${pt.label || "Punto"}</span><strong>${fmtEur(pt.value)} EUR</strong></div>
  `).join("");

  document.getElementById("audDrawdown").textContent = `${Number(st.max_drawdown_pct ?? 0).toFixed(2)} %`;
  document.getElementById("audPf").textContent = Number(st.profit_factor ?? 0).toFixed(2);
  document.getElementById("audBestWorst").textContent = `+${fmtEur(st.best_trade_eur)} / ${fmtEur(st.worst_trade_eur)} €`;
  document.getElementById("audCosts").textContent = `${fmtEur(Number(st.fees_eur || 0) + Number(st.slippage_eur || 0))} EUR`;

  renderTrades(st.trades || []);

  const combinedLogs = [...(st.agents_log || [])];
  if (runs.length) {
    runs.forEach((r) => {
      combinedLogs.unshift({
        time: new Date(r.updated_at || r.created_at).toLocaleTimeString("es-ES"),
        agent: "LOGGER",
        message: `GitHub Action #${r.run_number}: ${r.name} · estado=${r.status} · conclusión=${r.conclusion || "en curso"}`
      });
    });
  }
  renderLogs(combinedLogs);

  document.getElementById("lastUpdateLabel").textContent = st.timestamp
    ? `ACTUALIZADO: ${new Date(st.timestamp).toLocaleTimeString("es-ES")}`
    : "ACTUALIZADO";
}

document.addEventListener("DOMContentLoaded", async () => {
  const meta = VaultEngine.getStoredMeta();
  if (meta?.config) SessionState.config = { ...SessionState.config, ...meta.config };
  syncSessionUI();

  try {
    const localSt = await GitHubWorkerClient.readLatestState({
      token: null,
      owner: SessionState.config.owner,
      repo: SessionState.config.repo,
      branch: SessionState.config.branch
    }).catch(() => null);
    if (localSt) renderState(localSt);
  } catch {}

  openVaultModal("unlock");

  document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => switchVaultTab(b.dataset.vaultTab)));

  document.getElementById("unlockForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("unlockStatus");
    try {
      const u = await VaultEngine.unlockVault(
        document.getElementById("unlockUser").value,
        document.getElementById("unlockPass").value
      );
      SessionState.token = u.token;
      SessionState.operatorUser = u.operatorUser;
      SessionState.readOnly = false;
      SessionState.config = { ...SessionState.config, ...u.config };
      statusEl.textContent = "";
      closeVaultModal();
      syncSessionUI();
      setBanner("Bóveda desbloqueada. Pulsa 'Leer Estado y Logs' para ver el último ciclo del worker.");
    } catch (err) {
      statusEl.textContent = err.message;
    }
  });

  document.getElementById("btnReadOnlyMode").addEventListener("click", () => {
    SessionState.token = null;
    SessionState.readOnly = true;
    closeVaultModal();
    syncSessionUI();
    setBanner("Modo Solo Lectura activo. Para arrancar o parar el worker, abre Conexión / Bóveda.");
  });

  document.getElementById("setupVaultForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("setupStatus");
    const cfg = {
      owner: document.getElementById("cfgOwner").value,
      repo: document.getElementById("cfgRepo").value,
      workflow: document.getElementById("cfgWorkflow").value,
      branch: document.getElementById("cfgBranch").value
    };
    const token = document.getElementById("cfgToken").value.trim();
    const pass = document.getElementById("setupPass").value;
    const user = document.getElementById("setupUser").value || "operador";

    try {
      if (pass && pass.length >= 8) {
        await VaultEngine.saveEncryptedVault({ operatorUser: user, passphrase: pass, token, config: cfg });
        setBanner("Bóveda cifrada guardada en este navegador y desbloqueada en memoria.");
      } else {
        setBanner("Token cargado solo en esta sesión (no guardado en disco).");
      }
      SessionState.token = token;
      SessionState.operatorUser = user;
      SessionState.readOnly = false;
      SessionState.config = cfg;
      document.getElementById("cfgToken").value = "";
      document.getElementById("setupPass").value = "";
      statusEl.textContent = "";
      closeVaultModal();
      syncSessionUI();
    } catch (err) {
      statusEl.textContent = err.message;
    }
  });

  document.getElementById("btnSessionOnly").addEventListener("click", () => {
    const token = document.getElementById("cfgToken").value.trim();
    if (!token) {
      document.getElementById("setupStatus").textContent = "Pega primero tu token github_pat_...";
      return;
    }
    SessionState.token = token;
    SessionState.readOnly = false;
    SessionState.config = {
      owner: document.getElementById("cfgOwner").value,
      repo: document.getElementById("cfgRepo").value,
      workflow: document.getElementById("cfgWorkflow").value,
      branch: document.getElementById("cfgBranch").value
    };
    document.getElementById("cfgToken").value = "";
    closeVaultModal();
    syncSessionUI();
    setBanner("Token activo solo en esta pestaña (no se guardará en el navegador).");
  });

  document.getElementById("btnClearVault").addEventListener("click", () => {
    VaultEngine.wipeStoredVault();
    SessionState.token = null;
    syncSessionUI();
    document.getElementById("setupStatus").textContent = "Bóveda local eliminada de este navegador.";
  });

  document.getElementById("btnOpenVault").addEventListener("click", () => openVaultModal("unlock"));
  document.getElementById("btnLockVault").addEventListener("click", lockSession);

  document.getElementById("btnStartWorker").addEventListener("click", async () => {
    const cycles = document.getElementById("cycleCountSelect").value;
    try {
      await GitHubWorkerClient.dispatchWorkflow({
        token: SessionState.token,
        ...SessionState.config,
        cycles,
        mode: "PAPER"
      });
      setBanner(`Worker disparado en GitHub Actions (${cycles} ciclo(s), modo PAPER). Espera ~20s y pulsa 'Leer Estado y Logs'.`);
    } catch (err) {
      setBanner(err.message);
    }
  });

  document.getElementById("btnStopWorker").addEventListener("click", async () => {
    try {
      const r = await GitHubWorkerClient.cancelActiveRuns({
        token: SessionState.token,
        ...SessionState.config
      });
      setBanner(`Runs activos: ${r.totalActive} · Cancelados: ${r.cancelled}.`);
    } catch (err) {
      setBanner(err.message);
    }
  });

  document.getElementById("btnRefreshState").addEventListener("click", async () => {
    try {
      const [st, runs] = await Promise.all([
        GitHubWorkerClient.readLatestState({ token: SessionState.token, ...SessionState.config }),
        SessionState.token ? GitHubWorkerClient.fetchRecentRuns({ token: SessionState.token, ...SessionState.config }) : Promise.resolve([])
      ]);
      renderState(st, runs);
      setBanner(`Estado y log actualizados desde ${SessionState.config.owner}/${SessionState.config.repo} (Run #${st.run_id || "—"}).`);
    } catch (err) {
      setBanner(err.message);
    }
  });

  document.getElementById("btnExportJson").addEventListener("click", () => {
    const data = JSON.stringify(SessionState.latestState || {}, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cryptotrading-fase8-state-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.querySelectorAll(".f-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".f-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      SessionState.tradeFilter = b.dataset.filter;
      renderTrades(SessionState.latestState?.trades || []);
    });
  });

  document.querySelectorAll(".af-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".af-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      SessionState.agentFilter = b.dataset.agent;
      renderLogs(SessionState.latestState?.agents_log || []);
    });
  });

  document.getElementById("logSearchInput").addEventListener("input", (e) => {
    SessionState.searchQuery = e.target.value;
    renderLogs(SessionState.latestState?.agents_log || []);
  });
});
