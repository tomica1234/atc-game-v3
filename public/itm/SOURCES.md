# SKYPORT 大阪国際空港のデータと素材

伊丹空港を題材にした個人制作のゲームです。各機関・自治体・航空会社による監修や推奨を意味しません。施設、便名、運航ダイヤ、経路、分離、交信にはゲーム独自の設定が含まれています。実際の運航や訓練には使用できません。

## 空港と街区

- 滑走路諸元は[大阪府「大阪国際空港の概要」](https://www.pref.osaka.lg.jp/o020060/kutai/kuusen/osakakokusai_gaiyou.html)を参照しました。旅客施設の参考資料は[大阪国際空港](https://www.osaka-airport.co.jp/)です。
- [空港の平面形状](./airport.json)、[周辺市街の簡易データ](./city.json)、[道路・千里川・豊中つばさ公園](./streets.json)、[進入レーダーの海岸線・河川・駅の位置](./radar.json)は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) です。[Geofabrik の関西エリア](https://download.geofabrik.de/asia/japan/kansai/)から抽出し、空港内のメートル座標に変換しました。水系や海岸線を簡略化し、駅名を位置の目安として表示しています。誘導路の縁の線は中心線と仮定した幅から推定しました。周辺建物は外接矩形に簡略化し、記録のない高さを推定しています。これらの派生データベースには [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) が適用されます。
- [豊中市の公園案内](https://www.city.toyonaka.osaka.jp/machi/kukou/haradaryokuchiseibi.html)と[千里川土手の紹介](https://www.city.toyonaka.osaka.jp/machi/kukou/kuko/access.html)を参考にしました。公園の施設、歩道、道路や川の幅はゲーム用に推定しています。
- [空港周辺の樹木](./trees.bin)は、OpenStreetMap の公園・樹林・並木の位置と国土地理院の全国最新写真に写る緑の分布をもとに、配置と高さを推定しました。位置の派生データは ODbL 1.0 で提供します。
- 空港周辺の `urban.bin`（8,578棟）と豊中市南部から大阪市内の進入経路にかけての `skyline.bin`（10,478棟）は、国土交通省 [Project PLATEAU の3D都市モデル](https://www.mlit.go.jp/plateau/open-data/)（© 豊中市・池田市・大阪市）を加工して作成しました。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) を使用しています。PLATEAU VIEW のテクスチャなし建築物 LOD2 から対象エリアの建物を抽出し、空港内座標への変換、標高の調整、面の削減、頂点の量子化、区画分けと圧縮を行いました。窓や外壁の見え方はゲームで追加しています。空港ターミナルと管制塔は別途モデリングしています。
  - [豊中市 2020年度版](https://assets.cms.plateau.reearth.io/assets/90/27852c-1cdc-4fc3-9dd7-970a1ec256d6/27203_toyonaka-shi_city_2020_citygml_7_op_bldg_3dtiles_lod2_no_texture/tileset.json)
  - [池田市 2025年度版](https://assets.cms.plateau.reearth.io/assets/80/1d6e63-678e-40b2-b34b-2b1e6fe3f7f4/27204_ikeda-shi_city_2025_citygml_1_op_bldg_3dtiles_lod2_no_texture/tileset.json)
  - 大阪市 2025年度版　[都島区](https://assets.cms.plateau.reearth.io/assets/0a/e022cb-aa2e-46ff-9cdb-40ba8fe9080b/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27102_miyakojima-ku_lod2_no_texture/tileset.json)、[東淀川区](https://assets.cms.plateau.reearth.io/assets/6d/56eabf-b0ee-4774-a92a-16e3ddb418e2/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27114_higashiyodogawa-ku_lod2_no_texture/tileset.json)、[城東区](https://assets.cms.plateau.reearth.io/assets/35/638788-b5ed-4c60-9d0c-3098adea6318/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27118_joto-ku_lod2_no_texture/tileset.json)、[淀川区](https://assets.cms.plateau.reearth.io/assets/78/81f873-7832-44f0-8afb-98a22cfa99df/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27123_yodogawa-ku_lod2_no_texture/tileset.json)、[北区](https://assets.cms.plateau.reearth.io/assets/40/e1dacb-f310-4e2b-84f0-b68ce6d43899/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27127_kita-ku_lod2_no_texture/tileset.json)、[中央区](https://assets.cms.plateau.reearth.io/assets/ad/fc63fd-5c85-4032-92a5-a3d9d521f2cb/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27128_chuo-ku_lod2_no_texture/tileset.json)

## 地形、航空写真、空と路面

- 出典　国土地理院 [地理院タイル「全国最新写真（シームレス）」](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto) を加工して作成。`kansai.bin`（ズーム12）、`osaka.bin`（14）、`airfield.bin`（15）、`approach.bin` と `downtown.bin`（16）、`detail.bin`（17）はタイルをまとめたものです。実行時に地表に投影し、解像度の切り替え、色調補正、3D表示を行います。
- `heights.bin` は [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) の Terrarium 標高タイルをまとめたものです。Mapzen / global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. [原典とクレジット](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。地形を再投影し、空港周辺の地面を平坦にしています。
- 空、芝、舗装の素材は [Poly Haven](../environment/CREDITS.txt) より取得し、表示用に調整しました。[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

## シナリオ写真

Wikimedia Commons 経由で取得した写真を縮小・圧縮し、画面の縦横比に合わせてトリミング表示しています。下記の番号は `itm-番号.jpg` と `itm-番号-sm.jpg` に対応します。各写真とその加工版にはそれぞれ原作と同じライセンスを適用します。

1. [Take off (32090831701).jpg](https://commons.wikimedia.org/wiki/File:Take_off_(32090831701).jpg) — coniferconifer · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
2. [ANA Boeing 787-8 JA812A (9964236493).jpg](https://commons.wikimedia.org/wiki/File:ANA_Boeing_787-8_JA812A_(9964236493).jpg) — BriYYZ · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
3. [All Nippon Airways, B787-8, JA810A (24163546045).jpg](https://commons.wikimedia.org/wiki/File:All_Nippon_Airways,_B787-8,_JA810A_(24163546045).jpg) — lasta29 · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
4. [7IV00218.jpg](https://commons.wikimedia.org/wiki/File:7IV00218.jpg) — Stylishpoob4 · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
5. [All Nippon Airways, B787-8, JA819A (24137433196).jpg](https://commons.wikimedia.org/wiki/File:All_Nippon_Airways,_B787-8,_JA819A_(24137433196).jpg) — lasta29 · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
6. [JAL night landing at Osaka International Airport.jpg](https://commons.wikimedia.org/wiki/File:JAL_night_landing_at_Osaka_International_Airport.jpg) — Ken H / @chippyho · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/)

## 書体

Geist Sans © The Geist Project Authors · [SIL Open Font License 1.1](./OFL-Geist.txt)。

## 機体と空港設備

- 機体、搭乗橋、車両、管制塔はゲーム用に形状と塗装を制作しています。主翼の登録記号の位置は[航空法施行規則](https://laws.e-gov.go.jp/document?lawid=327M50000800056_20221103_504M60000800077)、進入角指示灯の表示は[大阪港湾・空港整備事務所の解説](https://www.pa.kkr.mlit.go.jp/osakaport/magazine/glossary/sky_m-q.html)を参考にしました。機体番号は機種別の代表例です。配布版には独自に作成した尾翼の図案を使用しています。

## 機体音・環境音

Freesound で公開されている以下の [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) の録音を使用しました。再生用に抜粋し、モノラル化、帯域・音量の調整、ループ処理を行いました。飛行の状態や視点に合わせてゲーム内でミックスします。伊丹で収録した音や各機種固有のエンジン音を保証するものではありません。

- `ramp.wav`、`jet.wav` — SoundsLikeYukon, [Air North 737 take-off](https://freesound.org/people/SoundsLikeYukon/sounds/732866/) の背景音とエンジン音の周波数分布。
- `jet.wav` — UnderlinedDesigns, [Boeing 737-800 Take Off](https://freesound.org/people/UnderlinedDesigns/sounds/195051/) の録音に、上記の分布から生成した気流音を合成。
- `contact.wav` — courter, [Plane Landing](https://freesound.org/people/courter/sounds/447826/) の接地部分。
- `prop.wav` — papedo, [dash turboprop plane turning off motor](https://freesound.org/people/papedo/sounds/478218/) のDash 8のエンジン音。
