# SKYPORT 福岡空港

ゲーム用の近似モデルです。実際の航空業務・訓練には使用できません。

- [空港平面データ](./airport.json)、[進入レーダー海岸線データ](./radar.json) とスポット座標は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。福岡空港（RJFF）周辺の滑走路（16L/34R・16R/34L）・誘導路・国内線/国際線ターミナル・周辺市街地建物・道路・鉄道、および Overpass API による博多湾・御笠川・那珂川・主要駅の座標を滑走路に沿ったメートル座標に変換しました。加工データベースは [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供します。
- [国土地理院 地理院タイル「全国最新写真（シームレス）」](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto) を加工。photo16.bin は空港と博多市街、photo12.bin およびメニュー背景画像は福岡平野・博多湾周辺の航空写真を収録・加工しています。撮影時期により第2滑走路整備中の写真が含まれる場合があります。
- 建物の高さ・管制塔・搭乗橋・一部舗装や周回誘導経路はゲーム用に簡略化した推定を含みます。運航ダイヤはゲーム用の設定です。
- [機体モデル](../aircraft-preview/AIRCRAFT-CREDITS.md) ／ [空と路面素材](../environment/CREDITS.txt)
