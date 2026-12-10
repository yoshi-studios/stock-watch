"""株価ウォッチ：データ更新スクリプト

watchlist.txt の銘柄について、
  - 日足（2年分）… Yahoo!ファイナンスのチャートAPI
  - PER・PBR・利回り・時価総額・EPS・1株配当 … 株探（日本株のみ）
を取得し、data/<コード>.json と data/index.json を書き出す。
GitHub Actions（.github/workflows/update.yml）から平日に自動実行される。
外部ライブラリ不要（Python 3.10以上の標準ライブラリのみ）。
"""
import calendar
import json
import re
import sys
import time
import unicodedata
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
JST = timezone(timedelta(hours=9))
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"}


def get(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (i + 1))
    raise RuntimeError(f"取得失敗 {url}: {last}")


def read_watchlist():
    codes = []
    for line in (ROOT / "watchlist.txt").read_text(encoding="utf-8").splitlines():
        c = line.split("#")[0].strip().upper()
        if c and re.fullmatch(r"[0-9A-Z][0-9A-Z.\-]{0,9}", c) and c not in codes:
            codes.append(c)
    return codes


def is_jp(code):
    return re.fullmatch(r"\d{3}[0-9A-Z]", code) is not None


def fetch_chart(code):
    ticker = code + ".T" if is_jp(code) else code
    last = None
    for host in ("query1", "query2"):
        try:
            j = json.loads(get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{ticker}?range=2y&interval=1d"))
            r = j["chart"]["result"][0]
            break
        except Exception as e:  # noqa: BLE001
            last = e
    else:
        raise RuntimeError(f"チャート取得失敗 {ticker}: {last}")
    q = r["indicators"]["quote"][0]
    off = r["meta"].get("gmtoffset", 0)
    rnd = (lambda v: round(v)) if is_jp(code) else (lambda v: round(v, 2))
    ohlc = []
    for i, t in enumerate(r["timestamp"]):
        if q["close"][i] is None or q["open"][i] is None:
            continue
        d = int(datetime.fromtimestamp(t + off, timezone.utc).strftime("%Y%m%d"))
        ohlc.append([d, rnd(q["open"][i]), rnd(q["high"][i]), rnd(q["low"][i]), rnd(q["close"][i]), round((q["volume"][i] or 0) / 100)])
    meta = r["meta"]
    return ticker, meta.get("longName") or meta.get("shortName") or code, meta.get("fullExchangeName", ""), ohlc


def num(s):
    s = re.sub(r"<[^>]+>", "", s or "").replace(",", "")
    m = re.search(r"[-+]?\d+(?:\.\d+)?", s)
    return float(m.group()) if m else None


def month_end(fy):  # "2027.09" -> 20270930
    y, m = int(fy[:4]), int(fy[5:7])
    return y * 10000 + m * 100 + calendar.monthrange(y, m)[1]


def fetch_kabutan(code):
    h = get(f"https://kabutan.jp/stock/?code={code}")
    nk = lambda s: unicodedata.normalize("NFKC", re.sub(r"<[^>]+>", "", s)).strip()
    out = {}
    m = re.search(r'<div id="stockinfo_i1".*?<h2>(.*?)</h2>', h, re.S)
    if m:
        out["name"] = nk(re.sub(r'<span class="inline-block">.*?</span>', "", m.group(1)))
    m = re.search(r'<span class="market">(.*?)</span>', h)
    if m:
        out["market"] = nk(m.group(1)).replace("東証G", "東証グロース").replace("東証P", "東証プライム").replace("東証S", "東証スタンダード")
    m = re.search(r'data-help="PER".*?<tbody>\s*<tr>\s*<td>(.*?)</td>\s*<td>(.*?)</td>\s*<td>(.*?)</td>', h, re.S)
    if m:
        out["per"], out["pbr"], out["yield"] = (num(m.group(k)) for k in (1, 2, 3))
    m = re.search(r'class="v_zika2">([\d,]+)<span>億円', h)
    if m:
        out["mcap"] = num(m.group(1))
    m = re.search(r'<th scope="col">決算期</th>.*?１株益.*?</thead>(.*?)</tbody>', h, re.S)
    eps, divs = [], []
    if m:
        for kubun, fy, tds in re.findall(r'<th scope="row"><span class="kubun1">(.*?)</span>\s*(\d{4}\.\d{2}).*?</th>(.*?)</tr>', m.group(1), re.S):
            cells = re.findall(r"<td[^>]*>(.*?)</td>", tds, re.S)
            if len(cells) < 5:
                continue
            typ = "会社予想" if "予" in kubun else "実績"
            e, dps = num(cells[3]), num(cells[4])
            if e is not None:
                eps.append({"fy": fy, "end": month_end(fy), "eps": e, "type": typ})
            if dps is not None:
                divs.append({"fy": fy, "dps": dps, "type": typ})
    out["eps"], out["divs"] = eps, divs
    return out


def build(code):
    path = DATA / f"{code}.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    ticker, yname, exch, ohlc = fetch_chart(code)
    if len(ohlc) < 30:
        raise RuntimeError("日足データが不足")
    of = old.get("fund", {})
    fund = dict(of)
    name, market = old.get("name") or yname, old.get("market") or exch
    if is_jp(code):
        try:
            k = fetch_kabutan(code)
            name = k.get("name") or name
            market = k.get("market") or market
            for key in ("per", "pbr", "yield", "mcap"):
                if k.get(key) is not None:
                    fund[key] = k[key]
            if k["eps"]:
                merged = {e["fy"]: e for e in of.get("eps", [])}
                merged.update({e["fy"]: e for e in k["eps"]})
                fund["eps"] = [merged[f] for f in sorted(merged)][-4:]
            if k["divs"]:
                merged = {x["fy"]: x for x in of.get("divs", [])}
                merged.update({x["fy"]: x for x in k["divs"]})
                fund["divs"] = [merged[f] for f in sorted(merged)]
                fc = [x for x in k["divs"] if x["type"] != "実績"]
                fund["div"] = (fc or k["divs"])[-1]["dps"]
            if not fund.get("recordMonths") and fund.get("eps"):
                fund["recordMonths"] = [int(fund["eps"][-1]["fy"][5:7])]
                fund.setdefault("divNote", "権利落ち月は決算月から推定（中間配当の有無は未確認）")
            fund["src"] = "株探（kabutan.jp）" + datetime.now(JST).strftime("%Y/%m/%d") + "取得"
        except Exception as e:  # noqa: BLE001
            print(f"  指標取得に失敗（前回値を維持）: {e}")
    d = {
        "code": code, "ticker": ticker, "name": name, "market": market, "sector": old.get("sector", ""),
        "updated": datetime.now(JST).strftime("%Y-%m-%d %H:%M"), "priceNote": "終値",
        "fund": fund, "src": "Yahoo!ファイナンス チャートAPI（日足・2年）", "ohlc": ohlc,
    }
    path.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return d


def main():
    DATA.mkdir(exist_ok=True)
    codes = read_watchlist()
    index, failed = [], []
    for c in codes:
        print(f"更新中: {c}")
        try:
            d = build(c)
            index.append({"code": c, "name": d["name"], "updated": d["updated"]})
        except Exception as e:  # noqa: BLE001
            print(f"  失敗: {e}")
            failed.append(c)
            p = DATA / f"{c}.json"
            if p.exists():  # 取得に失敗しても前回データで一覧に残す
                old = json.loads(p.read_text(encoding="utf-8"))
                index.append({"code": c, "name": old.get("name", c), "updated": old.get("updated", "")})
        time.sleep(1.5)
    (DATA / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"完了: {len(index) - len(failed)}件更新、失敗 {failed or 'なし'}")
    if codes and len(failed) == len(codes):
        sys.exit(1)


if __name__ == "__main__":
    main()
