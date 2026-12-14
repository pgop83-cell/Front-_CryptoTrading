export function computeRiskMetrics(state) {
  const initial = Number(state?.capital?.initial ?? 200);
  const current = Number(state?.capital?.current ?? initial);
  const prevAugmented = Number(state?.capital?.augmentedCapital ?? initial);
  const drawdownLimitPct = Number(state?.capital?.drawdownLimitPct ?? 0.10);

  // Regla 1: el capital aumentado solo sube cuando sube el capital, nunca baja por pérdidas
  const augmentedCapital = Math.max(initial, prevAugmented, current);
  const protectionFloor = round2(augmentedCapital * (1 - drawdownLimitPct));
  const shouldEnterStorm = current < protectionFloor;

  const storm = state?.stormMode || {};
  const windowSize = Number(storm.windowSize ?? 100);
  const exitThreshold = Number(storm.exitThreshold ?? 0.80);
  const fictionalCount = Number(storm.fictionalCount ?? 0);
  const fictionalWins = Number(storm.fictionalWins ?? 0);
  const fictionalWinRate = Number(storm.fictionalWinRate ?? 0);

  return {
    initial: round2(initial),
    current: round2(current),
    augmentedCapital: round2(augmentedCapital),
    drawdownLimitPct,
    protectionFloor,
    shouldEnterStorm,
    stormActive: Boolean(storm.active),
    windowSize,
    exitThreshold,
    fictionalCount,
    fictionalWins,
    fictionalWinRate
  };
}

export function filterTradesByTab(trades, tab) {
  if (!Array.isArray(trades)) return [];
  if (tab === 'GANADORAS') return trades.filter((t) => Number(t.netUsd) > 0);
  if (tab === 'PERDEDORAS') return trades.filter((t) => Number(t.netUsd) < 0);
  if (tab === 'ABIERTAS') return trades.filter((t) => String(t.status).toUpperCase() === 'ABIERTA');
  return trades;
}

export function filterCurveByTimeframe(curve, timeframe) {
  if (!Array.isArray(curve) || curve.length === 0) return [];
  const hoursMap = { '1H': 1, '2H': 2, '4H': 4, '8H': 8 };
  const hours = hoursMap[timeframe] || 8;
  const cutoff = Date.now() - hours * 3600 * 1000;
  const filtered = curve.filter((pt) => new Date(pt.time).getTime() >= cutoff);
  return filtered.length > 0 ? filtered : curve;
}

export function round2(num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}
