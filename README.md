# 株価ウォッチ

登録した銘柄の株価・割安／割高・チャートの状態（ゴールデンクロス等）・20営業日の見通し・配当を一覧で見るWEBアプリ。
GitHub Pagesで公開し、GitHub Actionsで平日16:40（日本時間）に株価データを自動更新する。

## はじめの設定（1回だけ）

1. GitHubでリポジトリを新規作成（名前例：`stock-watch`、Public、READMEは追加しない）
2. 作成直後の画面の「uploading an existing file」をクリックし、このフォルダの中身（`index.html`、`analysis.js`、`watchlist.txt`、`README.md`、`data`・`scripts`・`.github` フォルダ）をまとめてドラッグ＆ドロップ →「Commit changes」
   - `.github` フォルダが見えない／上がらない場合：「Add file」→「Create new file」で名前に `.github/workflows/update.yml` と入力し、同名ファイルの中身を貼り付けて保存
3. 「Settings」→ 左メニュー「Pages」→ Source を **GitHub Actions** に変更
4. 「Actions」タブ →（確認が出たら有効化）→「株価データ更新」→「Run workflow」で初回実行
5. 2〜3分後、`https://<ユーザー名>.github.io/stock-watch/` で表示される

## 銘柄の追加・削除

`watchlist.txt` を開き、鉛筆アイコンで編集して1行に1銘柄（日本株は4桁コード、米国株はティッカー）を書いて「Commit changes」。
保存すると自動でデータ取得が走り、数分で一覧に反映される。

## 自動更新

- 平日16:40（日本時間）に自動実行（GitHub側の混雑で数分〜数十分遅れることがある）
- 手動で更新したいときは「Actions」→「株価データ更新」→「Run workflow」
- 実行結果は「Actions」タブで確認できる（失敗すると赤い×）

## ファイル構成（他のAIで編集するときの説明）

| ファイル | 役割 |
|---|---|
| `index.html` | 画面（一覧・チャート・データ表・見通し・配当・用語説明ツールチップ）。外部ライブラリなし |
| `analysis.js` | 分析ロジック。移動平均（5/25/75/200日）、GC/DC検出、RSI(14)、MACD(12,26,9)、ボリンジャー(20,±2σ)、PERの過去2年分位による割安判定、6項目スコアによる20営業日見通し、過去2年のシグナル的中率、変動率による想定レンジ |
| `data/<コード>.json` | 銘柄ごとのデータ。`ohlc` は `[日付YYYYMMDD, 始値, 高値, 安値, 終値, 出来高/100]` の配列、`fund` にPER・PBR・利回り・時価総額・EPS推移（`eps`）・配当推移（`divs`）・予想配当（`div`）・権利確定月（`recordMonths`） |
| `data/index.json` | 一覧に出す銘柄の目次 |
| `watchlist.txt` | 対象銘柄 |
| `scripts/update.py` | データ取得（標準ライブラリのみ）。日足はYahoo!ファイナンスのチャートAPI、指標は株探から読み取り |
| `.github/workflows/update.yml` | 自動実行とGitHub Pagesへの公開 |

## 注意

- 見通しは過去の値動きと指標から機械的に算出した推測で、将来の値動きを保証しない
- 指標は株探のページから読み取っているため、サイトの仕様変更で取得できなくなることがある（その場合は前回値を維持）
- 米国株は株価・チャート分析のみ（PER・配当などの指標は未取得）
- 権利落ち月は、手動で入れたMTG以外は決算月から推定（中間配当の有無は未確認）
- 権利付き最終日・権利落ち日は曜日から計算した目安（祝日は考慮していない）
