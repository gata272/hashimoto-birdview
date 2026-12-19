# 橋本・南口 — 鳥の視点

国土交通省 Project PLATEAU の相模原市3D都市モデル（2020年度、LOD1）を使い、
橋本駅南口側の通り上空を低い鳥の視点で眺めるWebページです。

- ドラッグ: 見回す / ピンチ・ホイール: 寄る・引く / 2本指・右ドラッグ: 移動
- 夕方/夜の切り替え、視点リセット付き
- 設定シートで霧の濃さ（なし/薄い/標準/濃い）を切り替え
- 建物15,725棟（橋本駅中心・半径約2.4km）をマージした1メッシュで描画

出典：国土交通省 Project PLATEAU（相模原市 3D都市モデル）
https://www.mlit.go.jp/plateau/

## 開発
- `scripts/extract_city.py` — PLATEAU形状JSONから `web/public/city.bin` を生成
- `web/` — React + Glisse + Three.js。`npm run build` でリポジトリ直下へ出力
