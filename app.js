import { computeRiskMetrics, filterTradesByTab, filterCurveByTimeframe, round2 } from './engine.js';

const uiState = {
  timeframe: '8H',
  currency: 'EUR',
  view: 'RESUMEN',
  tradeTab: 'TODAS',
  agentFilter: 'ALL',
  searchQuery: '',
  data: null,
  sourceMode: 'CARGANDO',
  autoTimer: null,
  lastFetchMeta: null,
  diagLogs: []
};

function logDiag(step, detail) {
  uiState.diagLogs.push({ ts: new Date().toISOString(), step, detail });
  if (uiState.diagLogs.length > 100) uiState.diagLogs.shift();
  const ta = document.getElementById('diag-json-textarea');
  if (ta && document.activeElement !== ta) {
    ta.value = JSON.stringify({
      locationHref: location.href,
      sourceMode: uiState.sourceMode,
      lastFetchMeta: uiState.lastFetchMeta,
      state: uiState.data,
      diagLogs: uiState.diagLogs
    }, null, 2);
  }
}

async function loadState() {
  const fetchUrl = `./state/latest.json?v=${Date.now()}&r=${Math.random().toString(36).slice(2, 7)}`;
  logDiag('FETCH_START', fetchUrl);
  const res = await fetch(fetchUrl, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' }
  });
  const text = await res.text();
  uiState.lastFetchMeta = {
    status: res.status,
    ok: res.ok,
    url: res.url || fetchUrl,
    bytes: text.length,
    etag: res.headers.get('etag') || null,
    lastModified: res.headers.get('last-modified') || null
  };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  uiState.data = JSON.parse(text);
  uiState.sourceMode = 'JSON_REMOTO_LIVE';
  updateSourceBadge();
  if (uiState.data?.meta?.currency && !localStorage.getItem('ct_currency')) {
    uiState.currency = uiState.data.meta.currency;
  } else if (localStorage.getItem('ct_currency')) {
    uiState.currency = localStorage.getItem('ct_currency');
  }
  syncCurrencyButtons();
  render();
  logDiag('FETCH_OK', { updatedAt: uiState.data?.meta?.updatedAt, current: uiState.data?.capital?.current });
}

function updateSourceBadge() {
  const badge = document.getElementById('data-source-badge');
  if (!badge) return;
  if (uiState.sourceMode === 'SIMULACION_LOCAL') {
    badge.textContent = 'ORIGEN: SIMULACIÓN LOCAL';
    badge.className = 'pill pill-source-local';
  } else {
    badge.textContent = 'ORIGEN: STATE/LATEST.JSON';
    badge.className = 'pill pill-source-live';
  }
}

function syncCurrencyButtons() {
  document.querySelectorAll('.currency-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.currency === uiState.currency);
  });
}

