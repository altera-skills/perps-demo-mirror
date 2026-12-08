/* Perps Companion — pure calculation module.
   Works in browser (window.PerpsCalc) and Node (module.exports) for tests.
   All formulas: isolated-margin linear perpetuals, simplified (excludes
   trading fees and funding accrual inside the liquidation price). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PerpsCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isPos(x) { return typeof x === 'number' && isFinite(x) && x > 0; }

  /* Liquidation price (isolated margin).
     Long:  liq = entry * (1 - 1/leverage + mmr)
     Short: liq = entry * (1 + 1/leverage - mmr)
     mmr = maintenance margin rate as a fraction (e.g. 0.005 = 0.5%). */
  function liquidationPrice(side, entry, leverage, mmr) {
    if (!isPos(entry) || !isPos(leverage) || leverage < 1) return null;
    if (typeof mmr !== 'number' || !isFinite(mmr) || mmr < 0 || mmr >= 1) return null;
    var inv = 1 / leverage;
    var liq = side === 'short' ? entry * (1 + inv - mmr) : entry * (1 - inv + mmr);
    return liq > 0 ? liq : 0;
  }

  function marginRequired(notionalUsd, leverage) {
    if (!isPos(notionalUsd) || !isPos(leverage) || leverage < 1) return null;
    return notionalUsd / leverage;
  }

  function quantity(notionalUsd, entry) {
    if (!isPos(notionalUsd) || !isPos(entry)) return null;
    return notionalUsd / entry;
  }

  /* Distance from entry to liquidation, percent of entry. */
  function distanceToLiqPct(side, entry, liq) {
    if (!isPos(entry) || liq === null || liq === undefined) return null;
    return Math.abs(entry - liq) / entry * 100;
  }

  /* Unrealised PnL in USD for a linear perp position. */
  function pnlUsd(side, entry, mark, notionalUsd) {
    if (!isPos(entry) || !isPos(mark) || !isPos(notionalUsd)) return null;
    var qty = notionalUsd / entry;
    return side === 'short' ? qty * (entry - mark) : qty * (mark - entry);
  }

  /* Funding cash-flow over `hours` at a constant hourly rate.
     Positive result = cost paid by the position; negative = received.
     Longs pay when funding > 0; shorts receive. */
  function fundingCostUsd(side, notionalUsd, rateHourly, hours) {
    if (!isPos(notionalUsd) || typeof rateHourly !== 'number' || !isFinite(rateHourly)) return null;
    if (!isPos(hours)) return null;
    var amt = notionalUsd * rateHourly * hours;
    return side === 'short' ? -amt : amt;
  }

  /* Margin health 0..100: 100 = at entry (full buffer), 0 = at liquidation.
     Uses current mark price position between entry and liq. */
  function marginHealthPct(side, entry, mark, liq) {
    if (!isPos(entry) || !isPos(mark) || liq === null || liq === undefined) return null;
    var total = Math.abs(entry - liq);
    if (total === 0) return 0;
    var remaining = side === 'short' ? (liq - mark) : (mark - liq);
    var pct = remaining / total * 100;
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    return pct;
  }

  /* True if mark has crossed the liquidation price. */
  function isLiquidated(side, mark, liq) {
    if (!isPos(mark) || liq === null || liq === undefined) return false;
    return side === 'short' ? mark >= liq : mark <= liq;
  }

  /* 24h change percent from a previous-day reference price. */
  function change24hPct(mark, prevDay) {
    if (!isPos(mark) || !isPos(prevDay)) return null;
    return (mark - prevDay) / prevDay * 100;
  }

  return {
    liquidationPrice: liquidationPrice,
    marginRequired: marginRequired,
    quantity: quantity,
    distanceToLiqPct: distanceToLiqPct,
    pnlUsd: pnlUsd,
    fundingCostUsd: fundingCostUsd,
    marginHealthPct: marginHealthPct,
    isLiquidated: isLiquidated,
    change24hPct: change24hPct
  };
});
