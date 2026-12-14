import { computeRiskMetrics, filterTradesByTab, filterCurveByTimeframe } from './engine.js';

const uiState = {
  timeframe: '8H',
  currency: 'EUR',
  view: 'RESUMEN',
  tradeTab: 'TODAS',
  agentFilter: 'ALL',
  searchQuery: '',
  data: null
};

async function loadState() {
  const res = await fetch(`./state/latest.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Error cargando state/latest.json: ${res.status}`);
  uiState.data = await res.json();
  if (uiState.data?.meta?.currency && !localStorage.getItem('ct_currency')) {
    uiState.currency = uiState.data.meta.currency;
  } else if (localStorage.getItem('ct_currency')) {
    uiState.currency = localStorage.getItem('ct_currency');
  }
  syncCurrencyButtons();
  render();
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

function renderRecapAndPulse(data, risk) {
  const recap = data.morningRecap || {};
  const pulse = data.marketPulse || {};
  document.getElementById('recap-headline').textContent =
    recap.headline || 'RESUMEN DE SESIÓN · AL ABRIR / MATINAL';

  const items = Array.isArray(recap.highlights) && recap.highlights.length
    ? recap.highlights
    : [
        `Capital aumentado: ${fmtMoney(risk.augmentedCapital)} · Suelo protección: ${fmtMoney(risk.protectionFloor)}`,
        `Bot 7 ventana: ${risk.fictionalCount}/${risk.windowSize} (${risk.fictionalWinRate}%) · Salida >= ${roundPct(risk.exitThreshold)}%`,
        `Mercado/fuente: ${pulse.source || 'DexScreener'} · ${pulse.summary || 'Modo pruebas activo'}`
      ];

  document.getElementById('recap-list').innerHTML = items.map((line) => `<li>${line}</li>`).join('');
}

function roundPct(p) {
  return Math.round(Number(p || 0) * 100);
}

async function runFreeStatusConsult() {
  const out = document.getElementById('consult-output');
  const data = uiState.data;
  if (!data) {
    out.textContent = 'Sin datos cargados todavía.';
    return;
  }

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
    const prompt =
      `Resume en español en 3 frases claras y breves cómo está trabajando el bot de trading y el estado actual del mercado con estos datos: ${localSummary}`;
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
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

function injectWorkerControlBox() {
  if (document.getElementById('worker-control-box')) return;
  const anchor = document.getElementById('consult-output')?.parentElement || document.querySelector('main') || document.body;
  if (!anchor) return;

  const box = document.createElement('div');
  box.id = 'worker-control-box';
  box.style.cssText = 'margin-top:14px;padding:12px;border:1px solid #263241;border-radius:8px;background:#0b1017;';
  box.innerHTML = `
    <div style="font-size:11px;letter-spacing:0.06em;color:#9fb0c3;margin-bottom:6px;font-weight:600;">
      ARRANQUE DEL WORKER DESDE LA PWA (GITHUB ACTIONS)
    </div>
    <div style="font-size:12px;color:#8b98a8;margin-bottom:10px;">
      1) Crea o usa un <strong>Fine-grained PAT</strong> con permiso <em>Actions: Read and write</em> en tu repo privado.<br/>
      2) Indica tu repo privado (ej. <code>pgop83-cell/tu-repo-privado</code>), el workflow (<code>worker-pipeline.yml</code>) y pega el token aquí.
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
      <input id="gh-repo-input" type="text" placeholder="pgop83-cell/repo-privado" style="flex:1;min-width:170px;padding:7px 10px;border-radius:6px;border:1px solid #2b3848;background:#080b0f;color:#e6edf3;" />
      <input id="gh-workflow-input" type="text" placeholder="worker-pipeline.yml" style="width:180px;padding:7px 10px;border-radius:6px;border:1px solid #2b3848;background:#080b0f;color:#e6edf3;" />
      <input id="gh-token-input" type="password" placeholder="Token GitHub (github_pat_...)" style="flex:1;min-width:190px;padding:7px 10px;border-radius:6px;border:1px solid #2b3848;background:#080b0f;color:#e6edf3;" />
      <button id="save-gh-config-btn" type="button" style="padding:7px 12px;border-radius:6px;border:1px solid #334155;background:#16202c;color:#e6edf3;cursor:pointer;">Guardar</button>
      <button id="trigger-worker-btn" type="button" style="padding:7px 14px;border-radius:6px;border:1px solid #16a34a;background:#15803d;color:#ffffff;font-weight:600;cursor:pointer;">Arrancar worker</button>
    </div>
    <div id="gh-worker-status" style="margin-top:8px;font-size:12px;color:#9fb0c3;">Listo para configurar o arrancar.</div>
  `;
  anchor.appendChild(box);

  const repoInput = document.getElementById('gh-repo-input');
  const wfInput = document.getElementById('gh-workflow-input');
  const tokenInput = document.getElementById('gh-token-input');
  const saveBtn = document.getElementById('save-gh-config-btn');
  const runBtn = document.getElementById('trigger-worker-btn');
  const statusEl = document.getElementById('gh-worker-status');

  repoInput.value = localStorage.getItem('ct_gh_repo') || '';
  wfInput.value = localStorage.getItem('ct_gh_wf') || 'worker-pipeline.yml';
  tokenInput.value = localStorage.getItem('ct_gh_token') || '';

  saveBtn.addEventListener('click', () => {
    localStorage.setItem('ct_gh_repo', repoInput.value.trim());
    localStorage.setItem('ct_gh_wf', wfInput.value.trim() || 'worker-pipeline.yml');
    localStorage.setItem('ct_gh_token', tokenInput.value.trim());
    statusEl.textContent = 'Configuración guardada en este navegador.';
  });

  runBtn.addEventListener('click', async () => {
    const repo = repoInput.value.trim();
    const wf = wfInput.value.trim() || 'worker-pipeline.yml';
    const token = tokenInput.value.trim();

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
        statusEl.textContent = 'Worker arrancado en GitHub Actions. Esperando ~18s para recargar datos...';
        setTimeout(() => {
          loadState()
            .then(() => {
              statusEl.textContent = 'Datos recargados tras la ejecución del worker.';
            })
            .catch(() => {
              statusEl.textContent = 'Worker disparado. Pulsa Actualizar en unos segundos si aún está terminando.';
            });
        }, 18000);
      } else {
        const errBody = await res.text();
        statusEl.textContent = `Error al arrancar (${res.status}): ${errBody || 'revisa permisos Actions: write y el nombre del workflow'}`;
      }
    } catch (err) {
      statusEl.textContent = `Error de red: ${err.message}`;
    }
  });
}

