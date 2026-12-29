/* ============================================================
   BACKTEST SCREENER — menu "Hasil Backtest" → tab "Screener Indikator"
   Mode 1 (coin)  : user pilih 1-3 indikator → scan banyak coin → 2 coin terbaik.
   Mode 2 (ind)   : user pilih 1 coin → uji semua kombinasi 1-3 indikator → 3 terbaik.
   Metode: LONG spot (buy → sell). BUY saat SEMUA indikator terpilih bullish
   (dinilai di close candle, eksekusi di open candle berikutnya). SELL saat
   SALAH SATU indikator berbalik bearish. Modal dipakai penuh & berbunga
   (compounding), fee dipotong tiap transaksi (buy & sell).
   Bergantung pada fungsi global di index.html: fetchKlinesResilient,
   _stratEMA, _stratSMA, _stratRSI, _stratStochRSI, _stratMACD, _stratBoll,
   _stratPSAR, _stratLwLine, fmtN, fmtDateTime, notify.
============================================================ */

const BTS_WARM = 60;                       // candle awal untuk pemanasan indikator (tidak ditradingkan)
const BTS_MAX_IND = 3;
const BTS_TZ = -new Date().getTimezoneOffset() * 60; // tampilkan jam lokal di chart
const BTS_TF_MIN = { '15m': 15, '1h': 60, '4h': 240, '1d': 1440 };
const BTS_DEFAULT_COINS = 'BTC, ETH, BNB, SOL, XRP, DOGE, ADA, AVAX, LINK, DOT, TRX, LTC, ATOM, NEAR, APT, ARB, OP, SUI, INJ, PEPE';

const BTS_COIN_PRESETS = {
  top20: BTS_DEFAULT_COINS,
  major: 'BTC, ETH, BNB, SOL, XRP',
  meme: 'DOGE, SHIB, PEPE, FLOKI, BONK, WIF, BOME, NEIRO',
  l2: 'SOL, AVAX, NEAR, APT, SUI, SEI, TIA, ARB, OP, INJ, TON'
};
const BTS_QUICK_COINS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'PEPE', 'SUI'];
let btsMode = 'coin';
let btsSel = ['ema', 'rsi'];
let btsCharts = [];
let btsROs = [];
let btsRunning = false;

/* ---------- util indikator ---------- */
function btsLatch(ev) {
  const out = new Array(ev.length).fill(0); let s = 0;
  for (let i = 0; i < ev.length; i++) { if (ev[i]) s = ev[i]; out[i] = s; }
  return out;
}
function btsUp(a, L, i) {   // a menembus ke atas L (L angka atau array)
  const lp = Array.isArray(L) ? L[i - 1] : L, lc = Array.isArray(L) ? L[i] : L;
  return i > 0 && a[i - 1] != null && a[i] != null && lp != null && lc != null && a[i - 1] <= lp && a[i] > lc;
}
function btsDn(a, L, i) {
  const lp = Array.isArray(L) ? L[i - 1] : L, lc = Array.isArray(L) ? L[i] : L;
  return i > 0 && a[i - 1] != null && a[i] != null && lp != null && lc != null && a[i - 1] >= lp && a[i] < lc;
}
function btsTrend(a, b) { return a.map((v, i) => (v == null || b[i] == null) ? 0 : (v > b[i] ? 1 : -1)); }
function btsWilderATR(cs, p) {
  const n = cs.length, out = new Array(n).fill(null); let a = null, sum = 0;
  for (let i = 0; i < n; i++) {
    const c = cs[i], pc = i ? cs[i - 1].c : c.c;
    const tr = Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
    if (i < p) { sum += tr; if (i === p - 1) { a = sum / p; out[i] = a; } }
    else { a = (a * (p - 1) + tr) / p; out[i] = a; }
  }
  return out;
}

/* ---------- daftar indikator ----------
   calc(cs, C) → { st: state per candle (+1 bullish / -1 bearish / 0 netral), plot }
   plot.overlay: garis di atas candle; plot.osc: panel bawah. */
