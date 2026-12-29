/* ============================================================
   BACKTEST SCREENER — menu "Hasil Backtest" → tab "Screener Indikator"
   Mode 1 (coin) : user pilih 1-3 indikator → scan banyak coin → 2 coin terbaik.
   Mode 2 (ind)  : user pilih 1 coin → uji semua kombinasi 1-3 indikator → 3 terbaik.
   Metode: LONG dibuka saat SEMUA indikator terpilih bullish, ditutup saat SALAH
   SATU berbalik bearish. SHORT kebalikannya. Sinyal dinilai di close candle,
   eksekusi di open candle berikutnya. Modal dipakai penuh tanpa leverage &
   berbunga (compounding); fee dipotong tiap transaksi (buka & tutup).
   Bergantung pada fungsi global di index.html: fetchKlinesResilient,
   _stratEMA, _stratSMA, _stratRSI, _stratStochRSI, _stratMACD, _stratBoll,
   _stratPSAR, _stratLwLine, fmtN, fmtDateTime, notify.
============================================================ */

const BTS_WARM = 60;                       // minimal candle pemanasan (tidak ditradingkan)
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
const BTS_CATS = { trend: 'Trend', mom: 'Momentum', vol: 'Volatilitas', volu: 'Volume' };

let btsMode = 'coin';
let btsSel = ['ema9_21', 'rsi'];
let btsCat = 'all';
let btsCharts = [];
let btsROs = [];
let btsRunning = false;

/* ---------- util indikator ---------- */
const btsNull = n => new Array(n).fill(null);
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
function btsTrend(a, b) { return a.map((v, i) => (v == null || b[i] == null) ? 0 : (v > b[i] ? 1 : v < b[i] ? -1 : 0)); }
function btsSign(a, lvl) { return a.map(v => v == null ? 0 : v > (lvl || 0) ? 1 : v < (lvl || 0) ? -1 : 0); }
function btsRev(a, lo, hi) { return btsLatch(a.map((_, i) => btsUp(a, lo, i) ? 1 : btsDn(a, hi, i) ? -1 : 0)); }
function btsRollMax(a, p, excl) {
  const n = a.length, o = btsNull(n), off = excl ? 1 : 0;
  for (let i = p - 1 + off; i < n; i++) { let m = -Infinity; for (let j = i - p + 1 - off; j <= i - off; j++) m = Math.max(m, a[j]); o[i] = m; }
  return o;
}
function btsRollMin(a, p, excl) {
  const n = a.length, o = btsNull(n), off = excl ? 1 : 0;
  for (let i = p - 1 + off; i < n; i++) { let m = Infinity; for (let j = i - p + 1 - off; j <= i - off; j++) m = Math.min(m, a[j]); o[i] = m; }
  return o;
}
function btsRollSum(a, p) {
  const n = a.length, o = btsNull(n); let s = 0;
  for (let i = 0; i < n; i++) { s += a[i] || 0; if (i >= p) s -= a[i - p] || 0; if (i >= p - 1) o[i] = s; }
  return o;
}
function btsWMA(a, p) {
  const n = a.length, o = btsNull(n), den = p * (p + 1) / 2;
  for (let i = p - 1; i < n; i++) { let s = 0, ok = true; for (let j = 0; j < p; j++) { const v = a[i - j]; if (v == null) { ok = false; break; } s += v * (p - j); } if (ok) o[i] = s / den; }
  return o;
}
function btsEMAn(a, p) { // EMA atas array yang diawali null
  const o = btsNull(a.length), k = 2 / (p + 1); let prev = null;
  for (let i = 0; i < a.length; i++) { if (a[i] == null) continue; prev = prev == null ? a[i] : a[i] * k + prev * (1 - k); o[i] = prev; }
  return o;
}
function btsWilderATR(cs, p) {
  const n = cs.length, out = btsNull(n); let a = null, sum = 0;
  for (let i = 0; i < n; i++) {
    const c = cs[i], pc = i ? cs[i - 1].c : c.c;
    const tr = Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
    if (i < p) { sum += tr; if (i === p - 1) { a = sum / p; out[i] = a; } }
    else { a = (a * (p - 1) + tr) / p; out[i] = a; }
  }
  return out;
}
const btsOsc = (lbl, lines, levels, hist) => ({ osc: { lbl, lines, levels: levels || [], hist } });
const btsL = (n, c, v, extra) => Object.assign({ n, c, v }, extra || {});

/* ---------- pabrik indikator ---------- */
function btsMaCross(id, name, kind, f, s, cf, cs2, warm) {
  return { id, g: 'trend', name, warm, k: 'moving average ma ema sma cross golden death',
    desc: `▲ ${kind}${f} di atas ${kind}${s} · ▼ ${kind}${f} di bawah ${kind}${s}`,
    calc(cs, C) { const fn = kind === 'EMA' ? _stratEMA : _stratSMA, a = fn(C, f), b = fn(C, s);
      return { st: btsTrend(a, b), plot: { overlay: [btsL(kind + f, cf, a), btsL(kind + s, cs2, b)] } }; } };
}

/* ---------- daftar indikator ----------
   calc(cs, C) → { st: state per candle (+1 bullish / -1 bearish / 0 netral), plot }
   plot.overlay: garis di atas candle; plot.osc: panel bawah. warm: candle pemanasan. */
