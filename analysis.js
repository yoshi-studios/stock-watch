/* 株価分析ロジック（ブラウザ・Node共通） */
(function (root) {
  const sma = (a, n) => a.map((_, i) => i < n - 1 ? null : a.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n);
  const ema = (a, n) => { const k = 2 / (n + 1); let e = null; return a.map((x, i) => { e = i === 0 ? x : x * k + e * (1 - k); return e; }); };
  const std = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const median = a => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

  function rsi(c, n = 14) {
    const out = Array(c.length).fill(null); let g = 0, l = 0;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
      else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    }
    return out;
  }

  function lastCross(s, l, from) {
    for (let i = s.length - 1; i > Math.max(from, 0); i--) {
      if (s[i] == null || l[i] == null || s[i - 1] == null || l[i - 1] == null) break;
      const a = s[i] - l[i], b = s[i - 1] - l[i - 1];
      if (a > 0 && b <= 0) return { type: 'GC', i };
      if (a < 0 && b >= 0) return { type: 'DC', i };
    }
    return null;
  }

  function crosses(s, l) {
    const r = [];
    for (let i = 1; i < s.length; i++) {
      if ([s[i], l[i], s[i - 1], l[i - 1]].some(v => v == null)) continue;
      const a = s[i] - l[i], b = s[i - 1] - l[i - 1];
      if (a > 0 && b <= 0) r.push({ type: 'GC', i }); else if (a < 0 && b >= 0) r.push({ type: 'DC', i });
    }
    return r;
  }

  // 各日のPER（その日が属する決算期のEPSで割る）
  function perSeries(dates, c, eps) {
    const list = [...eps].sort((a, b) => a.end - b.end);
    return dates.map((d, i) => { const e = list.find(x => x.end >= d); return e && e.eps > 0 ? c[i] / e.eps : null; });
  }

  // シグナルスコア（バリュエーションを除くテクニカル部分）
  function techScore(t, i) {
    const { c, ma5, ma25, ma75, macdH, r } = t; const parts = [];
    if (ma75[i] == null || ma25[i - 5] == null) return null;
    // 1 トレンド：価格と中期線の位置
    const tr = (c[i] > ma25[i] ? 1 : -1) + (ma25[i] > ma75[i] ? 1 : -1);
    parts.push({ k: 'トレンド', v: tr / 2 });
    // 2 25日線の向き
    const sl = (ma25[i] / ma25[i - 5] - 1) * 100;
    parts.push({ k: '25日線の傾き', v: sl > 0.5 ? 1 : sl < -0.5 ? -1 : 0 });
    // 3 MACD
    const h = macdH[i], hp = macdH[i - 1];
    parts.push({ k: 'MACD', v: h > 0 && h > hp ? 1 : h < 0 && h < hp ? -1 : h > hp ? 0.5 : -0.5 });
    // 4 RSI（行き過ぎの反動）
    parts.push({ k: 'RSI', v: r[i] < 30 ? 1 : r[i] > 70 ? -1 : 0 });
    // 5 短期線
    parts.push({ k: '5日線', v: c[i] > ma5[i] ? 0.5 : -0.5 });
    return { total: parts.reduce((s, p) => s + p.v, 0), parts };
  }

  function analyze(d) {
    const o = d.ohlc, dates = o.map(r => r[0]), c = o.map(r => r[4]);
    const n = c.length, i = n - 1;
    const ma5 = sma(c, 5), ma25 = sma(c, 25), ma75 = sma(c, 75), ma200 = sma(c, 200);
    const e12 = ema(c, 12), e26 = ema(c, 26), macd = c.map((_, k) => e12[k] - e26[k]), sig = ema(macd, 9), macdH = macd.map((m, k) => m - sig[k]);
    const r = rsi(c);
    const bbM = sma(c, 20), bbS = c.map((_, k) => k < 19 ? null : std(c.slice(k - 19, k + 1)));
    const lr = c.map((x, k) => k ? Math.log(x / c[k - 1]) : 0).slice(1);
    const sd20 = std(lr.slice(-20)), sd60 = std(lr.slice(-60));
    const t = { c, ma5, ma25, ma75, macdH, r };

    // クロス
    const midX = lastCross(ma25, ma75, n - 260), shortX = lastCross(ma5, ma25, n - 120), longX = lastCross(ma75, ma200, n - 260);
    const allX = { mid: crosses(ma25, ma75), short: crosses(ma5, ma25) };
    let order = 'なし';
    if (c[i] > ma5[i] && ma5[i] > ma25[i] && ma25[i] > ma75[i]) order = '上昇のパーフェクトオーダー';
    else if (c[i] < ma5[i] && ma5[i] < ma25[i] && ma25[i] < ma75[i]) order = '下落のパーフェクトオーダー';

    // バリュエーション
    const f = d.fund || {}; let val = null;
    if (f.eps && f.eps.length) {
      const per = perSeries(dates, c, f.eps), hist = per.filter(v => v != null);
      const fc = [...f.eps].sort((a, b) => a.end - b.end).find(x => x.end >= dates[i]);
      const cur = fc ? c[i] / fc.eps : null;
      const pct = cur == null ? null : hist.filter(v => v < cur).length / hist.length * 100;
      const med = median(hist);
      const fair = fc ? fc.eps * med : null;
      let verdict = '判定不可';
      if (pct != null) verdict = pct <= 30 ? '割安' : pct >= 70 ? '割高' : '適正圏';
      val = { per, cur, pct, med, min: Math.min(...hist), max: Math.max(...hist), fair, gap: fair ? (c[i] / fair - 1) * 100 : null, fc, verdict };
    }

    // スコアと見通し
    const ts = techScore(t, i);
    let score = ts.total; const parts = [...ts.parts];
    if (val) { const v = val.verdict === '割安' ? 1 : val.verdict === '割高' ? -1 : 0; parts.push({ k: 'バリュエーション', v }); score += v; }
    const label = score >= 2 ? '上昇優勢' : score >= 0.75 ? 'やや上昇' : score > -0.75 ? '中立' : score > -2 ? 'やや下落' : '下落優勢';
    const dir = score >= 0.75 ? 1 : score <= -0.75 ? -1 : 0;

    // 過去検証：同じ方向のテクニカルシグナル後、20営業日で実際にその方向へ動いた割合
    let bt = null; const H = 20;
    if (dir !== 0) {
      let hit = 0, cnt = 0, sum = 0;
      for (let k = 80; k < n - H; k++) {
        const s = techScore(t, k); if (!s) continue;
        const dk = s.total >= 0.75 ? 1 : s.total <= -0.75 ? -1 : 0;
        if (dk !== dir) continue;
        const ret = c[k + H] / c[k] - 1; cnt++; sum += ret; if (Math.sign(ret) === dir) hit++;
      }
      bt = cnt ? { cnt, rate: hit / cnt * 100, avg: sum / cnt * 100 } : null;
    }

    const range = s => [c[i] * Math.exp(-s * sd20 * Math.sqrt(H)), c[i] * Math.exp(s * sd20 * Math.sqrt(H))];
    const hi60 = Math.max(...o.slice(-60).map(x => x[2])), lo60 = Math.min(...o.slice(-60).map(x => x[3]));
    const bbPos = (c[i] - (bbM[i] - 2 * bbS[i])) / (4 * bbS[i]) * 100;

    return {
      dates, c, o, i, ma5, ma25, ma75, ma200, macd, sig, macdH, r, bbM, bbS,
      last: c[i], prev: c[i - 1], chg: c[i] - c[i - 1], chgP: (c[i] / c[i - 1] - 1) * 100,
      dev: { ma5: (c[i] / ma5[i] - 1) * 100, ma25: (c[i] / ma25[i] - 1) * 100, ma75: (c[i] / ma75[i] - 1) * 100, ma200: ma200[i] ? (c[i] / ma200[i] - 1) * 100 : null },
      midX, shortX, longX, allX, order, val, score, parts, label, dir, bt,
      vol: { d20: sd20, d60: sd60, ann: sd20 * Math.sqrt(245) * 100 },
      r1: range(1), r2: range(2), hi60, lo60, bbPos, rsiNow: r[i], macdNow: macdH[i]
    };
  }

  root.StockAnalysis = { analyze, sma };
  if (typeof module !== 'undefined') module.exports = root.StockAnalysis;
})(typeof window !== 'undefined' ? window : globalThis);
