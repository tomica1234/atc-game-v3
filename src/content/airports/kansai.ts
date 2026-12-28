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
  ['B6', 2400, 149],
  ['Y', 2120, 208],
  ['J4', 1933, 1150],
  ['R', 2450, 1916],
  ['L', 2550, 2000],
  ['P', 2760, 2100],
  ['A14', 887, 2190],
  ['A1', 4355, 2190],
];
export const kixRoutes = {
  out: ['那覇', '成田', '仁川', '台北', '香港', '福岡', '上海', '新千歳'],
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
  wave(
    '海上空港の朝',
    7,
    2,
    2,
    360,
    '06Rから出発、06Lに着陸。出発機をプッシュバックし、到着機は滑走路を離れてからスポットへ誘導しよう。',
  ),
  {
    ...wave(
      '朝の関空・実ダイヤ抜粋',
      7.5,
      5,
      2,
      300,
      '07:30開始。公開発着表の7便を抜粋。出発は定刻の5分前に準備完了。機種はゲーム用の代替機。',
    ),
    out: [0, 300, 300, 600, 1200],
    incoming: [1200, 1500],
    limit: 1920,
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
    ...wave(
      '大阪湾の雨',
      14,
      4,
      5,
      210,
      '視界の悪い雨。レーダーで進入間隔を読み、地図で地上走行を確認しよう。',
    ),
    rain: true,
  },
  {
    ...wave(
      '燃料非常事態',
      16,
      4,
      6,
      180,
      '途中で燃料の少ない便が到着。復行させずに優先着陸させよう。',
    ),
    emergencyArrivals: [{ index: 3, fuelMinutes: 7, personsOnBoard: 212 }],
  },
  {
    ...wave(
      '国際線ラッシュ',
      18,
      6,
      10,
      115,
      '夕暮れの連続発着。着陸機を素早く誘導して次の到着に備えよう。',
    ),
    difficulty: 4,
  },
];
