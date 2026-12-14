// CryptoTrading PWA - Fase 7 (Online 100%) Controlador UI
let engine = null;

const uiState = {
  activeView: 'online',
  range: '1H',
  tradeFilter: 'TODAS',
  logAgentFilter: 'TODOS',
  logQuery: ''
};

function fmtEur(n) {
  return Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportTradesCsv() {
  const all = [...engine.state.openPositions, ...engine.state.closedTrades];
  const header = ['ID', 'Hora', 'Token', 'DEX', 'Score', 'Invertido_EUR', 'Neto_EUR', 'Pct', 'Costes_EUR', 'Estado', 'Motivo'];
  const rows = all.map(t => [
    t.id, t.time, t.token, t.dex, t.score || '-', t.invested, t.netEur, t.pnlPct, t.costs, t.status,
    `"${String(t.motivo || '').replace(/"/g, '""')}"`
  ].join(','));
  const csv = [header.join(','), ...rows].join('\n');
  downloadFile(`CryptoTrading_Fase7_Trades_${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8;');
}

function exportRecapJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    phase: 'FASE_7_ONLINE',
    config: engine.CONFIG,
    audit: engine.getAuditMetrics(),
    state: engine.state
  };
  downloadFile(`CryptoTrading_Fase7_Recap_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

function syncOnlineBadge(st) {
  const isOnline = navigator.onLine;
  st.onlineStatus = isOnline ? 'ONLINE 100%' : 'SIN CONEXIÓN';
  const netPill = document.getElementById('net-status-pill');
  if (netPill) {
    netPill.textContent = st.onlineStatus;
    netPill.classList.toggle('online-pill', isOnline);
    netPill.classList.toggle('offline-pill', !isOnline);
  }
  const pcfgNet = document.getElementById('pcfg-net-state');
  if (pcfgNet) {
    pcfgNet.textContent = st.onlineStatus;
    pcfgNet.className = isOnline ? 'green-text' : 'red-text';
  }
}

function populateConfigInputs() {
  const c = engine.CONFIG;
  const pairs = [
    ['cfg-initialCapital', c.initialCapital],
    ['cfg-stormDrawdownPct', c.stormDrawdownPct],
    ['cfg-analyzerClearCycles', c.analyzerClearCycles],
    ['cfg-minVol1hUsd', c.minVol1hUsd],
    ['cfg-maxPositionPct', Math.round(c.maxPositionPct * 100)],
    ['cfg-hardStopPct', Math.abs(Math.round(c.hardStopPct * 100))],
    ['cfg-slippageBps', c.slippageBps || 100],
    ['cfg-pollIntervalSec', c.pollIntervalSec || 15],
    ['cfg-rpcUrl', c.rpcUrl || 'https://api.mainnet-beta.solana.com'],
    ['pcfg-initialCapital', c.initialCapital],
    ['pcfg-stormDrawdownPct', c.stormDrawdownPct],
    ['pcfg-analyzerClearCycles', c.analyzerClearCycles],
    ['pcfg-minVol1hUsd', c.minVol1hUsd],
    ['pcfg-maxTop10Pct', c.maxTop10Pct ?? 25],
    ['pcfg-maxPositionPct', Math.round(c.maxPositionPct * 100)],
    ['pcfg-hardStopPct', Math.abs(Math.round(c.hardStopPct * 100))],
    ['pcfg-slippageBps', c.slippageBps || 100],
    ['pcfg-pollIntervalSec', c.pollIntervalSec || 15],
    ['pcfg-rpcUrl', c.rpcUrl || 'https://api.mainnet-beta.solana.com']
  ];
  for (const [id, val] of pairs) {
    const el = document.getElementById(id);
    if (el) el.value = val;
  }
}

function applyViewState() {
  const onlineEl = document.getElementById('view-online');
  const configEl = document.getElementById('view-configuracion');
  const logsAside = document.getElementById('logs-aside');
  const mainCol = document.querySelector('#view-online .main-col');

  if (uiState.activeView === 'configuracion') {
    document.body.classList.remove('only-log');
    onlineEl.hidden = true;
    configEl.hidden = false;
    populateConfigInputs();
  } else if (uiState.activeView === 'log') {
    configEl.hidden = true;
    onlineEl.hidden = false;
    document.body.classList.add('only-log');
    if (mainCol) mainCol.style.display = 'none';
    if (logsAside) logsAside.style.display = 'flex';
  } else {
    configEl.hidden = true;
    onlineEl.hidden = false;
    document.body.classList.remove('only-log');
    if (mainCol) mainCol.style.display = '';
    if (logsAside) logsAside.style.display = '';
    drawEquityChart(engine.state);
  }
}

function renderDashboard(st) {
  const cfg = engine.CONFIG;
  const capJuego = st.capitalAcumulado ?? st.initialCapital;
  const stormTrigger = engine.getStormTriggerEur();
  const circumference = 238.76;

  syncOnlineBadge(st);

  // Capital en Movimiento
  const capitalEnMovimiento = st.openPositions.reduce((acc, p) => acc + Math.max(0, p.invested + p.netEur), 0);
  const capitalInvertidoNominal = st.openPositions.reduce((acc, p) => acc + p.invested, 0);
  const movingPct = st.equity > 0 ? Math.min(100, Math.max(0, (capitalEnMovimiento / st.equity) * 100)) : 0;
  const riskAtHardStop = Number((capitalInvertidoNominal * Math.abs(cfg.hardStopPct)).toFixed(2));
  const minLot = Number((st.equity * cfg.maxPositionPct * 0.6).toFixed(2));
  const maxLot = Number((st.equity * cfg.maxPositionPct * 1.2).toFixed(2));

  // Margen restante hasta disparar tormenta (-20% sobre Capital de Juego)
  const bufferEur = Number((st.equity - stormTrigger).toFixed(2));
  const bufferPct = capJuego > 0 ? ((st.equity - stormTrigger) / capJuego) * 100 : 0;
  const baseGrowthEur = Number((capJuego - st.initialCapital).toFixed(2));
  const baseGrowthPct = st.initialCapital > 0 ? (baseGrowthEur / st.initialCapital) * 100 : 0;

  document.getElementById('feed-badge').textContent = `Solana · ${st.execMode === 'LIVE' ? 'REAL JUPITER' : 'PAPER MODE'}`;
  document.getElementById('feed-source-label').textContent = st.feedMode;
  document.getElementById('sub-cap-acum').textContent = `${fmtEur(capJuego)} EUR`;
  document.getElementById('sub-storm-floor').textContent = `${fmtEur(stormTrigger)} EUR`;
  document.getElementById('poll-label').textContent = `${cfg.pollIntervalSec}s`;
  document.getElementById('last-tick-time').textContent = `ÚLT. TICK ${st.lastActivityTime}`;
  document.getElementById('pipeline-activity-time').textContent = `ÚLTIMA ACTIVIDAD ${st.lastActivityTime}`;

  // Wallet & Mode buttons
  const walletLabel = document.getElementById('sub-wallet-status');
  const connectBtn = document.getElementById('btn-connect-wallet');
  const pcfgWallet = document.getElementById('pcfg-wallet-state');
  const pcfgExecBadge = document.getElementById('pcfg-exec-badge');
  if (st.walletConnected && st.walletPubkey) {
    walletLabel.textContent = `${st.walletPubkey.slice(0, 5)}…${st.walletPubkey.slice(-5)} (CONECTADA)`;
    walletLabel.className = 'green-text';
    connectBtn.textContent = `👻 ${st.walletPubkey.slice(0, 4)}…${st.walletPubkey.slice(-4)}`;
    if (pcfgWallet) {
      pcfgWallet.textContent = `${st.walletPubkey.slice(0, 5)}…${st.walletPubkey.slice(-5)}`;
      pcfgWallet.className = 'green-text';
    }
  } else {
    walletLabel.textContent = 'SIN CONECTAR (PAPER)';
    walletLabel.className = 'blue-text';
    connectBtn.textContent = '👻 Conectar Phantom';
    if (pcfgWallet) {
      pcfgWallet.textContent = 'SIN CONECTAR';
      pcfgWallet.className = 'blue-text';
    }
  }
  if (pcfgExecBadge) pcfgExecBadge.textContent = st.execMode;
  if (document.getElementById('pcfg-cap-game')) document.getElementById('pcfg-cap-game').textContent = `${fmtEur(capJuego)} EUR`;
  if (document.getElementById('pcfg-storm-trigger')) document.getElementById('pcfg-storm-trigger').textContent = `${fmtEur(stormTrigger)} EUR`;

  const btnPaper = document.getElementById('btn-mode-paper');
  const btnLive = document.getElementById('btn-mode-live');
  btnPaper.classList.toggle('active', st.execMode === 'PAPER');
  btnLive.classList.toggle('live-active', st.execMode === 'LIVE');

  const statusPill = document.getElementById('status-pill');
  const stormBanner = document.getElementById('storm-banner');
  const stormText = document.getElementById('storm-status-text');
  const analyzerBtn = document.getElementById('btn-force-analyzer-pass');
  const labPanel = document.getElementById('sentinel-lab-panel');
  const timerBadge = document.getElementById('sentinel-timer-badge');
  const descText = document.getElementById('sentinel-desc-text');

  if (st.stormMode) {
    statusPill.textContent = 'TORMENTA · ESPERANDO ANALIZADOR';
    statusPill.className = 'pill-storm';
    stormBanner.classList.add('paused');
    stormText.textContent = `TORMENTA (-${cfg.stormDrawdownPct}%) · Analizador: ${st.lastAnalyzerVerdict}`;
    analyzerBtn.hidden = false;

    labPanel.classList.add('active-storm');
    timerBadge.textContent = `ESTADO: TORMENTA ACTIVA · ANALIZADOR: ${st.lastAnalyzerVerdict}`;
    descText.textContent = `${st.stormReason} Compras congeladas hasta que el bot analizador indique que la tormenta ha pasado; entonces el Capital de Juego se ajustará a ${fmtEur(st.equity)} EUR.`;
  } else {
    statusPill.textContent = engine && engine.isRunning ? 'AUTO-PIPELINE ACTIVO' : 'EN ESPERA';
    statusPill.className = engine && engine.isRunning ? 'pill-active' : 'pill-idle';
    stormBanner.classList.remove('paused');
    stormText.textContent = `GUARDIA OK · Cap. Juego ${fmtEur(capJuego)}€ / Disparo ${fmtEur(stormTrigger)}€`;
    analyzerBtn.hidden = true;

    labPanel.classList.remove('active-storm');
    timerBadge.textContent = 'ESTADO: VIGILANCIA ACTIVA';
    descText.innerHTML = `El <strong>Capital de Juego</strong> (${fmtEur(capJuego)} EUR) sube únicamente con beneficios netos y nunca baja en pérdidas. Si la cartera cae un <strong>${cfg.stormDrawdownPct}%</strong> (${fmtEur(stormTrigger)} EUR), entra en <strong>TORMENTA</strong> hasta que el <strong>bot analizador</strong> confirme que ha pasado y reajuste el capital de juego al nuevo valor.`;
  }

  document.getElementById('kpi-analyzer-status').textContent = st.lastAnalyzerVerdict;
  document.getElementById('kpi-block-number').textContent = `BLOQUE #${(st.blockHistory || []).length}`;
  document.getElementById('kpi-jupiter-status').textContent = st.jupiterStatus || 'QUOTE V6 LISTO';

  // === FILA SUPERIOR: CAPITAL DE JUEGO & CAPITAL EN MOVIMIENTO ===
  document.getElementById('cap-game-stop-pct').textContent = String(cfg.stormDrawdownPct);
  document.getElementById('cap-game-display').innerHTML = `${fmtEur(capJuego)} <span class="currency">EUR</span>`;
  document.getElementById('cap-game-badge').textContent = st.stormMode ? 'TORMENTA · PENDIENTE REAJUSTE' : 'ANCLADO · SOLO SUBE';

  const capBox = document.getElementById('cap-game-box');
  capBox.className = 'pnl-box ' + (bufferEur <= 0 ? 'negative' : (bufferPct < 7 ? 'warning' : 'positive'));
  const bufSign = bufferEur >= 0 ? '▲ +' : '▼ ';
  document.getElementById('cap-game-buffer-val').textContent =
    `${bufSign}${fmtEur(bufferEur)} EUR   (${bufferPct >= 0 ? '+' : ''}${bufferPct.toFixed(2).replace('.', ',')} %)`;

  document.getElementById('cap-game-floor-val').textContent = `${fmtEur(stormTrigger)} EUR`;
  const gEl = document.getElementById('cap-game-growth-val');
  gEl.className = baseGrowthEur >= 0 ? 'green-text' : 'amber-text';
  gEl.textContent = `${baseGrowthEur >= 0 ? '+' : ''}${fmtEur(baseGrowthEur)} EUR (${baseGrowthPct >= 0 ? '+' : ''}${baseGrowthPct.toFixed(1).replace('.', ',')} %)`;

  // Panel derecho superior: Capital en Movimiento
  document.getElementById('cap-game-health-header').textContent =
    `EXPOSICIÓN ${movingPct.toFixed(1).replace('.', ',')} % · RIESGO EN JUEGO ${fmtEur(riskAtHardStop)} EUR`;
  const movingOffset = circumference - (circumference * movingPct) / 100;
  document.getElementById('donut-moving-arc').setAttribute('stroke-dashoffset', movingOffset.toFixed(2));
  document.getElementById('moving-pct').textContent = `${movingPct.toFixed(1).replace('.', ',')} %`;
  document.getElementById('moving-eur-big').textContent = `${fmtEur(capitalEnMovimiento)} €`;
  document.getElementById('moving-slots-summary').textContent = `${st.openPositions.length} / ${cfg.maxConcurrentPositions} posiciones activas`;

  document.getElementById('kpi-moving-eur').textContent = `${fmtEur(capitalEnMovimiento)} EUR`;
  document.getElementById('kpi-reserve-eur').textContent = `${fmtEur(st.cashAvailable)} EUR`;
  document.getElementById('kpi-risk-at-stop').textContent = `${fmtEur(riskAtHardStop)} EUR`;
  document.getElementById('kpi-next-lot').textContent = st.stormMode ? '0,00 EUR (PAUSA)' : `${fmtEur(minLot)} – ${fmtEur(maxLot)} €`;
  document.getElementById('kpi-consolidated-gain').textContent = `+${fmtEur(st.consolidatedGainsTotal || 0)} EUR`;
  const shieldEl = document.getElementById('kpi-shield-state');
  shieldEl.textContent = st.stormMode ? 'TORMENTA ACTIVA' : `ARMADO (-${cfg.stormDrawdownPct}%)`;
  shieldEl.className = 'kpi-num ' + (st.stormMode ? 'amber-text' : 'green-text');

  // === FILA PRINCIPAL: SALDO PNL + CONTADORES & ANALÍTICA CUANTITATIVA ===
  const pnl = st.equity - st.initialCapital;
  const pnlPct = (pnl / st.initialCapital) * 100;
  const eqEl = document.getElementById('equity-display');
  eqEl.innerHTML = `${fmtEur(st.equity)} <span class="currency">EUR</span>`;
  eqEl.classList.toggle('danger', st.stormMode || st.equity <= stormTrigger);

  const pnlBox = document.getElementById('pnl-tramo-box');
  pnlBox.classList.toggle('negative', pnl < 0);
  const sign = pnl >= 0 ? '▲ +' : '▼ ';
  document.getElementById('pnl-tramo-val').textContent = `${sign}${fmtEur(pnl)} EUR   ${pnl >= 0 ? '+' : ''}${pnlPct.toFixed(2).replace('.', ',')} %`;

  document.getElementById('cash-locked-val').textContent = `${fmtEur(st.cashAvailable)} / ${fmtEur(capitalEnMovimiento)} EUR`;
  document.getElementById('capital-ref-val').textContent = `${fmtEur(st.initialCapital)} / ${fmtEur(st.peakEquity)} EUR`;

  const totalClosed = st.wins + st.losses;
  const winRate = totalClosed > 0 ? (st.wins / totalClosed) * 100 : 0;
  const offset = circumference - (circumference * winRate) / 100;
  document.getElementById('donut-win-arc').setAttribute('stroke-dashoffset', offset.toFixed(2));
  document.getElementById('winrate-pct').textContent = `${winRate.toFixed(1).replace('.', ',')} %`;
  document.getElementById('wins-count').textContent = st.wins;
  document.getElementById('losses-count').textContent = st.losses;
  document.getElementById('trades-state-summary').textContent = `${totalClosed} cerradas · ${st.openPositions.length} abiertas`;

  const audit = engine.getAuditMetrics();
  document.getElementById('kpi-scanned').textContent = st.scannedTotal;
  document.getElementById('kpi-filtered').textContent = st.filteredPassedTotal;
  document.getElementById('kpi-pf-inline').textContent = String(audit.profitFactor).replace('.', ',');

  const expEl = document.getElementById('kpi-expectancy');
  expEl.textContent = `${audit.expectancy >= 0 ? '+' : ''}${fmtEur(audit.expectancy)} EUR`;
  expEl.className = 'kpi-num ' + (audit.expectancy >= 0 ? 'green-text' : 'red-text');

  document.getElementById('kpi-dd-inline').textContent = `-${(st.maxDrawdownPct || 0).toFixed(1).replace('.', ',')} %`;
  document.getElementById('kpi-costs-inline').textContent = `${fmtEur(audit.totalCosts)} EUR`;

  // Auditoría + Historial de Bloques
  document.getElementById('audit-max-dd').textContent = `${(st.maxDrawdownPct || 0).toFixed(2).replace('.', ',')} %`;
  document.getElementById('audit-pf').textContent = String(audit.profitFactor).replace('.', ',');
  document.getElementById('audit-best-worst').textContent =
    `${audit.best >= 0 ? '+' : ''}${fmtEur(audit.best)} / ${audit.worst >= 0 ? '+' : ''}${fmtEur(audit.worst)} €`;
  document.getElementById('audit-costs').textContent = `${fmtEur(audit.totalCosts)} EUR`;

  const blocks = st.blockHistory || [];
  document.getElementById('blocks-ledger').innerHTML = blocks.slice(-5).map(b => `
    <span class="block-pill ${b.status === 'ACTIVO' ? 'active' : ''}">
      Bloque #${b.block}: Cap.Juego <strong>${fmtEur(b.startCap)}€</strong> (Stop ${fmtEur(b.triggerEur)}€) · ${b.status}
    </span>
  `).join('');

  // Pipeline 7 agentes
  const agentsCards = [
    { id: 'SCOUT', color: '#d97706', metric: String(st.scannedTotal), sub: 'pares escaneados', last: st.agentLast.SCOUT },
    { id: 'FILTER', color: '#ec4899', metric: `${st.filteredPassedTotal} / ${st.filteredRejectedTotal}`, sub: 'pasan / descartados', last: st.agentLast.FILTER },
    { id: 'ANALYST', color: '#38bdf8', metric: st.stormMode ? st.lastAnalyzerVerdict : String(st.analystRankedTotal), sub: 'analizador / candidatos', last: st.agentLast.ANALYST },
    { id: 'EXECUTOR', color: '#f43f5e', metric: `${st.buysTotal} / ${st.sellsTotal}`, sub: 'compras / ventas', last: st.agentLast.EXECUTOR },
    { id: 'RISK', color: '#a855f7', metric: String(st.riskEventsTotal), sub: 'stops, trailings, vetos', last: st.agentLast.RISK },
    { id: 'LOGGER', color: '#fb923c', metric: `${fmtEur(capJuego)}€`, sub: 'capital de juego', last: st.agentLast.LOGGER },
    { id: 'SENTINEL', color: '#f59e0b', metric: st.stormMode ? 'TORMENTA' : `-${cfg.stormDrawdownPct}%`, sub: `disparo ${fmtEur(stormTrigger)} EUR`, last: st.stormMode ? st.stormReason : st.agentLast.SENTINEL, isSentinel: true }
  ];

  document.getElementById('agents-grid').innerHTML = agentsCards.map(ag => `
    <div class="agent-card ${ag.isSentinel ? 'sentinel' : ''}">
      <div class="agent-tag"><span class="agent-dot" style="background:${ag.color}"></span>${ag.id}</div>
      <div class="agent-metric" style="color:${(ag.isSentinel && st.stormMode) || ag.id === 'LOGGER' ? (ag.id === 'LOGGER' ? 'var(--green)' : 'var(--amber)') : 'var(--text)'}">${ag.metric}</div>
      <div class="agent-sub">${ag.sub}</div>
      <div class="agent-last">${ag.last}</div>
    </div>
  `).join('');

  renderTrades(st);
  renderLogs(st);
  if (uiState.activeView === 'online') drawEquityChart(st);
}

function renderTrades(st) {
  const allTrades = [...st.openPositions, ...st.closedTrades];
  const filtered = allTrades.filter(t => {
    if (uiState.tradeFilter === 'GANADORAS') return t.status !== 'ABIERTA' && t.netEur > 0;
    if (uiState.tradeFilter === 'PERDEDORAS') return t.status !== 'ABIERTA' && t.netEur <= 0;
    if (uiState.tradeFilter === 'ABIERTAS') return t.status === 'ABIERTA';
    return true;
  });

  document.getElementById('trades-count-badge').textContent = `${filtered.length} EN EL TRAMO`;
  const tbody = document.getElementById('trades-tbody');

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" class="muted" style="text-align:center;padding:16px;">Sin operaciones en esta vista. Pulsa "⚡ Ejecutar 1 Ciclo" o "▶ Iniciar Auto-Pipeline".</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(t => {
    const netClass = t.netEur >= 0 ? 'green-text' : 'red-text';
    const netStr = `<span class="${netClass}">${t.netEur >= 0 ? '+' : ''}${fmtEur(t.netEur)}</span>`;
    const pctStr = `<span class="${netClass}">${t.pnlPct >= 0 ? '+' : ''}${Number(t.pnlPct).toFixed(1).replace('.', ',')} %</span>`;
    const stClass = t.status === 'ABIERTA' ? 'st-open' : (t.status === 'TRAILING' ? 'st-trailing' : 'st-stop');
    return `
      <tr>
        <td>${t.id}</td>
        <td class="muted">${t.time}</td>
        <td><strong>${t.token}</strong></td>
        <td class="muted">${t.dex}</td>
        <td><span class="score-pill">${t.score || '-'}</span></td>
        <td>${fmtEur(t.invested)}</td>
        <td>${netStr}</td>
        <td>${pctStr}</td>
        <td class="muted">${fmtEur(t.costs)}</td>
        <td><span class="st-badge ${stClass}">${t.status}</span></td>
        <td class="motivo-cell">${t.motivo}</td>
      </tr>
    `;
  }).join('');
}

function renderLogs(st) {
  const q = uiState.logQuery.trim().toLowerCase();
  const filtered = st.logs.filter(l => {
    const matchAgent = uiState.logAgentFilter === 'TODOS' || l.agent === uiState.logAgentFilter;
    const matchText = !q || l.text.toLowerCase().includes(q) || l.agent.toLowerCase().includes(q);
    return matchAgent && matchText;
  });
  document.getElementById('log-lines-count').textContent = `${filtered.length} LÍNEAS`;
  document.getElementById('log-stream').innerHTML = filtered.map(l => `
    <div class="log-entry">
      <span class="log-time">${l.time}</span>
      <span class="badge-agent ag-${l.agent}">[${l.agent}]</span>
      <span>${l.text}</span>
    </div>
  `).join('');
}

function drawEquityChart(st) {
  const canvas = document.getElementById('equity-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  canvas.width = rect.width * dpr;
  canvas.height = 190 * dpr;
  ctx.scale(dpr, dpr);

  const w = rect.width;
  const h = 190;
  ctx.clearRect(0, 0, w, h);

  const stormTrigger = engine.getStormTriggerEur();
  const capJuego = st.capitalAcumulado ?? st.initialCapital;
  const rangeLimits = { '1H': 24, '2H': 48, '4H': 96, '8H': 240 };
  const pts = st.equityCurve.slice(-(rangeLimits[uiState.range] || 48));
  const vals = pts.map(p => p.v).concat([stormTrigger, capJuego]);
  const minV = Math.min(...vals) * 0.95;
  const maxV = Math.max(...vals) * 1.04;
  const padL = 48, padR = 16, padT = 16, padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xAt = i => pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW;
  const yAt = v => padT + (1 - (v - minV) / (maxV - minV || 1)) * plotH;

  ctx.strokeStyle = '#1b242e';
  ctx.lineWidth = 1;
  ctx.font = '10px monospace';
  ctx.fillStyle = '#6c7c8c';
  for (let i = 0; i <= 4; i++) {
    const val = minV + ((maxV - minV) * i) / 4;
    const y = yAt(val);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillText(val.toFixed(0) + '€', 6, y + 3);
  }

  // Línea de Capital de Juego
  const yCap = yAt(capJuego);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.beginPath();
  ctx.moveTo(padL, yCap);
  ctx.lineTo(w - padR, yCap);
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(`cap. juego ${capJuego.toFixed(0)}€`, w - padR - 104, yCap - 5);
  ctx.restore();

  // Línea de disparo de tormenta (-20% sobre Capital de Juego)
  const yTrig = yAt(stormTrigger);
  ctx.save();
  ctx.setLineDash([2, 3]);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
  ctx.beginPath();
  ctx.moveTo(padL, yTrig);
  ctx.lineTo(w - padR, yTrig);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.fillText(`-20% (${stormTrigger.toFixed(0)}€)`, w - padR - 74, yTrig + 12);
  ctx.restore();

  if (pts.length > 1) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xAt(i), y = yAt(p.v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#1fd18b';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  pts.forEach((p, i) => {
    const x = xAt(i), y = yAt(p.v);
    ctx.beginPath();
    ctx.arc(x, y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = p.storm ? '#f59e0b' : (p.win ? '#1fd18b' : '#ef5350');
    ctx.fill();

    const step = Math.max(1, Math.floor(pts.length / 6));
    if (i % step === 0 || i === pts.length - 1) {
      ctx.fillStyle = '#6c7c8c';
      ctx.fillText(p.t, x - 14, h - 6);
    }
  });
}

function openConfigModal() {
  populateConfigInputs();
  document.getElementById('config-modal').hidden = false;
}

function closeConfigModal() {
  document.getElementById('config-modal').hidden = true;
}

engine = new TradingPipelineEngine(renderDashboard);

window.addEventListener('online', () => {
  syncOnlineBadge(engine.state);
  engine.log('LOGGER', 'Conexión de red restablecida · Modo 100% ONLINE activo.');
  engine.saveState();
  engine.onUpdate(engine.state);
});

window.addEventListener('offline', () => {
  syncOnlineBadge(engine.state);
  engine.log('SENTINEL', 'Aviso: conexión de red perdida · Reintentando modo ONLINE.');
  engine.saveState();
  engine.onUpdate(engine.state);
});

document.getElementById('btn-connect-wallet').addEventListener('click', () => engine.connectWallet());
document.getElementById('btn-pcfg-connect-wallet').addEventListener('click', () => engine.connectWallet());
document.getElementById('btn-mode-paper').addEventListener('click', () => engine.setExecMode('PAPER'));
document.getElementById('btn-mode-live').addEventListener('click', () => engine.setExecMode('LIVE'));

document.getElementById('btn-toggle-auto').addEventListener('click', e => {
  const btn = e.currentTarget;
  if (!engine.isRunning) {
    engine.start();
    btn.textContent = '⏸ Pausar Auto-Pipeline';
    btn.classList.add('running');
  } else {
    engine.stop();
    btn.textContent = '▶ Iniciar Auto-Pipeline';
    btn.classList.remove('running');
  }
});

document.getElementById('btn-run-once').addEventListener('click', () => engine.runCycle());
document.getElementById('btn-force-analyzer-pass').addEventListener('click', () => engine.forceAnalyzerClearStorm());
document.getElementById('btn-sim-storm').addEventListener('click', () => engine.toggleManualStorm());
document.getElementById('btn-export-csv').addEventListener('click', exportTradesCsv);
document.getElementById('btn-export-recap').addEventListener('click', exportRecapJson);

document.getElementById('btn-reset-session').addEventListener('click', () => {
  const btn = document.getElementById('btn-toggle-auto');
  btn.textContent = '▶ Iniciar Auto-Pipeline';
  btn.classList.remove('running');
  engine.resetSession();
});

document.getElementById('btn-open-config').addEventListener('click', openConfigModal);
document.getElementById('btn-close-config').addEventListener('click', closeConfigModal);
document.getElementById('btn-cancel-config').addEventListener('click', closeConfigModal);
document.getElementById('btn-pcfg-back-online').addEventListener('click', () => {
  document.querySelectorAll('.view-tabs .btn-tab').forEach(b => b.classList.toggle('active', b.dataset.view === 'online'));
  uiState.activeView = 'online';
  applyViewState();
});

document.getElementById('config-form').addEventListener('submit', e => {
  e.preventDefault();
  engine.updateConfig({
    initialCapital: parseFloat(document.getElementById('cfg-initialCapital').value),
    stormDrawdownPct: parseFloat(document.getElementById('cfg-stormDrawdownPct').value),
    analyzerClearCycles: parseInt(document.getElementById('cfg-analyzerClearCycles').value, 10),
    minVol1hUsd: parseFloat(document.getElementById('cfg-minVol1hUsd').value),
    maxPositionPct: parseFloat(document.getElementById('cfg-maxPositionPct').value) / 100,
    hardStopPct: -(Math.abs(parseFloat(document.getElementById('cfg-hardStopPct').value)) / 100),
    slippageBps: parseInt(document.getElementById('cfg-slippageBps').value, 10),
    pollIntervalSec: parseInt(document.getElementById('cfg-pollIntervalSec').value, 10),
    rpcUrl: document.getElementById('cfg-rpcUrl').value.trim()
  });
  closeConfigModal();
});

document.getElementById('page-config-form').addEventListener('submit', e => {
  e.preventDefault();
  engine.updateConfig({
    initialCapital: parseFloat(document.getElementById('pcfg-initialCapital').value),
    stormDrawdownPct: parseFloat(document.getElementById('pcfg-stormDrawdownPct').value),
    analyzerClearCycles: parseInt(document.getElementById('pcfg-analyzerClearCycles').value, 10),
    minVol1hUsd: parseFloat(document.getElementById('pcfg-minVol1hUsd').value),
    maxTop10Pct: parseFloat(document.getElementById('pcfg-maxTop10Pct').value),
    maxPositionPct: parseFloat(document.getElementById('pcfg-maxPositionPct').value) / 100,
    hardStopPct: -(Math.abs(parseFloat(document.getElementById('pcfg-hardStopPct').value)) / 100),
    slippageBps: parseInt(document.getElementById('pcfg-slippageBps').value, 10),
    pollIntervalSec: parseInt(document.getElementById('pcfg-pollIntervalSec').value, 10),
    rpcUrl: document.getElementById('pcfg-rpcUrl').value.trim()
  });
});

document.querySelectorAll('.range-group .btn-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.range-group .btn-chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    uiState.range = btn.dataset.range;
    drawEquityChart(engine.state);
  });
});

document.querySelectorAll('.view-tabs .btn-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.view-tabs .btn-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    uiState.activeView = btn.dataset.view;
    applyViewState();
  });
});

document.querySelectorAll('.trade-filters .btn-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.trade-filters .btn-chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    uiState.tradeFilter = btn.dataset.tradeFilter;
    renderTrades(engine.state);
  });
});

document.querySelectorAll('#log-agent-filters .btn-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#log-agent-filters .btn-chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    uiState.logAgentFilter = btn.dataset.agent;
    renderLogs(engine.state);
  });
});

document.getElementById('log-search').addEventListener('input', e => {
  uiState.logQuery = e.target.value;
  renderLogs(engine.state);
});

setInterval(() => {
  document.getElementById('session-clock').textContent = new Date().toTimeString().slice(0, 8);
}, 1000);

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  const btn = document.getElementById('btn-install');
  btn.hidden = false;
  btn.onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    btn.hidden = true;
  };
});

window.addEventListener('resize', () => {
  if (uiState.activeView === 'online') drawEquityChart(engine.state);
});

renderDashboard(engine.state);
applyViewState();