const BTS_IND = [
  /* ===== TREND ===== */
  btsMaCross('ema9_21', 'EMA Cross 9/21', 'EMA', 9, 21, '#f5c518', '#3aa0ff'),
  btsMaCross('ema20_50', 'EMA Cross 20/50', 'EMA', 20, 50, '#f5c518', '#8b80f9', 100),
  btsMaCross('ema50_200', 'EMA Cross 50/200', 'EMA', 50, 200, '#3aa0ff', '#e661c9', 200),
  btsMaCross('sma20_50', 'MA Cross 20/50', 'SMA', 20, 50, '#e661c9', '#8b80f9'),
  btsMaCross('sma50_200', 'Golden / Death Cross 50/200', 'SMA', 50, 200, '#f5a623', '#8b80f9', 200),
  { id: 'ema200', g: 'trend', name: 'Harga vs EMA 200', warm: 200, k: 'moving average trend filter',
    desc: '▲ close di atas EMA200 · ▼ close di bawah EMA200',
    calc(cs, C) { const e = _stratEMA(C, 200); return { st: btsTrend(C, e), plot: { overlay: [btsL('EMA200', '#e661c9', e)] } }; } },
  { id: 'hma', g: 'trend', name: 'Hull MA 21 (arah)', k: 'hma hull moving average slope',
    desc: '▲ HMA naik · ▼ HMA turun',
    calc(cs, C) { const p = 21, w1 = btsWMA(C, Math.round(p / 2)), w2 = btsWMA(C, p);
      const raw = C.map((_, i) => w1[i] == null || w2[i] == null ? null : 2 * w1[i] - w2[i]);
      const h = btsWMA(raw, Math.round(Math.sqrt(p)));
      return { st: h.map((v, i) => i && v != null && h[i - 1] != null ? (v > h[i - 1] ? 1 : v < h[i - 1] ? -1 : 0) : 0), plot: { overlay: [btsL('HMA21', '#3ad6ff', h)] } }; } },
  { id: 'ichi', g: 'trend', name: 'Ichimoku Cloud', warm: 80, k: 'kumo tenkan kijun cloud',
    desc: '▲ harga di atas awan & Tenkan > Kijun · ▼ di bawah awan & Tenkan < Kijun',
    calc(cs, C) { const H = cs.map(c => c.h), L = cs.map(c => c.l), n = cs.length;
      const mid = p => { const a = btsRollMax(H, p), b = btsRollMin(L, p); return a.map((v, i) => v == null ? null : (v + b[i]) / 2); };
      const t = mid(9), k = mid(26), b52 = mid(52), sa = btsNull(n), sb = btsNull(n);
      for (let i = 26; i < n; i++) { if (t[i - 26] != null && k[i - 26] != null) sa[i] = (t[i - 26] + k[i - 26]) / 2; sb[i] = b52[i - 26]; }
      const st = C.map((c, i) => { if (sa[i] == null || sb[i] == null || t[i] == null) return 0;
        const top = Math.max(sa[i], sb[i]), bot = Math.min(sa[i], sb[i]);
        return c > top && t[i] > k[i] ? 1 : c < bot && t[i] < k[i] ? -1 : 0; });
      return { st, plot: { overlay: [btsL('Tenkan', '#3aa0ff', t), btsL('Kijun', '#ff5470', k), btsL('Span A', 'rgba(0,229,160,.6)', sa), btsL('Span B', 'rgba(255,84,112,.6)', sb)] } }; } },
  { id: 'st', g: 'trend', name: 'Supertrend 10/3', k: 'atr trailing',
    desc: '▲ trend Supertrend naik · ▼ trend turun',
    calc(cs) { const atr = btsWilderATR(cs, 10), n = cs.length, st = new Array(n).fill(0), upL = btsNull(n), dnL = btsNull(n);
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
      return { st, plot: { overlay: [btsL('ST Up', '#00e5a0', upL), btsL('ST Down', '#ff5470', dnL)] } }; } },
  { id: 'psar', g: 'trend', name: 'Parabolic SAR', k: 'sar stop and reverse',
    desc: '▲ harga di atas SAR · ▼ harga di bawah SAR',
    calc(cs, C) { const sar = _stratPSAR(cs.map(c => ({ high: c.h, low: c.l, close: c.c })), 0.02, 0.02, 0.2);
      return { st: C.map((c, i) => i < 2 || sar[i] == null ? 0 : c > sar[i] ? 1 : -1), plot: { overlay: [btsL('SAR', '#f5c518', sar, { dots: true })] } }; } },
  { id: 'adx', g: 'trend', name: 'ADX / DMI 14', k: 'directional movement di plus minus',
    desc: '▲ +DI > -DI & ADX ≥ 20 · ▼ -DI > +DI & ADX ≥ 20',
    calc(cs) { const p = 14, n = cs.length, pdi = btsNull(n), ndi = btsNull(n), adx = btsNull(n);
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
      const st = adx.map((v, i) => v == null || v < 20 ? 0 : pdi[i] > ndi[i] ? 1 : ndi[i] > pdi[i] ? -1 : 0);
      return { st, plot: btsOsc('ADX / DMI 14', [btsL('ADX', '#f5c518', adx), btsL('+DI', '#3fd07a', pdi), btsL('-DI', '#ff5470', ndi)], [20]) }; } },
  { id: 'aroon', g: 'trend', name: 'Aroon 25', k: 'aroon up down',
    desc: '▲ Aroon Up > Down & Up ≥ 70 · ▼ Aroon Down > Up & Down ≥ 70',
    calc(cs) { const p = 25, n = cs.length, up = btsNull(n), dn = btsNull(n);
      for (let i = p; i < n; i++) { let hi = i, lo = i; for (let j = i - p; j <= i; j++) { if (cs[j].h >= cs[hi].h) hi = j; if (cs[j].l <= cs[lo].l) lo = j; } up[i] = 100 * (p - (i - hi)) / p; dn[i] = 100 * (p - (i - lo)) / p; }
      const ev = up.map((u, i) => u == null ? 0 : u > dn[i] && u >= 70 ? 1 : dn[i] > u && dn[i] >= 70 ? -1 : 0);
      return { st: btsLatch(ev), plot: btsOsc('Aroon 25', [btsL('Up', '#3fd07a', up), btsL('Down', '#ff5470', dn)], [70]) }; } },
  { id: 'vortex', g: 'trend', name: 'Vortex 14', k: 'vi plus minus',
    desc: '▲ VI+ > VI- · ▼ VI- > VI+',
    calc(cs) { const p = 14, n = cs.length, vp = [0], vm = [0], tr = [0];
      for (let i = 1; i < n; i++) { vp.push(Math.abs(cs[i].h - cs[i - 1].l)); vm.push(Math.abs(cs[i].l - cs[i - 1].h)); tr.push(Math.max(cs[i].h - cs[i].l, Math.abs(cs[i].h - cs[i - 1].c), Math.abs(cs[i].l - cs[i - 1].c))); }
      const sp = btsRollSum(vp, p), sm = btsRollSum(vm, p), st2 = btsRollSum(tr, p);
      const a = sp.map((v, i) => i < p || !st2[i] ? null : v / st2[i]), b = sm.map((v, i) => i < p || !st2[i] ? null : v / st2[i]);
      return { st: btsTrend(a, b), plot: btsOsc('Vortex 14', [btsL('VI+', '#3fd07a', a), btsL('VI-', '#ff5470', b)], [1]) }; } },
  { id: 'macd', g: 'trend', name: 'MACD Cross 12/26/9', k: 'macd signal',
    desc: '▲ MACD di atas Signal · ▼ MACD di bawah Signal',
    calc(cs, C) { const m = _stratMACD(C, 12, 26, 9);
      return { st: btsTrend(m.dif, m.dea), plot: btsOsc('MACD 12/26/9', [btsL('MACD', '#3fd07a', m.dif), btsL('Signal', '#f5a623', m.dea)], [], m.hist) }; } },
  { id: 'macd0', g: 'trend', name: 'MACD Zero Line', k: 'macd nol',
    desc: '▲ MACD di atas 0 · ▼ MACD di bawah 0',
    calc(cs, C) { const m = _stratMACD(C, 12, 26, 9);
      return { st: btsSign(m.dif), plot: btsOsc('MACD (garis 0)', [btsL('MACD', '#3fd07a', m.dif), btsL('Signal', '#f5a623', m.dea)], [0], m.hist) }; } },
  { id: 'trix', g: 'trend', name: 'TRIX 15/9', k: 'triple exponential',
    desc: '▲ TRIX di atas Signal · ▼ TRIX di bawah Signal',
    calc(cs, C) { const e3 = btsEMAn(btsEMAn(_stratEMA(C, 15), 15), 15);
      const t = e3.map((v, i) => i && v != null && e3[i - 1] ? (v / e3[i - 1] - 1) * 100 : null), s = btsEMAn(t, 9);
      return { st: btsTrend(t, s), plot: btsOsc('TRIX 15/9', [btsL('TRIX', '#3ad6ff', t), btsL('Signal', '#f5a623', s)], [0]) }; } },
  { id: 'linreg', g: 'trend', name: 'Linear Regression Slope 20', k: 'regresi slope kemiringan',
    desc: '▲ kemiringan regresi 20 candle positif · ▼ negatif',
    calc(cs, C) { const p = 20, n = C.length, sl = btsNull(n), sx = p * (p - 1) / 2, sxx = (p - 1) * p * (2 * p - 1) / 6;
      for (let i = p - 1; i < n; i++) { let sy = 0, sxy = 0; for (let j = 0; j < p; j++) { const y = C[i - p + 1 + j]; sy += y; sxy += j * y; } sl[i] = (p * sxy - sx * sy) / (p * sxx - sx * sx) / C[i] * 100; }
      return { st: btsSign(sl), plot: btsOsc('LinReg Slope 20 (%)', [btsL('Slope', '#8b80f9', sl)], [0]) }; } },
  { id: 'ha', g: 'trend', name: 'Heikin Ashi (2 candle)', k: 'heiken ashi candle warna',
    desc: '▲ 2 candle HA hijau berturut · ▼ 2 candle HA merah berturut',
    calc(cs) { const n = cs.length, d = new Array(n).fill(0); let ho = (cs[0].o + cs[0].c) / 2, prevHc = null;
      for (let i = 0; i < n; i++) { const c = cs[i], hc = (c.o + c.h + c.l + c.c) / 4; if (prevHc != null) ho = (ho + prevHc) / 2; d[i] = hc > ho ? 1 : hc < ho ? -1 : 0; prevHc = hc; }
      const ev = d.map((v, i) => i && v === d[i - 1] ? v : 0);
      return { st: btsLatch(ev), plot: {} }; } },

  /* ===== MOMENTUM ===== */
  { id: 'rsi', g: 'mom', name: 'RSI 14 (30/70)', k: 'relative strength oversold overbought',
    desc: '▲ RSI naik tembus 30 · ▼ RSI turun tembus 70',
    calc(cs, C) { const r = _stratRSI(C, 14); return { st: btsRev(r, 30, 70), plot: btsOsc('RSI 14', [btsL('RSI', '#f5c518', r)], [30, 70]) }; } },
  { id: 'rsi50', g: 'mom', name: 'RSI 14 Garis 50', k: 'relative strength midline',
    desc: '▲ RSI di atas 50 · ▼ RSI di bawah 50',
    calc(cs, C) { const r = _stratRSI(C, 14); return { st: btsSign(r, 50), plot: btsOsc('RSI 14', [btsL('RSI', '#f5c518', r)], [50]) }; } },
  { id: 'stochrsi', g: 'mom', name: 'Stoch RSI 14,3,3', k: 'stochastic rsi k d',
    desc: '▲ %K cross up %D di bawah 20 · ▼ %K cross down %D di atas 80',
    calc(cs, C) { const s = _stratStochRSI(_stratRSI(C, 14), 14, 3, 3);
      const ev = C.map((_, i) => (btsUp(s.k, s.d, i) && s.k[i - 1] <= 20) ? 1 : (btsDn(s.k, s.d, i) && s.k[i - 1] >= 80) ? -1 : 0);
      return { st: btsLatch(ev), plot: btsOsc('Stoch RSI', [btsL('%K', '#3fd07a', s.k), btsL('%D', '#f5a623', s.d)], [20, 80]) }; } },
  { id: 'stoch', g: 'mom', name: 'Stochastic 14,3,3', k: 'stochastic oscillator k d',
    desc: '▲ %K cross up %D di bawah 20 · ▼ %K cross down %D di atas 80',
    calc(cs) { const H = btsRollMax(cs.map(c => c.h), 14), L = btsRollMin(cs.map(c => c.l), 14);
      const raw = cs.map((c, i) => H[i] == null ? null : H[i] === L[i] ? 50 : (c.c - L[i]) / (H[i] - L[i]) * 100);
      const k = _stratSMAn(raw, 3), d = _stratSMAn(k, 3);
      const ev = cs.map((_, i) => (btsUp(k, d, i) && k[i - 1] <= 20) ? 1 : (btsDn(k, d, i) && k[i - 1] >= 80) ? -1 : 0);
      return { st: btsLatch(ev), plot: btsOsc('Stochastic 14,3,3', [btsL('%K', '#3fd07a', k), btsL('%D', '#f5a623', d)], [20, 80]) }; } },
  { id: 'cci', g: 'mom', name: 'CCI 20 (±100)', k: 'commodity channel',
    desc: '▲ CCI naik tembus -100 · ▼ CCI turun tembus +100',
    calc(cs) { const p = 20, n = cs.length, tp = cs.map(c => (c.h + c.l + c.c) / 3), cci = btsNull(n);
      for (let i = p - 1; i < n; i++) { let s = 0; for (let j = i - p + 1; j <= i; j++) s += tp[j]; const m = s / p; let md = 0; for (let j = i - p + 1; j <= i; j++) md += Math.abs(tp[j] - m); md /= p; cci[i] = md ? (tp[i] - m) / (0.015 * md) : 0; }
      return { st: btsRev(cci, -100, 100), plot: btsOsc('CCI 20', [btsL('CCI', '#3aa0ff', cci)], [-100, 100]) }; } },
  { id: 'willr', g: 'mom', name: 'Williams %R 14', k: 'williams percent r',
    desc: '▲ %R naik tembus -80 · ▼ %R turun tembus -20',
    calc(cs) { const H = btsRollMax(cs.map(c => c.h), 14), L = btsRollMin(cs.map(c => c.l), 14);
      const w = cs.map((c, i) => H[i] == null ? null : H[i] === L[i] ? -50 : (H[i] - c.c) / (H[i] - L[i]) * -100);
      return { st: btsRev(w, -80, -20), plot: btsOsc('Williams %R 14', [btsL('%R', '#e661c9', w)], [-80, -20]) }; } },
  { id: 'roc', g: 'mom', name: 'ROC 12', k: 'rate of change momentum',
    desc: '▲ ROC di atas 0 · ▼ ROC di bawah 0',
    calc(cs, C) { const r = C.map((c, i) => i >= 12 ? (c / C[i - 12] - 1) * 100 : null);
      return { st: btsSign(r), plot: btsOsc('ROC 12 (%)', [btsL('ROC', '#3ad6ff', r)], [0]) }; } },
  { id: 'ao', g: 'mom', name: 'Awesome Oscillator', k: 'ao bill williams',
    desc: '▲ AO di atas 0 · ▼ AO di bawah 0',
    calc(cs) { const m = cs.map(c => (c.h + c.l) / 2), a = _stratSMA(m, 5), b = _stratSMA(m, 34);
      const ao = m.map((_, i) => a[i] == null || b[i] == null ? null : a[i] - b[i]);
      return { st: btsSign(ao), plot: btsOsc('Awesome Oscillator', [], [0], ao) }; } },
  { id: 'uo', g: 'mom', name: 'Ultimate Oscillator 7/14/28', k: 'ultimate',
    desc: '▲ UO naik tembus 30 · ▼ UO turun tembus 70',
    calc(cs) { const n = cs.length, bp = [0], tr = [0];
      for (let i = 1; i < n; i++) { const lo = Math.min(cs[i].l, cs[i - 1].c), hi = Math.max(cs[i].h, cs[i - 1].c); bp.push(cs[i].c - lo); tr.push(hi - lo); }
      const av = p => { const b = btsRollSum(bp, p), t = btsRollSum(tr, p); return b.map((v, i) => v == null || !t[i] ? null : v / t[i]); };
      const a7 = av(7), a14 = av(14), a28 = av(28);
      const uo = a28.map((v, i) => v == null || i < 28 ? null : 100 * (4 * a7[i] + 2 * a14[i] + v) / 7);
      return { st: btsRev(uo, 30, 70), plot: btsOsc('Ultimate Osc', [btsL('UO', '#f5a623', uo)], [30, 70]) }; } },
  { id: 'cmo', g: 'mom', name: 'Chande Momentum 14', k: 'cmo chande',
    desc: '▲ CMO naik tembus -50 · ▼ CMO turun tembus +50',
    calc(cs, C) { const up = C.map((c, i) => i ? Math.max(c - C[i - 1], 0) : 0), dn = C.map((c, i) => i ? Math.max(C[i - 1] - c, 0) : 0);
      const su = btsRollSum(up, 14), sd = btsRollSum(dn, 14);
      const m = su.map((u, i) => u == null || i < 14 || !(u + sd[i]) ? null : 100 * (u - sd[i]) / (u + sd[i]));
      return { st: btsRev(m, -50, 50), plot: btsOsc('CMO 14', [btsL('CMO', '#8b80f9', m)], [-50, 50]) }; } },
  { id: 'tsi', g: 'mom', name: 'TSI 25/13', k: 'true strength index',
    desc: '▲ TSI di atas Signal · ▼ TSI di bawah Signal',
    calc(cs, C) { const mo = C.map((c, i) => i ? c - C[i - 1] : null), ab = mo.map(v => v == null ? null : Math.abs(v));
      const a = btsEMAn(btsEMAn(mo, 25), 13), b = btsEMAn(btsEMAn(ab, 25), 13);
      const t = a.map((v, i) => v == null || !b[i] || i < 38 ? null : 100 * v / b[i]), s = btsEMAn(t, 7);
      return { st: btsTrend(t, s), plot: btsOsc('TSI 25/13', [btsL('TSI', '#3ad6ff', t), btsL('Signal', '#f5a623', s)], [0]) }; } },

  /* ===== VOLATILITAS ===== */
  { id: 'bb', g: 'vol', name: 'Bollinger Reversal 20/2', k: 'bollinger band mean reversion pantul',
    desc: '▲ close di bawah band bawah · ▼ close di atas band atas',
    calc(cs, C) { const b = _stratBoll(C, 20, 2), ev = C.map((c, i) => b.dn[i] == null ? 0 : c < b.dn[i] ? 1 : c > b.up[i] ? -1 : 0);
      return { st: btsLatch(ev), plot: { overlay: [btsL('BB Up', '#2fbf8a', b.up), btsL('BB Mid', '#2fbf8a', b.mid, { s: 2 }), btsL('BB Low', '#2fbf8a', b.dn)] } }; } },
  { id: 'bbbo', g: 'vol', name: 'Bollinger Breakout 20/2', k: 'bollinger band breakout jebol',
    desc: '▲ close tembus band atas · ▼ close tembus band bawah',
    calc(cs, C) { const b = _stratBoll(C, 20, 2), ev = C.map((c, i) => b.dn[i] == null ? 0 : c > b.up[i] ? 1 : c < b.dn[i] ? -1 : 0);
      return { st: btsLatch(ev), plot: { overlay: [btsL('BB Up', '#2fbf8a', b.up), btsL('BB Mid', '#2fbf8a', b.mid, { s: 2 }), btsL('BB Low', '#2fbf8a', b.dn)] } }; } },
  { id: 'kc', g: 'vol', name: 'Keltner Breakout 20/2', k: 'keltner channel atr',
    desc: '▲ close tembus Keltner atas · ▼ close tembus Keltner bawah',
    calc(cs, C) { const m = _stratEMA(C, 20), a = btsWilderATR(cs, 10);
      const up = m.map((v, i) => a[i] == null ? null : v + 2 * a[i]), dn = m.map((v, i) => a[i] == null ? null : v - 2 * a[i]);
      const ev = C.map((c, i) => up[i] == null ? 0 : c > up[i] ? 1 : c < dn[i] ? -1 : 0);
      return { st: btsLatch(ev), plot: { overlay: [btsL('KC Up', '#3aa0ff', up), btsL('KC Mid', '#3aa0ff', m, { s: 2 }), btsL('KC Low', '#3aa0ff', dn)] } }; } },
  { id: 'donch', g: 'vol', name: 'Donchian Breakout 20', k: 'donchian channel turtle breakout',
    desc: '▲ close tembus high 20 candle · ▼ close tembus low 20 candle',
    calc(cs) { const hi = btsRollMax(cs.map(c => c.h), 20, true), lo = btsRollMin(cs.map(c => c.l), 20, true);
      const ev = cs.map((c, i) => hi[i] != null && c.c > hi[i] ? 1 : lo[i] != null && c.c < lo[i] ? -1 : 0);
      return { st: btsLatch(ev), plot: { overlay: [btsL('High 20', '#3aa0ff', hi), btsL('Low 20', '#f5a623', lo)] } }; } },
  { id: 'chand', g: 'vol', name: 'Chandelier Exit 22/3', k: 'chandelier atr trailing stop',
    desc: '▲ close tembus stop short · ▼ close tembus stop long',
    calc(cs) { const n = cs.length, a = btsWilderATR(cs, 22), H = btsRollMax(cs.map(c => c.h), 22), L = btsRollMin(cs.map(c => c.l), 22);
      const ls = H.map((v, i) => v == null || a[i] == null ? null : v - 3 * a[i]), ss = L.map((v, i) => v == null || a[i] == null ? null : v + 3 * a[i]);
      const st = new Array(n).fill(0), lL = btsNull(n), sL = btsNull(n); let d = 0;
      for (let i = 1; i < n; i++) { if (ss[i - 1] != null && cs[i].c > ss[i - 1]) d = 1; else if (ls[i - 1] != null && cs[i].c < ls[i - 1]) d = -1; st[i] = d; if (d === 1) lL[i] = ls[i]; else if (d === -1) sL[i] = ss[i]; }
      return { st, plot: { overlay: [btsL('Stop Long', '#00e5a0', lL, { s: 2 }), btsL('Stop Short', '#ff5470', sL, { s: 2 })] } }; } },

  /* ===== VOLUME ===== */
  { id: 'mfi', g: 'volu', name: 'MFI 14 (20/80)', k: 'money flow index',
    desc: '▲ MFI naik tembus 20 · ▼ MFI turun tembus 80',
    calc(cs) { const p = 14, n = cs.length, tp = cs.map(c => (c.h + c.l + c.c) / 3), m = btsNull(n);
      for (let i = p; i < n; i++) { let pos = 0, neg = 0; for (let j = i - p + 1; j <= i; j++) { const f = tp[j] * cs[j].v; if (tp[j] > tp[j - 1]) pos += f; else if (tp[j] < tp[j - 1]) neg += f; } m[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg); }
      return { st: btsRev(m, 20, 80), plot: btsOsc('MFI 14', [btsL('MFI', '#8b80f9', m)], [20, 80]) }; } },
  { id: 'obv', g: 'volu', name: 'OBV vs EMA 20', k: 'on balance volume',
    desc: '▲ OBV di atas EMA20-nya · ▼ OBV di bawah EMA20-nya',
    calc(cs) { const o = [0]; for (let i = 1; i < cs.length; i++) o.push(o[i - 1] + (cs[i].c > cs[i - 1].c ? cs[i].v : cs[i].c < cs[i - 1].c ? -cs[i].v : 0));
      const e = _stratEMA(o, 20);
      return { st: btsTrend(o, e).map((v, i) => i < 20 ? 0 : v), plot: btsOsc('OBV', [btsL('OBV', '#3ad6ff', o), btsL('EMA20', '#f5a623', e)]) }; } },
  { id: 'cmf', g: 'volu', name: 'Chaikin Money Flow 20', k: 'cmf chaikin',
    desc: '▲ CMF di atas +0,05 · ▼ CMF di bawah -0,05',
    calc(cs) { const mfv = cs.map(c => c.h === c.l ? 0 : ((c.c - c.l) - (c.h - c.c)) / (c.h - c.l) * c.v);
      const a = btsRollSum(mfv, 20), b = btsRollSum(cs.map(c => c.v), 20), m = a.map((v, i) => v == null || !b[i] ? null : v / b[i]);
      return { st: btsLatch(m.map(v => v == null ? 0 : v > 0.05 ? 1 : v < -0.05 ? -1 : 0)), plot: btsOsc('CMF 20', [btsL('CMF', '#3fd07a', m)], [-0.05, 0.05]) }; } },
  { id: 'vwma', g: 'volu', name: 'Harga vs VWMA 20', k: 'volume weighted moving average vwap',
    desc: '▲ close di atas VWMA20 · ▼ close di bawah VWMA20',
    calc(cs, C) { const a = btsRollSum(cs.map(c => c.c * c.v), 20), b = btsRollSum(cs.map(c => c.v), 20), w = a.map((v, i) => v == null || !b[i] ? null : v / b[i]);
      return { st: btsTrend(C, w), plot: { overlay: [btsL('VWMA20', '#f5a623', w)] } }; } },
  { id: 'efi', g: 'volu', name: 'Elder Force Index 13', k: 'force index elder',
    desc: '▲ Force Index di atas 0 · ▼ di bawah 0',
    calc(cs, C) { const f = btsEMAn(C.map((c, i) => i ? (c - C[i - 1]) * cs[i].v : null), 13);
      return { st: btsSign(f), plot: btsOsc('Force Index 13', [], [0], f) }; } },
  { id: 'volspike', g: 'volu', name: 'Volume Spike 2× + Arah', k: 'volume lonjakan spike',
    desc: '▲ volume ≥ 2× rata-rata & candle hijau · ▼ volume ≥ 2× & candle merah',
    calc(cs) { const va = _stratSMA(cs.map(c => c.v), 20);
      const ev = cs.map((c, i) => i < 21 || va[i - 1] == null || c.v < 2 * va[i - 1] ? 0 : c.c > c.o ? 1 : c.c < c.o ? -1 : 0);
      return { st: btsLatch(ev), plot: {} }; } }
];
const BTS_BY_ID = Object.fromEntries(BTS_IND.map(d => [d.id, d]));
const btsWarmOf = ids => Math.max(BTS_WARM, ...ids.map(id => BTS_BY_ID[id].warm || 0));

