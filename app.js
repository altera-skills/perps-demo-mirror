/* Perps Companion — main app logic.
   Data: Hyperliquid public info API (funding/mark/OI), Jupiter Perps
   market-stats (Solana venue prices), Jupiter Price v3 (SOL spot),
   OKX public funding (cross-check). All keyless, read-only. */
'use strict';
var C = window.PerpsCalc;

var MARKETS = ['SOL', 'BTC', 'ETH', 'DOGE', 'AVAX', 'ARB', 'OP', 'LTC', 'BNB', 'LINK'];
var JUP_MINTS = {
  SOL: 'So11111111111111111111111111111111111111112',
  BTC: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs'
};
var REFRESH_MS = 15000;
var STALE_AFTER_MS = 45000;

var state = {
  markets: {},        // symbol -> {mark, fundingHr, oiUsd, volUsd, chg24, jupPrice, ts}
  lastSuccess: 0,
  selected: 'SOL',
  calcSide: 'long',
  ptSide: 'long',
  calcMarkAuto: true,
  calcFundAuto: true,
  okxSolFunding8h: null,
  solSpot: null
};

/* ---------- formatting ---------- */
function fmtPrice(p) {
  if (p === null || p === undefined || !isFinite(p)) return '—';
  if (p >= 1000) return '$' + p.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (p >= 10) return '$' + p.toFixed(2);
  if (p >= 0.1) return '$' + p.toFixed(4);
  return '$' + p.toFixed(6);
}
function fmtUsd(v) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  var a = Math.abs(v);
  if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + v.toFixed(2);
}
function fmtMoney(v) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtPct(v, digits) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return (v > 0 ? '+' : '') + v.toFixed(digits === undefined ? 2 : digits) + '%';
}
function el(id) { return document.getElementById(id); }

/* ---------- data fetching ---------- */
function fetchHyperliquid() {
  return fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'metaAndAssetCtxs' })
  }).then(function (r) {
    if (!r.ok) throw new Error('HL HTTP ' + r.status);
    return r.json();
  }).then(function (data) {
    var universe = data[0].universe, ctxs = data[1];
    var idx = {};
    universe.forEach(function (u, i) { idx[u.name] = i; });
    MARKETS.forEach(function (sym) {
      var i = idx[sym];
      if (i === undefined) return;
      var c = ctxs[i];
      var mark = parseFloat(c.markPx);
      var prev = parseFloat(c.prevDayPx);
      var m = state.markets[sym] || {};
      m.mark = mark;
      m.fundingHr = parseFloat(c.funding);
      m.oiUsd = parseFloat(c.openInterest) * mark;
      m.volUsd = parseFloat(c.dayNtlVlm);
      m.chg24 = C.change24hPct(mark, prev);
      m.ts = Date.now();
      state.markets[sym] = m;
    });
  });
}

function fetchJupiterPerps() {
  var jobs = Object.keys(JUP_MINTS).map(function (sym) {
    return fetch('https://perps-api.jup.ag/v1/market-stats?mint=' + JUP_MINTS[sym])
      .then(function (r) { if (!r.ok) throw new Error('JUP ' + r.status); return r.json(); })
      .then(function (d) {
        var m = state.markets[sym] || {};
        m.jupPrice = parseFloat(d.price);
        m.jupVol = parseFloat(d.volume);
        state.markets[sym] = m;
      })
      .catch(function () { /* keep last-good */ });
  });
  return Promise.all(jobs);
}

function fetchSolSpot() {
  return fetch('https://lite-api.jup.ag/price/v3?ids=' + JUP_MINTS.SOL)
    .then(function (r) { if (!r.ok) throw new Error('price ' + r.status); return r.json(); })
    .then(function (d) {
      var s = d[JUP_MINTS.SOL];
      if (s) state.solSpot = { price: s.usdPrice, chg: s.priceChange24h };
    })
    .catch(function () { });
}

function fetchOkx() {
  return fetch('https://www.okx.com/api/v5/public/funding-rate?instId=SOL-USDT-SWAP')
    .then(function (r) { if (!r.ok) throw new Error('OKX ' + r.status); return r.json(); })
    .then(function (d) {
      if (d.data && d.data[0]) state.okxSolFunding8h = parseFloat(d.data[0].fundingRate);
    })
    .catch(function () { });
}

