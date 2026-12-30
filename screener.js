/* ============================================================
   BACKTEST SCREENER — menu "Hasil Backtest" → tab "Screener Indikator"
   Mode 1 (coin) : user pilih 1-3 indikator → scan banyak coin → 2 coin terbaik.
   Mode 2 (ind)  : user pilih 1 coin → uji kombinasi 1-3 indikator → 3 terbaik.
   Metode: LONG dibuka saat SEMUA indikator terpilih bullish, SHORT saat semua
   bearish. Keluar saat salah satu indikator berbalik (atau hanya lewat stop),
   plus opsi Stop Loss / Trailing Stop / Take Profit (dicek via high/low).
   Eksekusi di open candle berikutnya atau di penutupan candle sinyal.
   Modal dipakai penuh tanpa leverage & berbunga; fee dipotong tiap transaksi.
   Pembanding: Buy & Hold dan DCA bulanan dengan modal yang sama.
   Bergantung pada fungsi global di index.html: fetchKlinesResilient,
   _stratEMA, _stratSMA, _stratSMAn, _stratRSI, _stratStochRSI, _stratMACD,
   _stratBoll, _stratPSAR, _stratLwLine, fmtN, fmtDateTime, notify.
============================================================ */

window.BTS_VERSION = '5';                  // harus sama dengan BTS_V di index.html
const BTS_WARM = 60;                       // minimal candle pemanasan (tidak ditradingkan)
const BTS_MAX_IND = 3;
const BTS_MAX_COINS = 100;
const BTS_MAX_CANDLES = 5000;
const BTS_TRIPLE_POOL = 40;                // mode indikator: kombinasi 3 diambil dari 40 indikator tunggal terbaik
const BTS_TZ = -new Date().getTimezoneOffset() * 60; // tampilkan jam lokal di chart
const BTS_TF_MIN = { '15m': 15, '1h': 60, '4h': 240, '1d': 1440 };
const BTS_CATS = { trend: 'Trend', mom: 'Momentum', vol: 'Volatilitas', volu: 'Volume', pa: 'Price Action' };
const BTS_SAVE_KEY = 'tvbt_bts_saved_v1';

const BTS_COIN_PRESETS = {
  top20: { l: '⭐ Top 20', c: 'BTC, ETH, BNB, SOL, XRP, DOGE, ADA, TRX, AVAX, LINK, TON, DOT, SHIB, LTC, BCH, NEAR, UNI, APT, SUI, PEPE' },
  top50: { l: '🏆 Top 50', c: 'BTC, ETH, BNB, SOL, XRP, DOGE, ADA, TRX, AVAX, LINK, TON, DOT, SHIB, LTC, BCH, NEAR, UNI, APT, ICP, XLM, ETC, FIL, ATOM, ARB, OP, HBAR, INJ, SUI, SEI, TIA, RENDER, IMX, STX, VET, GRT, AAVE, RUNE, ALGO, EGLD, SAND, MANA, AXS, THETA, FET, PEPE, WIF, BONK, FLOKI, LDO, TAO' },
  major: { l: '🏛 Major 5', c: 'BTC, ETH, BNB, SOL, XRP' },
  meme: { l: '🐸 Meme', c: 'DOGE, SHIB, PEPE, FLOKI, BONK, WIF, BOME, NEIRO, MEME, PEOPLE, TURBO, PNUT' },
  l1: { l: '⚡ L1/L2', c: 'SOL, AVAX, NEAR, APT, SUI, SEI, TIA, ARB, OP, INJ, TON, ATOM, DOT, ADA, ALGO, EGLD, STRK, ZK, MANTA, STX' },
  ai: { l: '🤖 AI', c: 'FET, RENDER, TAO, WLD, ARKM, NEAR, GRT, IO, AI, VIRTUAL' },
  defi: { l: '🏦 DeFi', c: 'UNI, AAVE, LDO, CRV, COMP, SNX, DYDX, PENDLE, JUP, 1INCH, CAKE, ENA, ETHFI, SUSHI' },
  game: { l: '🎮 Game', c: 'SAND, MANA, AXS, GALA, IMX, ENJ, ILV, YGG, PIXEL, APE' }
};
const BTS_QUICK_COINS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'PEPE', 'SUI', 'ADA', 'AVAX', 'LINK', 'WIF'];

/* Preset strategi siap pakai (id indikator + aturan keluar opsional) */
const BTS_PRESETS = [
  { n: 'MA Crossover', d: 'Ikut trend pelan. Telat masuk, telat keluar.', ids: ['sma20_50'] },
  { n: 'EMA Crossover', d: 'Sama, lebih cepat berbalik dan lebih sering salah.', ids: ['ema12_26'] },
  { n: 'RSI Oversold', d: 'Beli saat jatuh, jual saat reli. Melawan trend.', ids: ['rsi'], sl: 8 },
  { n: 'MACD Crossover', d: 'Momentum berbalik. Kecepatan di tengah-tengah.', ids: ['macd'] },
  { n: 'Stochastic Cross', d: 'Pantulan cepat di zona jenuh beli/jual.', ids: ['stoch'], sl: 6 },
  { n: 'Bollinger Reversal', d: 'Pantul dari pita luar kembali ke tengah.', ids: ['bb'], sl: 8 },
  { n: 'Supertrend + EMA 200', d: 'Ikut trend, hanya searah trend besar.', ids: ['st', 'ema200'] },
  { n: 'Turtle Donchian 55', d: 'Breakout klasik Turtle dengan trailing stop.', ids: ['donch55'], tr: 10 },
  { n: 'Ichimoku + ADX', d: 'Trend kuat saja, hindari pasar datar.', ids: ['ichi', 'adx'] },
  { n: 'Momentum Stack', d: 'EMA berjajar, RSI di atas 50, MACD di atas 0.', ids: ['ribbon', 'rsi50', 'macd0'] },
  { n: 'Squeeze Breakout', d: 'Volatilitas sempit lalu meledak.', ids: ['squeeze'], sl: 5, tp: 12 },
  { n: 'Smart Money BOS', d: 'Break of structure + konfirmasi volume taker.', ids: ['structure', 'taker'], sl: 5 }
];

let btsMode = 'coin';
let btsSel = ['ema9_21', 'rsi'];
let btsCharts = [];
let btsROs = [];
let btsRunning = false;
let btsCards = [];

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


/* ---------- moving average generik + pabrik indikator tambahan ---------- */
function btsMA(kind, a, p) {
  const comb = (x, y, f) => x.map((v, i) => v == null || y[i] == null ? null : f(v, y[i], i));
  if (kind === 'EMA') return btsEMAn(a, p);
  if (kind === 'SMA') return _stratSMAn(a, p);
  if (kind === 'WMA') return btsWMA(a, p);
  if (kind === 'DEMA') { const e1 = btsEMAn(a, p), e2 = btsEMAn(e1, p); return comb(e1, e2, (x, y) => 2 * x - y); }
  if (kind === 'TEMA') { const e1 = btsEMAn(a, p), e2 = btsEMAn(e1, p), e3 = btsEMAn(e2, p); return e1.map((v, i) => v == null || e3[i] == null ? null : 3 * v - 3 * e2[i] + e3[i]); }
  if (kind === 'HMA') { const w1 = btsWMA(a, Math.round(p / 2)), w2 = btsWMA(a, p); return btsWMA(comb(w1, w2, (x, y) => 2 * x - y), Math.round(Math.sqrt(p))); }
  if (kind === 'ZLEMA') { const lag = Math.floor((p - 1) / 2); return btsEMAn(a.map((v, i) => i < lag ? null : 2 * v - a[i - lag]), p); }
  if (kind === 'KAMA') {
    const o = btsNull(a.length), f = 2 / 3, s = 2 / 31; let k = null;
    for (let i = p; i < a.length; i++) {
      let vol = 0; for (let j = i - p + 1; j <= i; j++) vol += Math.abs(a[j] - a[j - 1]);
      const er = vol ? Math.abs(a[i] - a[i - p]) / vol : 0, sc = Math.pow(er * (f - s) + s, 2);
      k = k == null ? a[i] : k + sc * (a[i] - k); o[i] = k;
    }
    return o;
  }
  return _stratSMAn(a, p);
}
const BTS_MA_COL = ['#f5c518', '#3aa0ff', '#e661c9', '#8b80f9', '#3ad6ff'];
function btsMaWarm(kind, p) { return Math.max(BTS_WARM, Math.round(p * (kind === 'SMA' || kind === 'WMA' ? 1.05 : 1.5)) + 5); }
function btsMaX(id, kind, f, s) {
  return { id, g: 'trend', name: `${kind} Cross ${f}/${s}`, warm: btsMaWarm(kind, s), k: 'moving average ma cross ' + kind.toLowerCase(),
    desc: `▲ ${kind}${f} di atas ${kind}${s} · ▼ ${kind}${f} di bawah ${kind}${s}`,
    calc(cs, C) { const a = btsMA(kind, C, f), b = btsMA(kind, C, s);
      return { st: btsTrend(a, b), plot: { overlay: [btsL(kind + f, BTS_MA_COL[0], a), btsL(kind + s, BTS_MA_COL[1], b)] } }; } };
}
function btsPxMa(id, kind, p) {
  return { id, g: 'trend', name: `Harga vs ${kind} ${p}`, warm: btsMaWarm(kind, p), k: 'moving average trend filter ' + kind.toLowerCase(),
    desc: `▲ close di atas ${kind}${p} · ▼ close di bawah ${kind}${p}`,
    calc(cs, C) { const m = btsMA(kind, C, p); return { st: btsTrend(C, m), plot: { overlay: [btsL(kind + p, BTS_MA_COL[2], m)] } }; } };
}
function btsRsiRev(id, p, lo, hi) {
  return { id, g: 'mom', name: `RSI ${p} (${lo}/${hi})`, k: 'relative strength oversold overbought',
    desc: `▲ RSI${p} naik tembus ${lo} · ▼ RSI${p} turun tembus ${hi}`,
    calc(cs, C) { const r = _stratRSI(C, p); return { st: btsRev(r, lo, hi), plot: btsOsc('RSI ' + p, [btsL('RSI', '#f5c518', r)], [lo, hi]) }; } };
}
function btsStochF(id, p, ks, ds) {
  return { id, g: 'mom', name: `Stochastic ${p},${ks},${ds}`, k: 'stochastic oscillator k d fast',
    desc: '▲ %K cross up %D di bawah 20 · ▼ %K cross down %D di atas 80',
    calc(cs) { const H = btsRollMax(cs.map(c => c.h), p), L = btsRollMin(cs.map(c => c.l), p);
      const raw = cs.map((c, i) => H[i] == null ? null : H[i] === L[i] ? 50 : (c.c - L[i]) / (H[i] - L[i]) * 100);
      const k = _stratSMAn(raw, ks), d = _stratSMAn(k, ds);
      const ev = cs.map((_, i) => (btsUp(k, d, i) && k[i - 1] <= 20) ? 1 : (btsDn(k, d, i) && k[i - 1] >= 80) ? -1 : 0);
      return { st: btsLatch(ev), plot: btsOsc(`Stochastic ${p},${ks},${ds}`, [btsL('%K', '#3fd07a', k), btsL('%D', '#f5a623', d)], [20, 80]) }; } };
}
function btsCCI(cs, p) {
  const n = cs.length, tp = cs.map(c => (c.h + c.l + c.c) / 3), o = btsNull(n);
  for (let i = p - 1; i < n; i++) { let s = 0; for (let j = i - p + 1; j <= i; j++) s += tp[j]; const m = s / p; let md = 0; for (let j = i - p + 1; j <= i; j++) md += Math.abs(tp[j] - m); md /= p; o[i] = md ? (tp[i] - m) / (0.015 * md) : 0; }
  return o;
}
function btsCciF(id, p, zero) {
  return { id, g: 'mom', name: zero ? `CCI ${p} Garis 0` : `CCI ${p} (±100)`, k: 'commodity channel index',
    desc: zero ? `▲ CCI${p} di atas 0 · ▼ di bawah 0` : `▲ CCI${p} naik tembus -100 · ▼ turun tembus +100`,
    calc(cs) { const c = btsCCI(cs, p); return { st: zero ? btsSign(c) : btsRev(c, -100, 100), plot: btsOsc('CCI ' + p, [btsL('CCI', '#3aa0ff', c)], zero ? [0] : [-100, 100]) }; } };
}
function btsWillF(id, p) {
  return { id, g: 'mom', name: `Williams %R ${p}`, k: 'williams percent r',
    desc: '▲ %R naik tembus -80 · ▼ %R turun tembus -20',
    calc(cs) { const H = btsRollMax(cs.map(c => c.h), p), L = btsRollMin(cs.map(c => c.l), p);
      const w = cs.map((c, i) => H[i] == null ? null : H[i] === L[i] ? -50 : (H[i] - c.c) / (H[i] - L[i]) * -100);
      return { st: btsRev(w, -80, -20), plot: btsOsc('Williams %R ' + p, [btsL('%R', '#e661c9', w)], [-80, -20]) }; } };
}
function btsRocF(id, p, mom) {
  return { id, g: 'mom', name: mom ? `Momentum ${p}` : `ROC ${p}`, k: 'rate of change momentum',
    desc: mom ? `▲ close di atas close ${p} candle lalu · ▼ di bawah` : `▲ ROC${p} di atas 0 · ▼ ROC${p} di bawah 0`,
    calc(cs, C) { const r = C.map((c, i) => i >= p ? (mom ? c - C[i - p] : (c / C[i - p] - 1) * 100) : null);
      return { st: btsSign(r), plot: btsOsc((mom ? 'Momentum ' : 'ROC ') + p, [btsL(mom ? 'MOM' : 'ROC', '#3ad6ff', r)], [0]) }; } };
}
function btsAD(cs) {
  const o = []; let s = 0;
  cs.forEach(c => { s += c.h === c.l ? 0 : ((c.c - c.l) - (c.h - c.c)) / (c.h - c.l) * c.v; o.push(s); });
  return o;
}

