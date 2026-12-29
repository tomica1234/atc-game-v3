import type { Day, Runway, Strip } from './rjoo';
import type { XY } from './types';
import gates from './rjff-gates.json';

/**
 * Fukuoka Airport (RJFF / FUK) — dual closely-spaced parallel runways:
 * - Physical '32L' -> 34L / 16R (West runway, 2,500m × 60m, z = 0, x = 292..2792)
 * - Physical '32R' -> 34R / 16L (East runway, 2,800m × 60m, z = 210.3, x = 0..2800)
 * Domestic Terminal sits on the East side (z ≈ +492..+591), International Terminal on the West (z ≈ -271).
 */
export const fukRunways: Record<Strip, Runway> = {
  '32L': {
    start: 292,
    length: 2500,
    width: 60,
    z: 0,
    endName: '16R',
    touchdown: 560,
    direction: 1,
  },
  '14R': {
    start: 292,
    length: 2500,
    width: 60,
    z: 0,
    endName: '34L',
    touchdown: 2520,
    direction: -1,
  },
  '32R': {
    start: 0,
    length: 2800,
    width: 60,
    z: 210.3,
    endName: '16L',
    touchdown: 310,
    direction: 1,
  },
  '14L': {
    start: 0,
    length: 2800,
    width: 60,
    z: 210.3,
    endName: '34R',
    touchdown: 2490,
    direction: -1,
  },
};

export const fukSpots: Record<number, [XY, XY]> = {};
for (const [id, point] of Object.entries(gates)) {
  const num = Number(id);
  const [x, z] = point as XY;
  if (num >= 50) {
    // International West Terminal stands face -Z into the West concourse
    fukSpots[num] = [
      [x, -168],
      [x, z],
    ];
  } else if (num <= 12) {
    // Domestic North passenger-bridge stands face +Z into Domestic North concourse
    fukSpots[num] = [
      [x, 474],
      [x, z],
    ];
  } else {
    // Domestic South stands face +Z into Domestic South concourse
    fukSpots[num] = [
      [x, 405],
      [x, z],
    ];
  }
}

export const fukTower: XY = [2187.4, 582.7];

export const fukExit: Record<Strip, XY> = {
  '32L': [2305, -75],
  '14R': [705, -75],
  '32R': [2380, 325],
  '14L': [695, 325],
};

export const fukSigns: [string, number, number][] = [
  ['E13', 92, 322],
  ['E11', 227, 296],
  ['E10', 475, 296],
  ['E9', 695, 296],
  ['E6', 1620, 296],
  ['E4', 2350, 296],
  ['E2', 2750, 296],
  ['A7', 350, 378],
  ['A5', 1220, 378],
  ['A3', 2020, 378],
  ['A1', 2680, 378],
  ['W10', 304, -72],
  ['W8', 660, -72],
  ['W6', 1400, -72],
  ['W3', 2350, -72],
  ['W1', 2748, -72],
  ['C2', 2332, 118],
  ['C8', 558, 118],
  ['B', 520, -124],
  ['B', 1550, -124],
  ['B', 2480, -124],
];

export const fukRoutes = {
  out: [
    '東京羽田',
    '那覇',
    '新千歳',
    '仁川',
    '台北',
    '名古屋中部',
    '大阪伊丹',
    '香港',
    'シンガポール',
    '宮崎',
    '鹿児島',
    '仙台',
  ],
  incoming: [
    '東京羽田',
    '仁川',
    '那覇',
    '台北',
    '新千歳',
    '大阪伊丹',
    '香港',
    '五島福江',
    '対馬',
    '名古屋中部',
    'シンガポール',
    'ハノイ',
    '宮崎',
    '天草',
  ],
};

export const INTERNATIONAL_PREFIXES = new Set([
  'AFR',
  'BAW',
  'CEB',
  'CPA',
  'EVA',
  'JJA',
  'KAL',
  'KE',
  'QTR',
  'SIA',
  'SWR',
  'THA',
  'THY',
  'TW',
  'TWB',
  'UAE',
  'VJ',
  'VJC',
]);