function refreshAll() {
  var hlOk = false;
  return fetchHyperliquid()
    .then(function () { hlOk = true; state.lastSuccess = Date.now(); })
    .catch(function () { })
    .then(function () { return Promise.all([fetchJupiterPerps(), fetchSolSpot(), fetchOkx()]); })
    .then(function () {
      renderAll();
      updateConnStatus(hlOk);
    });
}

function updateConnStatus(hlOk) {
  var c = el('connStatus');
  var age = Date.now() - state.lastSuccess;
  if (hlOk && age < STALE_AFTER_MS) { c.textContent = '● LIVE'; c.className = 'conn live'; }
  else if (state.lastSuccess > 0) { c.textContent = '● STALE DATA'; c.className = 'conn stale'; }
  else { c.textContent = '● NO DATA YET'; c.className = 'conn down'; }
  el('lastUpdated').textContent = state.lastSuccess
    ? 'Last updated ' + new Date(state.lastSuccess).toLocaleTimeString() + ' · auto-refresh 15s'
    : 'waiting for first data…';
}

/* ---------- dashboard ---------- */
function renderDashboard() {
  var body = el('marketBody');
  var stale = state.lastSuccess > 0 && (Date.now() - state.lastSuccess) > STALE_AFTER_MS;
  var thresh = parseFloat(el('alertFundThresh').value) || 0.01;
  var html = '';
  MARKETS.forEach(function (sym) {
    var m = state.markets[sym];
    if (!m || m.mark === undefined) {
      html += '<tr data-sym="' + sym + '"><td>' + sym + '-PERP</td><td colspan="8" class="empty">—</td></tr>';
      return;
    }
    var fundPct = m.fundingHr * 100;
    var apr = m.fundingHr * 24 * 365 * 100;
    var hot = Math.abs(fundPct) >= thresh ? ' fund-hot' : '';
    html += '<tr data-sym="' + sym + '"' + (state.selected === sym ? ' class="selected"' : '') + '>'
      + '<td>' + sym + '-PERP' + (stale ? '<span class="stale-badge">STALE</span>' : '') + '</td>'
      + '<td>' + fmtPrice(m.mark) + '</td>'
      + '<td>' + (m.jupPrice ? fmtPrice(m.jupPrice) : '—') + '</td>'
      + '<td class="' + (m.chg24 >= 0 ? 'pos' : 'neg') + '">' + fmtPct(m.chg24) + '</td>'
      + '<td class="' + (fundPct >= 0 ? 'pos' : 'neg') + hot + '">' + fmtPct(fundPct, 4) + '</td>'
      + '<td>' + fmtPct(apr, 1) + '</td>'
      + '<td>' + fmtUsd(m.oiUsd) + '</td>'
      + '<td>' + fmtUsd(m.volUsd) + '</td>'
      + '<td><button class="btn small" data-use="' + sym + '">Use</button></td></tr>';
  });
  body.innerHTML = html;
  Array.prototype.forEach.call(body.querySelectorAll('tr[data-sym]'), function (tr) {
    tr.addEventListener('click', function () { selectMarket(tr.getAttribute('data-sym')); });
  });
  el('solSpot').textContent = state.solSpot
    ? 'SOL spot (Jupiter Price): ' + fmtPrice(state.solSpot.price) + ' (' + fmtPct(state.solSpot.chg) + ' 24h)'
    : 'SOL spot (Jupiter Price): —';
  el('okxChip').textContent = state.okxSolFunding8h !== null
    ? 'OKX SOL funding: ' + fmtPct(state.okxSolFunding8h * 100, 4) + ' / 8h (= ' + fmtPct(state.okxSolFunding8h / 8 * 100, 4) + ' / 1h)'
    : 'OKX SOL funding cross-check: —';
}

function selectMarket(sym) {
  state.selected = sym;
  el('calcMarket').value = sym;
  el('ptMarket').value = sym;
  var m = state.markets[sym];
  if (m && m.mark) {
    el('calcEntry').value = m.mark;
    state.calcMarkAuto = true; state.calcFundAuto = true;
    el('calcMarkAuto').textContent = 'auto'; el('calcFundAuto').textContent = 'auto';
  }
  renderAll();
}

/* ---------- calculator ---------- */
function numVal(id) { var v = parseFloat(el(id).value); return isFinite(v) ? v : null; }

