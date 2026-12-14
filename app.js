import { computeRiskMetrics, filterTradesByTab, filterCurveByTimeframe } from './engine.js';

const uiState = {
  timeframe: '8H',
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
  render();
}

function fmtMoney(val) {
  return Number(val || 0).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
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
    ? 'BOT 7 SIMULANDO (OBJ. >= 80%)'
    : 'BOT 7 EN ESPERA';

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

  const pad = { top: 16, right: 16, bottom: 24, left: 54 };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const values = points.map((p) => Number(p.equity)).concat([risk.protectionFloor, risk.initial]);
  const minVal = Math.min(...values) * 0.96;
  const maxVal = Math.max(...values) * 1.04;
  const span = Math.max(1, maxVal - minVal);

  const yFor = (v) => pad.top + plotH - ((v - minVal) / span) * plotH;
  const xFor = (i) =>
    points.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW;

  // Línea de suelo de protección (-10% sobre capital aumentado)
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

  // Eje Y mínimo y máximo
  ctx.fillStyle = '#8b98a8';
  ctx.font = '10px monospace';
  ctx.fillText(fmtMoney(maxVal), 6, pad.top + 8);
  ctx.fillText(fmtMoney(minVal), 6, pad.top + plotH);

  // Curva de capital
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
  document.querySelectorAll('.tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tf-btn').forEach((b) => b.classList.remove('active'));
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
    navigator.serviceWorker.register('./sw.js').catch((err) => console.error('SW error:', err));
  }
}

bindEvents();
registerServiceWorker();
loadState().catch((err) => {
  console.error(err);
  document.getElementById('log-stream').innerHTML =
    `<div class="log-line WARN">No se pudo cargar state/latest.json (${err.message}).</div>`;
});