const BTS_IND = [
  { id: 'ema', name: 'EMA Cross 9/21', desc: 'BUY EMA9 > EMA21 · SELL EMA9 < EMA21',
    calc(cs, C) { const f = _stratEMA(C, 9), s = _stratEMA(C, 21);
      return { st: btsTrend(f, s), plot: { overlay: [{ n: 'EMA9', c: '#f5c518', v: f }, { n: 'EMA21', c: '#3aa0ff', v: s }] } }; } },
  { id: 'sma', name: 'MA Cross 20/50', desc: 'BUY MA20 > MA50 · SELL MA20 < MA50',
    calc(cs, C) { const f = _stratSMA(C, 20), s = _stratSMA(C, 50);
      return { st: btsTrend(f, s), plot: { overlay: [{ n: 'MA20', c: '#e661c9', v: f }, { n: 'MA50', c: '#8b80f9', v: s }] } }; } },
  { id: 'rsi', name: 'RSI 14 (30/70)', desc: 'BUY RSI naik tembus 30 · SELL RSI turun tembus 70',
    calc(cs, C) { const r = _stratRSI(C, 14), ev = C.map((_, i) => btsUp(r, 30, i) ? 1 : btsDn(r, 70, i) ? -1 : 0);
      return { st: btsLatch(ev), plot: { osc: { lbl: 'RSI 14', lines: [{ n: 'RSI', c: '#f5c518', v: r }], levels: [30, 70] } } }; } },
  { id: 'stoch', name: 'Stoch RSI 14,3,3', desc: 'BUY %K cross up %D di bawah 20 · SELL cross down di atas 80',
    calc(cs, C) { const r = _stratRSI(C, 14), s = _stratStochRSI(r, 14, 3, 3);
      const ev = C.map((_, i) => (btsUp(s.k, s.d, i) && s.k[i - 1] <= 20) ? 1 : (btsDn(s.k, s.d, i) && s.k[i - 1] >= 80) ? -1 : 0);
      return { st: btsLatch(ev), plot: { osc: { lbl: 'Stoch RSI', lines: [{ n: '%K', c: '#3fd07a', v: s.k }, { n: '%D', c: '#f5a623', v: s.d }], levels: [20, 80] } } }; } },
  { id: 'macd', name: 'MACD 12/26/9', desc: 'BUY MACD > Signal · SELL MACD < Signal',
    calc(cs, C) { const m = _stratMACD(C, 12, 26, 9);
      return { st: btsTrend(m.dif, m.dea), plot: { osc: { lbl: 'MACD 12/26/9', lines: [{ n: 'MACD', c: '#3fd07a', v: m.dif }, { n: 'Signal', c: '#f5a623', v: m.dea }], hist: m.hist } } }; } },
  { id: 'bb', name: 'Bollinger 20/2', desc: 'BUY close < band bawah · SELL close > band atas',
    calc(cs, C) { const b = _stratBoll(C, 20, 2), ev = C.map((c, i) => b.dn[i] == null ? 0 : c < b.dn[i] ? 1 : c > b.up[i] ? -1 : 0);
      return { st: btsLatch(ev), plot: { overlay: [{ n: 'BB Up', c: '#2fbf8a', v: b.up }, { n: 'BB Mid', c: '#2fbf8a', v: b.mid, s: 2 }, { n: 'BB Low', c: '#2fbf8a', v: b.dn }] } }; } },
  { id: 'psar', name: 'Parabolic SAR', desc: 'BUY harga > SAR · SELL harga < SAR',
    calc(cs, C) { const sar = _stratPSAR(cs.map(c => ({ high: c.h, low: c.l, close: c.c })), 0.02, 0.02, 0.2);
      return { st: C.map((c, i) => i < 2 || sar[i] == null ? 0 : c > sar[i] ? 1 : -1), plot: { overlay: [{ n: 'SAR', c: '#f5c518', v: sar, dots: true }] } }; } },
  { id: 'st', name: 'Supertrend 10/3', desc: 'BUY trend naik · SELL trend turun',
    calc(cs) { const atr = btsWilderATR(cs, 10), n = cs.length, st = new Array(n).fill(0), upL = new Array(n).fill(null), dnL = new Array(n).fill(null);
      let up1 = null, dn1 = null, tr = 1;
      for (let i = 0; i < n; i++) {
        if (atr[i] == null) continue;
        const hl2 = (cs[i].h + cs[i].l) / 2, pc = i ? cs[i - 1].c : cs[i].c;
        let up = hl2 - 3 * atr[i], dn = hl2 + 3 * atr[i];
        if (up1 != null && pc > up1) up = Math.max(up, up1);
        if (dn1 != null && pc < dn1) dn = Math.min(dn, dn1);
        if (up1 != null) { if (tr === -1 && cs[i].c > dn1) tr = 1; else if (tr === 1 && cs[i].c < up1) tr = -1; }
        st[i] = tr; if (tr === 1) upL[i] = up; else dnL[i] = dn;
        up1 = up; dn1 = dn;
      }
      return { st, plot: { overlay: [{ n: 'ST Up', c: '#00e5a0', v: upL }, { n: 'ST Down', c: '#ff5470', v: dnL }] } }; } },
  { id: 'cci', name: 'CCI 20 (±100)', desc: 'BUY CCI naik tembus -100 · SELL CCI turun tembus +100',
    calc(cs) { const p = 20, n = cs.length, tp = cs.map(c => (c.h + c.l + c.c) / 3), cci = new Array(n).fill(null);
      for (let i = p - 1; i < n; i++) { let s = 0; for (let j = i - p + 1; j <= i; j++) s += tp[j]; const m = s / p; let md = 0; for (let j = i - p + 1; j <= i; j++) md += Math.abs(tp[j] - m); md /= p; cci[i] = md ? (tp[i] - m) / (0.015 * md) : 0; }
      const ev = cs.map((_, i) => btsUp(cci, -100, i) ? 1 : btsDn(cci, 100, i) ? -1 : 0);
      return { st: btsLatch(ev), plot: { osc: { lbl: 'CCI 20', lines: [{ n: 'CCI', c: '#3aa0ff', v: cci }], levels: [-100, 100] } } }; } },
  { id: 'adx', name: 'ADX / DMI 14', desc: 'BUY +DI > -DI & ADX ≥ 20 · SELL -DI > +DI',
    calc(cs) { const p = 14, n = cs.length, pdi = new Array(n).fill(null), ndi = new Array(n).fill(null), adx = new Array(n).fill(null);
      let sTr = 0, sP = 0, sN = 0, sDx = 0, a = null;
      for (let i = 1; i < n; i++) {
        const c = cs[i], pr = cs[i - 1], um = c.h - pr.h, dm = pr.l - c.l;
        const pdm = um > dm && um > 0 ? um : 0, ndm = dm > um && dm > 0 ? dm : 0;
        const tr = Math.max(c.h - c.l, Math.abs(c.h - pr.c), Math.abs(c.l - pr.c));
        if (i <= p) { sTr += tr; sP += pdm; sN += ndm; if (i < p) continue; }
        else { sTr = sTr - sTr / p + tr; sP = sP - sP / p + pdm; sN = sN - sN / p + ndm; }
        pdi[i] = sTr ? 100 * sP / sTr : 0; ndi[i] = sTr ? 100 * sN / sTr : 0;
        const dx = (pdi[i] + ndi[i]) ? 100 * Math.abs(pdi[i] - ndi[i]) / (pdi[i] + ndi[i]) : 0;
        if (i < 2 * p - 1) sDx += dx; else if (i === 2 * p - 1) { sDx += dx; a = sDx / p; adx[i] = a; } else { a = (a * (p - 1) + dx) / p; adx[i] = a; }
      }
      const st = new Array(n).fill(0); let s = 0;
      for (let i = 0; i < n; i++) { if (adx[i] != null) { if (pdi[i] > ndi[i] && adx[i] >= 20) s = 1; else if (ndi[i] > pdi[i]) s = -1; } st[i] = s; }
      return { st, plot: { osc: { lbl: 'ADX / DMI 14', lines: [{ n: 'ADX', c: '#f5c518', v: adx }, { n: '+DI', c: '#3fd07a', v: pdi }, { n: '-DI', c: '#ff5470', v: ndi }], levels: [20] } } }; } },
  { id: 'donch', name: 'Donchian Breakout 20/10', desc: 'BUY tembus high 20 candle · SELL tembus low 10 candle',
    calc(cs) { const n = cs.length, hi = new Array(n).fill(null), lo = new Array(n).fill(null);
      for (let i = 20; i < n; i++) { let h = -Infinity; for (let j = i - 20; j < i; j++) h = Math.max(h, cs[j].h); hi[i] = h; }
      for (let i = 10; i < n; i++) { let l = Infinity; for (let j = i - 10; j < i; j++) l = Math.min(l, cs[j].l); lo[i] = l; }
      const ev = cs.map((c, i) => hi[i] != null && c.c > hi[i] ? 1 : lo[i] != null && c.c < lo[i] ? -1 : 0);
      return { st: btsLatch(ev), plot: { overlay: [{ n: 'High 20', c: '#3aa0ff', v: hi }, { n: 'Low 10', c: '#f5a623', v: lo }] } }; } },
  { id: 'willr', name: 'Williams %R 14', desc: 'BUY naik tembus -80 · SELL turun tembus -20',
    calc(cs) { const p = 14, n = cs.length, w = new Array(n).fill(null);
      for (let i = p - 1; i < n; i++) { let h = -Infinity, l = Infinity; for (let j = i - p + 1; j <= i; j++) { h = Math.max(h, cs[j].h); l = Math.min(l, cs[j].l); } w[i] = h === l ? -50 : (h - cs[i].c) / (h - l) * -100; }
      const ev = cs.map((_, i) => btsUp(w, -80, i) ? 1 : btsDn(w, -20, i) ? -1 : 0);
      return { st: btsLatch(ev), plot: { osc: { lbl: 'Williams %R 14', lines: [{ n: '%R', c: '#e661c9', v: w }], levels: [-80, -20] } } }; } },
  { id: 'mfi', name: 'MFI 14 (20/80)', desc: 'BUY MFI naik tembus 20 · SELL MFI turun tembus 80',
    calc(cs) { const p = 14, n = cs.length, tp = cs.map(c => (c.h + c.l + c.c) / 3), m = new Array(n).fill(null);
      for (let i = p; i < n; i++) { let pos = 0, neg = 0; for (let j = i - p + 1; j <= i; j++) { const f = tp[j] * cs[j].v; if (tp[j] > tp[j - 1]) pos += f; else if (tp[j] < tp[j - 1]) neg += f; } m[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg); }
      const ev = cs.map((_, i) => btsUp(m, 20, i) ? 1 : btsDn(m, 80, i) ? -1 : 0);
      return { st: btsLatch(ev), plot: { osc: { lbl: 'MFI 14', lines: [{ n: 'MFI', c: '#8b80f9', v: m }], levels: [20, 80] } } }; } }
];
const BTS_BY_ID = Object.fromEntries(BTS_IND.map(d => [d.id, d]));