function render() {
  const data = uiState.data;
  if (!data) return;

  const risk = computeRiskMetrics(data);
  const pnlUsd = Number(data.capital?.periodPnlUsd ?? (risk.current - risk.initial));
  const pnlPct = Number(data.capital?.periodPnlPct ?? (risk.initial > 0 ? (pnlUsd / risk.initial) * 100 : 0));

  document.getElementById('session-badge').textContent = data.meta?.sessionLabel || 'Sesión activa';
  const stormBadge = document.getElementById('storm-badge');
  stormBadge.textContent = risk.stormActive ? 'TORMENTA: BOT 7 ACTIVO' : 'TORMENTA: OFF';
  stormBadge.classList.toggle('active', risk.stormActive);

  document.getElementById('updated-clock').textContent =
    data.meta?.updatedAt ? new Date(data.meta.updatedAt).toLocaleTimeString('es-ES') : '--:--:--';

  document.getElementById('current-equity').textContent = fmtMoney(risk.current);
  const pnlEl = document.getElementById('period-pnl');
  const sign = pnlUsd >= 0 ? '+' : '';
  pnlEl.textContent = `${sign}${fmtMoney(pnlUsd)} (${sign}${pnlPct.toFixed(2).replace('.', ',')} %)`;
  pnlEl.className = `pnl-delta mono ${pnlUsd >= 0 ? 'positive' : 'negative'}`;

  document.getElementById('initial-capital').textContent = fmtMoney(risk.initial);
  document.getElementById('augmented-capital').textContent = fmtMoney(risk.augmentedCapital);
  document.getElementById('protection-floor').textContent = fmtMoney(risk.protectionFloor);

  const c = data.counters || {};
  document.getElementById('win-rate').textContent = `${Number(c.winRate || 0).toFixed(1).replace('.', ',')} %`;
  document.getElementById('win-loss-ratio').textContent = `${c.wins || 0}G / ${c.losses || 0}P`;
  document.getElementById('trades-summary').textContent = `${c.closedTrades || 0} / ${c.openTrades || 0}`;
  document.getElementById('storm-window-sub').textContent =
    `Bot 7: ${risk.fictionalCount}/${risk.windowSize} (${risk.fictionalWinRate.toFixed(1).replace('.', ',')}%)`;
  document.getElementById('pairs-summary').textContent = `${c.scannedPairs || 0} / ${c.filteredPairs || 0}`;
  document.getElementById('fees-total').textContent = fmtMoney(c.feesUsd || 0);
  document.getElementById('slippage-total').textContent = fmtMoney(c.slippageUsd || 0);
  document.getElementById('storm-status-text').textContent = risk.stormActive
    ? `BOT 7 SIMULANDO (OBJ. >= ${roundPct(risk.exitThreshold)}%)`
    : 'BOT 7 EN ESPERA';
  document.getElementById('pipeline-rule-hint').textContent =
    `SOLO SUBE CAP. AUMENTADO · SALIDA TORMENTA >= ${roundPct(risk.exitThreshold)}% / ${risk.windowSize} OPS`;

  renderRecapAndPulse(data, risk);
  renderAgents(data.agents || []);
  renderLogs(data.logs || []);
  renderTrades(data.trades || []);
  drawEquityChart(filterCurveByTimeframe(data.equityCurve || [], uiState.timeframe), risk);
}

