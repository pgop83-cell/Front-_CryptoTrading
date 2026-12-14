const SessionState = {
  token: null,
  operatorUser: null,
  readOnly: false,
  config: {
    owner: "pgop83-cell",
    repo: "CryptoTrading",
    workflow: "worker-pipeline.yml",
    branch: "main"
  }
};

function logConsole(msg, level = "INFO") {
  const el = document.getElementById("eventConsole");
  const stamp = new Date().toLocaleTimeString("es-ES");
  el.textContent += `[${stamp}] [${level}] ${msg}\n`;
  el.scrollTop = el.scrollHeight;
}

function setBanner(text) {
  document.getElementById("actionBanner").textContent = text;
}

function syncSessionUI() {
  const badge = document.getElementById("vaultStateBadge");
  const sub = document.getElementById("sessionIndicator");
  const target = document.getElementById("repoTargetLabel");

  target.textContent = `${SessionState.config.owner}/${SessionState.config.repo} @ ${SessionState.config.branch}`;

  if (SessionState.token) {
    badge.className = "pill pill-unlocked";
    badge.textContent = "🔓 Bóveda desbloqueada";
    sub.textContent = `Operador: ${SessionState.operatorUser || "activo"} • Control remoto habilitado`;
  } else if (SessionState.readOnly) {
    badge.className = "pill pill-readonly";
    badge.textContent = "👁️ Modo lectura / local";
    sub.textContent = "Sin token en memoria • Solo lectura de estado";
  } else {
    badge.className = "pill pill-locked";
    badge.textContent = "🔒 Bóveda bloqueada";
    sub.textContent = "Sesión: Bloqueada";
  }
}

function openVaultModal(defaultTab = "unlock") {
  const meta = VaultEngine.getStoredMeta();
  if (meta?.config) {
    SessionState.config = { ...SessionState.config, ...meta.config };
    document.getElementById("cfgOwner").value = SessionState.config.owner;
    document.getElementById("cfgRepo").value = SessionState.config.repo;
    document.getElementById("cfgWorkflow").value = SessionState.config.workflow;
    document.getElementById("cfgBranch").value = SessionState.config.branch;
  }
  if (meta?.operatorUser) {
    document.getElementById("unlockUser").value = meta.operatorUser;
    document.getElementById("setupUser").value = meta.operatorUser;
  }

  const chosenTab = !VaultEngine.hasStoredVault() ? "setup" : defaultTab;
  switchVaultTab(chosenTab);
  document.getElementById("vaultModal").classList.remove("hidden");
  syncSessionUI();
}

function closeVaultModal() {
  document.getElementById("vaultModal").classList.add("hidden");
}

function switchVaultTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.vaultTab === tabName);
  });
  document.getElementById("vaultTabUnlock").classList.toggle("active", tabName === "unlock");
  document.getElementById("vaultTabSetup").classList.toggle("active", tabName === "setup");
}

function lockVault() {
  SessionState.token = null;
  SessionState.readOnly = false;
  document.getElementById("unlockPass").value = "";
  syncSessionUI();
  logConsole("Token limpiado de memoria y bóveda bloqueada.", "WARN");
  openVaultModal("unlock");
}