function btsComputeInds(cs, ids) {
  const C = cs.map(c => c.c), out = {};
  ids.forEach(id => { out[id] = BTS_BY_ID[id].calc(cs, C); });
  return out;
}

/* ---------- engine backtest (long spot, compounding) ---------- */
function btsBacktest(cs, states, opt) {
  const n = cs.length, fee = opt.fee / 100, k = states.length;
  const allBull = i => { for (let s = 0; s < k; s++) if (states[s][i] !== 1) return false; return true; };
  const anyBear = i => { for (let s = 0; s < k; s++) if (states[s][i] === -1) return true; return false; };
  let eq = opt.capital, pos = null, peak = eq, maxDD = 0;
  const trades = [];
  let prevAll = allBull(BTS_WARM - 1);
  for (let i = BTS_WARM; i < n - 1; i++) {
    const nowAll = allBull(i);
    if (pos) {
      if (anyBear(i)) {
        const px = cs[i + 1].o, proceeds = pos.units * px * (1 - fee);
        trades.push({ inT: pos.t, inP: pos.p, outT: cs[i + 1].t, outP: px, cost: pos.cost, pnl: proceeds - pos.cost, pct: (proceeds / pos.cost - 1) * 100, bars: i + 1 - pos.i, open: false });
        eq = proceeds; pos = null;
      }
    } else if (nowAll && !prevAll) {
      const px = cs[i + 1].o;
      pos = { i: i + 1, t: cs[i + 1].t, p: px, cost: eq, units: eq * (1 - fee) / px };
    }
    prevAll = nowAll;
    const val = pos ? pos.units * cs[i + 1].c * (1 - fee) : eq;
    if (val > peak) peak = val;
    const dd = peak > 0 ? (peak - val) / peak * 100 : 0;
    if (dd > maxDD) maxDD = dd;
  }
  if (pos) { // posisi masih terbuka → dinilai di harga close terakhir
    const px = cs[n - 1].c, proceeds = pos.units * px * (1 - fee);
    trades.push({ inT: pos.t, inP: pos.p, outT: cs[n - 1].t, outP: px, cost: pos.cost, pnl: proceeds - pos.cost, pct: (proceeds / pos.cost - 1) * 100, bars: n - 1 - pos.i, open: true });
    eq = proceeds;
  }
  const wins = trades.filter(t => t.pnl > 0).length;
  const gp = trades.reduce((a, t) => a + (t.pnl > 0 ? t.pnl : 0), 0);
  const gl = Math.abs(trades.reduce((a, t) => a + (t.pnl < 0 ? t.pnl : 0), 0));
  return {
    trades, n: trades.length, wins, losses: trades.length - wins,
    wr: trades.length ? wins / trades.length * 100 : 0,
    ret: (eq / opt.capital - 1) * 100, final: eq, profit: eq - opt.capital,
    pf: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0), maxDD,
    bh: (cs[n - 1].c / cs[BTS_WARM].c - 1) * 100
  };
}