/* ---------- daftar indikator (100) ----------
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
,

  /* ===== TREND: MA cross tambahan ===== */
  btsMaX('ema5_13', 'EMA', 5, 13), btsMaX('ema8_21', 'EMA', 8, 21), btsMaX('ema12_26', 'EMA', 12, 26),
  btsMaX('ema10_50', 'EMA', 10, 50), btsMaX('ema50_100', 'EMA', 50, 100), btsMaX('ema100_200', 'EMA', 100, 200),
  btsMaX('sma10_30', 'SMA', 10, 30), btsMaX('sma50_100', 'SMA', 50, 100), btsMaX('sma100_200', 'SMA', 100, 200),
  btsMaX('wma10_30', 'WMA', 10, 30), btsMaX('wma20_50', 'WMA', 20, 50),
  btsMaX('dema9_21', 'DEMA', 9, 21), btsMaX('dema20_50', 'DEMA', 20, 50),
  btsMaX('tema9_21', 'TEMA', 9, 21), btsMaX('tema20_50', 'TEMA', 20, 50), btsMaX('hma9_21', 'HMA', 9, 21),
  /* ===== TREND: harga vs MA ===== */
  btsPxMa('ema20', 'EMA', 20), btsPxMa('ema50', 'EMA', 50), btsPxMa('ema100', 'EMA', 100),
  btsPxMa('sma20', 'SMA', 20), btsPxMa('sma50', 'SMA', 50), btsPxMa('sma100', 'SMA', 100), btsPxMa('sma200', 'SMA', 200),
  btsPxMa('kama10', 'KAMA', 10), btsPxMa('zlema21', 'ZLEMA', 21),
  { id: 'ribbon', g: 'trend', name: 'EMA Ribbon 8/21/55', warm: 120, k: 'ribbon berjajar alignment',
    desc: '▲ EMA8 > EMA21 > EMA55 · ▼ EMA8 < EMA21 < EMA55',
    calc(cs, C) { const a = _stratEMA(C, 8), b = _stratEMA(C, 21), c = _stratEMA(C, 55);
      return { st: C.map((_, i) => a[i] > b[i] && b[i] > c[i] ? 1 : a[i] < b[i] && b[i] < c[i] ? -1 : 0), plot: { overlay: [btsL('EMA8', '#f5c518', a), btsL('EMA21', '#3aa0ff', b), btsL('EMA55', '#e661c9', c)] } }; } },
  { id: 'ema50slope', g: 'trend', name: 'EMA 50 Slope', warm: 100, k: 'kemiringan arah ema',
    desc: '▲ EMA50 naik vs 5 candle lalu · ▼ EMA50 turun',
    calc(cs, C) { const e = _stratEMA(C, 50);
      return { st: e.map((v, i) => i < 5 ? 0 : v > e[i - 5] ? 1 : v < e[i - 5] ? -1 : 0), plot: { overlay: [btsL('EMA50', '#e661c9', e)] } }; } },

  /* ===== MOMENTUM tambahan ===== */
  btsRsiRev('rsi7', 7, 30, 70), btsRsiRev('rsi14x', 14, 20, 80), btsRsiRev('rsi21', 21, 30, 70), btsRsiRev('rsi2', 2, 10, 90),
  { id: 'rsi21_50', g: 'mom', name: 'RSI 21 Garis 50', k: 'relative strength midline',
    desc: '▲ RSI21 di atas 50 · ▼ RSI21 di bawah 50',
    calc(cs, C) { const r = _stratRSI(C, 21); return { st: btsSign(r, 50), plot: btsOsc('RSI 21', [btsL('RSI', '#f5c518', r)], [50]) }; } },
  { id: 'crsi', g: 'mom', name: 'Connors RSI 3/2/100', warm: 110, k: 'connors crsi streak percent rank',
    desc: '▲ CRSI naik tembus 15 · ▼ CRSI turun tembus 85',
    calc(cs, C) { const n = C.length, r3 = _stratRSI(C, 3), stk = new Array(n).fill(0);
      for (let i = 1; i < n; i++) stk[i] = C[i] > C[i - 1] ? Math.max(1, stk[i - 1] + 1) : C[i] < C[i - 1] ? Math.min(-1, stk[i - 1] - 1) : 0;
      const rs = _stratRSI(stk, 2), roc = C.map((c, i) => i ? c / C[i - 1] - 1 : 0), pr = btsNull(n);
      for (let i = 100; i < n; i++) { let k = 0; for (let j = i - 100; j < i; j++) if (roc[j] < roc[i]) k++; pr[i] = k; }
      const cr = C.map((_, i) => r3[i] == null || rs[i] == null || pr[i] == null ? null : (r3[i] + rs[i] + pr[i]) / 3);
      return { st: btsRev(cr, 15, 85), plot: btsOsc('Connors RSI', [btsL('CRSI', '#3ad6ff', cr)], [15, 85]) }; } },
  btsStochF('stoch5', 5, 3, 3),
  btsCciF('cci14', 14, false), btsCciF('cci50z', 50, true),
  btsWillF('willr28', 28), btsRocF('roc25', 25), btsRocF('mom10', 10, true),
  { id: 'ppo', g: 'mom', name: 'PPO 12/26/9', k: 'percentage price oscillator',
    desc: '▲ PPO di atas Signal · ▼ PPO di bawah Signal',
    calc(cs, C) { const a = _stratEMA(C, 12), b = _stratEMA(C, 26), p = C.map((_, i) => i < 26 ? null : (a[i] - b[i]) / b[i] * 100), s = btsEMAn(p, 9);
      return { st: btsTrend(p, s), plot: btsOsc('PPO 12/26/9', [btsL('PPO', '#3fd07a', p), btsL('Signal', '#f5a623', s)], [0]) }; } },
  { id: 'kst', g: 'mom', name: 'KST (Know Sure Thing)', warm: 70, k: 'kst pring',
    desc: '▲ KST di atas Signal · ▼ KST di bawah Signal',
    calc(cs, C) { const roc = p => C.map((c, i) => i >= p ? (c / C[i - p] - 1) * 100 : null);
      const r1 = _stratSMAn(roc(10), 10), r2 = _stratSMAn(roc(15), 10), r3 = _stratSMAn(roc(20), 10), r4 = _stratSMAn(roc(30), 15);
      const k = C.map((_, i) => r4[i] == null ? null : r1[i] + 2 * r2[i] + 3 * r3[i] + 4 * r4[i]), s = _stratSMAn(k, 9);
      return { st: btsTrend(k, s), plot: btsOsc('KST', [btsL('KST', '#3ad6ff', k), btsL('Signal', '#f5a623', s)], [0]) }; } },
  { id: 'fisher', g: 'mom', name: 'Fisher Transform 9', k: 'ehlers fisher',
    desc: '▲ Fisher cross up trigger · ▼ Fisher cross down trigger',
    calc(cs) { const n = cs.length, m = cs.map(c => (c.h + c.l) / 2), H = btsRollMax(m, 9), L = btsRollMin(m, 9), f = btsNull(n), t = btsNull(n);
      let v = 0, fp = 0;
      for (let i = 8; i < n; i++) { const rg = H[i] - L[i]; v = 0.66 * (rg ? (m[i] - L[i]) / rg - 0.5 : 0) + 0.67 * v; v = Math.max(-0.999, Math.min(0.999, v));
        const fi = 0.5 * Math.log((1 + v) / (1 - v)) + 0.5 * fp; t[i] = fp; f[i] = fi; fp = fi; }
      return { st: btsTrend(f, t), plot: btsOsc('Fisher 9', [btsL('Fisher', '#3fd07a', f), btsL('Trigger', '#f5a623', t)], [0]) }; } },
  { id: 'stc', g: 'mom', name: 'Schaff Trend Cycle', warm: 110, k: 'stc schaff',
    desc: '▲ STC naik tembus 25 · ▼ STC turun tembus 75',
    calc(cs, C) { const n = C.length, a = _stratEMA(C, 23), b = _stratEMA(C, 50), m = C.map((_, i) => a[i] - b[i]);
      const cyc = (src) => { const o = btsNull(n), H = btsRollMax(src.map(v => v == null ? -Infinity : v), 10), L = btsRollMin(src.map(v => v == null ? Infinity : v), 10); let prev = null;
        for (let i = 0; i < n; i++) { if (src[i] == null || H[i] == null || !isFinite(H[i]) || !isFinite(L[i])) continue; const st = H[i] > L[i] ? (src[i] - L[i]) / (H[i] - L[i]) * 100 : (prev == null ? 50 : prev); prev = prev == null ? st : prev + 0.5 * (st - prev); o[i] = prev; } return o; };
      const s = cyc(cyc(m.map((v, i) => i < 50 ? null : v)));
      return { st: btsRev(s, 25, 75), plot: btsOsc('STC', [btsL('STC', '#e661c9', s)], [25, 75]) }; } },
  { id: 'smi', g: 'mom', name: 'Stochastic Momentum Index', k: 'smi blau',
    desc: '▲ SMI di atas Signal · ▼ SMI di bawah Signal',
    calc(cs, C) { const H = btsRollMax(cs.map(c => c.h), 10), L = btsRollMin(cs.map(c => c.l), 10);
      const d = C.map((c, i) => H[i] == null ? null : c - (H[i] + L[i]) / 2), r = C.map((_, i) => H[i] == null ? null : H[i] - L[i]);
      const dd = btsEMAn(btsEMAn(d, 3), 3), rr = btsEMAn(btsEMAn(r, 3), 3);
      const smi = dd.map((v, i) => v == null || !rr[i] ? null : 200 * v / rr[i]), sg = btsEMAn(smi, 3);
      return { st: btsTrend(smi, sg), plot: btsOsc('SMI 10/3/3', [btsL('SMI', '#3fd07a', smi), btsL('Signal', '#f5a623', sg)], [-40, 40]) }; } },

  /* ===== VOLATILITAS tambahan ===== */
  { id: 'squeeze', g: 'vol', name: 'Bollinger Squeeze Breakout', warm: 80, k: 'squeeze ttm bandwidth sempit breakout',
    desc: '▲ band menyempit lalu close tembus atas · ▼ tembus bawah',
    calc(cs, C) { const b = _stratBoll(C, 20, 2), bw = C.map((_, i) => b.mid[i] ? (b.up[i] - b.dn[i]) / b.mid[i] : null);
      const mn = btsRollMin(bw.map(v => v == null ? Infinity : v), 50), n = C.length, sq = new Array(n).fill(false);
      for (let i = 0; i < n; i++) sq[i] = bw[i] != null && isFinite(mn[i]) && bw[i] <= mn[i] * 1.1;
      const ev = C.map((c, i) => { if (b.up[i] == null) return 0; let arm = false; for (let j = Math.max(0, i - 10); j < i; j++) if (sq[j]) { arm = true; break; }
        return arm && c > b.up[i] ? 1 : arm && c < b.dn[i] ? -1 : 0; });
      return { st: btsLatch(ev), plot: { overlay: [btsL('BB Up', '#2fbf8a', b.up), btsL('BB Low', '#2fbf8a', b.dn)] } }; } },
  { id: 'env', g: 'vol', name: 'MA Envelope 20 ±2,5%', k: 'envelope pantul reversal',
    desc: '▲ close di bawah envelope bawah · ▼ di atas envelope atas',
    calc(cs, C) { const m = _stratSMA(C, 20), up = m.map(v => v == null ? null : v * 1.025), dn = m.map(v => v == null ? null : v * 0.975);
      return { st: btsLatch(C.map((c, i) => m[i] == null ? 0 : c < dn[i] ? 1 : c > up[i] ? -1 : 0)), plot: { overlay: [btsL('Env Up', '#8b80f9', up), btsL('Env Low', '#8b80f9', dn)] } }; } },
  { id: 'kcrev', g: 'vol', name: 'Keltner Reversal 20/2', k: 'keltner channel pantul',
    desc: '▲ close di bawah Keltner bawah · ▼ di atas Keltner atas',
    calc(cs, C) { const m = _stratEMA(C, 20), a = btsWilderATR(cs, 10), up = m.map((v, i) => a[i] == null ? null : v + 2 * a[i]), dn = m.map((v, i) => a[i] == null ? null : v - 2 * a[i]);
      return { st: btsLatch(C.map((c, i) => up[i] == null ? 0 : c < dn[i] ? 1 : c > up[i] ? -1 : 0)), plot: { overlay: [btsL('KC Up', '#3aa0ff', up), btsL('KC Low', '#3aa0ff', dn)] } }; } },
  { id: 'donch55', g: 'vol', name: 'Turtle Donchian 55', warm: 60, k: 'turtle donchian breakout panjang',
    desc: '▲ close tembus high 55 candle · ▼ tembus low 55 candle',
    calc(cs) { const hi = btsRollMax(cs.map(c => c.h), 55, true), lo = btsRollMin(cs.map(c => c.l), 55, true);
      return { st: btsLatch(cs.map((c, i) => hi[i] != null && c.c > hi[i] ? 1 : lo[i] != null && c.c < lo[i] ? -1 : 0)), plot: { overlay: [btsL('High 55', '#3aa0ff', hi), btsL('Low 55', '#f5a623', lo)] } }; } },
  { id: 'donchmid', g: 'vol', name: 'Donchian Midline 20', k: 'donchian tengah',
    desc: '▲ close di atas garis tengah Donchian · ▼ di bawah',
    calc(cs, C) { const H = btsRollMax(cs.map(c => c.h), 20), L = btsRollMin(cs.map(c => c.l), 20), m = H.map((v, i) => v == null ? null : (v + L[i]) / 2);
      return { st: btsTrend(C, m), plot: { overlay: [btsL('Mid 20', '#f5a623', m, { s: 2 })] } }; } },
  { id: 'atrbo', g: 'vol', name: 'ATR Breakout 1,5×', k: 'atr volatility breakout lonjakan',
    desc: '▲ close naik > 1,5 ATR dari close lalu · ▼ turun > 1,5 ATR',
    calc(cs) { const a = btsWilderATR(cs, 14);
      return { st: btsLatch(cs.map((c, i) => !i || a[i - 1] == null ? 0 : c.c > cs[i - 1].c + 1.5 * a[i - 1] ? 1 : c.c < cs[i - 1].c - 1.5 * a[i - 1] ? -1 : 0)), plot: {} }; } },

  /* ===== VOLUME tambahan ===== */
  { id: 'ad', g: 'volu', name: 'Accumulation/Distribution', k: 'ad line akumulasi distribusi',
    desc: '▲ A/D di atas EMA20-nya · ▼ di bawah',
    calc(cs) { const ad = btsAD(cs), e = _stratEMA(ad, 20); return { st: btsTrend(ad, e).map((v, i) => i < 20 ? 0 : v), plot: btsOsc('A/D Line', [btsL('A/D', '#3ad6ff', ad), btsL('EMA20', '#f5a623', e)]) }; } },
  { id: 'pvt', g: 'volu', name: 'Price Volume Trend', k: 'pvt',
    desc: '▲ PVT di atas EMA20-nya · ▼ di bawah',
    calc(cs) { const p = [0]; for (let i = 1; i < cs.length; i++) p.push(p[i - 1] + (cs[i].c - cs[i - 1].c) / cs[i - 1].c * cs[i].v);
      const e = _stratEMA(p, 20); return { st: btsTrend(p, e).map((v, i) => i < 20 ? 0 : v), plot: btsOsc('PVT', [btsL('PVT', '#3ad6ff', p), btsL('EMA20', '#f5a623', e)]) }; } },
  { id: 'chosc', g: 'volu', name: 'Chaikin Oscillator 3/10', k: 'chaikin oscillator',
    desc: '▲ Chaikin Osc di atas 0 · ▼ di bawah 0',
    calc(cs) { const ad = btsAD(cs), a = _stratEMA(ad, 3), b = _stratEMA(ad, 10), o = ad.map((_, i) => i < 10 ? null : a[i] - b[i]);
      return { st: btsSign(o), plot: btsOsc('Chaikin Osc', [], [0], o) }; } },
  { id: 'klinger', g: 'volu', name: 'Klinger Oscillator', warm: 80, k: 'klinger volume oscillator kvo',
    desc: '▲ Klinger di atas Signal · ▼ di bawah Signal',
    calc(cs) { const vf = cs.map((c, i) => { if (!i) return 0; const t = c.h + c.l + c.c, p = cs[i - 1].h + cs[i - 1].l + cs[i - 1].c; return (t > p ? 1 : t < p ? -1 : 0) * c.v; });
      const a = _stratEMA(vf, 34), b = _stratEMA(vf, 55), k = vf.map((_, i) => i < 55 ? null : a[i] - b[i]), s = btsEMAn(k, 13);
      return { st: btsTrend(k, s), plot: btsOsc('Klinger', [btsL('KVO', '#3fd07a', k), btsL('Signal', '#f5a623', s)], [0]) }; } },
  { id: 'eom', g: 'volu', name: 'Ease of Movement 14', k: 'eom emv',
    desc: '▲ EMV di atas 0 · ▼ di bawah 0',
    calc(cs) { const e = cs.map((c, i) => { if (!i || !c.v || c.h === c.l) return 0; const dm = (c.h + c.l) / 2 - (cs[i - 1].h + cs[i - 1].l) / 2; return dm * (c.h - c.l) / c.v; });
      const m = _stratSMA(e, 14); return { st: btsSign(m), plot: btsOsc('EMV 14', [btsL('EMV', '#8b80f9', m)], [0]) }; } },
  { id: 'taker', g: 'volu', name: 'Taker Buy Ratio (crypto)', k: 'taker buy sell aggressor binance order flow',
    desc: '▲ rata-rata 5 candle taker buy ≥ 55% · ▼ ≤ 45%',
    calc(cs) { const r = cs.map(c => c.v > 0 && c.takerBase ? c.takerBase / c.v : null), m = _stratSMAn(r, 5);
      return { st: btsLatch(m.map(v => v == null ? 0 : v >= 0.55 ? 1 : v <= 0.45 ? -1 : 0)), plot: btsOsc('Taker Buy Ratio', [btsL('Ratio', '#3fd07a', m)], [0.45, 0.55]) }; } },

  /* ===== PRICE ACTION ===== */
  { id: 'engulf', g: 'pa', name: 'Engulfing Candle', k: 'candlestick pattern pola bullish bearish engulfing',
    desc: '▲ bullish engulfing · ▼ bearish engulfing',
    calc(cs) { return { st: btsLatch(cs.map((c, i) => { if (!i) return 0; const p = cs[i - 1];
      if (p.c < p.o && c.c > c.o && c.c >= p.o && c.o <= p.c) return 1; if (p.c > p.o && c.c < c.o && c.c <= p.o && c.o >= p.c) return -1; return 0; })), plot: {} }; } },
  { id: 'insidebar', g: 'pa', name: 'Inside Bar Breakout', k: 'inside bar pola breakout',
    desc: '▲ close tembus high candle induk · ▼ tembus low candle induk',
    calc(cs) { return { st: btsLatch(cs.map((c, i) => { if (i < 2) return 0; const m = cs[i - 2], b = cs[i - 1];
      if (!(b.h <= m.h && b.l >= m.l)) return 0; return c.c > m.h ? 1 : c.c < m.l ? -1 : 0; })), plot: {} }; } },
  { id: 'structure', g: 'pa', name: 'Market Structure (BOS)', k: 'smc break of structure swing high low hh ll',
    desc: '▲ close tembus swing high terakhir · ▼ tembus swing low terakhir',
    calc(cs) { const n = cs.length, w = 3, ev = new Array(n).fill(0), sh = btsNull(n), sl = btsNull(n); let H = null, L = null;
      for (let i = 2 * w; i < n; i++) { const j = i - w; let isH = true, isL = true;
        for (let k = j - w; k <= j + w; k++) { if (k === j) continue; const L2 = k < j; if (L2 ? cs[k].h >= cs[j].h : cs[k].h > cs[j].h) isH = false; if (L2 ? cs[k].l <= cs[j].l : cs[k].l < cs[j].l) isL = false; }
        if (isH) H = cs[j].h; if (isL) L = cs[j].l; sh[i] = H; sl[i] = L;
        if (H != null && cs[i].c > H) { ev[i] = 1; H = null; } else if (L != null && cs[i].c < L) { ev[i] = -1; L = null; } }
      return { st: btsLatch(ev), plot: { overlay: [btsL('Swing High', 'rgba(139,128,249,.8)', sh, { s: 2 }), btsL('Swing Low', 'rgba(245,166,35,.8)', sl, { s: 2 })] } }; } },
  { id: 'three', g: 'pa', name: '3 Candle Beruntun', k: 'three soldiers crows tiga candle',
    desc: '▲ 3 candle hijau close makin tinggi · ▼ 3 candle merah makin rendah',
    calc(cs) { return { st: btsLatch(cs.map((c, i) => { if (i < 2) return 0; const a = cs[i - 2], b = cs[i - 1];
      if (a.c > a.o && b.c > b.o && c.c > c.o && b.c > a.c && c.c > b.c) return 1; if (a.c < a.o && b.c < b.o && c.c < c.o && b.c < a.c && c.c < b.c) return -1; return 0; })), plot: {} }; } }
];