function renderCalc() {
  var sym = el('calcMarket').value;
  var m = state.markets[sym];
  if (state.calcMarkAuto && m && m.mark) el('calcMark').value = m.mark;
  if (state.calcFundAuto && m && m.fundingHr !== undefined) el('calcFunding').value = (m.fundingHr * 100).toFixed(5);

  var side = state.calcSide;
  var entry = numVal('calcEntry'), mark = numVal('calcMark');
  var lev = numVal('calcLev'), size = numVal('calcSize');
  var mmrPct = numVal('calcMmr'), fundPct = numVal('calcFunding');
  var mmr = mmrPct === null ? null : mmrPct / 100;

  var liq = (entry && lev && mmr !== null) ? C.liquidationPrice(side, entry, lev, mmr) : null;
  el('resLiq').textContent = liq === null ? '—' : fmtPrice(liq);
  var dist = liq === null ? null : C.distanceToLiqPct(side, entry, liq);
  el('resDist').textContent = dist === null ? '—' : dist.toFixed(2) + '%';
  var margin = (size && lev) ? C.marginRequired(size, lev) : null;
  el('resMargin').textContent = margin === null ? '—' : fmtMoney(margin);
  var qty = (size && entry) ? C.quantity(size, entry) : null;
  el('resQty').textContent = qty === null ? '—' : qty.toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' ' + sym;
  var pnl = (entry && mark && size) ? C.pnlUsd(side, entry, mark, size) : null;
  var pnlEl = el('resPnl');
  pnlEl.textContent = pnl === null ? '—' : fmtMoney(pnl);
  pnlEl.className = 'r-value ' + (pnl === null ? '' : (pnl >= 0 ? 'pos' : 'neg'));

  var health = (entry && mark && liq !== null) ? C.marginHealthPct(side, entry, mark, liq) : null;
  var bar = el('gaugeBar');
  bar.style.width = health === null ? '0%' : health.toFixed(1) + '%';
  bar.style.background = health === null ? '#232b3a' : (health < 25 ? '#ff5c5c' : (health < 60 ? '#ffb020' : '#2ecc71'));
  el('gaugePct').textContent = health === null ? '—' : health.toFixed(1) + '% buffer left';

  var rateHr = fundPct === null ? null : fundPct / 100;
  [['fund1h', 1], ['fund24h', 24], ['fund7d', 168]].forEach(function (pair) {
    var v = (size && rateHr !== null) ? C.fundingCostUsd(side, size, rateHr, pair[1]) : null;
    var td = el(pair[0]);
    td.textContent = v === null ? '—' : fmtMoney(v);
    td.className = v === null ? '' : (v > 0 ? 'neg' : 'pos');
  });
}

