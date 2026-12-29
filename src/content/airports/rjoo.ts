import type { Aircraft } from '../aircraft/catalog';
import type { AirportProfile, XY } from './types';

/** Legacy tower's runway-aligned coordinate frame. New airports need not use it. */
export type Strip = '32L' | '32R' | '14L' | '14R';
export type Entry = 'W1' | 'W2' | 'C1';

export type Runway = {
  start: number;
  length: number;
  width: number;
  z: number;
  endName: string;
  touchdown: number;
  direction: 1 | -1;
};
export const runways: Record<Strip, Runway> = {
  '32L': { start: 0, length: 3000, width: 60, z: 0, endName: '14R', touchdown: 310, direction: 1 },
  '32R': {
    start: 1485,
    length: 1828,
    width: 45,
    z: 308,
    endName: '14L',
    touchdown: 1700,
    direction: 1,
  },
  '14R': {
    start: 0,
    length: 3000,
    width: 60,
    z: 0,
    endName: '32L',
    touchdown: 2690,
    direction: -1,
  },
  '14L': {
    start: 1485,
    length: 1828,
    width: 45,
    z: 308,
    endName: '32R',
    touchdown: 3098,
    direction: -1,
  },
};
export const apronAircraft = [
  [6, 'B738', 'ANA'],
  [9, 'B788', 'ANA'],
  [22, 'B738', 'JAL'],
  [20, 'B738', 'JAL'],
  [25, 'B738', 'JAL'],
  [27, 'B738', 'JAL'],
] as const;
// Lead-in and nose-stop reference on the terminal apron. Rounded OSM coordinates.
export const spots: Record<number, [XY, XY]> = {
  6: [
    [1605, 588],
    [1713, 668],
  ],
  7: [
    [1691, 507],
    [1722, 624],
  ],
  8: [
    [1809, 507],
    [1788, 614],
  ],
  9: [
    [1889, 547],
    [1834, 676],
  ],
  10: [
    [1888, 568],
    [1928, 684],
  ],
  11: [
    [1975, 507],
    [1966, 613],
  ],
  12: [
    [2115, 576],
    [2058, 588],
  ],
  13: [
    [2115, 576],
    [2070, 684],
  ],
  14: [
    [2127, 563],
    [2169, 684],
  ],
  15: [
    [2220, 507],
    [2201, 616],
  ],
  16: [
    [2369, 545],
    [2313, 590],
  ],
  17: [
    [2369, 545],
    [2310, 685],
  ],
  18: [
    [2369, 545],
    [2407, 680],
  ],
  19: [
    [2458, 507],
    [2458, 622],
  ],
  20: [
    [2538, 462],
    [2550, 567],
  ],
  21: [
    [2635, 675],
    [2546, 644],
  ],
  22: [
    [2625, 730],
    [2523, 698],
  ],
  25: [
    [2617, 784],
    [2613, 870],
  ],
  26: [
    [2661, 807],
    [2661, 870],
  ],
  27: [
    [2717, 806],
    [2717, 858],
  ],
};
export const hold: Record<Entry, XY> = { C1: [1500, 394], W1: [-9, 76], W2: [306, 83] };
export const line: Record<Entry, XY> = { C1: [1510, 308], W1: [104, 0], W2: [361, 0] };
export const exit: Record<Strip, XY> = {
  '32L': [2504, 395],
  '32R': [3014, 384],
  '14R': [2504, 395],
  '14L': [3014, 384],
};
export const crossEnd: XY = [1282, 199];
export const returnStop: XY = [2501, 224];
export const signs: [string, number, number][] = [
  ['A1', 1630, 425],
  ['A2', 1990, 425],
  ['A3', 2320, 425],
  ['A4', 2840, 425],
  ['A5', 3170, 425],
  ['B1', 260, 199],
  ['B2', 660, 199],
  ['B3', 1025, 199],
  ['B4', 1350, 244],
  ['C1', 1490, 384],
  ['C2', 1740, 365],
  ['C3', 2140, 367],
  ['C4', 2520, 372],
  ['C5', 2624, 375],
  ['C6', 3014, 366],
  ['W1', -12, 98],
  ['W2', 312, 95],
  ['W3', 726, 100],
  ['W4', 1140, 89],
  ['W5', 1378, 97],
  ['W6', 1620, 81],
  ['W7', 1850, 96],
  ['W8', 2016, 99],
  ['W9', 2310, 92],
  ['W10', 3014, 109],
  ['E1', 1564, 459],
  ['E2', 1741, 465],
  ['E3', 1901, 463],
  ['E4', 2140, 462],
  ['E5', 2356, 462],
];