const BTS_BY_ID = Object.fromEntries(BTS_IND.map(d => [d.id, d]));
const btsWarmOf = ids => Math.max(BTS_WARM, ...ids.map(id => BTS_BY_ID[id].warm || 0));

function btsComputeInds(cs, ids) {
  const C = cs.map(c => c.c), out = {};
  ids.forEach(id => { out[id] = BTS_BY_ID[id].calc(cs, C); });
  return out;
}

/* ---------- engine backtest ----------
   opt: capital, fee(%), dir(both|long|short), exec(open|close), exit(signal|stop),
        sl/tr/tp (% , 0 = mati). Kembalikan statistik + daftar trade (+ kurva ekuitas). */
function btsBacktest(cs, states, opt, warm, wantCurve) {
  const n = cs.length, fee = opt.fee / 100, k = states.length, W = warm || BTS_WARM;
  const slP = (opt.sl || 0) / 100, trP = (opt.tr || 0) / 100, tpP = (opt.tp || 0) / 100, stopsOn = slP || trP || tpP;
  const nextOpen = opt.exec !== 'close', sigExit = opt.exit !== 'stop';
  const allIs = (i, v) => { for (let s = 0; s < k; s++) if (states[s][i] !== v) return false; return true; };
  const anyIs = (i, v) => { for (let s = 0; s < k; s++) if (states[s][i] === v) return true; return false; };
  const value = (p, px) => p.side === 1 ? p.units * px * (1 - fee)
    : Math.max(0, p.notional + p.units * (p.p - px) - p.units * px * fee);
  let eq = opt.capital, pos = null, peak = eq, maxDD = 0, inBars = 0;
  const trades = [], curve = wantCurve ? [] : null;
  const close = (px, t, i, reason) => {
    const proceeds = value(pos, px);
    trades.push({ side: pos.side, inT: pos.t, inP: pos.p, outT: t, outP: px, cost: pos.cost, pnl: proceeds - pos.cost, pct: (proceeds / pos.cost - 1) * 100, bars: i - pos.i, reason, open: reason === 'end' });
    eq = proceeds; pos = null;
  };
  let pL = allIs(W - 1, 1), pS = allIs(W - 1, -1);
  for (let i = W; i < n; i++) {
    const c = cs[i];
    // 1) stop loss / trailing / take profit di dalam candle i
    if (pos && stopsOn && i >= pos.from) {
      const lg = pos.side === 1;
      const slPx = slP ? (lg ? pos.p * (1 - slP) : pos.p * (1 + slP)) : null;
      const tsPx = trP ? (lg ? pos.best * (1 - trP) : pos.best * (1 + trP)) : null;
      let stop = slPx, why = 'sl';
      if (tsPx != null && (stop == null || (lg ? tsPx > stop : tsPx < stop))) { stop = tsPx; why = 'trail'; }
      const tpx = tpP ? (lg ? pos.p * (1 + tpP) : pos.p * (1 - tpP)) : null;
      let ex = null;
      if (stop != null && (lg ? c.o <= stop : c.o >= stop)) ex = c.o;                       // gap melewati stop
      else if (tpx != null && (lg ? c.o >= tpx : c.o <= tpx)) { ex = c.o; why = 'tp'; }
      else if (stop != null && (lg ? c.l <= stop : c.h >= stop)) ex = stop;                // stop dulu (konservatif)
      else if (tpx != null && (lg ? c.h >= tpx : c.l <= tpx)) { ex = tpx; why = 'tp'; }
      if (ex != null) close(ex, c.t, i, why);
    }
    if (pos && i >= pos.from) pos.best = pos.side === 1 ? Math.max(pos.best, c.h) : Math.min(pos.best, c.l);
    // 2) nilai portofolio di close candle i
    const held = pos && pos.i <= i;
    if (held) inBars++;
    const val = held ? value(pos, c.c) : eq;
    if (val > peak) peak = val;
    const dd = peak > 0 ? (peak - val) / peak * 100 : 0;
    if (dd > maxDD) maxDD = dd;
    if (curve) curve.push(val);
    // 3) sinyal di close candle i
    const L = allIs(i, 1), S = allIs(i, -1);
    if (!nextOpen || i + 1 < n) {
      const px = nextOpen ? cs[i + 1].o : c.c, t = nextOpen ? cs[i + 1].t : c.t, at = nextOpen ? i + 1 : i;
      if (pos && sigExit && anyIs(i, -pos.side)) close(px, t, at, 'signal');
      if (!pos && eq > 0) {
        let side = 0;
        if (opt.dir !== 'short' && L && !pL) side = 1;
        else if (opt.dir !== 'long' && S && !pS) side = -1;
        if (side) { const notional = eq * (1 - fee); pos = { side, i: at, from: i + 1, t, p: px, best: px, cost: eq, notional, units: notional / px }; }
      }
    }
    pL = L; pS = S;
  }
  if (pos) close(cs[n - 1].c, cs[n - 1].t, n - 1, 'end'); // masih terbuka → dinilai di close terakhir
  const side = s => { const t = trades.filter(x => x.side === s), w = t.filter(x => x.pnl > 0).length, pnl = t.reduce((a, x) => a + x.pnl, 0);
    return { n: t.length, wins: w, losses: t.length - w, wr: t.length ? w / t.length * 100 : 0, pnl, ret: pnl / opt.capital * 100 }; };
  const W_ = trades.filter(t => t.pnl > 0), L_ = trades.filter(t => t.pnl <= 0);
  const gp = W_.reduce((a, t) => a + t.pnl, 0), gl = Math.abs(L_.reduce((a, t) => a + t.pnl, 0));
  const reasons = { signal: 0, sl: 0, trail: 0, tp: 0, end: 0 };
  trades.forEach(t => reasons[t.reason]++);
  return {
    trades, curve, n: trades.length, wins: W_.length, losses: L_.length,
    wr: trades.length ? W_.length / trades.length * 100 : 0,
    ret: (eq / opt.capital - 1) * 100, final: eq, profit: eq - opt.capital,
    pf: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0), maxDD,
    avgWin: W_.length ? W_.reduce((a, t) => a + t.pct, 0) / W_.length : 0,
    avgLoss: L_.length ? L_.reduce((a, t) => a + t.pct, 0) / L_.length : 0,
    avgHold: trades.length ? trades.reduce((a, t) => a + t.bars, 0) / trades.length : 0,
    exposure: (n - W) ? inBars / (n - W) * 100 : 0, reasons,
    long: side(1), short: side(-1),
    bh: (cs[n - 1].c / cs[W].c - 1) * 100
  };
}

