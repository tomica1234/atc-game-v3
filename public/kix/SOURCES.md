# SKYPORT 関西国際空港

ゲーム用の近似モデルです。実際の航空業務・訓練には使用できません。

- [空港平面データ](./airport.json)、[進入レーダー海岸線データ](./radar.json) とスポット座標は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。[OSM API の対象範囲](https://api.openstreetmap.org/api/0.6/map?bbox=135.204,34.405,135.275,34.463) の道路・鉄道・建物・空港施設・一時停止線・海岸線、および Overpass API による大阪湾・紀淡海峡周辺の海岸線・主要河川・駅座標を滑走路に沿ったメートル座標に変換しました。加工データベースは [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供します。
- [国土地理院 地理院タイル「全国最新写真（シームレス）」](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto) を加工。photo16.bin は空港島、photo12.bin は周辺の写真を収録し、表示時に座標変換しています。空港の状態や撮影時期が地図と異なる場合があります。
- [関西エアポートの施設概要](https://www.kansai-airports.co.jp/business/airports-kix/) と[発着表](https://www.kansai-airport.or.jp/en/search/flight)を参照しました。建物の高さ・管制塔・搭乗橋・一部舗装や走行経路はゲーム独自の推定を含みます。朝の7便を除くダイヤは架空で、機種・塗装はゲーム内モデルを使用しています。
- [機体モデル](../aircraft-preview/AIRCRAFT-CREDITS.md) ／ [空と路面素材](../environment/CREDITS.txt)