function renderAgents(agents) {
  const container = document.getElementById('agents-pipeline');
  container.innerHTML = agents
    .map(
      (ag) => `
      <div class="agent-box">
        <div class="agent-top">
          <span>${ag.name}</span>
          <span class="muted">${ag.status}</span>
        </div>
        <div class="agent-count">${ag.count ?? 0}</div>
        <div class="agent-summary">${ag.summary || ''}</div>
      </div>`
    )
    .join('');
}

function renderLogs(logs) {
  const q = uiState.searchQuery.trim().toLowerCase();
  const filtered = logs.filter((entry) => {
    const matchAgent = uiState.agentFilter === 'ALL' || entry.agent === uiState.agentFilter;
    const matchText =
      !q ||
      String(entry.message || '').toLowerCase().includes(q) ||
      String(entry.agent || '').toLowerCase().includes(q);
    return matchAgent && matchText;
  });

  document.getElementById('log-count').textContent = `${filtered.length} LÍNEAS`;
  document.getElementById('full-log-count').textContent = `${filtered.length} ENTRADAS`;

  const html = filtered
    .slice()
    .reverse()
    .map((entry) => {
      const timeStr = entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString('es-ES') : '';
      return `<div class="log-line ${entry.level || 'INFO'}">[${timeStr}] [${entry.agent}] ${entry.message}</div>`;
    })
    .join('');

  document.getElementById('log-stream').innerHTML = html;
  document.getElementById('full-log-stream').innerHTML = html;
}

function renderTrades(trades) {
  const rows = filterTradesByTab(trades, uiState.tradeTab);
  const tbody = document.getElementById('trades-tbody');
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="muted">Sin operaciones en este filtro.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((t) => {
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
    })
    .join('');
}

function drawEquityChart(points, risk) {
  const canvas = document.getElementById('equity-canvas');
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(300, Math.floor(rect.width || canvas.parentElement.clientWidth || 800));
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
  const xFor = (i) =>
    points.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW;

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

function bindEvents() {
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
      document.getElementById('view-resumen').classList.toggle('hidden', uiState.view !== 'RESUMEN');
      document.getElementById('view-log').classList.toggle('hidden', uiState.view !== 'LOG');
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

  document.getElementById('agent-filter').addEventListener('change', (e) => {
    uiState.agentFilter = e.target.value;
    renderLogs(uiState.data?.logs || []);
  });

  document.getElementById('log-search').addEventListener('input', (e) => {
    uiState.searchQuery = e.target.value;
    renderLogs(uiState.data?.logs || []);
  });

  document.getElementById('refresh-btn').addEventListener('click', () => {
    loadState().catch((err) => console.error(err));
  });

  document.getElementById('consult-status-btn').addEventListener('click', () => {
    runFreeStatusConsult();
  });

  window.addEventListener('resize', () => {
    if (uiState.data) {
      drawEquityChart(
        filterCurveByTimeframe(uiState.data.equityCurve || [], uiState.timeframe),
        computeRiskMetrics(uiState.data)
      );
    }
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js?v=1.2').catch((err) => console.error('SW error:', err));
  }
}

injectWorkerControlBox();
bindEvents();
registerServiceWorker();
loadState().catch((err) => {
  console.error(err);
  document.getElementById('log-stream').innerHTML =
    `<div class="log-line WARN">No se pudo cargar state/latest.json (${err.message}).</div>`;
});