function fmtMoney(val) {
  const symbol = uiState.currency === 'USD' ? '$' : '€';
  const formatted = Number(val || 0).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${formatted} ${symbol}`;
}

function roundPct(p) {
  return Math.round(Number(p || 0) * 100);
}

function renderRecapAndPulse(data, risk) {
  const recap = data.morningRecap || {};
  const pulse = data.marketPulse || {};
  const headlineEl = document.getElementById('recap-headline');
  if (headlineEl) headlineEl.textContent = recap.headline || 'RESUMEN DE SESIÓN Y PROTECCIÓN DE CAPITAL';

  const items = Array.isArray(recap.highlights) && recap.highlights.length
    ? recap.highlights
    : [
        `Capital aumentado (techo ascendente): ${fmtMoney(risk.augmentedCapital)} | Suelo (-10%): ${fmtMoney(risk.protectionFloor)}`,
        `Bot 7 en pruebas: ventana móvil de ${risk.windowSize} operaciones ficticias (${risk.fictionalCount}/${risk.windowSize}) y umbral de salida >= ${roundPct(risk.exitThreshold)}%`,
        `Mercado/fuente: ${pulse.source || 'DexScreener'} · ${pulse.summary || 'Operativa activa'}`
      ];

  const listEl = document.getElementById('recap-list');
  if (listEl) listEl.innerHTML = items.map((line) => `<li>${line}</li>`).join('');
}

async function runFreeStatusConsult() {
  const out = document.getElementById('consult-output');
  const data = uiState.data;
  if (!data) return;

  const risk = computeRiskMetrics(data);
  const pulse = data.marketPulse || {};
  const localSummary =
    `Estado del trabajo: ${risk.stormActive ? 'MODO TORMENTA ACTIVO (Bot 7 evaluando en ventana de ' + risk.windowSize + ' ops / objetivo >= ' + roundPct(risk.exitThreshold) + '%)' : 'Operativa normal / vigilancia activa (Bot 7 en espera)'}. ` +
    `Saldo=${fmtMoney(risk.current)}, Capital aumentado=${fmtMoney(risk.augmentedCapital)}, Suelo=${fmtMoney(risk.protectionFloor)}. ` +
    `Mercado (${pulse.source || 'DexScreener'}): ${pulse.summary || 'Consulta gratuita preparada sin coste.'}`;

  const apiKey = (document.getElementById('gemini-key-input')?.value || '').trim();
  if (!apiKey) {
    out.textContent = `${localSummary} [Resumen local gratuito · Sin coste]`;
    return;
  }

  out.textContent = 'Consultando resumen gratuito con Gemini...';
  try {
    const prompt = `Resume en español en 3 frases claras y breves cómo está trabajando el bot de trading y el estado actual del mercado con estos datos: ${localSummary}`;
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      }
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    out.textContent = text ? `${text} [Gemini]` : localSummary;
  } catch (err) {
    out.textContent = `${localSummary} [Respaldo local gratuito · Error Gemini: ${err.message}]`;
  }
}

function normalizeRepoInput(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\/(?:tree|blob)\/.*$/, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
}

function normalizeWorkflowInput(raw) {
  return String(raw || '')
    .trim()
    .replace(/^\.github\/workflows\//i, '')
    .replace(/^\/+/, '') || 'worker-pipeline.yml';
}

function simulateStep(mode) {
  if (!uiState.data) return;
  uiState.sourceMode = 'SIMULACION_LOCAL';
  updateSourceBadge();

  const d = uiState.data;
  const nowIso = new Date().toISOString();
  d.meta = d.meta || {};
  d.meta.updatedAt = nowIso;

  const initial = Number(d.capital?.initial ?? 200);
  let current = Number(d.capital?.current ?? 256.26);
  let augmented = Number(d.capital?.augmentedCapital ?? Math.max(initial, current));
  const ddPct = Number(d.capital?.drawdownLimitPct ?? 0.10);

  d.stormMode = d.stormMode || { active: false, windowSize: 20, exitThreshold: 0.6, fictionalTrades: [], fictionalCount: 0, fictionalWins: 0, fictionalWinRate: 0 };
  d.logs = Array.isArray(d.logs) ? d.logs : [];
  d.equityCurve = Array.isArray(d.equityCurve) ? d.equityCurve : [];
  d.trades = Array.isArray(d.trades) ? d.trades : [];
  d.counters = d.counters || { scannedPairs: 24, filteredPairs: 8, closedTrades: 93, openTrades: 2, wins: 30, losses: 63, winRate: 32.26, feesUsd: 43.32, slippageUsd: 33.15 };

  if (mode === 'DROP') {
    const floorBefore = round2(augmented * (1 - ddPct));
    current = round2(floorBefore - 1.85);
    d.stormMode.active = true;
    // Liquidar posiciones abiertas salvo subida importante (>=15%)
    d.trades.forEach((t) => {
      if (String(t.status).toUpperCase() === 'ABIERTA') {
        if (Number(t.netPct || 0) >= 15) {
          t.reason = 'Conservada en Tormenta por subida importante (>=15%)';
        } else {
          t.status = 'PERDEDORA';
          t.reason = 'Liquidada al entrar en Modo Tormenta';
        }
      }
    });
    d.logs.push({
      timestamp: nowIso,
      agent: 'RISK',
      level: 'WARN',
      message: `ALERTA TORMENTA: Saldo=${current} < Suelo=${floorBefore} (Cap. aumentado fijo en ${augmented}). Bot 7 activado.`
    });
  } else if (mode === 'BOT7' || d.stormMode.active) {
    d.stormMode.active = true;
    const win = Math.random() >= 0.35;
    const list = Array.isArray(d.stormMode.fictionalTrades) ? d.stormMode.fictionalTrades : [];
    list.push({ time: nowIso, win, pnlPct: win ? 14.2 : -6.5 });
    if (list.length > 20) list.shift();
    d.stormMode.fictionalTrades = list;
    const wins = list.filter((x) => x.win).length;
    const wr = list.length ? round2((wins / list.length) * 100) : 0;
    d.stormMode.fictionalCount = list.length;
    d.stormMode.fictionalWins = wins;
    d.stormMode.fictionalWinRate = wr;

    d.logs.push({
      timestamp: nowIso,
      agent: 'BOT7_STORM',
      level: 'INFO',
      message: `Bot 7 op ficticia #${list.length}/20 (${win ? 'GANADORA' : 'PERDEDORA'}) · Acierto ventana=${wr}% (objetivo >=60%).`
    });

    if (list.length >= 20 && wr >= 60) {
      d.stormMode.active = false;
      d.logs.push({
        timestamp: nowIso,
        agent: 'BOT7_STORM',
        level: 'INFO',
        message: `SALIDA MODO TORMENTA: Bot 7 alcanza ${wr}% >= 60% en 20 ops ficticias. Reanudando operativa real.`
      });
    }
  } else {
    const delta = round2((Math.random() * 4.5) - 1.2);
    current = round2(Math.max(10, current + delta));
    if (current > augmented) {
      augmented = current;
    }
    d.counters.closedTrades += 1;
    if (delta >= 0) d.counters.wins += 1;
    else d.counters.losses += 1;
    d.counters.winRate = round2((d.counters.wins / Math.max(1, d.counters.wins + d.counters.losses)) * 100);

    const floorNow = round2(augmented * (1 - ddPct));
    if (current < floorNow) {
      d.stormMode.active = true;
      d.logs.push({
        timestamp: nowIso,
        agent: 'RISK',
        level: 'WARN',
        message: `Caída >10% detectada (${current} < ${floorNow}). Activando Modo Tormenta y Bot 7.`
      });
    } else {
      d.logs.push({
        timestamp: nowIso,
        agent: 'LOGGER',
        level: 'INFO',
        message: `Ciclo simulado: saldo=${current}, capAumentado=${augmented}, suelo=${floorNow}, tormenta=OFF.`
      });
    }
  }

  const floorFinal = round2(augmented * (1 - ddPct));
  d.capital.current = current;
  d.capital.augmentedCapital = augmented;
  d.capital.protectionFloor = floorFinal;
  d.capital.periodPnlUsd = round2(current - initial);
  d.capital.periodPnlPct = round2(((current - initial) / initial) * 100);

  d.equityCurve.push({
    time: nowIso,
    equity: current,
    augmentedCapital: augmented,
    protectionFloor: floorFinal,
    stormActive: Boolean(d.stormMode.active),
    eventType: 'SIM',
    label: 'Sim'
  });
  if (d.equityCurve.length > 60) d.equityCurve.shift();

  const bot7Agent = (d.agents || []).find((a) => a.id === 'BOT7_STORM');
  if (bot7Agent) {
    bot7Agent.count = d.stormMode.fictionalCount || 0;
    bot7Agent.status = d.stormMode.active ? 'ACTIVE' : 'IDLE';
    bot7Agent.summary = `Ventana ${d.stormMode.fictionalCount || 0}/20 (${d.stormMode.fictionalWinRate || 0}%) · Salida >=60%`;
  }

  render();
  logDiag('SIM_STEP', { mode, current, augmented, floorFinal, stormActive: d.stormMode.active });
}

