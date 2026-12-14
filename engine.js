/**
 * CryptoTrading Autonomous Desk v2.1 - Full Telemetry & One-Click Log Build (2026-12-14)
 * Motor de evaluación de capital aumentado, suelo dinámico -10% y Bot 7 (Modo Tormenta)
 */
(function (global) {
  "use strict";

  const ENGINE_VERSION = "2.1.0";

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function ensureDefaults(rawState) {
    const s = cloneState(rawState || {});
    s.meta = s.meta || {};
    s.meta.appName = s.meta.appName || "CryptoTrading Autonomous Desk";
    s.meta.version = s.meta.version || "desconocida";
    s.meta.sessionLabel = s.meta.sessionLabel || "DexScreener real (solana) · 6 Bots + Bot 7 Tormenta";
    s.meta.currency = s.meta.currency || "EUR";
    s.meta.config = Object.assign({
      stormWindowSize: 20,
      stormExitWinRate: 0.6,
      drawdownLimitPct: 0.1,
      importantGainPct: 0.15,
      minVolume1hUsd: 40000
    }, s.meta.config || {});

    s.capital = Object.assign({
      initial: 200,
      current: 200,
      augmentedCapital: 200,
      drawdownLimitPct: 0.1,
      protectionFloor: 180,
      periodPnlUsd: 0,
      periodPnlPct: 0,
      totalPnlUsd: 0,
      totalPnlPct: 0
    }, s.capital || {});

    s.stormMode = Object.assign({
      active: false,
      botName: "BOT 7 (TORMENTA)",
      windowSize: s.meta.config.stormWindowSize || 20,
      exitThreshold: s.meta.config.stormExitWinRate || 0.6,
      fictionalTrades: [],
      fictionalCount: 0,
      fictionalWins: 0,
      fictionalWinRate: 0,
      lastEvaluation: "Operativa normal habilitada · Listo para leer DexScreener real"
    }, s.stormMode || {});

    s.counters = Object.assign({
      scannedPairs: 0,
      filteredPairs: 0,
      closedTrades: 0,
      openTrades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      feesUsd: 0,
      slippageUsd: 0
    }, s.counters || {});

    s.agents = Array.isArray(s.agents) && s.agents.length ? s.agents : [
      { id: "SCOUT", name: "SCOUT", count: 0, status: "READY", summary: "Escanea pares reales en DexScreener" },
      { id: "FILTER", name: "FILTER", count: 0, status: "READY", summary: "Filtra volumen 1h >= $40k y liquidez" },
      { id: "ANALYST", name: "ANALYST", count: 0, status: "READY", summary: "Ordena candidatos reales por volumen 1h" },
      { id: "EXECUTOR", name: "EXECUTOR", count: 0, status: "STANDBY", summary: "Asigna 10% con costes y slippage" },
      { id: "RISK", name: "RISK", count: 0, status: "GUARD", summary: "Stop -8% · Trailing +15% · Suelo -10%" },
      { id: "LOGGER", name: "LOGGER", count: 1, status: "OK", summary: "Registro limpio v2.1 listo" },
      { id: "BOT7_STORM", name: "BOT 7 · TORMENTA", count: 0, status: "IDLE", summary: "Ventana 20 ops ficticias · Salida >= 60%" }
    ];

    s.equityCurve = Array.isArray(s.equityCurve) ? s.equityCurve : [];
    s.positions = Array.isArray(s.positions) ? s.positions : [];
    s.fictionalPositions = Array.isArray(s.fictionalPositions) ? s.fictionalPositions : [];
    s.trades = Array.isArray(s.trades) ? s.trades : [];
    s.logs = Array.isArray(s.logs) ? s.logs : [];
    return s;
  }

  function recalcCapitalAndProtection(s) {
    const initial = Number(s.capital.initial || 200);
    const current = round2(s.capital.current);
    const prevAug = Number(s.capital.augmentedCapital || initial);
    const augmented = round2(Math.max(initial, prevAug, current));
    const dd = Number(s.capital.drawdownLimitPct || 0.1);
    const floor = round2(augmented * (1 - dd));

    s.capital.current = current;
    s.capital.augmentedCapital = augmented;
    s.capital.protectionFloor = floor;
    s.capital.totalPnlUsd = round2(current - initial);
    s.capital.totalPnlPct = initial > 0 ? round2(((current - initial) / initial) * 100) : 0;
    s.capital.periodPnlUsd = s.capital.totalPnlUsd;
    s.capital.periodPnlPct = s.capital.totalPnlPct;

    if (current < floor && !s.stormMode.active) {
      s.stormMode.active = true;
      s.stormMode.lastEvaluation = `TORMENTA ACTIVADA: saldo (${current.toFixed(2)}) < suelo (${floor.toFixed(2)})`;
    }
    return s;
  }

  function simulateNormalCycle(rawState) {
    const s = ensureDefaults(rawState);
    if (s.stormMode.active) {
      return simulateBot7FictionalTrade(s, true);
    }
    const now = new Date().toISOString();
    const pair = ["WIF/SOL", "BONK/SOL", "POPCAT/SOL", "JUP/SOL", "RAY/SOL"][Math.floor(Math.random() * 5)];
    const alloc = round2(s.capital.current * 0.1);
    const rawPct = (Math.random() * 0.22) - 0.07; // entre -7% y +15%
    const fee = round2(alloc * 0.0035);
    const slip = round2(alloc * 0.004);
    const netPnl = round2(alloc * rawPct - fee - slip);

    s.capital.current = round2(s.capital.current + netPnl);
    recalcCapitalAndProtection(s);

    s.counters.scannedPairs += 18;
    s.counters.filteredPairs += 3;
    s.counters.closedTrades += 1;
    if (netPnl >= 0) s.counters.wins += 1;
    else s.counters.losses += 1;
    s.counters.winRate = round2((s.counters.wins / Math.max(1, s.counters.closedTrades)) * 100);
    s.counters.feesUsd = round2(s.counters.feesUsd + fee);
    s.counters.slippageUsd = round2(s.counters.slippageUsd + slip);

    s.trades.unshift({
      time: now,
      pair,
      mode: s.stormMode.active ? "TORMENTA" : "NORMAL",
      entryAmount: alloc,
      exitAmount: round2(alloc + netPnl),
      pnlNet: netPnl,
      reason: netPnl >= 0 ? "Trailing take profit (+15%)" : "Stop loss / salida controlada"
    });

    s.equityCurve.push({
      time: now,
      equity: s.capital.current,
      augmentedCapital: s.capital.augmentedCapital,
      protectionFloor: s.capital.protectionFloor,
      stormActive: s.stormMode.active,
      eventType: "SIM",
      label: pair
    });

    s.logs.unshift({
      timestamp: now,
      agent: netPnl >= 0 ? "EXECUTOR" : "RISK",
      level: netPnl >= 0 ? "INFO" : "WARN",
      message: `${pair} cerrado (${netPnl >= 0 ? "+" : ""}${netPnl.toFixed(2)}). Saldo: ${s.capital.current.toFixed(2)} | Suelo: ${s.capital.protectionFloor.toFixed(2)}`
    });

    return s;
  }

  function simulateStormDrop(rawState) {
    const s = ensureDefaults(rawState);
    const now = new Date().toISOString();
    const target = round2(s.capital.protectionFloor - 2.5);
    const loss = round2(target - s.capital.current);
    s.capital.current = target;
    recalcCapitalAndProtection(s);
    s.stormMode.active = true;
    s.stormMode.lastEvaluation = `MODO TORMENTA ACTIVO · Saldo ${s.capital.current.toFixed(2)} bajo suelo ${s.capital.protectionFloor.toFixed(2)}`;

    s.counters.closedTrades += 1;
    s.counters.losses += 1;
    s.counters.winRate = round2((s.counters.wins / Math.max(1, s.counters.closedTrades)) * 100);

    s.trades.unshift({
      time: now,
      pair: "SOL/MEME-VOLATIL",
      mode: "DISPARO_TORMENTA",
      entryAmount: round2(Math.abs(loss)),
      exitAmount: 0,
      pnlNet: loss,
      reason: "Caída >10% sobre capital aumentado -> Activa Bot 7"
    });

    s.equityCurve.push({
      time: now,
      equity: s.capital.current,
      augmentedCapital: s.capital.augmentedCapital,
      protectionFloor: s.capital.protectionFloor,
      stormActive: true,
      eventType: "STORM_TRIGGER",
      label: "Tormenta ON"
    });

    s.logs.unshift({
      timestamp: now,
      agent: "BOT7_STORM",
      level: "ALERT",
      message: `Drawdown >10% detectado (${s.capital.current.toFixed(2)} < ${s.capital.protectionFloor.toFixed(2)}). Compras reales bloqueadas; Bot 7 inicia evaluación ficticia.`
    });

    return s;
  }

  function simulateBot7FictionalTrade(rawState, biasWin) {
    const s = ensureDefaults(rawState);
    const now = new Date().toISOString();
    const winSize = Number(s.stormMode.windowSize || 20);
    const exitThresh = Number(s.stormMode.exitThreshold || 0.6);
    const won = biasWin ? Math.random() < 0.72 : Math.random() < 0.65;

    s.stormMode.fictionalTrades.push({
      time: now,
      won,
      pair: "FICT-SOL/USDC"
    });
    if (s.stormMode.fictionalTrades.length > winSize) {
      s.stormMode.fictionalTrades.shift();
    }

    const count = s.stormMode.fictionalTrades.length;
    const wins = s.stormMode.fictionalTrades.filter(t => t.won).length;
    const rate = count > 0 ? wins / count : 0;

    s.stormMode.fictionalCount = count;
    s.stormMode.fictionalWins = wins;
    s.stormMode.fictionalWinRate = round2(rate * 100);

    if (s.stormMode.active && count >= winSize && rate >= exitThresh) {
      s.stormMode.active = false;
      s.stormMode.lastEvaluation = `SALIDA DE TORMENTA: ${wins}/${count} (${(rate * 100).toFixed(1)}%) >= ${(exitThresh * 100).toFixed(0)}%`;
      s.logs.unshift({
        timestamp: now,
        agent: "BOT7_STORM",
        level: "INFO",
        message: `Bot 7 supera umbral (${wins}/${count} = ${(rate * 100).toFixed(1)}%). Operativa real rehabilitada.`
      });
    } else {
      s.stormMode.lastEvaluation = `Bot 7 evaluando ventana móvil: ${wins}/${count} (${(rate * 100).toFixed(1)}%)`;
      s.logs.unshift({
        timestamp: now,
        agent: "BOT7_STORM",
        level: "INFO",
        message: `Op ficticia Bot 7: ${won ? "GANADA" : "PERDIDA"} · Ventana ${wins}/${count} (${(rate * 100).toFixed(1)}%).`
      });
    }

    return s;
  }

  global.CryptoTradingEngine = {
    ENGINE_VERSION,
    ensureDefaults,
    recalcCapitalAndProtection,
    simulateNormalCycle,
    simulateStormDrop,
    simulateBot7FictionalTrade
  };
})(window);
