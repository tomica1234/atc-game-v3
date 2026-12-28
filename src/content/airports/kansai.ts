import type { Day, Runway, Strip } from './rjoo';
import type { XY } from './types';

// One airport is active at a time. Keep old bookmarks and restore the active tab on reload.
export const legacyKix =
  typeof location !== 'undefined' && /\/kix(?:\/index\.html|\/)?$/.test(location.pathname);
export let kix =
  legacyKix ||
  (typeof history !== 'undefined' &&
    (history.state as { airport?: string } | null)?.airport === 'KIX');
const listeners = new Set<() => void>();
export function onAirportChange(sync: () => void): void {
  listeners.add(sync);
}
export function selectAirport(useKix: boolean): void {
  kix = useKix;
  if (typeof history !== 'undefined')
    history.replaceState({ airport: kix ? 'KIX' : 'ITM' }, '', import.meta.env.BASE_URL);
  for (const sync of listeners) sync();
}
const names = { '32L': '06L', '32R': '06R', '14L': '24L', '14R': '24R' };
export const designator = (key: Strip): string => (kix ? names[key] : key);
export const kixRunways: Record<Strip, Runway> = {
  '32L': { start: 0, length: 4000, width: 60, z: 0, endName: '24R', touchdown: 320, direction: 1 },
  '14R': {
    start: 0,
    length: 4000,
    width: 60,
    z: 0,
    endName: '06L',
    touchdown: 3680,
    direction: -1,
  },
  '32R': {
    start: 865,
    length: 3500,
    width: 60,
    z: 2300,
    endName: '24L',
    touchdown: 1185,
    direction: 1,
  },
  '14L': {
    start: 865,
    length: 3500,
    width: 60,
    z: 2300,
    endName: '06R',
    touchdown: 4045,
    direction: -1,
  },
};
export const kixSpots: Record<number, [XY, XY]> = {};
import gates from './rjbb-gates.json';
for (const [id, point] of Object.entries(gates)) {
  const [x, z] = point as XY;
  kixSpots[+id] = [
    [x, 1916],
    [x, z],
  ];
}
export const kixExit: Record<Strip, XY> = {
  '32L': [2371, 152],
  '14R': [1635, 151],
  '32R': [2918, 2110],
  '14L': [2320, 2110],
};
export const kixSigns: [string, number, number][] = [
  ['A14', 887, 2188],
  ['A13', 986, 2188],
  ['A12', 1371, 2188],
  ['A11', 1538, 2188],
  ['A10', 1834, 2188],
  ['A9', 2000, 2188],
  ['A8', 2468, 2188],
  ['A7', 2768, 2188],
  ['A5', 3426, 2188],
  ['A3', 3925, 2188],
  ['A1', 4355, 2188],
  ['P', 1200, 2100],
  ['P', 2620, 2100],
  ['P', 3760, 2100],
  ['L', 1650, 2000],
  ['L', 2550, 2000],
  ['L', 3550, 2000],
  ['R', 2450, 1916],
  ['R', 3320, 1916],
  ['E9', 2195, 1958],
  ['E7', 2675, 1958],
  ['E5', 3176, 1958],
  ['E3', 3675, 1958],
  ['E1', 4157, 1958],
  ['J1', 4256, 1920],
  ['J4', 1933, 1150],
  ['J3', 2033, 1150],
  ['S1', 2033, 1506],
  ['T', 2380, 620],
  ['Y', 820, 202],
  ['Y', 2120, 202],
  ['Y', 3300, 202],
  ['B14', 22, 128],
  ['B12', 507, 128],
  ['B10', 1210, 128],
  ['B8', 1865, 128],
  ['B6', 2345, 128],
  ['B3', 3507, 128],
  ['B1', 3989, 128],
];
export const kixRoutes = {
  out: [
    '那覇',
    '成田',
    '仁川',
    '台北',
    '香港',
    '福岡',
    '上海',
    '新千歳',
    'シンガポール',
    'バンコク',
    '石垣',
    'ホノルル',
  ],
  incoming: [
    '仁川',
    '台北',
    '香港',
    '新千歳',
    '上海',
    '那覇',
    '福岡',
    'バンコク',
    '成田',
    'マニラ',
    '釜山',
    'ハノイ',
    'シンガポール',
    '台北',
    'ドーハ',
    '石垣',
  ],
};
function wave(
  title: string,
  hour: number,
  departures: number,
  arrivals: number,
  spacing: number,
  brief: string,
): Day {
  const incoming = Array.from({ length: arrivals }, (_, i) => 300 + i * spacing);
  const out = Array.from({ length: departures }, (_, i) => i * Math.max(200, spacing));
  return {
    title,
    hour,
    out,
    incoming,
    limit: Math.ceil(Math.max(out.at(-1)! + 540, incoming.at(-1)! + 360) / 60) * 60,
    brief,
    wind: [60, 9],
    departures: out.map((_, i) => (i % 3 ? 'B738' : 'B788')),
    arrivals: incoming.map((_, i) => (i % 2 ? 'B788' : 'B738')),
  };
}
export const kixDays: Day[] = [
  {
    ...wave(
      '海上空港の朝',
      7,
      2,
      2,
      360,
      '1期島06Rから出発、2期島06Lに着陸。出発機をプッシュバックし、到着機は連絡誘導路J4経由でスポットへ誘導しよう。',
    ),
    difficulty: 1,
  },
  {
    ...wave(
      '朝の関空・実ダイヤ抜粋',
      7.5,
      5,
      2,
      300,
      '07:30開始。公開発着表の7便を抜粋。同時出発はA14端とA12短縮進入、または06Lへの振り分けで地上待ちを抑えよう。',
    ),
    difficulty: 2,
    out: [0, 300, 300, 600, 1200],
    incoming: [1200, 1500],
    limit: 1920,
    departures: ['B738', 'B738', 'B738', 'E170', 'B738'],
    arrivals: ['B738', 'B788'],
    scheduledDepartures: [
      { id: 'GK230', route: '成田' },
      { id: 'MM701', route: '仁川' },
      { id: 'NU121', route: '宮古島' },
      { id: 'MM307', route: '成田' },
      { id: 'MM211', route: '那覇' },
    ],
    scheduledArrivals: [
      { id: 'VJ938', route: 'ハノイ' },
      { id: 'JL728', route: 'バンコク' },
    ],
  },
  {
    title: '両島パラレル運用',
    hour: 10,
    limit: 1800,
    difficulty: 2,
    wind: [50, 11],
    reassign: true,
    out: [0, 190, 610, 1020],
    incoming: [300, 590, 960, 1420],
    departures: ['B788', 'B738', 'E170', 'B788'],
    arrivals: ['B788', 'B738', 'DH8D', 'B788'],
    scheduledDepartures: [
      { id: 'JAL813', route: '台北' },
      { id: 'MM023', route: '台北' },
      { id: 'JAL2501', route: '新千歳' },
      { id: 'ANA973', route: '上海' },
    ],
    scheduledArrivals: [
      { id: 'KAL723', route: '仁川' },
      { id: 'ANA1712', route: '新千歳' },
      { id: 'ANA1634', route: '松山' },
      { id: 'CPA506', route: '香港' },
    ],
    brief:
      '大型787はA14滑走路端へ、中小型機はA12からの短縮離陸も選べます。2期島06Lからの到着便とエプロンで交錯しないよう誘導しよう。',
  },
  {
    title: '大阪湾の雨と06R点検',
    hour: 14,
    limit: 1800,
    difficulty: 3,
    rain: true,
    reassign: true,
    closure: [720, 855],
    wind: [60, 14],
    out: [0, 210, 570, 840, 1160],
    incoming: [300, 560, 890, 1220, 1510],
    departures: ['B788', 'B738', 'E170', 'B738', 'B788'],
    arrivals: ['B788', 'B738', 'B788', 'DH8D', 'B738'],
    scheduledDepartures: [
      { id: 'CPA595', route: '香港' },
      { id: 'MM215', route: '那覇' },
      { id: 'JAL2505', route: '新千歳' },
      { id: 'GK234', route: '成田' },
      { id: 'EVA131', route: '台北' },
    ],
    scheduledArrivals: [
      { id: 'SIA620', route: 'シンガポール' },
      { id: 'ANA1714', route: '新千歳' },
      { id: 'THA672', route: 'バンコク' },
      { id: 'ANA1640', route: '高知' },
      { id: 'KAL725', route: '仁川' },
    ],
    brief:
      '雨で視程が変化する中、14:12:00から2分15秒間06Rを点検閉鎖します。点検中の出発便は2期島06Lへ振り分けるか、手前で待機させよう。',
  },
  {
    title: 'アジア便の到着波',
    hour: 15.5,
    limit: 1800,
    difficulty: 3,
    wind: [50, 10],
    reassign: true,
    out: [30, 520, 1050],
    incoming: [300, 465, 635, 815, 1080, 1260, 1450],
    departures: ['B788', 'B738', 'B788'],
    arrivals: ['B788', 'B738', 'B788', 'E170', 'B788', 'B738', 'DH8D'],
    scheduledDepartures: [
      { id: 'JAL897', route: '上海' },
      { id: 'MM705', route: '仁川' },
      { id: 'SIA623', route: 'シンガポール' },
    ],
    scheduledArrivals: [
      { id: 'CPA568', route: '香港' },
      { id: 'MM026', route: '台北' },
      { id: 'EVA130', route: '台北' },
      { id: 'JAL2504', route: '新千歳' },
      { id: 'QTR802', route: 'ドーハ' },
      { id: 'GK236', route: '成田' },
      { id: 'ANA1736', route: '那覇' },
    ],
    brief:
      '午後の国際線・国内線7便が約3分間隔で連続進入。06L着陸後の離脱待ちをためないよう、必要なら一部を1期島06Rへ振り分けよう。',
  },
  {
    title: '燃料非常事態',
    hour: 16,
    limit: 1800,
    difficulty: 4,
    wind: [60, 12],
    reassign: true,
    out: [0, 260, 720, 1120],
    incoming: [300, 490, 680, 910, 1180, 1460],
    departures: ['B738', 'B788', 'E170', 'B738'],
    arrivals: ['B738', 'B788', 'B788', 'B738', 'E170', 'B788'],
    emergencyArrivals: [{ index: 2, fuelMinutes: 8, personsOnBoard: 234 }],
    scheduledDepartures: [
      { id: 'MM217', route: '那覇' },
      { id: 'ANA975', route: '上海' },
      { id: 'JAL2507', route: '新千歳' },
      { id: 'GK238', route: '成田' },
    ],
    scheduledArrivals: [
      { id: 'MM706', route: '仁川' },
      { id: 'CPA502', route: '香港' },
      { id: 'JAL728', route: 'バンコク' },
      { id: 'ANA1716', route: '新千歳' },
      { id: 'JAL2208', route: '仙台' },
      { id: 'EVA178', route: '台北' },
    ],
    brief:
      'バンコク発JAL728が燃料残り8分・234名搭乗でMAYDAY通報。先行機との間隔調整または1期島06Rへの着陸先変更で優先着陸させよう。',
  },
  {
    title: '夕暮れの南西風・24運用',
    hour: 17,
    limit: 1800,
    difficulty: 3,
    wind: [230, 14],
    reassign: true,
    out: [0, 240, 640, 1060],
    incoming: [310, 620, 950, 1290, 1540],
    departures: ['B788', 'B738', 'E170', 'B788'],
    arrivals: ['B788', 'B738', 'DH8D', 'B788', 'B738'],
    scheduledDepartures: [
      { id: 'JAL815', route: '台北' },
      { id: 'ANA1739', route: '那覇' },
      { id: 'JAL2509', route: '新千歳' },
      { id: 'UAE317', route: 'ドバイ' },
    ],
    scheduledArrivals: [
      { id: 'ANA976', route: '上海' },
      { id: 'MM218', route: '那覇' },
      { id: 'ANA1646', route: '松山' },
      { id: 'KAL727', route: '仁川' },
      { id: 'GK240', route: '成田' },
    ],
    brief:
      '大阪湾からの南西風14ノット。泉州・りんくう側から24Rへ進入し、1期島東端の24Lから離陸する夕暮れの逆向き運用をさばこう。',
  },
  {
    ...wave(
      '国際線ナイトピーク',
      18,
      5,
      9,
      140,
      '薄暮から夜へ移る14便ラッシュ。18:13:00からの06R点検も見越し、両滑走路とA12短縮進入を駆使して全便定刻を目指そう。',
    ),
    limit: 1980,
    closure: [780, 885],
    reassign: true,
    difficulty: 4,
    departures: ['B788', 'B738', 'E170', 'B788', 'B738'],
    arrivals: ['B788', 'B738', 'B788', 'E170', 'B738', 'B788', 'DH8D', 'B738', 'B788'],
  },
];