function renderWorkerState(state) {
  if (!state) return;
  const cap = Number(state.capital_total ?? 1000);
  const pnl = Number(state.pnl_eur ?? 0);
  const pnlPct = Number(state.pnl_pct ?? 0);
  const playCap = Number(state.play_capital ?? 600);
  const reserveCap = Number(state.reserve_capital ?? 400);

  document.getElementById("kpiCapital").textContent = `${cap.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  document.getElementById("kpiPnl").textContent = `PnL: ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} € (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%)`;
  document.getElementById("kpiPlayCapital").textContent = `${playCap.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  document.getElementById("kpiReserveCapital").textContent = `Reserva / Cortafuegos: ${reserveCap.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

  const storm = state.storm_firewall || {};
  document.getElementById("kpiStorm").textContent = storm.active ? "TORMENTA ACTIVA" : "CALMA";
  document.getElementById("kpiRiskMsg").textContent = storm.reason || "Cortafuegos nominal";

  document.getElementById("kpiLastRun").textContent = state.timestamp ? new Date(state.timestamp).toLocaleString("es-ES") : "—";
  document.getElementById("kpiRunId").textContent = `Run ID: ${state.run_id || "—"} • Modo: ${state.mode || "PAPER"}`;

  const stages = state.stages || {};
  document.getElementById("stageScout").textContent = stages.scout || "OK";
  document.getElementById("stageFilter").textContent = stages.filter || "OK";
  document.getElementById("stageRisk").textContent = stages.risk || "OK";
  document.getElementById("stageExecutor").textContent = stages.executor || "OK";

  const tbody = document.getElementById("positionsTableBody");
  const positions = Array.isArray(state.positions) ? state.positions : [];
  if (!positions.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted center">Sin posiciones abiertas en state/latest.json</td></tr>`;
  } else {
    tbody.innerHTML = positions.map((p) => `
      <tr>
        <td class="mono">${p.symbol || "—"}</td>
        <td>${p.side || "LONG"}</td>
        <td>${Number(p.size_eur || 0).toFixed(2)} €</td>
        <td>${Number(p.entry_price || 0).toFixed(2)}</td>
        <td>${p.status || "OPEN"}</td>
      </tr>
    `).join("");
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  const meta = VaultEngine.getStoredMeta();
  if (meta?.config) SessionState.config = { ...SessionState.config, ...meta.config };
  syncSessionUI();
  openVaultModal("unlock");

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchVaultTab(btn.dataset.vaultTab));
  });

  document.getElementById("unlockForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("unlockStatus");
    const user = document.getElementById("unlockUser").value;
    const pass = document.getElementById("unlockPass").value;
    try {
      const unlocked = await VaultEngine.unlockVault(user, pass);
      SessionState.token = unlocked.token;
      SessionState.operatorUser = unlocked.operatorUser;
      SessionState.readOnly = false;
      SessionState.config = { ...SessionState.config, ...unlocked.config };
      statusEl.textContent = "";
      closeVaultModal();
      syncSessionUI();
      logConsole(`Bóveda desbloqueada para ${SessionState.operatorUser}.`, "OK");
      setBanner("Bóveda desbloqueada en memoria. Ya puedes arrancar/parar el worker o leer su estado.");
    } catch (err) {
      statusEl.textContent = err.message;
      logConsole(err.message, "ERROR");
    }
  });

  document.getElementById("btnReadOnlyMode").addEventListener("click", async () => {
    SessionState.token = null;
    SessionState.readOnly = true;
    closeVaultModal();
    syncSessionUI();
    logConsole("Entrando en Modo Local / Lectura sin Token.", "INFO");
    setBanner("Modo Local / Lectura activo (sin token en memoria).");
    try {
      const st = await GitHubWorkerClient.readLatestState({ token: null, ...SessionState.config });
      renderWorkerState(st);
    } catch (err) {
      logConsole(err.message, "WARN");
    }
  });

  document.getElementById("setupVaultForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById("setupStatus");
    const operatorUser = document.getElementById("setupUser").value;
    const passphrase = document.getElementById("setupPass").value;
    const token = document.getElementById("cfgToken").value;
    const config = {
      owner: document.getElementById("cfgOwner").value,
      repo: document.getElementById("cfgRepo").value,
      workflow: document.getElementById("cfgWorkflow").value,
      branch: document.getElementById("cfgBranch").value
    };

    try {
      await VaultEngine.saveEncryptedVault({ operatorUser, passphrase, token, config });
      SessionState.token = token.trim();
      SessionState.operatorUser = operatorUser.trim();
      SessionState.readOnly = false;
      SessionState.config = config;
      document.getElementById("cfgToken").value = "";
      document.getElementById("setupPass").value = "";
      statusEl.textContent = "";
      closeVaultModal();
      syncSessionUI();
      logConsole("Bóveda cifrada con PBKDF2 + AES-256-GCM y guardada en localStorage.", "OK");
      setBanner("Bóveda guardada y desbloqueada en memoria.");
    } catch (err) {
      statusEl.textContent = err.message;
      logConsole(err.message, "ERROR");
    }
  });

  document.getElementById("btnClearVault").addEventListener("click", () => {
    VaultEngine.wipeStoredVault();
    SessionState.token = null;
    SessionState.readOnly = false;
    syncSessionUI();
    document.getElementById("setupStatus").textContent = "Bóveda local eliminada.";
    logConsole("Bóveda cifrada eliminada del navegador.", "WARN");
  });

  document.getElementById("btnOpenVault").addEventListener("click", () => openVaultModal("unlock"));
  document.getElementById("btnLockVault").addEventListener("click", lockVault);

  document.getElementById("btnStartWorker").addEventListener("click", async () => {
    const cycles = document.getElementById("cycleCountSelect").value;
    const mode = document.getElementById("modeSelect").value;
    try {
      await GitHubWorkerClient.dispatchWorkflow({
        token: SessionState.token,
        ...SessionState.config,
        cycles,
        mode
      });
      setBanner(`Workflow ${SessionState.config.workflow} disparado (${cycles} ciclo(s), modo ${mode}).`);
      logConsole(`workflow_dispatch enviado (${cycles} ciclos, ${mode}).`, "OK");
    } catch (err) {
      setBanner(err.message);
      logConsole(err.message, "ERROR");
    }
  });

  document.getElementById("btnStopWorker").addEventListener("click", async () => {
    try {
      const res = await GitHubWorkerClient.cancelActiveRuns({
        token: SessionState.token,
        ...SessionState.config
      });
      setBanner(`Runs activos detectados: ${res.totalActive}. Cancelados: ${res.cancelled}.`);
      logConsole(`Cancelación ejecutada: ${res.cancelled}/${res.totalActive} runs en curso.`, "WARN");
    } catch (err) {
      setBanner(err.message);
      logConsole(err.message, "ERROR");
    }
  });

  document.getElementById("btnRefreshState").addEventListener("click", async () => {
    try {
      const st = await GitHubWorkerClient.readLatestState({
        token: SessionState.token,
        ...SessionState.config
      });
      renderWorkerState(st);
      setBanner(`Estado leído desde state/latest.json (${st.timestamp || "sin fecha"}).`);
      logConsole("state/latest.json actualizado en pantalla.", "OK");
    } catch (err) {
      setBanner(err.message);
      logConsole(err.message, "ERROR");
    }
  });

  document.getElementById("btnClearLogs").addEventListener("click", () => {
    document.getElementById("eventConsole").textContent = "";
  });
});