function bindControls() {
  const repoInput = document.getElementById('gh-repo-input');
  const wfInput = document.getElementById('gh-workflow-input');
  const tokenInput = document.getElementById('gh-token-input');
  const statusEl = document.getElementById('gh-worker-status');

  repoInput.value = localStorage.getItem('ct_gh_repo') || 'pgop83-cell/CryptoTrading';
  wfInput.value = localStorage.getItem('ct_gh_wf') || 'worker-pipeline.yml';
  tokenInput.value = localStorage.getItem('ct_gh_token') || '';

  document.getElementById('save-gh-config-btn')?.addEventListener('click', () => {
    const cleanRepo = normalizeRepoInput(repoInput.value);
    const cleanWf = normalizeWorkflowInput(wfInput.value);
    repoInput.value = cleanRepo;
    wfInput.value = cleanWf;
    localStorage.setItem('ct_gh_repo', cleanRepo);
    localStorage.setItem('ct_gh_wf', cleanWf);
    localStorage.setItem('ct_gh_token', tokenInput.value.trim());
    statusEl.textContent = 'Configuración guardada en este navegador.';
  });

  document.getElementById('trigger-worker-btn')?.addEventListener('click', async () => {
    const repo = normalizeRepoInput(repoInput.value);
    const wf = normalizeWorkflowInput(wfInput.value);
    const token = tokenInput.value.trim();
    repoInput.value = repo;
    wfInput.value = wf;

    if (!repo || !token) {
      statusEl.textContent = 'Introduce el repo privado (usuario/repo) y tu token de GitHub.';
      return;
    }

    localStorage.setItem('ct_gh_repo', repo);
    localStorage.setItem('ct_gh_wf', wf);
    localStorage.setItem('ct_gh_token', token);
    statusEl.textContent = 'Enviando orden de arranque a GitHub Actions...';

    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(wf)}/dispatches`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ ref: 'main' })
        }
      );
      if (res.status === 204) {
        statusEl.textContent = 'Worker disparado en GitHub Actions (HTTP 204). Recargando state/latest.json en 18s y 40s...';
        setTimeout(() => loadState().catch(() => {}), 18000);
        setTimeout(() => loadState().then(() => { statusEl.textContent = 'Datos recargados desde state/latest.json.'; }).catch(() => {}), 40000);
      } else {
        const errBody = await res.text();
        statusEl.textContent = `Error al arrancar (${res.status}): ${errBody || 'revisa permisos Actions: write y secretos PUBLIC_REPO_SLUG / PUBLIC_REPO_TOKEN'}`;
      }
    } catch (err) {
      statusEl.textContent = `Error de red: ${err.message}`;
    }
  });

  document.getElementById('sim-cycle-btn')?.addEventListener('click', () => simulateStep('NORMAL'));
  document.getElementById('sim-drop-btn')?.addEventListener('click', () => simulateStep('DROP'));
  document.getElementById('sim-bot7-btn')?.addEventListener('click', () => simulateStep('BOT7'));

  const autoBtn = document.getElementById('sim-auto-btn');
  autoBtn?.addEventListener('click', () => {
    if (uiState.autoTimer) {
      clearInterval(uiState.autoTimer);
      uiState.autoTimer = null;
      autoBtn.textContent = 'Auto-ciclo: OFF';
    } else {
      simulateStep('NORMAL');
      uiState.autoTimer = setInterval(() => simulateStep('NORMAL'), 3000);
      autoBtn.textContent = 'Auto-ciclo: ON (3s)';
    }
  });

  document.getElementById('reset-json-btn')?.addEventListener('click', () => {
    if (uiState.autoTimer) {
      clearInterval(uiState.autoTimer);
      uiState.autoTimer = null;
      if (autoBtn) autoBtn.textContent = 'Auto-ciclo: OFF';
    }
    loadState().catch((e) => logDiag('RESET_ERR', e.message));
  });

  document.getElementById('apply-json-btn')?.addEventListener('click', () => {
    const ta = document.getElementById('diag-json-textarea');
    if (!ta) return;
    try {
      const parsed = JSON.parse(ta.value);
      uiState.data = parsed.state ? parsed.state : parsed;
      uiState.sourceMode = 'SIMULACION_LOCAL';
      updateSourceBadge();
      render();
      statusEl.textContent = 'JSON personalizado aplicado a la pantalla.';
    } catch (e) {
      statusEl.textContent = `JSON inválido: ${e.message}`;
    }
  });

  document.getElementById('copy-diag-btn')?.addEventListener('click', async () => {
    const ta = document.getElementById('diag-json-textarea');
    if (!ta) return;
    ta.select();
    try { await navigator.clipboard.writeText(ta.value); } catch { document.execCommand('copy'); }
    statusEl.textContent = 'Informe copiado al portapapeles.';
  });

  document.querySelectorAll('.currency-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.currency = btn.dataset.currency;
      localStorage.setItem('ct_currency', uiState.currency);
      syncCurrencyButtons();
      render();
    });
  });

  document.querySelectorAll('.tf-btn:not(.currency-btn)').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tf-btn:not(.currency-btn)').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      uiState.timeframe = btn.dataset.tf;
      render();
    });
  });

  document.querySelectorAll('.view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      uiState.view = btn.dataset.view;
      document.getElementById('view-resumen')?.classList.toggle('hidden', uiState.view !== 'RESUMEN');
      document.getElementById('view-log')?.classList.toggle('hidden', uiState.view !== 'LOG');
    });
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      uiState.tradeTab = btn.dataset.tab;
      renderTrades(uiState.data?.trades || []);
    });
  });

  document.getElementById('agent-filter')?.addEventListener('change', (e) => {
    uiState.agentFilter = e.target.value;
    renderLogs(uiState.data?.logs || []);
  });

  document.getElementById('log-search')?.addEventListener('input', (e) => {
    uiState.searchQuery = e.target.value;
    renderLogs(uiState.data?.logs || []);
  });

  document.getElementById('refresh-btn')?.addEventListener('click', () => {
    loadState().catch((err) => logDiag('REFRESH_ERR', err.message));
  });

  document.getElementById('consult-status-btn')?.addEventListener('click', () => {
    runFreeStatusConsult();
  });

  window.addEventListener('resize', () => {
    if (uiState.data) {
      drawEquityChart(filterCurveByTimeframe(uiState.data.equityCurve || [], uiState.timeframe), computeRiskMetrics(uiState.data));
    }
  });
}

function render() {
  const data = uiState.data;
  if (!data) return;

  const risk = computeRiskMetrics(data);
  const pnlUsd = Number(data.capital?.periodPnlUsd ?? (risk.current - risk.initial));
  const pnlPct = Number(data.capital?.periodPnlPct ?? (risk.initial > 0 ? (pnlUsd / risk.initial) * 100 : 0));

  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

  setText('session-badge', data.meta?.sessionLabel || 'Sesión activa');
  const stormBadge = document.getElementById('storm-badge');
  if (stormBadge) {
    stormBadge.textContent = risk.stormActive ? 'TORMENTA: BOT 7 ACTIVO' : 'TORMENTA: OFF';
    stormBadge.classList.toggle('active', risk.stormActive);
  }

  setText('updated-clock', data.meta?.updatedAt ? new Date(data.meta.updatedAt).toLocaleTimeString('es-ES') : '--:--:--');
  setText('current-equity', fmtMoney(risk.current));

  const pnlEl = document.getElementById('period-pnl');
  const sign = pnlUsd >= 0 ? '+' : '';
  if (pnlEl) {
    pnlEl.textContent = `${sign}${fmtMoney(pnlUsd)} (${sign}${pnlPct.toFixed(2).replace('.', ',')} %)`;
    pnlEl.className = `pnl-delta mono ${pnlUsd >= 0 ? 'positive' : 'negative'}`;
  }

  setText('initial-capital', fmtMoney(risk.initial));
  setText('augmented-capital', fmtMoney(risk.augmentedCapital));
  setText('protection-floor', fmtMoney(risk.protectionFloor));

  const c = data.counters || {};
  setText('win-rate', `${Number(c.winRate || 0).toFixed(1).replace('.', ',')} %`);
  setText('win-loss-ratio', `${c.wins || 0}G / ${c.losses || 0}P`);
  setText('trades-summary', `${c.closedTrades || 0} / ${c.openTrades || 0}`);
  setText('storm-window-sub', `Bot 7: ${risk.fictionalCount}/${risk.windowSize} (${risk.fictionalWinRate.toFixed(1).replace('.', ',')}%)`);
  setText('pairs-summary', `${c.scannedPairs || 0} / ${c.filteredPairs || 0}`);
  setText('fees-total', fmtMoney(c.feesUsd || 0));
  setText('slippage-total', fmtMoney(c.slippageUsd || 0));
  setText('storm-status-text', risk.stormActive ? `BOT 7 SIMULANDO (OBJ. >= ${roundPct(risk.exitThreshold)}%)` : 'BOT 7 EN ESPERA');
  setText('pipeline-rule-hint', `SOLO SUBE CAP. AUMENTADO · SALIDA TORMENTA >= ${roundPct(risk.exitThreshold)}% / ${risk.windowSize} OPS`);

  renderRecapAndPulse(data, risk);
  renderAgents(data.agents || []);
  renderLogs(data.logs || []);
  renderTrades(data.trades || []);
  drawEquityChart(filterCurveByTimeframe(data.equityCurve || [], uiState.timeframe), risk);
  logDiag('RENDER_DONE', { current: risk.current, stormActive: risk.stormActive });
}

function renderAgents(agents) {
  const container = document.getElementById('agents-pipeline');
  if (!container) return;
  container.innerHTML = agents.map((ag) => `
    <div class="agent-box">
      <div class="agent-top"><span>${ag.name}</span><span class="muted">${ag.status}</span></div>
      <div class="agent-count">${ag.count ?? 0}</div>
      <div class="agent-summary">${ag.summary || ''}</div>
    </div>`).join('');
}

function renderLogs(logs) {
  const q = uiState.searchQuery.trim().toLowerCase();
  const filtered = logs.filter((entry) => {
    const matchAgent = uiState.agentFilter === 'ALL' || entry.agent === uiState.agentFilter;
    const matchText = !q || String(entry.message || '').toLowerCase().includes(q) || String(entry.agent || '').toLowerCase().includes(q);
    return matchAgent && matchText;
  });

  const logCountEl = document.getElementById('log-count');
  if (logCountEl) logCountEl.textContent = `${filtered.length} LÍNEAS`;
  const fullLogCountEl = document.getElementById('full-log-count');
  if (fullLogCountEl) fullLogCountEl.textContent = `${filtered.length} ENTRADAS`;

  const html = filtered.slice().reverse().map((entry) => {
    const timeStr = entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString('es-ES') : '';
    return `<div class="log-line ${entry.level || 'INFO'}">[${timeStr}] [${entry.agent}] ${entry.message}</div>`;
  }).join('');

  const streamEl = document.getElementById('log-stream');
  if (streamEl) streamEl.innerHTML = html;
  const fullStreamEl = document.getElementById('full-log-stream');
  if (fullStreamEl) fullStreamEl.innerHTML = html;
}

function renderTrades(trades) {
  const rows = filterTradesByTab(trades, uiState.tradeTab);
  const tbody = document.getElementById('trades-tbody');
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="muted">Sin operaciones en este filtro.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map((t) => {
    const net = Number(t.netUsd || 0);
    const cls = net > 0 ? 'positive' : net < 0 ? 'negative' : '';
    const sign = net > 0 ? '+' : '';
    return `
      <tr>
        <td>${t.id}</td>
        <td>${t.entryTime ? new Date(t.entryTime).toLocaleTimeString('es-ES') : '--'}</td>
        <td>${t.token}</td>
        <td>${t.dex || '-'}</td>
        <td>${fmtMoney(t.invested)}</td>
        <td class="${cls}">${sign}${fmtMoney(net)}</td>
        <td class="${cls}">${sign}${Number(t.netPct || 0).toFixed(1).replace('.', ',')} %</td>
        <td>${fmtMoney(t.costsUsd)}</td>
        <td>${t.status}</td>
        <td>${t.reason || ''}</td>
      </tr>`;
  }).join('');
}

function drawEquityChart(points, risk) {
  const canvas = document.getElementById('equity-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(300, Math.floor(rect.width || canvas.parentElement?.clientWidth || 800));
  const height = 210;
  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#080b0f';
  ctx.fillRect(0, 0, width, height);
  if (!points || points.length === 0) return;

  const pad = { top: 16, right: 16, bottom: 24, left: 62 };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const values = points.map((p) => Number(p.equity)).concat([risk.protectionFloor, risk.initial]);
  const minVal = Math.min(...values) * 0.96;
  const maxVal = Math.max(...values) * 1.04;
  const span = Math.max(1, maxVal - minVal);

  const yFor = (v) => pad.top + plotH - ((v - minVal) / span) * plotH;
  const xFor = (i) => points.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW;

  const floorY = yFor(risk.protectionFloor);
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(pad.left, floorY);
  ctx.lineTo(pad.left + plotW, floorY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#8b98a8';
  ctx.font = '10px monospace';
  ctx.fillText(fmtMoney(maxVal), 6, pad.top + 8);
  ctx.fillText(fmtMoney(minVal), 6, pad.top + plotH);

  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((pt, idx) => {
    const x = xFor(idx);
    const y = yFor(Number(pt.equity));
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js?v=1.5').catch((err) => console.error('SW error:', err));
  }
}

bindControls();
registerServiceWorker();
loadState().catch((err) => {
  logDiag('INIT_ERR', err.message);
  const el = document.getElementById('log-stream');
  if (el) el.innerHTML = `<div class="log-line WARN">No se pudo cargar state/latest.json (${err.message}).</div>`;
});