/* ---------- alerts ---------- */
function renderAlerts() {
  var list = el('alertList');
  var fundThresh = (parseFloat(el('alertFundThresh').value) || 0.01) / 100;
  var volThresh = parseFloat(el('alertVolThresh').value) || 8;
  var alerts = [];

  MARKETS.forEach(function (sym) {
    var m = state.markets[sym];
    if (!m || m.mark === undefined) return;
    if (Math.abs(m.fundingHr) >= fundThresh) {
      alerts.push({ lvl: 'warning', tag: 'FUNDING EXTREME', text: sym + '-PERP funding is ' + fmtPct(m.fundingHr * 100, 4) + '/1h (' + fmtPct(m.fundingHr * 24 * 365 * 100, 0) + ' APR). ' + (m.fundingHr > 0 ? 'Longs pay shorts — crowded long side.' : 'Shorts pay longs — crowded short side.') });
    }
    if (m.chg24 !== null && Math.abs(m.chg24) >= volThresh) {
      alerts.push({ lvl: 'warning', tag: 'HIGH VOLATILITY', text: sym + ' moved ' + fmtPct(m.chg24) + ' in 24h (mark ' + fmtPrice(m.mark) + '). Leveraged positions face elevated liquidation risk.' });
    }
  });

  if (state.okxSolFunding8h !== null && state.markets.SOL && state.markets.SOL.fundingHr !== undefined) {
    var okxHr = state.okxSolFunding8h / 8;
    var spread = Math.abs(okxHr - state.markets.SOL.fundingHr) * 100;
    if (spread >= 0.005) {
      alerts.push({ lvl: 'info', tag: 'VENUE SPREAD', text: 'SOL funding differs between venues: Hyperliquid ' + fmtPct(state.markets.SOL.fundingHr * 100, 4) + '/1h vs OKX ' + fmtPct(okxHr * 100, 4) + '/1h. Funding-arbitrage and venue-choice signal.' });
    }
  }

  paper.positions.forEach(function (p) {
    var m = state.markets[p.sym];
    if (!m || !m.mark) return;
    var health = C.marginHealthPct(p.side, p.entry, m.mark, p.liq);
    if (health !== null && health < 10) {
      alerts.push({ lvl: 'critical', tag: 'LIQUIDATION NEAR', text: 'Paper ' + p.side.toUpperCase() + ' ' + p.sym + ' has only ' + health.toFixed(1) + '% buffer left (mark ' + fmtPrice(m.mark) + ', liq ' + fmtPrice(p.liq) + ').' });
    } else if (health !== null && health < 25) {
      alerts.push({ lvl: 'warning', tag: 'LIQUIDATION WATCH', text: 'Paper ' + p.side.toUpperCase() + ' ' + p.sym + ' buffer down to ' + health.toFixed(1) + '% (mark ' + fmtPrice(m.mark) + ', liq ' + fmtPrice(p.liq) + ').' });
    }
  });

  if (state.lastSuccess && Date.now() - state.lastSuccess > STALE_AFTER_MS) {
    alerts.push({ lvl: 'critical', tag: 'STALE DATA', text: 'Live feed has not refreshed for over 45 seconds. Showing last-good data — do not trade on it.' });
  }

  if (!alerts.length) {
    list.innerHTML = '<li class="alert info"><span class="a-tag">ALL CLEAR</span>No funding extremes, volatility spikes, or liquidation risks detected at current thresholds.</li>';
    return;
  }
  list.innerHTML = alerts.map(function (a) {
    return '<li class="alert ' + a.lvl + '"><span class="a-tag">' + a.tag + '</span>' + a.text + '</li>';
  }).join('');
}

/* ---------- paper trading ---------- */
var LS_KEY = 'perpsCompanionPaperV1';
var paper = loadPaper();

function defaultPaper() {
  return { cash: 10000, realised: 0, positions: [], log: [], equity: [{ t: Date.now(), v: 10000 }] };
}
function loadPaper() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) { var p = JSON.parse(raw); if (p && typeof p.cash === 'number') return p; }
  } catch (e) { }
  return defaultPaper();
}
function savePaper() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(paper)); } catch (e) { }
}
function ptMsg(text, ok) {
  var m = el('ptMsg'); m.textContent = text; m.className = 'msg ' + (ok ? 'ok' : 'err');
}
function positionPnl(p) {
  var m = state.markets[p.sym];
  if (!m || !m.mark) return null;
  return C.pnlUsd(p.side, p.entry, m.mark, p.size);
}
function equityNow() {
  var eq = paper.cash;
  paper.positions.forEach(function (p) { var v = positionPnl(p); if (v !== null) eq += p.margin + v; });
  return eq;
}

function openPosition() {
  var sym = el('ptMarket').value;
  var size = numVal('ptSize'), lev = numVal('ptLev');
  var m = state.markets[sym];
  if (!m || !m.mark) { ptMsg('No live price for ' + sym + ' yet — wait for data.', false); return; }
  if (!size || size <= 0 || !lev || lev < 1) { ptMsg('Enter a valid size and leverage.', false); return; }
  var margin = C.marginRequired(size, lev);
  if (margin > paper.cash) { ptMsg('Not enough cash: need ' + fmtMoney(margin) + ' margin, have ' + fmtMoney(paper.cash) + '.', false); return; }
  var liq = C.liquidationPrice(state.ptSide, m.mark, lev, 0.005);
  var p = {
    id: Date.now() + Math.random(), sym: sym, side: state.ptSide,
    entry: m.mark, size: size, lev: lev, margin: margin, liq: liq,
    openedAt: new Date().toISOString()
  };
  paper.cash -= margin;
  paper.positions.push(p);
  paper.log.unshift({ t: new Date().toLocaleTimeString(), text: 'OPEN ' + p.side.toUpperCase() + ' ' + sym + ' ' + fmtMoney(size) + ' @ ' + fmtPrice(p.entry) + ' (' + lev + '×, margin ' + fmtMoney(margin) + ', liq ' + fmtPrice(liq) + ')' });
  savePaper(); renderPaper();
  ptMsg('Opened paper ' + p.side + ' ' + sym + ' at ' + fmtPrice(p.entry) + '.', true);
}