function btsComputeInds(cs, ids) {
  const C = cs.map(c => c.c), out = {};
  ids.forEach(id => { out[id] = BTS_BY_ID[id].calc(cs, C); });
  return out;
}

/* ---------- engine backtest (long & short, tanpa leverage, compounding) ---------- */
function btsBacktest(cs, states, opt, warm) {
  const n = cs.length, fee = opt.fee / 100, k = states.length, W = warm || BTS_WARM;
  const allIs = (i, v) => { for (let s = 0; s < k; s++) if (states[s][i] !== v) return false; return true; };
  const anyIs = (i, v) => { for (let s = 0; s < k; s++) if (states[s][i] === v) return true; return false; };
  const value = (p, px) => p.side === 1 ? p.units * px * (1 - fee)
    : Math.max(0, p.notional + p.units * (p.p - px) - p.units * px * fee);
  let eq = opt.capital, pos = null, peak = eq, maxDD = 0;
  const trades = [];
  const close = (px, t, i, open) => {
    const proceeds = value(pos, px);
    trades.push({ side: pos.side, inT: pos.t, inP: pos.p, outT: t, outP: px, cost: pos.cost, pnl: proceeds - pos.cost, pct: (proceeds / pos.cost - 1) * 100, bars: i - pos.i, open });
    eq = proceeds; pos = null;
  };
  let pL = allIs(W - 1, 1), pS = allIs(W - 1, -1);
  for (let i = W; i < n - 1; i++) {
    const L = allIs(i, 1), S = allIs(i, -1), px = cs[i + 1].o;
    if (pos && anyIs(i, -pos.side)) close(px, cs[i + 1].t, i + 1, false);
    if (!pos && eq > 0) {
      let side = 0;
      if (opt.dir !== 'short' && L && !pL) side = 1;
      else if (opt.dir !== 'long' && S && !pS) side = -1;
      if (side) { const notional = eq * (1 - fee); pos = { side, i: i + 1, t: cs[i + 1].t, p: px, cost: eq, notional, units: notional / px }; }
    }
    pL = L; pS = S;
    const val = pos ? value(pos, cs[i + 1].c) : eq;
    if (val > peak) peak = val;
    const dd = peak > 0 ? (peak - val) / peak * 100 : 0;
    if (dd > maxDD) maxDD = dd;
  }
  if (pos) close(cs[n - 1].c, cs[n - 1].t, n - 1, true); // masih terbuka → dinilai di close terakhir
  const side = s => { const t = trades.filter(x => x.side === s), w = t.filter(x => x.pnl > 0).length, pnl = t.reduce((a, x) => a + x.pnl, 0);
    return { n: t.length, wins: w, losses: t.length - w, wr: t.length ? w / t.length * 100 : 0, pnl, ret: pnl / opt.capital * 100 }; };
  const wins = trades.filter(t => t.pnl > 0).length;
  const gp = trades.reduce((a, t) => a + (t.pnl > 0 ? t.pnl : 0), 0);
  const gl = Math.abs(trades.reduce((a, t) => a + (t.pnl < 0 ? t.pnl : 0), 0));
  return {
    trades, n: trades.length, wins, losses: trades.length - wins,
    wr: trades.length ? wins / trades.length * 100 : 0,
    ret: (eq / opt.capital - 1) * 100, final: eq, profit: eq - opt.capital,
    pf: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0), maxDD,
    long: side(1), short: side(-1),
    bh: (cs[n - 1].c / cs[W].c - 1) * 100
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
function btsComboCount() { const n = BTS_IND.length; return n + n * (n - 1) / 2 + n * (n - 1) * (n - 2) / 6; }
function setBtsMode(m) {
  btsMode = m;
  document.querySelectorAll('.bts-mode').forEach(b => b.classList.toggle('active', b.dataset.m === m));
  document.getElementById('bts-coin-fields').style.display = m === 'coin' ? '' : 'none';
  document.getElementById('bts-ind-fields').style.display = m === 'ind' ? '' : 'none';
  document.getElementById('bts_run').textContent = m === 'coin' ? '🔎 Cari Coin Terbaik' : '🧠 Cari 3 Indikator Terbaik';
  if (m === 'coin') btsRenderIndPicker();
}
function btsSetCat(c) { btsCat = c; btsRenderIndPicker(); }
function btsRenderIndPicker() {
  const list = document.getElementById('bts-ind-list');
  if (!list) return;
  const q = (document.getElementById('bts_ind_q').value || '').trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const hay = d => (d.name + ' ' + d.desc + ' ' + d.id + ' ' + (d.k || '') + ' ' + BTS_CATS[d.g]).toLowerCase();
  const match = d => terms.every(t => hay(d).includes(t));
  const found = BTS_IND.filter(match);

  const cnt = c => found.filter(d => c === 'all' || d.g === c).length;
  document.getElementById('bts-cats').innerHTML = [['all', 'Semua'], ...Object.entries(BTS_CATS)]
    .map(([c, l]) => `<button class="bts-pill${btsCat === c ? ' active' : ''}" onclick="btsSetCat('${c}')">${l} · ${cnt(c)}</button>`).join('');

  const shown = found.filter(d => btsCat === 'all' || d.g === btsCat);
  const full = btsSel.length >= BTS_MAX_IND;
  list.innerHTML = shown.length ? shown.map(d => {
    const on = btsSel.includes(d.id);
    return `<div class="bts-li${on ? ' active' : ''}${full && !on ? ' dis' : ''}" onclick="btsToggleInd('${d.id}')">
      <span class="bts-cb">${on ? '✓' : ''}</span>
      <div class="bts-li-main"><div class="bts-li-n">${d.name}<span class="bts-li-cat">${BTS_CATS[d.g]}</span></div><div class="bts-li-d">${d.desc}</div></div>
    </div>`;
  }).join('') : `<div class="bts-nores">Tidak ada indikator yang cocok dengan "${q.replace(/[<>&"]/g, '')}"</div>`;

  document.getElementById('bts-selected').innerHTML = btsSel.length
    ? btsSel.map(id => `<span class="bts-chip">${BTS_BY_ID[id].name}<button onclick="btsToggleInd('${id}')" aria-label="hapus">✕</button></span>`).join('')
    : '<span class="bts-empty-sel">Belum ada indikator dipilih. Cari atau centang dari daftar di bawah.</span>';
  document.getElementById('bts-ind-count').textContent = `${btsSel.length}/${BTS_MAX_IND} dipilih · ${BTS_IND.length} indikator`;
  const btn = document.getElementById('bts_run');
  if (btn && btsMode === 'coin' && !btsRunning) btn.textContent = btsSel.length ? `🔎 Cari Coin Terbaik · ${btsSel.length} indikator` : '☝️ Pilih minimal 1 indikator';
}
function btsToggleInd(id) {
  const i = btsSel.indexOf(id);
  if (i >= 0) btsSel.splice(i, 1);
  else if (btsSel.length >= BTS_MAX_IND) { notify(`⚠ Maksimal ${BTS_MAX_IND} indikator. Hapus salah satu dulu.`, 'warn'); return; }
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
    dir: v('bts_dir'),
    candles: Math.max(250, Math.min(3000, parseInt(v('bts_candles')) || 1000)),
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
const btsDirLbl = { both: 'Long & Short', long: 'Long saja', short: 'Short saja' };

function btsCleanup() {
  btsCharts.forEach(c => { try { c.remove(); } catch (_) {} });
  btsROs.forEach(r => { try { r.disconnect(); } catch (_) {} });
  btsCharts = []; btsROs = [];
}
function btsResizeAll() {
  setTimeout(() => btsCharts.forEach(c => { try { const el = c.__host; if (el && el.clientWidth) c.applyOptions({ width: el.clientWidth }); } catch (_) {} }), 30);
}

async function btsFetch(sym, o, warm) {
  const cs = await fetchKlinesResilient(sym, o.tf, o.candles);
  if (!cs || cs.length < warm + 40) throw new Error(`data cuma ${cs ? cs.length : 0} candle`);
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
  const ids = btsSel.slice(), warm = btsWarmOf(ids), rows = [], failed = [];
  let done = 0;
  const queue = syms.slice();
  const worker = async () => {
    while (queue.length) {
      const sym = queue.shift();
      try {
        const cs = await btsFetch(sym, o, warm);
        const ind = btsComputeInds(cs, ids);
        rows.push({ sym, cs, ids, ind, warm, res: btsBacktest(cs, ids.map(id => ind[id].st), o, warm) });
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
  document.getElementById('bts_result').innerHTML = `<div class="bts-section">🏆 2 Coin Terbaik</div>` +
    top.map((r, i) => btsCardHtml(r, i, o, 'coin')).join('') + btsSummaryTable(rows, o, 'coin', 2);
  top.forEach((r, i) => btsDrawCard(r, i));
  btsStatus(`✅ ${rows.length} coin dibacktest dengan <b>${btsIndNames(ids)}</b> (${o.tf}, ${btsDirLbl[o.dir]}, ${o.candles} candle).` +
    (failed.length ? ` <span class="c-yellow">Gagal: ${failed.join(', ')}</span>` : ''), 'ok');
}

/* Mode 2: coin tetap → cari kombinasi indikator terbaik (1-3 indikator) */
async function btsRunIndMode(o) {
  const sym = btsSym(document.getElementById('bts_coin').value);
  if (!sym) throw new Error('isi nama coin');
  btsStatus(`⏳ Mengambil ${o.candles} candle ${sym} (${o.tf})...`, 'warn', 0);
  const allIds = BTS_IND.map(d => d.id);
  const cs = await btsFetch(sym, o, BTS_WARM);
  // indikator yang butuh pemanasan lebih panjang dari data dilewati
  const ids = allIds.filter(id => (BTS_BY_ID[id].warm || 0) + 40 < cs.length);
  const ind = btsComputeInds(cs, ids);
  const combos = [];
  for (let a = 0; a < ids.length; a++) {
    combos.push([ids[a]]);
    for (let b = a + 1; b < ids.length; b++) {
      combos.push([ids[a], ids[b]]);
      for (let c = b + 1; c < ids.length; c++) combos.push([ids[a], ids[b], ids[c]]);
    }
  }
  const rows = [];
  for (let k = 0; k < combos.length; k++) {
    const c = combos[k], warm = btsWarmOf(c);
    rows.push({ sym, cs, ids: c, ind, warm, res: btsBacktest(cs, c.map(id => ind[id].st), o, warm) });
    if (k % 800 === 799) { // beri jeda supaya UI tetap responsif + progress jalan
      btsStatus(`⏳ Menguji kombinasi <b>${k + 1}/${combos.length}</b> pada ${sym}...`, 'warn', (k + 1) / combos.length);
      await new Promise(r => setTimeout(r, 0));
    }
  }
  btsSort(rows, o.by, o.minTrades);

  const top = rows.slice(0, 3);
  document.getElementById('bts_result').innerHTML = `<div class="bts-section">🏆 3 Indikator Terbaik untuk ${sym}</div>` +
    top.map((r, i) => btsCardHtml(r, i, o, 'ind')).join('') + btsSummaryTable(rows.slice(0, 15), o, 'ind', 3);
  top.forEach((r, i) => btsDrawCard(r, i));
  btsStatus(`✅ ${combos.length.toLocaleString('id-ID')} kombinasi indikator (1–3 indikator) diuji pada <b>${sym}</b> ${o.tf}, ${btsDirLbl[o.dir]}, ${cs.length} candle.`, 'ok');
}

function btsSideCell(s, cur) {
  if (!s.n) return '<span class="c-muted">—</span>';
  return `${s.n} · <b class="${s.wr >= 50 ? 'c-green' : 'c-red'}">${s.wr.toFixed(0)}%</b><br><span class="${s.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(s.pnl, cur)}</span>`;
}
function btsSummaryTable(rows, o, mode, nTop) {
  const byLbl = { ret: 'Return', wr: 'Winrate', pf: 'Profit Factor' }[o.by];
  const title = mode === 'coin' ? `📊 Ranking semua coin (urut ${byLbl})` : `📊 Ranking kombinasi indikator — ${rows[0].sym} (15 teratas, urut ${byLbl})`;
  const body = rows.map((r, i) => {
    const x = r.res, low = x.n < o.minTrades;
    return `<tr class="${i < nTop && !low ? 'bts-top' : ''}${low ? ' bts-low' : ''}">
      <td>${i + 1}</td>
      <td style="text-align:left;white-space:normal"><b>${mode === 'coin' ? r.sym : btsIndNames(r.ids)}</b>${low ? ' <span class="pill pill-warn">trade &lt; ' + o.minTrades + '</span>' : ''}</td>
      <td>${x.n}</td>
      <td><b class="${x.wr >= 50 ? 'c-green' : 'c-red'}">${x.wr.toFixed(1)}%</b></td>
      <td><b>${btsPct(x.ret)}</b></td>
      <td>${btsSideCell(x.long, o.cur)}</td><td>${btsSideCell(x.short, o.cur)}</td>
      <td>${btsMoney(x.final, o.cur)}</td>
      <td>${btsPf(x.pf)}</td><td class="c-red">-${x.maxDD.toFixed(1)}%</td><td>${btsPct(x.bh)}</td>
    </tr>`;
  }).join('');
  return `<div class="card mb16"><div class="card-hd">${title}</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>#</th><th style="text-align:left">${mode === 'coin' ? 'COIN' : 'INDIKATOR'}</th><th>TRADE</th><th>WINRATE</th><th>RETURN</th><th class="c-green">▲ LONG</th><th class="c-red">▼ SHORT</th><th>MODAL AKHIR</th><th>PF</th><th>MAX DD</th><th>BUY&amp;HOLD</th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <div class="bts-note">Modal awal ${btsMoney(o.capital, o.cur)} · ${btsDirLbl[o.dir]} · fee ${o.fee}%/transaksi. Kolom LONG/SHORT = jumlah trade · winrate · total P/L. Baris pudar = trade kurang dari ${o.minTrades} (ditaruh di bawah).</div></div>`;
}

function btsCardHtml(r, i, o, mode) {
  const x = r.res, medal = ['🥇', '🥈', '🥉'][i] || '#' + (i + 1);
  const head = mode === 'coin' ? r.sym : btsIndNames(r.ids);
  const sub = `${mode === 'coin' ? '' : r.sym + ' · '}timeframe ${o.tf} · ${btsDirLbl[o.dir]} · modal ${btsMoney(o.capital, o.cur)}`;
  const tags = r.ids.map(id => `<span class="bts-tag">${BTS_BY_ID[id].name}</span>`).join('');
  const kpi = (l, v, sub2, extra) => `<div class="bts-kpi"><div class="l">${l}</div><div class="v">${v}</div>${sub2 ? `<div class="s">${sub2}</div>` : ''}${extra || ''}</div>`;
  const sideBox = (s, cls, lbl) => `<div class="bts-side ${cls}"><div class="h">${lbl}</div>${s.n ? `<div class="g">
      <div><span>TRADE</span>${s.n}</div>
      <div><span>WINRATE</span><b class="${s.wr >= 50 ? 'c-green' : 'c-red'}">${s.wr.toFixed(1)}%</b></div>
      <div><span>WIN / LOSS</span>${s.wins} / ${s.losses}</div>
      <div><span>P/L</span><b class="${s.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(s.pnl, o.cur)}</b></div>
      <div><span>% MODAL</span>${btsPct(s.ret)}</div></div>` : '<div class="g c-muted">Tidak ada posisi</div>'}</div>`;
  const legend = [];
  r.ids.forEach(id => (r.ind[id].plot.overlay || []).forEach(l => legend.push(`<span><i style="background:${l.c}"></i>${l.n}</span>`)));
  legend.push('<span><b class="c-green">▲ LONG</b></span><span><b class="c-red">▼ SHORT</b></span><span>● tutup posisi</span>');
  const oscs = r.ids.filter(id => r.ind[id].plot.osc);
  const rowsHtml = x.trades.map((t, k) => `<tr>
      <td>${k + 1}</td><td><span class="pill ${t.side === 1 ? 'pill-buy' : 'pill-sell'}">${t.side === 1 ? 'LONG' : 'SHORT'}</span></td>
      <td>${fmtDateTime(t.inT)}</td><td>${fmtN(t.inP)}</td>
      <td>${t.open ? '<span class="pill pill-open">MASIH OPEN</span>' : fmtDateTime(t.outT)}</td><td>${fmtN(t.outP)}</td>
      <td>${btsMoney(t.cost, o.cur)}</td><td>${btsPct(t.pct)}</td><td class="${t.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(t.pnl, o.cur)}</td>
      <td>${t.bars}</td><td><span class="pill ${t.pnl > 0 ? 'pill-win' : 'pill-loss'}">${t.pnl > 0 ? 'WIN' : 'LOSS'}</span></td></tr>`).join('');
  return `<div class="card mb16 bts-card">
    <div class="bts-card-top">
      <div class="bts-medal">${medal}</div>
      <div><div class="bts-card-title">${head}</div><div class="bts-card-sub">${sub}</div>${mode === 'coin' ? `<div class="bts-tags">${tags}</div>` : ''}</div>
      <div class="bts-big-ret"><div class="l">TOTAL RETURN</div><div class="v ${x.ret >= 0 ? 'c-green' : 'c-red'}">${x.ret >= 0 ? '+' : ''}${x.ret.toFixed(2)}%</div></div>
    </div>
    <div class="bts-kpis">
      ${kpi('WINRATE', `<span class="${x.wr >= 50 ? 'c-green' : 'c-red'}">${x.wr.toFixed(1)}%</span>`, `${x.wins} win · ${x.losses} loss`, `<div class="bts-wrbar"><i style="width:${x.wr.toFixed(1)}%"></i></div>`)}
      ${kpi('PROFIT', `<span class="${x.profit >= 0 ? 'c-green' : 'c-red'}">${btsMoney(x.profit, o.cur)}</span>`, 'modal akhir ' + btsMoney(x.final, o.cur))}
      ${kpi('JUMLAH TRADE', x.n, 'profit factor ' + btsPf(x.pf))}
      ${kpi('MAX DRAWDOWN', `<span class="c-red">-${x.maxDD.toFixed(1)}%</span>`, 'buy&amp;hold ' + (x.bh >= 0 ? '+' : '') + x.bh.toFixed(2) + '%')}
    </div>
    <div class="bts-sides">
      ${o.dir !== 'short' ? sideBox(x.long, 'l', '<span class="c-green">▲ LONG</span>') : ''}
      ${o.dir !== 'long' ? sideBox(x.short, 's', '<span class="c-red">▼ SHORT</span>') : ''}
    </div>
    <div class="bts-legend">${legend.join('')}</div>
    <div class="bts-chartwrap">
      <div class="bts-chart" id="bts-ch-${i}"></div>
      ${oscs.map(id => `<div class="bts-sub" id="bts-sub-${i}-${id}"><span class="bts-sub-lbl">${r.ind[id].plot.osc.lbl}</span></div>`).join('')}
    </div>
    <details class="bts-details"><summary>📋 Tabel trade (${x.n})</summary>
      <div class="tbl-wrap mt8"><table>
        <thead><tr><th>#</th><th>ARAH</th><th>MASUK</th><th>HARGA MASUK</th><th>KELUAR</th><th>HARGA KELUAR</th><th>MODAL</th><th>RETURN</th><th>P/L</th><th>CANDLE</th><th>HASIL</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="11" class="c-muted">Tidak ada trade di periode ini.</td></tr>'}</tbody>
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

  // main: candle + overlay + marker posisi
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
    const lg = t.side === 1;
    marks.push({ time: tOf(t.inT), position: lg ? 'belowBar' : 'aboveBar', color: lg ? '#00e5a0' : '#ff5470', shape: lg ? 'arrowUp' : 'arrowDown', text: lg ? 'LONG' : 'SHORT' });
    if (!t.open) marks.push({ time: tOf(t.outT), position: lg ? 'aboveBar' : 'belowBar', color: t.pnl >= 0 ? '#3ad6ff' : '#f5a623', shape: 'circle', text: (t.pct >= 0 ? '+' : '') + t.pct.toFixed(1) + '%' });
  });
  marks.sort((a, b) => a.time - b.time);
  try { cand.setMarkers(marks); } catch (_) {}

  // panel osilator
  const group = [main];
  oscs.forEach((id, k) => {
    const p = r.ind[id].plot.osc, el = document.getElementById(`bts-sub-${i}-${id}`);
    const ch = track(LightweightCharts.createChart(el, base(el, k === oscs.length - 1, el.clientHeight || 110)), el);
    const pf = { priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } };
    let first = null;
    if (p.hist) {
      first = ch.addHistogramSeries(Object.assign({ priceLineVisible: false, lastValueVisible: false }, pf));
      first.setData(p.hist.map((v, j) => v == null ? { time: times[j] } : { time: times[j], value: v, color: v >= 0 ? 'rgba(47,191,138,.7)' : 'rgba(255,84,112,.7)' }));
    }
    p.lines.forEach(l => {
      const s = ch.addLineSeries(lineOpt(l.c, pf));
      s.setData(_stratLwLine(times, l.v));
      if (!first) first = s;
    });
    if (first) p.levels.forEach(v => first.createPriceLine({ price: v, color: 'rgba(153,167,198,0.35)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true }));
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
  if (!document.getElementById('bts-ind-list')) return;
  document.getElementById('bts_coins').value = BTS_DEFAULT_COINS;
  document.getElementById('bts-coin-quick').innerHTML = BTS_QUICK_COINS.map(c =>
    `<button class="bts-pill" onclick="document.getElementById('bts_coin').value='${c}USDT'">${c}</button>`).join('');
  document.getElementById('bts-combo-note').textContent =
    `Semua kombinasi 1, 2, dan 3 indikator dari ${BTS_IND.length} indikator diuji (${btsComboCount().toLocaleString('id-ID')} kombinasi), lalu 3 terbaik ditampilkan.`;
  btsCurPresets();
  setBtsMode('coin');
  btsUpdateHint();
}
document.addEventListener('DOMContentLoaded', initBtsScreener);