export const routes = {
  out: ['東京羽田', '福岡', '新千歳', '那覇', '仙台'],
  incoming: ['松山', '東京羽田', '新千歳', '福岡', '宮崎', '仙台', '鹿児島', '熊本', '出雲'],
};
export interface Day {
  title: string;
  hour: number;
  limit: number;
  difficulty?: number;
  randomSeed?: number;
  endless?: boolean;
  customKey?: string;
  scheduledArrivals?: { id: string; route: string }[];
  scheduledDepartures?: { id: string; route: string }[];
  out: number[];
  incoming: number[];
  emergencyArrivals?: {
    index: number;
    kind?: 'fuel' | 'medical';
    fuelMinutes?: number;
    personsOnBoard: number;
  }[];
  brief: string;
  closure?: [number, number];
  birdStrike?: [number, number];
  windShift?: {
    at: number;
    wind: [number, number];
  };
  wind: [number, number];
  departures: Aircraft[];
  arrivals: Aircraft[];
  reassign?: boolean;
  rain?: boolean;
}
export const days: Day[] = [
  {
    title: '伊丹の朝',
    hour: 7,
    limit: 1800,
    wind: [310, 5],
    out: [0, 460, 1050],
    incoming: [300, 920, 1500],
    departures: ['B738', 'E170', 'B738'],
    arrivals: ['DH8D', 'B738', 'B788'],
    brief:
      '北ターミナルから朝一番の便を送り出そう。到着便が8海里まで近づいたら着陸許可を忘れずに。',
  },
  {
    title: '交差する便',
    hour: 10,
    limit: 1800,
    wind: [330, 8],
    out: [0, 230, 680, 1100],
    incoming: [255, 585, 990, 1510],
    departures: ['E170', 'B738', 'B738', 'E170'],
    arrivals: ['B738', 'B788', 'B738', 'DH8D'],
    reassign: true,
    brief: '到着便と出発便が誘導路で交差します。滑走路の空き時間を見て、横断の順番を決めましょう。',
  },
  {
    title: '滑走路の点検',
    hour: 14,
    rain: true,
    limit: 1800,
    wind: [300, 11],
    out: [0, 180, 615, 980, 1230],
    incoming: [290, 630, 1050, 1530],
    departures: ['B738', 'E170', 'E170', 'B738', 'E170'],
    arrivals: ['DH8D', 'B738', 'B788', 'B738'],
    closure: [740, 855],
    reassign: true,
    brief:
      '雨の伊丹。14:12:20から32Rを1分55秒間点検します。レーダーで進入機を確認し、離陸の順番を決めよう。',
  },
  {
    title: '夕暮れのラッシュ',
    hour: 17,
    limit: 1800,
    wind: [340, 9],
    out: [0, 125, 460, 870, 1180],
    incoming: [240, 540, 950, 1540],
    departures: ['E170', 'B738', 'E170', 'B738', 'B738'],
    arrivals: ['B738', 'B788', 'DH8D', 'B788'],
    closure: [730, 830],
    reassign: true,
    brief: '夕方に9便が集中。17:12:10からの32R点検を見越し、進入機とC1の待機列をさばこう。',
  },
  {
    title: '大型機の出発',
    hour: 15,
    limit: 1800,
    wind: [320, 13],
    out: [0, 255, 660, 1060],
    incoming: [350, 615, 1020, 1470],
    departures: ['B788', 'B738', 'E170', 'B788'],
    arrivals: ['B738', 'B788', 'DH8D', 'B738'],
    reassign: true,
    brief: '787は32Lの端まで走行します。C1の通過と到着便の横断を組み合わせて地上待ちを短くしよう。',
  },
  {
    title: '薄暮の並行運用',
    hour: 18,
    limit: 1800,
    wind: [300, 12],
    out: [0, 145, 450, 865, 1210],
    incoming: [325, 535, 1090, 1490],
    departures: ['B788', 'E170', 'B788', 'B738', 'E170'],
    arrivals: ['B738', 'B788', 'B738', 'B788'],
    reassign: true,
    closure: [750, 885],
    brief:
      '18:12:30から32Rを2分15秒間閉鎖します。着陸先の変更は接地3分前まで。全便定刻を目指そう。',
  },
  {
    title: '燃料非常事態',
    hour: 9,
    limit: 1800,
    difficulty: 4,
    wind: [320, 7],
    out: [0, 360, 850, 1210],
    incoming: [300, 620, 1110],
    departures: ['E170', 'B738', 'B738', 'E170'],
    arrivals: ['B788', 'B738', 'DH8D'],
    emergencyArrivals: [{ index: 0, fuelMinutes: 8, personsOnBoard: 146 }],
    reassign: true,
    brief:
      'ANA202から「MAYDAY MAYDAY MAYDAY FUEL」。燃料残り8分、146名搭乗。まず緊急着陸を調整し、接地前に滑走路の安全を確保しよう。',
  },
];
export const rushDays: Day[] = [
  {
    title: '朝の到着ラッシュ',
    hour: 8,
    limit: 1800,
    difficulty: 3,
    wind: [310, 6],
    out: [90, 810],
    departures: ['B738', 'E170'],
    incoming: [300, 450, 600, 750, 1060, 1210, 1360, 1510],
    arrivals: ['B788', 'E170', 'B738', 'DH8D', 'E170', 'B738', 'DH8D', 'E170'],
    brief:
      '到着は4便ずつの二波。前半は2分30秒間隔で進入する。波の切れ目を使って出発便を送り出そう。',
  },
  {
    title: '雨の緊急進入',
    hour: 15,
    limit: 1800,
    difficulty: 4,
    wind: [340, 14],
    rain: true,
    reassign: true,
    out: [0, 260, 620, 1040],
    departures: ['E170', 'B738', 'E170', 'B788'],
    incoming: [300, 490, 680, 870, 1110, 1310, 1500],
    arrivals: ['E170', 'B738', 'DH8D', 'B788', 'DH8D', 'B738', 'E170'],
    emergencyArrivals: [{ index: 3, fuelMinutes: 8, personsOnBoard: 212 }],
    brief:
      '雨の中、開始9分30秒でANA244が燃料残り8分を通報。大型機のために32Lを空け、先行機の横断を早めに済ませよう。',
  },
  {
    title: '伊丹ピーク14便',
    hour: 17,
    limit: 1800,
    difficulty: 4,
    wind: [320, 10],
    reassign: true,
    out: [0, 195, 410, 785, 1080],
    departures: ['B738', 'E170', 'B788', 'B738', 'E170'],
    incoming: [300, 450, 600, 750, 900, 1050, 1200, 1350, 1500],
    arrivals: ['B788', 'E170', 'B738', 'B788', 'DH8D', 'E170', 'DH8D', 'E170', 'DH8D'],
    brief:
      '到着9便と出発5便。2分30秒ごとに次の到着機が来る。32L着陸後の横断と32Rの着陸が重ならないよう調整しよう。',
  },
  {
    title: '実ダイヤ・朝の出発',
    hour: 7,
    limit: 2700,
    difficulty: 2,
    wind: [320, 6],
    // Selected scheduled departures, https://www.osaka-airport.co.jp/flight/search?duration=07%3A00-08%3A00
    out: [300, 600, 900, 1800, 2100],
    scheduledDepartures: [
      { id: 'JAL102', route: '東京羽田' },
      { id: 'ANA1163', route: '宮古島' },
      { id: 'JAL2051', route: '福岡' },
      { id: 'ANA14', route: '東京羽田' },
      { id: 'JAL2181', route: '花巻' },
    ],
    departures: ['B77W', 'B738', 'B738', 'B788', 'E170'],
    incoming: [],
    arrivals: [],
    brief:
      '伊丹空港の公開時刻表から出発5便を抜粋。7:05 羽田、7:10 宮古島、7:15 福岡、7:30 羽田、7:35 花巻。定刻に出発準備が整う。機材・スポット・天候はゲーム用の設定。',
  },
];

export const RJOO_PROFILE: AirportProfile = {
  icao: 'RJOO',
  iata: 'ITM',
  name: 'Osaka International Airport',
  nameJa: '大阪国際空港',
  assetDirectory: 'itm',
  referenceTile: [14356.565879466667, 6502.306499808049],
  tileProjection: {
    x: [-1421.72484, -1416.36762, 0.154143, -0.151348, -0.312461],
    z: [1422.80846, -1415.28891, 0.15694, -0.154121, 0.306816],
  },
  tower: [1788.4, 773.5],
  cityPacking: { urban: [1600, 500, 8], skyline: [-8000, 0, 2] },
  terrain: { elevation: 11, center: [1600, 270], flatRadius: 4580, blend: 2100 },
  runwayEnds: [
    { id: '32L', reciprocal: '14R', physicalId: '32L', parallel: '32R' },
    { id: '14R', reciprocal: '32L', physicalId: '32L', parallel: '14L' },
    { id: '32R', reciprocal: '14L', physicalId: '32R', parallel: '32L' },
    { id: '14L', reciprocal: '32R', physicalId: '32R', parallel: '14R' },
  ],
  standIds: Object.keys(spots).map(Number),
};