function closePosition(id, reason, atPrice) {
  var i = paper.positions.findIndex(function (p) { return p.id === id; });
  if (i < 0) return;
  var p = paper.positions[i];
  var m = state.markets[p.sym];
  var px = atPrice !== undefined ? atPrice : (m ? m.mark : p.entry);
  var pnl = C.pnlUsd(p.side, p.entry, px, p.size);
  var returned = Math.max(0, p.margin + pnl);
  paper.cash += returned;
  paper.realised += pnl;
  paper.positions.splice(i, 1);
  paper.log.unshift({ t: new Date().toLocaleTimeString(), text: (reason === 'liquidated' ? 'LIQUIDATED ' : 'CLOSE ') + p.side.toUpperCase() + ' ' + p.sym + ' @ ' + fmtPrice(px) + ' · PnL ' + fmtMoney(pnl) });
  savePaper(); renderPaper();
}

function checkLiquidations() {
  var changed = false;
  paper.positions.slice().forEach(function (p) {
    var m = state.markets[p.sym];
    if (m && m.mark && C.isLiquidated(p.side, m.mark, p.liq)) {
      closePosition(p.id, 'liquidated', p.liq);
      changed = true;
    }
  });
  return changed;
}

function renderPaper() {
  var upnl = 0;
  paper.positions.forEach(function (p) { var v = positionPnl(p); if (v !== null) upnl += v; });
  el('ptCash').textContent = fmtMoney(paper.cash);
  el('ptEquity').textContent = fmtMoney(equityNow());
  var up = el('ptUpnl'); up.textContent = fmtMoney(upnl); up.className = 's-value ' + (upnl >= 0 ? 'pos' : 'neg');
  var rp = el('ptRpnl'); rp.textContent = fmtMoney(paper.realised); rp.className = 's-value ' + (paper.realised >= 0 ? 'pos' : 'neg');

  var tbody = el('ptPositions');
  if (!paper.positions.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty">No open positions.</td></tr>';
  } else {
    tbody.innerHTML = paper.positions.map(function (p) {
      var m = state.markets[p.sym];
      var pnl = positionPnl(p);
      return '<tr><td>' + p.sym + '-PERP</td><td class="' + (p.side === 'long' ? 'pos' : 'neg') + '">' + p.side.toUpperCase() + ' ' + p.lev + '×</td>'
        + '<td>' + fmtPrice(p.entry) + '</td><td>' + (m ? fmtPrice(m.mark) : '—') + '</td><td class="warn">' + fmtPrice(p.liq) + '</td>'
        + '<td class="' + (pnl !== null && pnl >= 0 ? 'pos' : 'neg') + '">' + (pnl === null ? '—' : fmtMoney(pnl)) + '</td>'
        + '<td><button class="btn close-btn" data-close="' + p.id + '">Close</button></td></tr>';
    }).join('');
    Array.prototype.forEach.call(tbody.querySelectorAll('[data-close]'), function (b) {
      b.addEventListener('click', function () { closePosition(parseFloat(b.getAttribute('data-close')), 'manual'); });
    });
  }

  var log = el('ptLog');
  log.innerHTML = paper.log.length
    ? paper.log.slice(0, 30).map(function (e) { return '<li><span class="hint">' + e.t + '</span> ' + e.text + '</li>'; }).join('')
    : '<li class="empty">No trades yet.</li>';

  renderPreview();
  drawEquity();
}

function renderPreview() {
  var sym = el('ptMarket').value;
  var size = numVal('ptSize'), lev = numVal('ptLev');
  var m = state.markets[sym];
  var box = el('ptPreview');
  if (!m || !m.mark) { box.textContent = 'Waiting for live ' + sym + ' price…'; return; }
  if (!size || !lev) { box.textContent = 'Enter size and leverage to preview.'; return; }
  var margin = C.marginRequired(size, lev);
  var liq = C.liquidationPrice(state.ptSide, m.mark, lev, 0.005);
  var dist = C.distanceToLiqPct(state.ptSide, m.mark, liq);
  box.innerHTML = state.ptSide.toUpperCase() + ' ' + sym + ' @ ' + fmtPrice(m.mark)
    + ' · margin <strong>' + fmtMoney(margin) + '</strong>'
    + ' · liquidation <strong class="warn">' + fmtPrice(liq) + '</strong>'
    + ' (' + (dist === null ? '—' : dist.toFixed(2) + '%') + ' away)'
    + ' · funding ' + fmtPct(m.fundingHr * 100, 4) + '/1h';
}