export function isFukInternationalCallsign(callsign: string): boolean {
  const prefix = /^[A-Z]+/.exec(callsign)?.[0] ?? '';
  return INTERNATIONAL_PREFIXES.has(prefix);
}

export const fukDays: Day[] = [
  {
    title: '博多の朝・新平行滑走路',
    hour: 7,
    limit: 1800,
    difficulty: 1,
    wind: [340, 7],
    out: [0, 360],
    incoming: [300, 660],
    departures: ['B738', 'B788'],
    arrivals: ['B77W', 'B77W'],
    scheduledDepartures: [
      { id: 'ANA420', route: '大阪伊丹' },
      { id: 'JAL304', route: '東京羽田' },
    ],
    scheduledArrivals: [
      { id: 'ANA241', route: '東京羽田' },
      { id: 'KAL787', route: '仁川' },
    ],
    brief:
      '東側の国内線から34R（2,800m）で出発、西側の新滑走路34L（2,500m）と34Rで到着を受けます。国際線KAL787は34L着陸後、西側国際線スポットへ誘導しよう。',
  },
  {
    title: '国内幹線・羽田シャトル便',
    hour: 9.5,
    limit: 1800,
    difficulty: 2,
    wind: [330, 10],
    reassign: true,
    out: [0, 220, 620, 1030],
    incoming: [300, 580, 930, 1360],
    departures: ['B77W', 'B738', 'A320', 'B738'],
    arrivals: ['DH8D', 'B77W', 'A320', 'B738'],
    scheduledDepartures: [
      { id: 'JAL308', route: '東京羽田' },
      { id: 'SKY008', route: '東京羽田' },
      { id: 'SFJ044', route: '東京羽田' },
      { id: 'SNJ065', route: '那覇' },
    ],
    scheduledArrivals: [
      { id: 'ANA4932', route: '五島福江' },
      { id: 'JAL305', route: '東京羽田' },
      { id: 'MM152', route: '新千歳' },
      { id: 'SKY503', route: '那覇' },
    ],
    brief:
      '羽田幹線の大型777・787と離島プロペラ機が混在します。大型機の後方乱気流間隔に注意し、中小型機はE10短縮進入や34Lへの振り分けを活用しよう。',
  },
  {
    title: 'アジア国際線と西側エプロン',
    hour: 13,
    limit: 1800,
    difficulty: 3,
    wind: [350, 11],
    reassign: true,
    out: [0, 230, 590, 980],
    incoming: [300, 540, 820, 1120, 1430],
    departures: ['B77W', 'B738', 'B77W', 'B738'],
    arrivals: ['B77W', 'A320', 'B738', 'A320', 'B738'],
    scheduledDepartures: [
      { id: 'SIA655', route: 'シンガポール' },
      { id: 'ANA252', route: '東京羽田' },
      { id: 'EVA105', route: '台北' },
      { id: 'TWB292', route: '仁川' },
    ],
    scheduledArrivals: [
      { id: 'CPA588', route: '香港' },
      { id: 'VJ958', route: 'ハノイ' },
      { id: 'KAL789', route: '仁川' },
      { id: 'SFJ048', route: '東京羽田' },
      { id: 'JJA1402', route: '仁川' },
    ],
    brief:
      '西側の国際線エプロンからシンガポール・台北行き777が出発し、香港・仁川・ハノイ便が到着します。東西2本の平行滑走路を連携させてさばこう。',
  },
  {
    title: '博多湾アプローチ・16運用と雨',
    hour: 15,
    limit: 1800,
    difficulty: 3,
    rain: true,
    reassign: true,
    wind: [160, 14],
    windShift: { at: 600, wind: [175, 18] },
    closure: [730, 845],
    out: [0, 250, 660, 1080],
    incoming: [310, 590, 910, 1230, 1510],
    departures: ['B788', 'A320', 'B738', 'B77W'],
    arrivals: ['B77W', 'B738', 'B77W', 'DH8D', 'A320'],
    scheduledDepartures: [
      { id: 'ANA256', route: '東京羽田' },
      { id: 'MM155', route: '新千歳' },
      { id: 'SKY016', route: '東京羽田' },
      { id: 'CPA589', route: '香港' },
    ],
    scheduledArrivals: [
      { id: 'SIA656', route: 'シンガポール' },
      { id: 'SNJ068', route: '那覇' },
      { id: 'EVA106', route: '台北' },
      { id: 'ANA4938', route: '五島福江' },
      { id: 'GK513', route: '成田' },
    ],
    brief:
      '南風と雨のため博多湾・市街地側から16L/16Rへ進入します。15:12:10から16Lを点検閉鎖するため、点検前後の着陸・離陸を16Rへ柔軟に振り分けよう。',
  },
  {
    title: '急病人優先着陸（PAN-PAN）',
    hour: 16.5,
    limit: 1800,
    difficulty: 4,
    wind: [340, 12],
    reassign: true,
    out: [0, 280, 740, 1120],
    incoming: [300, 490, 680, 890, 1170, 1450],
    departures: ['B738', 'B77W', 'A320', 'B788'],
    arrivals: ['A320', 'B788', 'B738', 'B77W', 'A320', 'B77W'],
    emergencyArrivals: [{ index: 3, kind: 'medical', personsOnBoard: 288 }],
    scheduledDepartures: [
      { id: 'NU057', route: '那覇' },
      { id: 'KAL790', route: '仁川' },
      { id: 'SFJ050', route: '東京羽田' },
      { id: 'JAL322', route: '東京羽田' },
    ],
    scheduledArrivals: [
      { id: 'MM285', route: '那覇' },
      { id: 'ANA259', route: '東京羽田' },
      { id: 'TWB294', route: '仁川' },
      { id: 'EVA102', route: '台北' },
      { id: 'GK515', route: '成田' },
      { id: 'JAL323', route: '東京羽田' },
    ],
    brief:
      '台北発EVA102が急病人発生（PAN-PAN MEDICAL・288名搭乗）を通報。先行機との間隔を360°旋回待機または平行滑走路変更で調整し、復行させずに優先着陸させよう。',
  },
  {
    title: '門限22時前の最終ラッシュ',
    hour: 20,
    limit: 1920,
    difficulty: 4,
    wind: [340, 9],
    reassign: true,
    out: [0, 185, 430, 780, 1120],
    incoming: [300, 455, 615, 785, 965, 1150, 1340, 1530],
    departures: ['B77W', 'A320', 'B77W', 'B738', 'B788'],
    arrivals: ['B77W', 'A320', 'B77W', 'B738', 'A320', 'DH8D', 'A320', 'B738'],
    scheduledDepartures: [
      { id: 'JAL332', route: '東京羽田' },
      { id: 'MM159', route: '那覇' },
      { id: 'QTR839', route: 'ドーハ' },
      { id: 'SKY026', route: '東京羽田' },
      { id: 'ANA270', route: '東京羽田' },
    ],
    scheduledArrivals: [
      { id: 'JAL331', route: '東京羽田' },
      { id: 'GK519', route: '成田' },
      { id: 'CPA512', route: '香港' },
      { id: 'JJA1408', route: '仁川' },
      { id: 'SFJ055', route: '東京羽田' },
      { id: 'ANA4944', route: '五島福江' },
      { id: 'MM289', route: '那覇' },
      { id: 'KAL781', route: '仁川' },
    ],
    brief:
      '市街地空港ならではの門限前ナイトピーク13便。東西の国内線・国際線スポットと平行2滑走路をフル活用し、夜間照明の博多から全便定刻で送り出そう。',
  },
];