function btsRankKey(r, by) {
  if (by === 'wr') return [r.wr, r.ret];
  if (by === 'pf') return [isFinite(r.pf) ? r.pf : 1e9, r.ret];
  return [r.ret, r.wr];
}
function btsSort(rows, by, minTrades) {
  return rows.sort((a, b) => {
    const ea = a.res.n >= minTrades, eb = b.res.n >= minTrades;
    if (ea !== eb) return ea ? -1 : 1;
    const ka = btsRankKey(a.res, by), kb = btsRankKey(b.res, by);
    return (kb[0] - ka[0]) || (kb[1] - ka[1]);
  });
}

/* ---------- UI ---------- */
function setBtTab(t) {
  document.querySelectorAll('.bt-tab').forEach(b => b.classList.toggle('active', b.dataset.bt === t));
  document.getElementById('bt-pane-screen').style.display = t === 'screen' ? '' : 'none';
  document.getElementById('bt-pane-signal').style.display = t === 'signal' ? '' : 'none';
  if (t === 'screen') btsResizeAll();
}
function setBtsMode(m) {
  btsMode = m;
  document.querySelectorAll('.bts-mode').forEach(b => b.classList.toggle('active', b.dataset.m === m));
  document.getElementById('bts-coin-fields').style.display = m === 'coin' ? '' : 'none';
  document.getElementById('bts-ind-fields').style.display = m === 'ind' ? '' : 'none';
  document.getElementById('bts_run').textContent = m === 'coin' ? '🔎 Cari Coin Terbaik' : '🧠 Cari 3 Indikator Terbaik';
  if (m === 'coin') btsRenderIndPicker();
}
function btsRenderIndPicker() {
  const el = document.getElementById('bts-ind-grid');
  if (!el) return;
  el.innerHTML = BTS_IND.map(d => `<div class="bts-ind${btsSel.includes(d.id) ? ' active' : ''}" onclick="btsToggleInd('${d.id}')">${d.name}<small>${d.desc}</small></div>`).join('');
  const c = document.getElementById('bts-ind-count');
  if (c) c.textContent = `${btsSel.length}/${BTS_MAX_IND} dipilih`;
  const btn = document.getElementById('bts_run');
  if (btn && btsMode === 'coin' && !btsRunning) btn.textContent = btsSel.length ? `🔎 Cari Coin Terbaik · ${btsSel.length} indikator` : '☝️ Pilih minimal 1 indikator';
}
function btsToggleInd(id) {
  const i = btsSel.indexOf(id);
  if (i >= 0) btsSel.splice(i, 1);
  else if (btsSel.length >= BTS_MAX_IND) { notify(`⚠ Maksimal ${BTS_MAX_IND} indikator`, 'warn'); return; }
  else btsSel.push(id);
  btsRenderIndPicker();
}
function btsSetSeg(id, btn) {
  document.getElementById(id).value = btn.dataset.v;
  btn.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
  if (id === 'bts_tf') btsUpdateHint();
}
function btsCoinPreset(k) { document.getElementById('bts_coins').value = BTS_COIN_PRESETS[k]; }
function btsCurPresets() {
  const cur = document.getElementById('bts_cur').value, inp = document.getElementById('bts_capital');
  const list = cur === 'IDR' ? [1e6, 5e6, 1e7, 5e7] : [100, 500, 1000, 10000];
  if (cur === 'IDR' && +inp.value < 10000) inp.value = 10000000;
  if (cur !== 'IDR' && +inp.value >= 100000) inp.value = 1000;
  document.getElementById('bts-cap-presets').innerHTML = list.map(v =>
    `<button class="bts-pill" onclick="document.getElementById('bts_capital').value=${v}">${cur === 'IDR' ? 'Rp ' + (v >= 1e6 ? v / 1e6 + ' jt' : v.toLocaleString('id-ID')) : '$' + v.toLocaleString('en-US')}</button>`).join('');
}
function btsUpdateHint() {
  const tf = document.getElementById('bts_tf').value, n = parseInt(document.getElementById('bts_candles').value) || 0;
  const days = n * BTS_TF_MIN[tf] / 1440;
  document.getElementById('bts_period_hint').textContent = `≈ ${days >= 2 ? Math.round(days) + ' hari' : (days * 24).toFixed(0) + ' jam'} data historis`;
}
function btsStatus(msg, type, prog) {
  const el = document.getElementById('bts_status');
  el.style.display = msg ? 'block' : 'none';
  el.style.borderLeftColor = type === 'err' ? 'var(--red)' : type === 'ok' ? 'var(--accent)' : 'var(--yellow)';
  el.innerHTML = msg + (prog != null ? `<div class="bts-prog"><i style="width:${Math.round(prog * 100)}%"></i></div>` : '');
}
function btsOpts() {
  const v = id => document.getElementById(id).value;
  return {
    capital: Math.max(1, parseFloat(v('bts_capital')) || 1000),
    cur: v('bts_cur'),
    tf: v('bts_tf'),
    candles: Math.max(200, Math.min(3000, parseInt(v('bts_candles')) || 1000)),
    fee: Math.max(0, parseFloat(v('bts_fee')) || 0),
    by: v('bts_by'),
    minTrades: Math.max(1, parseInt(v('bts_min')) || 1)
  };
}
function btsSym(s) {
  s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!s) return '';
  return /(USDT|USDC|FDUSD)$/.test(s) ? s : s + 'USDT';
}
function btsMoney(v, cur) {
  const sign = v < 0 ? '-' : '';
  if (cur === 'IDR') return sign + 'Rp ' + Math.abs(v).toLocaleString('id-ID', { maximumFractionDigits: 0 });
  return sign + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const btsPct = v => `<span class="${v >= 0 ? 'c-green' : 'c-red'}">${v >= 0 ? '+' : ''}${v.toFixed(2)}%</span>`;
const btsPf = v => isFinite(v) ? v.toFixed(2) : '∞';
const btsIndNames = ids => ids.map(id => BTS_BY_ID[id].name).join(' + ');

function btsCleanup() {
  btsCharts.forEach(c => { try { c.remove(); } catch (_) {} });
  btsROs.forEach(r => { try { r.disconnect(); } catch (_) {} });
  btsCharts = []; btsROs = [];
}
function btsResizeAll() {
  setTimeout(() => btsCharts.forEach(c => { try { const el = c.__host; if (el && el.clientWidth) c.applyOptions({ width: el.clientWidth }); } catch (_) {} }), 30);
}

async function btsFetch(sym, o) {
  const cs = await fetchKlinesResilient(sym, o.tf, o.candles);
  if (!cs || cs.length < BTS_WARM + 40) throw new Error(`data cuma ${cs ? cs.length : 0} candle`);
  return cs;
}

async function runBtsScreener() {
  if (btsRunning) return;
  const o = btsOpts();
  if (btsMode === 'coin' && !btsSel.length) { notify('⚠ Pilih minimal 1 indikator', 'warn'); return; }
  const btn = document.getElementById('bts_run'), oldTxt = btn.textContent;
  btsRunning = true; btn.disabled = true; btn.textContent = '⏳ Memproses...';
  btsCleanup();
  document.getElementById('bts_result').innerHTML = '';
  try {
    if (btsMode === 'coin') await btsRunCoinMode(o);
    else await btsRunIndMode(o);
  } catch (e) {
    btsStatus(`❌ Gagal: ${e.message || e}.<br><span style="color:var(--muted)">Cek nama coin, atau Binance/Bybit diblok di jaringan kamu.</span>`, 'err');
  }
  btsRunning = false; btn.disabled = false; btn.textContent = oldTxt;
}

/* Mode 1: indikator tetap → cari coin terbaik */
async function btsRunCoinMode(o) {
  const syms = [...new Set(document.getElementById('bts_coins').value.split(/[\s,;]+/).map(btsSym).filter(Boolean))].slice(0, 50);
  if (!syms.length) throw new Error('daftar coin kosong');
  const ids = btsSel.slice(), rows = [], failed = [];
  let done = 0;
  const queue = syms.slice();
  const worker = async () => {
    while (queue.length) {
      const sym = queue.shift();
      try {
        const cs = await btsFetch(sym, o);
        const ind = btsComputeInds(cs, ids);
        rows.push({ sym, cs, ids, ind, res: btsBacktest(cs, ids.map(id => ind[id].st), o) });
      } catch (e) { failed.push(sym); }
      done++;
      btsStatus(`⏳ Backtest <b>${done}/${syms.length}</b> coin · ${o.tf} · ${btsIndNames(ids)}`, 'warn', done / syms.length);
    }
  };
  btsStatus(`⏳ Mengambil data ${syms.length} coin...`, 'warn', 0);
  await Promise.all([1, 2, 3, 4].map(worker));
  if (!rows.length) throw new Error('tidak ada data coin yang berhasil diambil');
  btsSort(rows, o.by, o.minTrades);

  const top = rows.slice(0, 2);
  const res = document.getElementById('bts_result');
  res.innerHTML = `<div class="bts-section">🏆 2 Coin Terbaik</div>` + top.map((r, i) => btsCardHtml(r, i, o, 'coin')).join('') + btsSummaryTable(rows, o, 'coin', 2);
  top.forEach((r, i) => btsDrawCard(r, i));
  btsStatus(`✅ ${rows.length} coin dibacktest dengan <b>${btsIndNames(ids)}</b> (${o.tf}, ${o.candles} candle).` +
    (failed.length ? ` <span class="c-yellow">Gagal: ${failed.join(', ')}</span>` : ''), 'ok');
}

/* Mode 2: coin tetap → cari kombinasi indikator terbaik (1-3 indikator) */
async function btsRunIndMode(o) {
  const sym = btsSym(document.getElementById('bts_coin').value);
  if (!sym) throw new Error('isi nama coin');
  btsStatus(`⏳ Mengambil ${o.candles} candle ${sym} (${o.tf})...`, 'warn');
  const cs = await btsFetch(sym, o);
  const allIds = BTS_IND.map(d => d.id);
  const ind = btsComputeInds(cs, allIds);
  const combos = [];
  for (let a = 0; a < allIds.length; a++) {
    combos.push([allIds[a]]);
    for (let b = a + 1; b < allIds.length; b++) {
      combos.push([allIds[a], allIds[b]]);
      for (let c = b + 1; c < allIds.length; c++) combos.push([allIds[a], allIds[b], allIds[c]]);
    }
  }
  const rows = combos.map(ids => ({ sym, cs, ids, ind, res: btsBacktest(cs, ids.map(id => ind[id].st), o) }));
  btsSort(rows, o.by, o.minTrades);

  const top = rows.slice(0, 3);
  const res = document.getElementById('bts_result');
  res.innerHTML = `<div class="bts-section">🏆 3 Indikator Terbaik untuk ${sym}</div>` + top.map((r, i) => btsCardHtml(r, i, o, 'ind')).join('') + btsSummaryTable(rows.slice(0, 15), o, 'ind', 3);
  top.forEach((r, i) => btsDrawCard(r, i));
  btsStatus(`✅ ${combos.length} kombinasi indikator (1–3 indikator) diuji pada <b>${sym}</b> ${o.tf}, ${cs.length} candle.`, 'ok');
}

function btsSummaryTable(rows, o, mode, nTop) {
  const byLbl = { ret: 'Return', wr: 'Winrate', pf: 'Profit Factor' }[o.by];
  const title = mode === 'coin' ? `📊 Ranking semua coin (urut ${byLbl})` : `📊 Ranking kombinasi indikator — ${rows[0].sym} (15 teratas, urut ${byLbl})`;
  const body = rows.map((r, i) => {
    const x = r.res, low = x.n < o.minTrades;
    return `<tr class="${i < nTop && !low ? 'bts-top' : ''}${low ? ' bts-low' : ''}">
      <td>${i + 1}</td>
      <td style="text-align:left;white-space:normal"><b>${mode === 'coin' ? r.sym : btsIndNames(r.ids)}</b>${low ? ' <span class="pill pill-warn">trade &lt; ' + o.minTrades + '</span>' : ''}</td>
      <td>${x.n}</td><td class="c-green">${x.wins}</td><td class="c-red">${x.losses}</td>
      <td><b class="${x.wr >= 50 ? 'c-green' : 'c-red'}">${x.wr.toFixed(1)}%</b></td>
      <td><b>${btsPct(x.ret)}</b></td>
      <td>${btsMoney(x.profit, o.cur)}</td><td>${btsMoney(x.final, o.cur)}</td>
      <td>${btsPf(x.pf)}</td><td class="c-red">-${x.maxDD.toFixed(1)}%</td><td>${btsPct(x.bh)}</td>
    </tr>`;
  }).join('');
  return `<div class="card mb16"><div class="card-hd">${title}</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>#</th><th style="text-align:left">${mode === 'coin' ? 'COIN' : 'INDIKATOR'}</th><th>TRADE</th><th>WIN</th><th>LOSS</th><th>WINRATE</th><th>RETURN</th><th>PROFIT</th><th>MODAL AKHIR</th><th>PF</th><th>MAX DD</th><th>BUY&amp;HOLD</th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <div class="bts-note">Modal awal ${btsMoney(o.capital, o.cur)} · fee ${o.fee}%/transaksi · baris kuning = trade kurang dari ${o.minTrades} (ditaruh di bawah). BUY&amp;HOLD = pembanding kalau beli lalu ditahan.</div></div>`;
}

function btsCardHtml(r, i, o, mode) {
  const x = r.res, medal = ['🥇', '🥈', '🥉'][i] || '#' + (i + 1);
  const head = mode === 'coin' ? r.sym : btsIndNames(r.ids);
  const sub = mode === 'coin' ? `Timeframe ${o.tf} · modal ${btsMoney(o.capital, o.cur)}` : `${r.sym} · timeframe ${o.tf} · modal ${btsMoney(o.capital, o.cur)}`;
  const tags = r.ids.map(id => `<span class="bts-tag">${BTS_BY_ID[id].name}</span>`).join('');
  const kpi = (l, v, sub2, extra) => `<div class="bts-kpi"><div class="l">${l}</div><div class="v">${v}</div>${sub2 ? `<div class="s">${sub2}</div>` : ''}${extra || ''}</div>`;
  const legend = [];
  r.ids.forEach(id => {
    const p = r.ind[id].plot;
    (p.overlay || []).forEach(l => legend.push(`<span><i style="background:${l.c}"></i>${l.n}</span>`));
  });
  legend.push('<span><b class="c-green">▲ BUY</b></span><span><b class="c-red">▼ SELL</b></span>');
  const oscs = r.ids.filter(id => r.ind[id].plot.osc);
  const rowsHtml = x.trades.map((t, k) => `<tr>
      <td>${k + 1}</td><td>${fmtDateTime(t.inT)}</td><td>${fmtN(t.inP)}</td>
      <td>${t.open ? '<span class="pill pill-open">MASIH OPEN</span>' : fmtDateTime(t.outT)}</td><td>${fmtN(t.outP)}</td>
      <td>${btsMoney(t.cost, o.cur)}</td><td>${btsPct(t.pct)}</td><td class="${t.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(t.pnl, o.cur)}</td>
      <td>${t.bars}</td><td><span class="pill ${t.pnl > 0 ? 'pill-win' : 'pill-loss'}">${t.pnl > 0 ? 'WIN' : 'LOSS'}</span></td></tr>`).join('');
  return `<div class="card mb16 bts-card">
    <div class="bts-card-top">
      <div class="bts-medal">${medal}</div>
      <div><div class="bts-card-title">${head}</div><div class="bts-card-sub">${sub}</div>${mode === 'coin' ? `<div class="bts-tags">${tags}</div>` : ''}</div>
      <div class="bts-big-ret"><div class="l">RETURN</div><div class="v ${x.ret >= 0 ? 'c-green' : 'c-red'}">${x.ret >= 0 ? '+' : ''}${x.ret.toFixed(2)}%</div></div>
    </div>
    <div class="bts-kpis">
      ${kpi('WINRATE', `<span class="${x.wr >= 50 ? 'c-green' : 'c-red'}">${x.wr.toFixed(1)}%</span>`, `${x.wins} win · ${x.losses} loss`, `<div class="bts-wrbar"><i style="width:${x.wr.toFixed(1)}%"></i></div>`)}
      ${kpi('PROFIT', `<span class="${x.profit >= 0 ? 'c-green' : 'c-red'}">${btsMoney(x.profit, o.cur)}</span>`, 'modal akhir ' + btsMoney(x.final, o.cur))}
      ${kpi('JUMLAH TRADE', x.n, 'profit factor ' + btsPf(x.pf))}
      ${kpi('MAX DRAWDOWN', `<span class="c-red">-${x.maxDD.toFixed(1)}%</span>`, 'buy&amp;hold ' + (x.bh >= 0 ? '+' : '') + x.bh.toFixed(2) + '%')}
    </div>
    <div class="bts-legend">${legend.join('')}</div>
    <div class="bts-chartwrap">
      <div class="bts-chart" id="bts-ch-${i}"></div>
      ${oscs.map(id => `<div class="bts-sub" id="bts-sub-${i}-${id}"><span class="bts-sub-lbl">${r.ind[id].plot.osc.lbl}</span></div>`).join('')}
    </div>
    <details class="bts-details"><summary>📋 Tabel trade (${x.n})</summary>
      <div class="tbl-wrap mt8"><table>
        <thead><tr><th>#</th><th>BUY</th><th>HARGA BUY</th><th>SELL</th><th>HARGA SELL</th><th>MODAL</th><th>RETURN</th><th>P/L</th><th>CANDLE</th><th>HASIL</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="10" class="c-muted">Tidak ada trade di periode ini.</td></tr>'}</tbody>
      </table></div>
    </details>
  </div>`;
}

function btsDec(p) {
  const a = Math.abs(p);
  return a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : a >= 0.0001 ? 7 : 9;
}

function btsDrawCard(r, i) {
  if (typeof LightweightCharts === 'undefined') return;
  const cs = r.cs, times = cs.map(c => Math.floor(c.t / 1000) + BTS_TZ);
  const dec = btsDec(cs[cs.length - 1].c), minMove = 1 / Math.pow(10, dec);
  const base = (el, showTime, h) => ({
    width: el.clientWidth || 600, height: h,
    layout: { background: { color: '#0e1219' }, textColor: '#99a7c6', fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, attributionLogo: false },
    grid: { vertLines: { color: 'rgba(44,58,86,0.3)' }, horzLines: { color: 'rgba(44,58,86,0.3)' } },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#2c3a56', minimumWidth: 86 },
    timeScale: { borderColor: '#2c3a56', visible: showTime, timeVisible: true, secondsVisible: false, rightOffset: 4 }
  });
  const track = (ch, el) => {
    ch.__host = el; btsCharts.push(ch);
    const ro = new ResizeObserver(() => { try { if (el.clientWidth) ch.applyOptions({ width: el.clientWidth }); } catch (_) {} });
    ro.observe(el); btsROs.push(ro);
    return ch;
  };
  const lineOpt = (c, extra) => Object.assign({ color: c, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, extra || {});
  const oscs = r.ids.filter(id => r.ind[id].plot.osc);

  // main: candle + overlay + marker BUY/SELL
  const mainEl = document.getElementById('bts-ch-' + i);
  const main = track(LightweightCharts.createChart(mainEl, base(mainEl, !oscs.length, mainEl.clientHeight || 340)), mainEl);
  const cand = main.addCandlestickSeries({ upColor: '#00e5a0', downColor: '#ff5470', borderUpColor: '#00e5a0', borderDownColor: '#ff5470', wickUpColor: '#00e5a0', wickDownColor: '#ff5470', priceFormat: { type: 'price', precision: dec, minMove } });
  cand.setData(cs.map((c, k) => ({ time: times[k], open: c.o, high: c.h, low: c.l, close: c.c })));
  r.ids.forEach(id => (r.ind[id].plot.overlay || []).forEach(l => {
    main.addLineSeries(lineOpt(l.c, l.dots ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 } : { lineStyle: l.s || 0 }))
      .setData(_stratLwLine(times, l.v));
  }));
  const tOf = ms => Math.floor(ms / 1000) + BTS_TZ;
  const marks = [];
  r.res.trades.forEach(t => {
    marks.push({ time: tOf(t.inT), position: 'belowBar', color: '#00e5a0', shape: 'arrowUp', text: 'BUY' });
    if (!t.open) marks.push({ time: tOf(t.outT), position: 'aboveBar', color: '#ff5470', shape: 'arrowDown', text: 'SELL ' + (t.pct >= 0 ? '+' : '') + t.pct.toFixed(1) + '%' });
  });
  marks.sort((a, b) => a.time - b.time);
  try { cand.setMarkers(marks); } catch (_) {}

  // panel osilator
  const group = [main];
  oscs.forEach((id, k) => {
    const p = r.ind[id].plot.osc, el = document.getElementById(`bts-sub-${i}-${id}`);
    const ch = track(LightweightCharts.createChart(el, base(el, k === oscs.length - 1, el.clientHeight || 110)), el);
    if (p.hist) {
      ch.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'price', precision: dec, minMove } })
        .setData(p.hist.map((v, j) => v == null ? { time: times[j] } : { time: times[j], value: v, color: v >= 0 ? 'rgba(47,191,138,.7)' : 'rgba(255,84,112,.7)' }));
    }
    p.lines.forEach((l, j) => {
      const s = ch.addLineSeries(lineOpt(l.c, p.hist ? { priceFormat: { type: 'price', precision: dec, minMove } } : {}));
      s.setData(_stratLwLine(times, l.v));
      if (j === 0) (p.levels || []).forEach(v => s.createPriceLine({ price: v, color: 'rgba(153,167,198,0.35)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true }));
    });
    group.push(ch);
  });

  // sinkron geser/zoom antar panel
  let syncing = false;
  group.forEach(ch => ch.timeScale().subscribeVisibleLogicalRangeChange(rg => {
    if (syncing || !rg) return;
    syncing = true;
    group.forEach(o => { if (o !== ch) try { o.timeScale().setVisibleLogicalRange(rg); } catch (_) {} });
    syncing = false;
  }));
  const last = cs.length - 1;
  main.timeScale().setVisibleLogicalRange({ from: Math.max(0, last - 300), to: last + 4 });
}

function initBtsScreener() {
  if (!document.getElementById('bts-ind-grid')) return;
  document.getElementById('bts_coins').value = BTS_DEFAULT_COINS;
  document.getElementById('bts-coin-quick').innerHTML = BTS_QUICK_COINS.map(c =>
    `<button class="bts-pill" onclick="document.getElementById('bts_coin').value='${c}USDT'">${c}</button>`).join('');
  btsCurPresets();
  setBtsMode('coin');
  btsUpdateHint();
}
document.addEventListener('DOMContentLoaded', initBtsScreener);