function drawEquity() {
  var cv = el('equityChart');
  var ctx = cv.getContext('2d');
  var W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  var data = paper.equity;
  if (data.length < 2) {
    ctx.fillStyle = '#8b98a9'; ctx.font = '13px sans-serif';
    ctx.fillText('Equity curve builds as prices refresh…', 12, 24);
    return;
  }
  var vals = data.map(function (d) { return d.v; });
  var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
  if (max - min < 1) { max += 1; min -= 1; }
  var pad = 8;
  function x(i) { return pad + i / (data.length - 1) * (W - 2 * pad); }
  function y(v) { return H - pad - (v - min) / (max - min) * (H - 2 * pad); }
  ctx.strokeStyle = '#232b3a'; ctx.beginPath();
  ctx.moveTo(pad, y(10000)); ctx.lineTo(W - pad, y(10000)); ctx.stroke();
  ctx.strokeStyle = vals[vals.length - 1] >= 10000 ? '#2ecc71' : '#ff5c5c';
  ctx.lineWidth = 2; ctx.beginPath();
  data.forEach(function (d, i) { if (i === 0) ctx.moveTo(x(i), y(d.v)); else ctx.lineTo(x(i), y(d.v)); });
  ctx.stroke();
  ctx.fillStyle = '#8b98a9'; ctx.font = '11px sans-serif';
  ctx.fillText('max ' + fmtMoney(max), pad, 14);
  ctx.fillText('min ' + fmtMoney(min), pad, H - 4);
}

function sampleEquity() {
  paper.equity.push({ t: Date.now(), v: equityNow() });
  if (paper.equity.length > 240) paper.equity.shift();
  savePaper();
}

/* ---------- wiring ---------- */
function renderAll() {
  renderDashboard();
  renderCalc();
  renderAlerts();
  renderPaper();
}

function segWire(containerId, setter) {
  var box = el(containerId);
  Array.prototype.forEach.call(box.querySelectorAll('.seg-btn'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(box.querySelectorAll('.seg-btn'), function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      setter(b.getAttribute('data-side'));
      renderAll();
    });
  });
}

function init() {
  var calcSel = el('calcMarket'), ptSel = el('ptMarket');
  MARKETS.forEach(function (sym) {
    calcSel.innerHTML += '<option value="' + sym + '">' + sym + '-PERP</option>';
    ptSel.innerHTML += '<option value="' + sym + '">' + sym + '-PERP</option>';
  });
  segWire('calcSide', function (s) { state.calcSide = s; });
  segWire('ptSide', function (s) { state.ptSide = s; });

  calcSel.addEventListener('change', function () { selectMarket(calcSel.value); });
  ptSel.addEventListener('change', function () { state.selected = ptSel.value; renderAll(); });
  ['calcEntry', 'calcLev', 'calcSize', 'calcMmr'].forEach(function (id) {
    el(id).addEventListener('input', renderCalc);
  });
  el('calcMark').addEventListener('input', function () { state.calcMarkAuto = false; el('calcMarkAuto').textContent = 'manual'; renderCalc(); });
  el('calcFunding').addEventListener('input', function () { state.calcFundAuto = false; el('calcFundAuto').textContent = 'manual'; renderCalc(); });
  ['ptSize', 'ptLev'].forEach(function (id) { el(id).addEventListener('input', renderPreview); });
  el('alertFundThresh').addEventListener('input', renderAll);
  el('alertVolThresh').addEventListener('input', renderAll);
  el('ptOpen').addEventListener('click', openPosition);
  el('ptReset').addEventListener('click', function () {
    paper = defaultPaper(); savePaper(); renderPaper();
    ptMsg('Paper account reset to $10,000.', true);
  });
  el('refreshBtn').addEventListener('click', refreshAll);

  renderAll();
  refreshAll();
  setInterval(function () {
    refreshAll().then(function () {
      checkLiquidations();
      sampleEquity();
      renderPaper();
      renderAlerts();
    });
  }, REFRESH_MS);
}

document.addEventListener('DOMContentLoaded', init);