/* Pembanding: Buy & Hold (beli penuh di awal) dan DCA bulanan (modal dibagi rata per bulan) */
function btsBench(cs, W, opt) {
  const fee = opt.fee / 100, n = cs.length, cap = opt.capital;
  const hu = cap * (1 - fee) / cs[W].c, hold = [];
  const mk = t => { const d = new Date(t + BTS_TZ * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const starts = []; let last = null;
  for (let i = W; i < n; i++) { const m = mk(cs[i].t); if (m !== last) { starts.push(i); last = m; } }
  const per = cap / starts.length, dca = []; let cash = cap, units = 0, si = 0;
  for (let i = W; i < n; i++) {
    if (si < starts.length && starts[si] === i) { units += per * (1 - fee) / cs[i].c; cash -= per; si++; }
    hold.push(hu * cs[i].c); dca.push(cash + units * cs[i].c);
  }
  return { hold, dca, months: starts.length };
}
function btsCurveStats(curve, cap, tf) {
  const fin = curve[curve.length - 1], bpy = 525600 / BTS_TF_MIN[tf], years = curve.length / bpy;
  let peak = -Infinity, mdd = 0; const rs = [];
  curve.forEach((v, i) => { if (v > peak) peak = v; if (peak > 0) mdd = Math.max(mdd, (peak - v) / peak * 100); if (i && curve[i - 1] > 0) rs.push(v / curve[i - 1] - 1); });
  const mean = rs.reduce((a, b) => a + b, 0) / (rs.length || 1);
  const sd = Math.sqrt(rs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (rs.length || 1));
  return {
    ret: (fin / cap - 1) * 100, final: fin, maxDD: mdd,
    perYear: years > 0 && fin > 0 ? (Math.pow(fin / cap, 1 / years) - 1) * 100 : -100,
    sharpe: sd > 0 ? mean / sd * Math.sqrt(bpy) : 0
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

/* ---------- format ---------- */
const $b = id => document.getElementById(id);
function btsSym(s) {
  s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!s) return '';
  return /(USDT|USDC|FDUSD)$/.test(s) ? s : s + 'USDT';
}
function btsMoney(v, cur, short) {
  const sign = v < 0 ? '-' : '', a = Math.abs(v);
  if (cur === 'IDR') {
    if (short && a >= 1e9) return sign + 'Rp ' + (a / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' M';
    if (short && a >= 1e6) return sign + 'Rp ' + (a / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
    return sign + 'Rp ' + a.toLocaleString('id-ID', { maximumFractionDigits: 0 });
  }
  return sign + '$' + a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const btsSgn = v => (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
const btsPct = v => `<span class="${v >= 0 ? 'c-green' : 'c-red'}">${btsSgn(v)}</span>`;
const btsPf = v => isFinite(v) ? v.toFixed(2) : '∞';
const btsIndNames = ids => ids.map(id => BTS_BY_ID[id].name).join(' + ');
const btsDirLbl = { both: 'Long & Short', long: 'Long saja', short: 'Short saja' };
const btsEsc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
const btsPeriodLbl = d => ({ 30: '1 bulan', 90: '3 bulan', 180: '6 bulan', 365: '1 tahun', 730: '2 tahun', 1825: '5 tahun' }[d] || d + ' hari');
function btsStopsLbl(o) {
  const a = [];
  if (o.sl) a.push('SL ' + o.sl + '%'); if (o.tr) a.push('trailing ' + o.tr + '%'); if (o.tp) a.push('TP ' + o.tp + '%');
  return a.length ? a.join(' · ') : 'tanpa stop';
}

/* ---------- UI: navigasi & form ---------- */
function setBtTab(t) {
  document.querySelectorAll('.bt-tab').forEach(b => b.classList.toggle('active', b.dataset.bt === t));
  $b('bt-pane-screen').style.display = t === 'screen' ? '' : 'none';
  $b('bt-pane-signal').style.display = t === 'signal' ? '' : 'none';
  if (t === 'screen') btsResizeAll();
}
function setBtsMode(m) {
  btsMode = m;
  document.querySelectorAll('.bts-mode').forEach(b => b.classList.toggle('active', b.dataset.m === m));
  $b('bts-coin-fields').style.display = m === 'coin' ? '' : 'none';
  $b('bts-ind-fields').style.display = m === 'ind' ? '' : 'none';
  btsRenderIndPicker();
}
function btsClearQ() { $b('bts_ind_q').value = ''; btsRenderIndPicker(); $b('bts_ind_q').focus(); }
function btsRenderIndPicker() {
  const q = ($b('bts_ind_q').value || '').trim().toLowerCase(), list = $b('bts-ind-list');
  $b('bts_ind_clear').style.display = q ? '' : 'none';
  if (q) {
    const terms = q.split(/\s+/);
    const hay = d => (d.name + ' ' + d.desc + ' ' + d.id + ' ' + (d.k || '') + ' ' + BTS_CATS[d.g]).toLowerCase();
    const found = BTS_IND.filter(d => terms.every(t => hay(d).includes(t)));
    const full = btsSel.length >= BTS_MAX_IND;
    list.innerHTML = found.length ? found.map(d => {
      const on = btsSel.includes(d.id);
      return `<div class="bts-li${on ? ' active' : ''}${full && !on ? ' dis' : ''}" onclick="btsToggleInd('${d.id}')">
        <span class="bts-cb">${on ? '✓' : ''}</span>
        <div class="bts-li-main"><div class="bts-li-n">${d.name}<span class="bts-li-cat">${BTS_CATS[d.g]}</span></div><div class="bts-li-d">${d.desc}</div></div></div>`;
    }).join('') : `<div class="bts-nores">Tidak ada indikator yang cocok dengan "${btsEsc(q)}"</div>`;
    list.style.display = '';
    $b('bts-search-hint').textContent = `${found.length} hasil dari ${BTS_IND.length} indikator`;
  } else {
    list.style.display = 'none';
    $b('bts-search-hint').textContent = `Ketik untuk mencari dari ${BTS_IND.length} indikator (contoh: rsi, ema, volume, breakout), atau pilih Preset di bawah.`;
  }
  $b('bts-selected').innerHTML = btsSel.length
    ? btsSel.map(id => `<span class="bts-chip">${BTS_BY_ID[id].name}<button onclick="btsToggleInd('${id}')" aria-label="hapus">✕</button></span>`).join('')
    : '<span class="bts-empty-sel">Belum ada indikator dipilih.</span>';
  $b('bts-ind-count').textContent = `${btsSel.length}/${BTS_MAX_IND} dipilih`;
  btsSummaries();
}
function btsToggleInd(id) {
  const i = btsSel.indexOf(id);
  if (i >= 0) btsSel.splice(i, 1);
  else if (btsSel.length >= BTS_MAX_IND) { notify(`⚠ Maksimal ${BTS_MAX_IND} indikator. Hapus salah satu dulu.`, 'warn'); return; }
  else btsSel.push(id);
  btsRenderIndPicker();
}
function btsSetSeg(id, btn) {
  $b(id).value = btn.dataset.v;
  btn.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
  btsUpdateHint();
}
function btsSetSegVal(id, v) {
  $b(id).value = v;
  const inp = $b(id), seg = inp.nextElementSibling;
  if (seg) seg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === String(v)));
}
function btsToggleStops() {
  ['sl', 'tr', 'tp'].forEach(k => $b(`bts_${k}_box`).classList.toggle('on', $b(`bts_${k}_on`).checked));
  btsSummaries();
}
function btsSetStops(p) {
  ['sl', 'tr', 'tp'].forEach(k => { $b(`bts_${k}_on`).checked = !!p[k]; if (p[k]) $b('bts_' + k).value = p[k]; });
  btsToggleStops();
}

/* ---------- coin ---------- */
function btsCoinCount() {
  const n = new Set($b('bts_coins').value.split(/[\s,;]+/).map(btsSym).filter(Boolean)).size;
  $b('bts-coin-count').textContent = `${n} coin dipilih · maks ${BTS_MAX_COINS}`;
  btsSummaries();
}
async function btsCoinPreset(k) {
  if (k === 'live50' || k === 'live100') {
    const N = k === 'live50' ? 50 : 100;
    notify('⏳ Mengambil daftar volume 24 jam...');
    try {
      let data = null;
      for (const base of ['https://data-api.binance.vision', 'https://api.binance.com']) {
        try { const r = await fetch(base + '/api/v3/ticker/24hr?type=MINI'); if (r.ok) { data = await r.json(); break; } } catch (_) {}
      }
      if (!Array.isArray(data)) throw new Error('gagal');
      const stable = /^(USDC|FDUSD|TUSD|BUSD|USDP|DAI|EUR|EURI|AEUR|GBP|PYUSD|USD1|XUSD)USDT$/, lev = /(UP|DOWN|BULL|BEAR)USDT$/;
      const syms = data.filter(t => /USDT$/.test(t.symbol) && !stable.test(t.symbol) && !lev.test(t.symbol) && +t.closeTime > Date.now() - 864e5)
        .sort((a, b) => +b.quoteVolume - +a.quoteVolume).slice(0, N).map(t => t.symbol.replace(/USDT$/, ''));
      $b('bts_coins').value = syms.join(', ');
      notify(`✅ ${syms.length} coin volume terbesar 24 jam`);
    } catch (e) { notify('❌ Gagal ambil daftar volume dari Binance', 'err'); }
  } else $b('bts_coins').value = BTS_COIN_PRESETS[k].c;
  btsCoinCount();
}

/* ---------- preset & strategi tersimpan ---------- */
function btsRenderPresets() {
  $b('bts-preset-sum').textContent = `${BTS_PRESETS.length} aturan siap pakai untuk memulai`;
  $b('bts-presets').innerHTML = BTS_PRESETS.map((p, i) => `<div class="bts-pre" onclick="btsApplyPreset(${i})">
    <div><div class="bts-pre-n">${p.n}</div><div class="bts-pre-d">${p.d}</div></div>
    <div class="bts-pre-tag">${btsStopsLbl(p)}</div></div>`).join('');
}
function btsApplyPreset(i) {
  const p = BTS_PRESETS[i];
  btsSel = p.ids.slice();
  btsSetStops(p);
  btsRenderIndPicker();
  notify('✅ Preset "' + p.n + '" dipakai');
}
function btsLoadSavedList() { try { return JSON.parse(localStorage.getItem(BTS_SAVE_KEY)) || []; } catch (_) { return []; } }
function btsRenderSaved() {
  const L = btsLoadSavedList();
  $b('bts-saved-sum').textContent = `${L.length} dari 10 tersimpan`;
  $b('bts-saved').innerHTML = L.length ? L.map((s, i) => `<div class="bts-pre" onclick="btsLoadSaved(${i})">
    <div><div class="bts-pre-n">${btsEsc(s.name)}</div><div class="bts-pre-d">${btsIndNames(s.ids.filter(id => BTS_BY_ID[id]))} · ${s.tf} · ${btsStopsLbl(s)}</div></div>
    <button class="bts-x" onclick="event.stopPropagation();btsDelSaved(${i})" aria-label="hapus">✕</button></div>`).join('')
    : '<div class="bts-pre" style="cursor:default"><div class="bts-pre-d">Belum ada. Atur indikator lalu tekan <b>Simpan</b> di bawah.</div></div>';
}
function btsSaveStrategy() {
  if (!btsSel.length) { notify('⚠ Pilih indikator dulu', 'warn'); return; }
  const L = btsLoadSavedList();
  if (L.length >= 10) { notify('⚠ Maksimal 10 strategi. Hapus salah satu dulu.', 'warn'); return; }
  const name = prompt('Nama strategi:', btsIndNames(btsSel));
  if (!name) return;
  const o = btsOpts();
  L.push({ name: name.slice(0, 60), ids: btsSel.slice(), tf: o.tf, dir: o.dir, exec: o.exec, exit: o.exit, period: o.period, sl: o.sl, tr: o.tr, tp: o.tp });
  localStorage.setItem(BTS_SAVE_KEY, JSON.stringify(L));
  btsRenderSaved();
  notify('💾 Strategi disimpan');
}
function btsLoadSaved(i) {
  const s = btsLoadSavedList()[i]; if (!s) return;
  btsSel = s.ids.filter(id => BTS_BY_ID[id]).slice(0, BTS_MAX_IND);
  ['tf', 'dir', 'exec', 'exit', 'period'].forEach(k => { if (s[k] != null) btsSetSegVal('bts_' + k, s[k]); });
  btsSetStops(s);
  if (btsMode !== 'coin') setBtsMode('coin');
  btsRenderIndPicker(); btsUpdateHint();
  notify('✅ Strategi "' + s.name + '" dimuat');
}
function btsDelSaved(i) {
  const L = btsLoadSavedList(); L.splice(i, 1);
  localStorage.setItem(BTS_SAVE_KEY, JSON.stringify(L));
  btsRenderSaved();
}

function btsCurPresets() {
  const cur = $b('bts_cur').value, inp = $b('bts_capital');
  const list = cur === 'IDR' ? [1e6, 1e7, 1e8, 1e9] : [100, 500, 1000, 10000];
  if (cur === 'IDR' && +inp.value < 10000) inp.value = 100000000;
  if (cur !== 'IDR' && +inp.value >= 100000) inp.value = 1000;
  $b('bts-cap-presets').innerHTML = list.map(v =>
    `<button class="bts-pill" onclick="document.getElementById('bts_capital').value=${v};btsSummaries()">${cur === 'IDR' ? btsMoney(v, 'IDR', true) : '$' + v.toLocaleString('en-US')}</button>`).join('');
  btsSummaries();
}
function btsCandlesFor(tf, days) { const want = Math.round(days * 1440 / BTS_TF_MIN[tf]); return { want, n: Math.max(250, Math.min(BTS_MAX_CANDLES, want)) }; }
function btsUpdateHint() {
  const tf = $b('bts_tf').value, days = +$b('bts_period').value, c = btsCandlesFor(tf, days);
  $b('bts_period_hint').textContent = c.want > BTS_MAX_CANDLES
    ? `≈ ${c.n.toLocaleString('id-ID')} candle (dibatasi, ≈ ${Math.round(c.n * BTS_TF_MIN[tf] / 1440)} hari terakhir)`
    : `≈ ${c.n.toLocaleString('id-ID')} candle ${tf}`;
  btsSummaries();
}
function btsSummaries() {
  if (!$b('bts-sum-1')) return;
  const o = btsOpts();
  $b('bts-sum-1').textContent = btsMode === 'coin' ? 'Coin terbaik' : 'Indikator terbaik';
  $b('bts-sum-2').textContent = (btsSel.length ? btsIndNames(btsSel) : 'Belum pilih indikator') + ' · ' + ($b('bts-coin-count').textContent.split('·')[0] || '');
  $b('bts-sum-2b').textContent = btsSym($b('bts_coin').value) || '—';
  $b('bts-sum-3').textContent = `${o.tf} · ${btsPeriodLbl(o.period)} · ${btsMoney(o.capital, o.cur, true)} · ${btsDirLbl[o.dir]}`;
  $b('bts-sum-4').textContent = (o.exit === 'stop' ? 'Hanya stop/TP' : 'Sinyal berbalik') + ' · ' + btsStopsLbl(o);
}
function btsReset() {
  btsSel = ['ema9_21', 'rsi'];
  $b('bts_ind_q').value = '';
  $b('bts_capital').value = $b('bts_cur').value === 'IDR' ? 100000000 : 1000;
  btsSetSegVal('bts_tf', '1h'); btsSetSegVal('bts_period', '90'); btsSetSegVal('bts_dir', 'both');
  btsSetSegVal('bts_exec', 'open'); btsSetSegVal('bts_by', 'ret'); btsSetSegVal('bts_exit', 'signal');
  $b('bts_fee').value = 0.1; $b('bts_min').value = 3;
  btsSetStops({});
  btsCoinPreset('top20');
  btsCleanup(); $b('bts_result').innerHTML = ''; btsStatus('');
  btsRenderIndPicker(); btsUpdateHint();
  notify('↺ Pengaturan direset');
}
function btsStatus(msg, type, prog) {
  const el = $b('bts_status');
  el.style.display = msg ? 'block' : 'none';
  el.style.borderLeftColor = type === 'err' ? 'var(--red)' : type === 'ok' ? 'var(--accent)' : 'var(--yellow)';
  el.innerHTML = msg + (prog != null ? `<div class="bts-prog"><i style="width:${Math.round(prog * 100)}%"></i></div>` : '');
}
function btsOpts() {
  const v = id => $b(id).value, on = k => $b(`bts_${k}_on`).checked ? Math.max(0.1, parseFloat(v('bts_' + k)) || 0) : 0;
  const tf = v('bts_tf'), period = +v('bts_period');
  return {
    capital: Math.max(1, parseFloat(v('bts_capital')) || 1000), cur: v('bts_cur'),
    tf, period, candles: btsCandlesFor(tf, period).n, dir: v('bts_dir'), exec: v('bts_exec'), exit: v('bts_exit'),
    sl: on('sl'), tr: on('tr'), tp: on('tp'),
    fee: Math.max(0, parseFloat(v('bts_fee')) || 0), by: v('bts_by'),
    minTrades: Math.max(1, parseInt(v('bts_min')) || 1)
  };
}

function btsCleanup() {
  btsCards.forEach(c => { if (c && c.perf) try { c.perf.remove(); } catch (_) {} });
  btsCharts.forEach(c => { try { c.remove(); } catch (_) {} });
  btsROs.forEach(r => { try { r.disconnect(); } catch (_) {} });
  btsCharts = []; btsROs = []; btsCards = [];
}
function btsResizeAll() {
  setTimeout(() => btsCharts.concat(btsCards.map(c => c && c.perf).filter(Boolean)).forEach(c => { try { const el = c.__host; if (el && el.clientWidth) c.applyOptions({ width: el.clientWidth }); } catch (_) {} }), 30);
}

async function btsFetch(sym, o, warm) {
  const cs = await fetchKlinesResilient(sym, o.tf, o.candles);
  if (!cs || cs.length < warm + 40) throw new Error(`data cuma ${cs ? cs.length : 0} candle`);
  return cs;
}

/* ---------- jalankan ---------- */
async function runBtsScreener() {
  if (btsRunning) return;
  const o = btsOpts();
  if (btsMode === 'coin' && !btsSel.length) { notify('⚠ Pilih minimal 1 indikator', 'warn'); return; }
  if (o.exit === 'stop' && !o.sl && !o.tr && !o.tp) { notify('⚠ Mode "Hanya stop/TP" butuh minimal 1 stop atau TP yang dinyalakan (langkah 4)', 'warn'); return; }
  const btn = $b('bts_run'), oldTxt = btn.textContent;
  btsRunning = true; btn.disabled = true; btn.textContent = '⏳ Memproses...';
  btsCleanup();
  $b('bts_result').innerHTML = '';
  try {
    if (btsMode === 'coin') await btsRunCoinMode(o);
    else await btsRunIndMode(o);
    $b('bts_status').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    btsStatus(`❌ Gagal: ${btsEsc(e.message || e)}.<br><span style="color:var(--muted)">Cek nama coin, atau Binance/Bybit diblok di jaringan kamu.</span>`, 'err');
  }
  btsRunning = false; btn.disabled = false; btn.textContent = oldTxt;
}

/* Mode 1: indikator tetap → cari coin terbaik */
async function btsRunCoinMode(o) {
  const syms = [...new Set($b('bts_coins').value.split(/[\s,;]+/).map(btsSym).filter(Boolean))].slice(0, BTS_MAX_COINS);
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
  btsShowResults(rows, rows, o, 'coin', 2, `🏆 2 Coin Terbaik · ${btsIndNames(ids)}`);
  btsStatus(`✅ ${rows.length} coin dibacktest dengan <b>${btsIndNames(ids)}</b> (${o.tf}, ${btsPeriodLbl(o.period)}, ${btsDirLbl[o.dir]}, ${btsStopsLbl(o)}).` +
    (failed.length ? ` <span class="c-yellow">Gagal: ${failed.join(', ')}</span>` : ''), 'ok');
}

/* Mode 2: coin tetap → cari kombinasi indikator terbaik */
async function btsRunIndMode(o) {
  const sym = btsSym($b('bts_coin').value);
  if (!sym) throw new Error('isi nama coin');
  btsStatus(`⏳ Mengambil ${o.candles.toLocaleString('id-ID')} candle ${sym} (${o.tf})...`, 'warn', 0);
  const cs = await btsFetch(sym, o, BTS_WARM);
  const ids = BTS_IND.map(d => d.id).filter(id => (BTS_BY_ID[id].warm || 0) + 40 < cs.length);
  btsStatus(`⏳ Menghitung ${ids.length} indikator...`, 'warn', 0.02);
  await new Promise(r => setTimeout(r, 0));
  const ind = btsComputeInds(cs, ids);
  const rows = [], test = c => { const warm = btsWarmOf(c); const res = btsBacktest(cs, c.map(id => ind[id].st), o, warm); res.trades = null; rows.push({ sym, cs, ids: c, ind, warm, res }); };
  ids.forEach(id => test([id]));
  // pool kombinasi 3 = indikator tunggal terbaik
  const pool = btsSort(rows.slice(), o.by, 1).slice(0, BTS_TRIPLE_POOL).map(r => r.ids[0]);
  const pairs = [], triples = [];
  for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) pairs.push([ids[a], ids[b]]);
  for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) for (let c = b + 1; c < pool.length; c++) triples.push([pool[a], pool[b], pool[c]]);
  const combos = pairs.concat(triples), total = combos.length + ids.length;
  for (let k = 0; k < combos.length; k++) {
    test(combos[k]);
    if (k % 600 === 599) { btsStatus(`⏳ Menguji kombinasi <b>${(k + ids.length + 1).toLocaleString('id-ID')}/${total.toLocaleString('id-ID')}</b> pada ${sym}...`, 'warn', (k + ids.length) / total); await new Promise(r => setTimeout(r, 0)); }
  }
  btsSort(rows, o.by, o.minTrades);
  const top = rows.slice(0, 15);
  top.forEach(r => { r.res = btsBacktest(cs, r.ids.map(id => ind[id].st), o, r.warm); });
  btsShowResults(top, top, o, 'ind', 3, `🏆 3 Strategi Terbaik di ${sym}`);
  btsStatus(`✅ ${total.toLocaleString('id-ID')} strategi diuji pada <b>${sym}</b> ${o.tf} (${btsPeriodLbl(o.period)}): ${ids.length} indikator tunggal, ${pairs.length.toLocaleString('id-ID')} pasangan, dan ${triples.length.toLocaleString('id-ID')} kombinasi 3 dari ${pool.length} indikator tunggal terkuat.`, 'ok');
}

/* ---------- render hasil ---------- */
function btsShowResults(rows, tableRows, o, mode, nTop, title) {
  const top = rows.slice(0, nTop);
  const quick = `<div class="bts-quick"><div class="bts-quick-h">${title}</div>${top.map((r, i) => `<div class="bts-q" onclick="document.getElementById('bts-card-${i}').scrollIntoView({behavior:'smooth'})">
      <span class="bts-q-n">${i + 1}</span>
      <div><div class="bts-q-t">${mode === 'coin' ? r.sym : btsIndNames(r.ids)}</div><div class="bts-q-s">${btsStopsLbl(o)} · ${r.res.n} transaksi · winrate ${r.res.wr.toFixed(0)}%</div></div>
      <span class="bts-q-r ${r.res.ret >= 0 ? 'c-green' : 'c-red'}">${btsSgn(r.res.ret).replace(/(\.\d)\d%/, '$1%')}</span></div>`).join('')}
      <div class="bts-note" style="padding:0 14px 12px">Diperingkat menurut ${({ ret: 'return', wr: 'winrate', pf: 'profit factor' })[o.by]} ${btsPeriodLbl(o.period)} terakhir, minimal ${o.minTrades} transaksi. Uji pada harga lampau, bukan saran.</div></div>`;
  $b('bts_result').innerHTML = quick + top.map((r, i) => btsCardHtml(r, i, o, mode)).join('') + btsSummaryTable(tableRows, o, mode, nTop);
  top.forEach((r, i) => {
    try { btsDrawCard(r, i, o); }
    catch (e) { console.error(e); const el = document.getElementById('bts-ch-' + i); if (el) el.innerHTML = '<div class="bts-nores">⚠ Chart gagal digambar: ' + btsEsc(e.message || e) + '</div>'; }
  });
}

function btsSideCell(s, cur) {
  if (!s.n) return '<span class="c-muted">—</span>';
  return `${s.n} · <b class="${s.wr >= 50 ? 'c-green' : 'c-red'}">${s.wr.toFixed(0)}%</b><br><span class="${s.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(s.pnl, cur, true)}</span>`;
}
function btsSummaryTable(rows, o, mode, nTop) {
  const byLbl = { ret: 'Return', wr: 'Winrate', pf: 'Profit Factor' }[o.by];
  const title = mode === 'coin' ? `📊 Ranking semua coin (urut ${byLbl})` : `📊 Ranking strategi — ${rows[0].sym} (15 teratas, urut ${byLbl})`;
  const body = rows.map((r, i) => {
    const x = r.res, low = x.n < o.minTrades;
    return `<tr class="${i < nTop && !low ? 'bts-top' : ''}${low ? ' bts-low' : ''}">
      <td>${i + 1}</td>
      <td style="text-align:left;white-space:normal"><b>${mode === 'coin' ? r.sym : btsIndNames(r.ids)}</b>${low ? ' <span class="pill pill-warn">trade &lt; ' + o.minTrades + '</span>' : ''}</td>
      <td>${x.n}</td>
      <td><b class="${x.wr >= 50 ? 'c-green' : 'c-red'}">${x.wr.toFixed(1)}%</b></td>
      <td><b>${btsPct(x.ret)}</b></td>
      <td>${btsSideCell(x.long, o.cur)}</td><td>${btsSideCell(x.short, o.cur)}</td>
      <td>${btsMoney(x.final, o.cur, true)}</td>
      <td>${btsPf(x.pf)}</td><td class="c-red">-${x.maxDD.toFixed(1)}%</td><td>${btsPct(x.bh)}</td>
    </tr>`;
  }).join('');
  return `<div class="card mb16"><div class="card-hd">${title}</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>#</th><th style="text-align:left">${mode === 'coin' ? 'COIN' : 'INDIKATOR'}</th><th>TRADE</th><th>WINRATE</th><th>RETURN</th><th class="c-green">▲ LONG</th><th class="c-red">▼ SHORT</th><th>MODAL AKHIR</th><th>PF</th><th>MAX DD</th><th>BUY&amp;HOLD</th></tr></thead>
      <tbody>${body}</tbody></table></div>
    <div class="bts-note">Modal awal ${btsMoney(o.capital, o.cur)} · ${btsDirLbl[o.dir]} · ${btsStopsLbl(o)} · fee ${o.fee}%/transaksi. Kolom LONG/SHORT = jumlah trade · winrate · total P/L. Baris pudar = trade kurang dari ${o.minTrades}.</div></div>`;
}

const BTS_REASON = { signal: 'ditutup oleh sinyal berbalik', sl: 'kena stop loss', trail: 'kena trailing stop', tp: 'kena take profit', end: 'masih terbuka di akhir data' };
const BTS_REASON_S = { signal: 'Sinyal', sl: 'Stop Loss', trail: 'Trailing', tp: 'Take Profit', end: 'Open' };

function btsCardHtml(r, i, o, mode) {
  const x = r.res, medal = ['🥇', '🥈', '🥉'][i] || '#' + (i + 1);
  const W = r.warm, bench = btsBench(r.cs, W, o);
  const curve = btsBacktest(r.cs, r.ids.map(id => r.ind[id].st), o, W, true).curve;
  const S = btsCurveStats(curve, o.capital, o.tf), H = btsCurveStats(bench.hold, o.capital, o.tf), D = btsCurveStats(bench.dca, o.capital, o.tf);
  btsCards[i] = { r, o, curve, bench, S, H, D };
  const head = mode === 'coin' ? r.sym : btsIndNames(r.ids);
  const sub = `${mode === 'coin' ? '' : r.sym + ' · '}${o.tf} · ${btsPeriodLbl(o.period)} · ${btsDirLbl[o.dir]} · ${btsStopsLbl(o)}`;
  const tags = r.ids.map(id => `<span class="bts-tag">${BTS_BY_ID[id].name}</span>`).join('');
  const kpi = (l, v, sub2, extra) => `<div class="bts-kpi"><div class="l">${l}</div><div class="v">${v}</div>${sub2 ? `<div class="s">${sub2}</div>` : ''}${extra || ''}</div>`;
  const sideBox = (s, cls, lbl) => `<div class="bts-side ${cls}"><div class="h">${lbl}</div>${s.n ? `<div class="g">
      <div><span>TRADE</span>${s.n}</div>
      <div><span>WINRATE</span><b class="${s.wr >= 50 ? 'c-green' : 'c-red'}">${s.wr.toFixed(1)}%</b></div>
      <div><span>WIN / LOSS</span>${s.wins} / ${s.losses}</div>
      <div><span>P/L</span><b class="${s.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(s.pnl, o.cur, true)}</b></div>
      <div><span>% MODAL</span>${btsPct(s.ret)}</div></div>` : '<div class="g c-muted">Tidak ada posisi</div>'}</div>`;
  const cmpCol = (lbl, col, st, dash) => `<div><div class="l"><i style="background:${col};${dash ? 'opacity:.8' : ''}"></i>${lbl}</div><div class="v ${st.ret >= 0 ? 'c-green' : 'c-red'}">${btsSgn(st.ret)}</div><div class="f">${btsMoney(st.final, o.cur, true)}</div></div>`;
  const beat = (lbl, st) => { const d = S.final - st.final, dp = S.ret - st.ret; return `<div><span>${S.final >= st.final ? 'Unggul' : 'Kalah'} dari ${lbl}</span><b class="${d >= 0 ? 'c-green' : 'c-red'}">${d >= 0 ? '+' : '-'}${btsMoney(Math.abs(d), o.cur, true)} &nbsp; ${btsSgn(dp)}</b></div>`; };
  const legend = [];
  r.ids.forEach(id => (r.ind[id].plot.overlay || []).forEach(l => legend.push(`<span><i style="background:${l.c}"></i>${l.n}</span>`)));
  legend.push('<span><b class="c-green">▲ LONG</b></span><span><b class="c-red">▼ SHORT</b></span><span>● tutup</span>');
  const oscs = r.ids.filter(id => r.ind[id].plot.osc);
  const row = (l, a, b, c) => `<tr><td>${l}</td><td>${a}</td><td>${b == null ? '' : b}</td><td>${c == null ? '' : c}</td></tr>`;
  const pc = v => btsPct(v), rs = x.reasons;
  const rowsHtml = x.trades.map((t, k) => `<tr>
      <td>${k + 1}</td><td><span class="pill ${t.side === 1 ? 'pill-buy' : 'pill-sell'}">${t.side === 1 ? 'LONG' : 'SHORT'}</span></td>
      <td>${fmtDateTime(t.inT)}</td><td>${fmtN(t.inP)}</td>
      <td>${t.open ? '<span class="pill pill-open">MASIH OPEN</span>' : fmtDateTime(t.outT)}</td><td>${fmtN(t.outP)}</td>
      <td>${btsMoney(t.cost, o.cur)}</td><td>${btsPct(t.pct)}</td><td class="${t.pnl >= 0 ? 'c-green' : 'c-red'}">${btsMoney(t.pnl, o.cur)}</td>
      <td>${t.bars}</td><td>${BTS_REASON_S[t.reason]}</td><td><span class="pill ${t.pnl > 0 ? 'pill-win' : 'pill-loss'}">${t.pnl > 0 ? 'WIN' : 'LOSS'}</span></td></tr>`).join('');
  return `<div class="card mb16 bts-card" id="bts-card-${i}">
    <div class="bts-card-top">
      <div class="bts-medal">${medal}</div>
      <div><div class="bts-card-title">${head}</div><div class="bts-card-sub">${sub}</div>${mode === 'coin' ? `<div class="bts-tags">${tags}</div>` : ''}</div>
      <div class="bts-big-ret"><div class="l">TOTAL RETURN</div><div class="v ${x.ret >= 0 ? 'c-green' : 'c-red'}">${btsSgn(x.ret)}</div></div>
    </div>
    <div class="bts-cmp">
      ${cmpCol('Strategi', '#3ad6ff', S)}${cmpCol('Buy &amp; Hold', '#99a7c6', H, 1)}${cmpCol('DCA Bulanan', '#8b80f9', D, 1)}
      <div class="bts-cmp-ft"><div class="bts-note" style="margin:0">Dari ${btsMoney(o.capital, o.cur, true)} masing-masing · DCA dibagi ${bench.months} bulan</div>${beat('Buy &amp; Hold', H)}${beat('DCA Bulanan', D)}</div>
    </div>
    <div class="bts-kpis">
      ${kpi('WINRATE', `<span class="${x.wr >= 50 ? 'c-green' : 'c-red'}">${x.wr.toFixed(1)}%</span>`, `${x.wins} win · ${x.losses} loss`, `<div class="bts-wrbar"><i style="width:${x.wr.toFixed(1)}%"></i></div>`)}
      ${kpi('PROFIT', `<span class="${x.profit >= 0 ? 'c-green' : 'c-red'}">${btsMoney(x.profit, o.cur, true)}</span>`, 'modal akhir ' + btsMoney(x.final, o.cur, true))}
      ${kpi('JUMLAH TRADE', x.n, 'profit factor ' + btsPf(x.pf))}
      ${kpi('MAX DRAWDOWN', `<span class="c-red">-${x.maxDD.toFixed(1)}%</span>`, 'exposure ' + x.exposure.toFixed(0) + '%')}
    </div>
    <div class="bts-sides">
      ${o.dir !== 'short' ? sideBox(x.long, 'l', '<span class="c-green">▲ LONG</span>') : ''}
      ${o.dir !== 'long' ? sideBox(x.short, 's', '<span class="c-red">▼ SHORT</span>') : ''}
    </div>

    <div class="bts-ctabs"><button class="bts-ctab active" data-t="sum" onclick="btsCardTab(${i},'sum',this)">Ringkasan</button><button class="bts-ctab" data-t="trx" onclick="btsCardTab(${i},'trx',this)">Transaksi ${x.n}</button></div>
    <div id="bts-sum-${i}">
      <div class="bts-tgl"><button class="on" id="bts-tg-sig-${i}" onclick="btsChartToggle(${i},'sig')">▲▼ Sinyal</button><button class="on" id="bts-tg-ind-${i}" onclick="btsChartToggle(${i},'ind')">〰 Indikator</button></div>
      <div class="bts-legend">${legend.join('')}</div>
      <div class="bts-chartwrap">
        <div class="bts-chart" id="bts-ch-${i}"></div>
        ${oscs.map(id => `<div class="bts-sub" id="bts-sub-${i}-${id}"><span class="bts-sub-lbl">${r.ind[id].plot.osc.lbl}</span></div>`).join('')}
      </div>
      <div class="bts-seg mt12" style="max-width:520px">
        <button class="active" onclick="btsPerfTab(${i},'eq',this)">📈 Ekuitas</button>
        <button onclick="btsPerfTab(${i},'month',this)">📊 Return Bulanan</button>
        <button onclick="btsPerfTab(${i},'dd',this)">📉 Drawdown</button>
      </div>
      <div class="bts-perf-cap" id="bts-perf-cap-${i}"></div>
      <div class="bts-perf" id="bts-perf-${i}"></div>
      <table class="bts-met">
        <thead><tr><th></th><th>Strategi</th><th>Hold</th><th>DCA</th></tr></thead>
        <tbody>
          <tr class="sec"><td colspan="4">Performa</td></tr>
          ${row('Return', pc(S.ret), pc(H.ret), pc(D.ret))}
          ${row('Per tahun', pc(S.perYear), pc(H.perYear), pc(D.perYear))}
          ${row('Modal akhir', btsMoney(S.final, o.cur, true), btsMoney(H.final, o.cur, true), btsMoney(D.final, o.cur, true))}
          <tr class="sec"><td colspan="4">Risiko</td></tr>
          ${row('Max drawdown', `<span class="c-red">-${S.maxDD.toFixed(1)}%</span>`, `-${H.maxDD.toFixed(1)}%`, `-${D.maxDD.toFixed(1)}%`)}
          ${row('Sharpe ratio', S.sharpe.toFixed(2), H.sharpe.toFixed(2), D.sharpe.toFixed(2))}
          ${row('Exposure', x.exposure.toFixed(0) + '%')}
          <tr class="sec"><td colspan="4">Trading</td></tr>
          ${row('Trades', x.n)}
          ${row('Win rate', x.wr.toFixed(0) + '%', '', `${x.wins}/${x.n}`)}
          ${row('Profit factor', btsPf(x.pf))}
          ${row('Rata-rata win', pc(x.avgWin))}
          ${row('Rata-rata loss', pc(x.avgLoss))}
          ${row('Rata-rata tahan', x.avgHold.toFixed(0) + ' candle')}
        </tbody>
      </table>
      <div class="bts-perf-cap" style="margin-top:14px">Cara transaksi ditutup</div>
      <div class="bts-reasons">${Object.keys(rs).filter(k => rs[k]).map(k => `<span><b>${rs[k]}</b> ${BTS_REASON[k]}</span>`).join('') || '<span>Belum ada transaksi</span>'}</div>
    </div>
    <div id="bts-trx-${i}" style="display:none">
      <div class="tbl-wrap"><table>
        <thead><tr><th>#</th><th>ARAH</th><th>MASUK</th><th>HARGA MASUK</th><th>KELUAR</th><th>HARGA KELUAR</th><th>MODAL</th><th>RETURN</th><th>P/L</th><th>CANDLE</th><th>DITUTUP</th><th>HASIL</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="12" class="c-muted">Tidak ada trade di periode ini.</td></tr>'}</tbody>
      </table></div>
    </div>
  </div>`;
}

function btsCardTab(i, t, btn) {
  btn.parentElement.querySelectorAll('.bts-ctab').forEach(b => b.classList.toggle('active', b === btn));
  $b('bts-sum-' + i).style.display = t === 'sum' ? '' : 'none';
  $b('bts-trx-' + i).style.display = t === 'trx' ? '' : 'none';
  if (t === 'sum') btsResizeAll();
}
function btsChartToggle(i, what) {
  const c = btsCards[i]; if (!c || !c.main) return;
  const btn = $b(`bts-tg-${what}-${i}`), on = !btn.classList.contains('on');
  btn.classList.toggle('on', on);
  if (what === 'sig') { try { c.main.cand.setMarkers(on ? c.main.marks : []); } catch (_) {} }
  else c.main.overlays.forEach(s => { try { s.applyOptions({ visible: on }); } catch (_) {} });
}

function btsDec(p) {
  const a = Math.abs(p);
  return a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : a >= 0.0001 ? 7 : 9;
}
function btsChartBase(el, showTime, h) {
  return {
    width: el.clientWidth || 600, height: h,
    layout: { background: { color: '#0e1219' }, textColor: '#99a7c6', fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, attributionLogo: false },
    grid: { vertLines: { color: 'rgba(44,58,86,0.3)' }, horzLines: { color: 'rgba(44,58,86,0.3)' } },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#2c3a56', minimumWidth: 86 },
    timeScale: { borderColor: '#2c3a56', visible: showTime, timeVisible: true, secondsVisible: false, rightOffset: 4 }
  };
}
function btsTrack(ch, el) {
  ch.__host = el; btsCharts.push(ch);
  const ro = new ResizeObserver(() => { try { if (el.clientWidth) ch.applyOptions({ width: el.clientWidth }); } catch (_) {} });
  ro.observe(el); btsROs.push(ro);
  return ch;
}

function btsDrawCard(r, i, o) {
  if (typeof LightweightCharts === 'undefined') return;
  const cs = r.cs, times = cs.map(c => Math.floor(c.t / 1000) + BTS_TZ);
  const dec = btsDec(cs[cs.length - 1].c), minMove = 1 / Math.pow(10, dec);
  const lineOpt = (c, extra) => Object.assign({ color: c, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, extra || {});
  const oscs = r.ids.filter(id => r.ind[id].plot.osc);

  // main: candle + overlay + marker posisi
  const mainEl = $b('bts-ch-' + i);
  const main = btsTrack(LightweightCharts.createChart(mainEl, btsChartBase(mainEl, !oscs.length, mainEl.clientHeight || 340)), mainEl);
  const cand = main.addCandlestickSeries({ upColor: '#00e5a0', downColor: '#ff5470', borderUpColor: '#00e5a0', borderDownColor: '#ff5470', wickUpColor: '#00e5a0', wickDownColor: '#ff5470', priceFormat: { type: 'price', precision: dec, minMove } });
  cand.setData(cs.map((c, k) => ({ time: times[k], open: c.o, high: c.h, low: c.l, close: c.c })));
  const overlays = [];
  r.ids.forEach(id => (r.ind[id].plot.overlay || []).forEach(l => {
    const s = main.addLineSeries(lineOpt(l.c, l.dots ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 } : { lineStyle: l.s || 0 }));
    s.setData(_stratLwLine(times, l.v)); overlays.push(s);
  }));
  const tOf = ms => Math.floor(ms / 1000) + BTS_TZ;
  const marks = [];
  r.res.trades.forEach(t => {
    const lg = t.side === 1;
    marks.push({ time: tOf(t.inT), position: lg ? 'belowBar' : 'aboveBar', color: lg ? '#00e5a0' : '#ff5470', shape: lg ? 'arrowUp' : 'arrowDown', text: lg ? 'LONG' : 'SHORT' });
    if (!t.open) marks.push({ time: tOf(t.outT), position: lg ? 'aboveBar' : 'belowBar', color: t.pnl >= 0 ? '#3ad6ff' : '#f5a623', shape: 'circle', text: (t.reason !== 'signal' ? BTS_REASON_S[t.reason] + ' ' : '') + (t.pct >= 0 ? '+' : '') + t.pct.toFixed(1) + '%' });
  });
  marks.sort((a, b) => a.time - b.time);
  try { cand.setMarkers(marks); } catch (_) {}
  if (btsCards[i]) btsCards[i].main = { cand, overlays, marks };

  // panel osilator
  const group = [main];
  oscs.forEach((id, k) => {
    const p = r.ind[id].plot.osc, el = $b(`bts-sub-${i}-${id}`);
    const ch = btsTrack(LightweightCharts.createChart(el, btsChartBase(el, k === oscs.length - 1, el.clientHeight || 110)), el);
    const pf = { priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } };
    let first = null;
    if (p.hist) {
      first = ch.addHistogramSeries(Object.assign({ priceLineVisible: false, lastValueVisible: false }, pf));
      first.setData(p.hist.map((v, j) => v == null ? { time: times[j] } : { time: times[j], value: v, color: v >= 0 ? 'rgba(47,191,138,.7)' : 'rgba(255,84,112,.7)' }));
    }
    p.lines.forEach(l => { const s = ch.addLineSeries(lineOpt(l.c, pf)); s.setData(_stratLwLine(times, l.v)); if (!first) first = s; });
    if (first) p.levels.forEach(v => first.createPriceLine({ price: v, color: 'rgba(153,167,198,0.35)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true }));
    group.push(ch);
  });
  let syncing = false;
  group.forEach(ch => ch.timeScale().subscribeVisibleLogicalRangeChange(rg => {
    if (syncing || !rg) return;
    syncing = true;
    group.forEach(x => { if (x !== ch) try { x.timeScale().setVisibleLogicalRange(rg); } catch (_) {} });
    syncing = false;
  }));
  const last = cs.length - 1;
  main.timeScale().setVisibleLogicalRange({ from: Math.max(0, last - 300), to: last + 4 });

  try { btsDrawPerf(i, 'eq'); } catch (e) { console.error(e); }
}

function btsPerfTab(i, kind, btn) {
  btn.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
  btsDrawPerf(i, kind);
}
function btsDrawPerf(i, kind) {
  const c = btsCards[i]; if (!c || typeof LightweightCharts === 'undefined') return;
  const el = $b('bts-perf-' + i), cap = $b('bts-perf-cap-' + i);
  if (c.perf) { try { c.perf.remove(); } catch (_) {} c.perf = null; }
  const W = c.r.warm, cs = c.r.cs, t = cs.slice(W).map(x => Math.floor(x.t / 1000) + BTS_TZ), K = c.o.capital;
  const ch = LightweightCharts.createChart(el, Object.assign(btsChartBase(el, true, el.clientHeight || 220), { rightPriceScale: { borderColor: '#2c3a56', minimumWidth: 64 } }));
  ch.__host = el; c.perf = ch;
  const pctFmt = { priceFormat: { type: 'custom', formatter: v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%' } };
  const ln = (col, arr, style, w) => { const s = ch.addLineSeries(Object.assign({ color: col, lineWidth: w || 2, lineStyle: style || 0, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false }, pctFmt)); s.setData(arr.map((v, k) => ({ time: t[k], value: (v / K - 1) * 100 }))); return s; };
  if (kind === 'eq') {
    cap.innerHTML = '<span style="color:#3ad6ff">━ Strategi</span> &nbsp; <span style="color:#99a7c6">┅ Buy &amp; Hold</span> &nbsp; <span style="color:#8b80f9">┅ DCA Bulanan</span>';
    ln('#99a7c6', c.bench.hold, 2, 1.2); ln('#8b80f9', c.bench.dca, 2, 1.2);
    ln('#3ad6ff', c.curve, 0, 2).createPriceLine({ price: 0, color: 'rgba(153,167,198,.35)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
  } else if (kind === 'dd') {
    let pk = -Infinity; const dd = c.curve.map(v => { pk = Math.max(pk, v); return pk > 0 ? (v / pk - 1) * 100 : 0; });
    cap.innerHTML = `Drawdown strategi · terdalam <b class="c-red">-${c.S.maxDD.toFixed(1)}%</b>`;
    const s = ch.addAreaSeries(Object.assign({ lineColor: '#ff5470', topColor: 'rgba(255,84,112,.05)', bottomColor: 'rgba(255,84,112,.35)', lineWidth: 1.5, priceLineVisible: false, invertFilledArea: true }, pctFmt));
    s.setData(dd.map((v, k) => ({ time: t[k], value: v })));
  } else {
    const mk = ts => { const d = new Date(ts * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
    const bars = []; let m0 = null, start = K, prev = K, mt = null;
    c.curve.forEach((v, k) => { const m = mk(t[k]); if (m !== m0) { if (m0 != null) bars.push({ time: mt, value: (prev / start - 1) * 100 }); m0 = m; mt = t[k]; start = prev; } prev = v; });
    bars.push({ time: mt, value: (prev / start - 1) * 100 });
    const up = bars.filter(b => b.value > 0).length;
    cap.innerHTML = `<b>${up}/${bars.length}</b> bulan naik`;
    const s = ch.addHistogramSeries(Object.assign({ priceLineVisible: false, lastValueVisible: false }, pctFmt));
    s.setData(bars.map(b => Object.assign(b, { color: b.value >= 0 ? 'rgba(0,229,160,.75)' : 'rgba(255,84,112,.75)' })));
  }
  ch.timeScale().fitContent();
}

/* ---------- init ---------- */
function initBtsScreener() {
  if (!$b('bts-ind-list')) return;
  $b('bts-coin-presets').innerHTML = Object.entries(BTS_COIN_PRESETS).map(([k, p]) => `<button class="bts-pill" onclick="btsCoinPreset('${k}')">${p.l}</button>`).join('') +
    `<button class="bts-pill" onclick="btsCoinPreset('live50')">🔥 Volume 24j · 50</button><button class="bts-pill" onclick="btsCoinPreset('live100')">🔥 Volume 24j · 100</button>`;
  const all = [...new Set(Object.values(BTS_COIN_PRESETS).flatMap(p => p.c.split(/[\s,]+/)).filter(Boolean))].sort();
  $b('bts-coin-dl').innerHTML = all.map(c => `<option value="${c}USDT">`).join('');
  $b('bts-coin-quick').innerHTML = BTS_QUICK_COINS.map(c =>
    `<button class="bts-pill" onclick="document.getElementById('bts_coin').value='${c}USDT';btsSummaries()">${c}</button>`).join('');
  const n = BTS_IND.length, pool = BTS_TRIPLE_POOL;
  $b('bts-combo-note').textContent = `Diuji: ${n} indikator tunggal, ${(n * (n - 1) / 2).toLocaleString('id-ID')} pasangan, dan ${(pool * (pool - 1) * (pool - 2) / 6).toLocaleString('id-ID')} kombinasi 3 dari ${pool} indikator tunggal terkuat. Lalu 3 terbaik ditampilkan.`;
  $b('bt-pane-screen').addEventListener('input', () => btsSummaries());
  $b('bts_coins').value = BTS_COIN_PRESETS.top20.c;
  btsRenderPresets(); btsRenderSaved();
  btsCurPresets(); btsToggleStops(); btsCoinCount();
  setBtsMode('coin');
  btsUpdateHint();
}
function btsInitSafe() {
  try { initBtsScreener(); }
  catch (e) {
    console.error(e);
    const el = document.getElementById('bts_status');
    if (el) { el.style.display = 'block'; el.style.borderLeftColor = 'var(--red)'; el.textContent = '❌ Screener error saat dimuat: ' + (e.message || e) + '. Coba refresh halaman.'; }
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', btsInitSafe);
else btsInitSafe();
