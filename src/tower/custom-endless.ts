import { kix, fuk } from '../content/airports/kansai';
import type { Aircraft } from '../content/aircraft/catalog';
import type { Day } from '../content/airports/rjoo';
import { createSeededRandom } from '../core/rng/seeded-random';
import { read, save } from './interface';
import { routes } from './operations';
import { createScenarioSeed } from './random-scenario';

export interface EndlessRecord {
  flights: number;
  points: number;
}

export interface CustomFlightConfig {
  departures: number;
  arrivals: number;
  spacing: 'relaxed' | 'normal' | 'rush';
  hour: number;
  rain: boolean;
  windShift: boolean;
  birdStrike: boolean;
  emergency: 'none' | 'medical' | 'fuel';
  heavyMix: boolean;
  seed: number;
}

export const DEFAULT_CUSTOM_CONFIG: CustomFlightConfig = {
  departures: 5,
  arrivals: 6,
  spacing: 'normal',
  hour: 16,
  rain: false,
  windShift: false,
  birdStrike: false,
  emergency: 'none',
  heavyMix: true,
  seed: 20260777,
};

const KIX_CALLSIGN_POOL: readonly { prefix: string; route: string; type: Aircraft }[] = [
  { prefix: 'CPA', route: '香港', type: 'B77W' },
  { prefix: 'SIA', route: 'シンガポール', type: 'B77W' },
  { prefix: 'KAL', route: '仁川', type: 'B77W' },
  { prefix: 'KAL', route: '仁川', type: 'B738' },
  { prefix: 'EVA', route: '台北', type: 'B77W' },
  { prefix: 'QTR', route: 'ドーハ', type: 'B77W' },
  { prefix: 'UAE', route: 'ドバイ', type: 'B77W' },
  { prefix: 'BAW', route: 'ロンドン', type: 'B77W' },
  { prefix: 'AFR', route: 'パリ', type: 'B77W' },
  { prefix: 'THY', route: 'イスタンブール', type: 'B77W' },
  { prefix: 'SWR', route: 'チューリッヒ', type: 'B77W' },
  { prefix: 'MM', route: '台北', type: 'A320' },
  { prefix: 'MM', route: '那覇', type: 'A320' },
  { prefix: 'GK', route: '成田', type: 'A320' },
  { prefix: 'VJ', route: 'ハノイ', type: 'A320' },
  { prefix: 'CEB', route: 'マニラ', type: 'A320' },
  { prefix: 'SFJ', route: '東京羽田', type: 'A320' },
  { prefix: 'JJA', route: '仁川', type: 'B738' },
  { prefix: 'TWB', route: '仁川', type: 'B738' },
  { prefix: 'SKY', route: '東京羽田', type: 'B738' },
  { prefix: 'SNJ', route: '那覇', type: 'B738' },
  { prefix: 'NU', route: '宮古島', type: 'B738' },
  { prefix: 'ANA', route: '新千歳', type: 'B788' },
  { prefix: 'JAL', route: 'バンコク', type: 'B788' },
  { prefix: 'JAL', route: '新千歳', type: 'E170' },
  { prefix: 'ANA', route: '那覇', type: 'A320' },
];

export function bestEndless(): EndlessRecord {
  const raw = read('endless.best') as Partial<EndlessRecord> | null;
  return {
    flights: raw && Number.isSafeInteger(raw.flights) && raw.flights! >= 0 ? raw.flights! : 0,
    points: raw && Number.isSafeInteger(raw.points) && raw.points! >= 0 ? raw.points! : 0,
  };
}

export function saveEndlessBest(flights: number, points: number): boolean {
  const prev = bestEndless();
  const isRecord = flights > prev.flights || (flights === prev.flights && points > prev.points);
  if (isRecord && flights > 0) {
    save('endless.best', { flights, points });
    return true;
  }
  return false;
}

/**
 * Deterministic 44-flight progressive survival schedule across a 2-hour horizon.
 * Spacing tightens across 4 waves, with mid-shift wind shift and emergencies.
 */
export function makeEndlessDay(seed: number): Day {
  const rng = createSeededRandom(seed >>> 0);
  const depCount = 20;
  const arrCount = 24;
  const out: number[] = [];
  const incoming: number[] = [];

  let depT = rng.nextInt(0, 45);
  for (let i = 0; i < depCount; i++) {
    out.push(depT);
    const waveGap = i < 5 ? [290, 340] : i < 11 ? [245, 295] : i < 16 ? [210, 255] : [185, 230];
    depT += rng.nextInt(waveGap[0]!, waveGap[1]!);
  }

  let arrT = rng.nextInt(300, 340);
  for (let i = 0; i < arrCount; i++) {
    incoming.push(arrT);
    const waveGap = i < 6 ? [230, 270] : i < 13 ? [185, 225] : i < 19 ? [155, 190] : [135, 170];
    arrT += rng.nextInt(waveGap[0]!, waveGap[1]!);
  }

  const fleetPool: Aircraft[] = ['DH8D', 'E170', 'A320', 'B738', 'B788', 'B77W'];
  const depFleet: Aircraft[] = ['E170', 'A320', 'B738', 'B788', 'B77W'];

  const departures: Aircraft[] = [];
  const arrivals: Aircraft[] = [];
  const scheduledDepartures: { id: string; route: string }[] = [];
  const scheduledArrivals: { id: string; route: string }[] = [];
  const usedIds = new Set<string>();
  const uniqueId = (prefix: string, base: number): string => {
    let n = base;
    while (usedIds.has(prefix + n)) n += 2;
    const id = prefix + n;
    usedIds.add(id);
    return id;
  };

  for (let i = 0; i < depCount; i++) {
    if ((kix || fuk) && rng.nextBool(kix ? 0.65 : 0.42)) {
      const pick = rng.pick(KIX_CALLSIGN_POOL)!;
      departures.push(pick.type);
      scheduledDepartures.push({
        id: uniqueId(pick.prefix, 110 + i * 16),
        route: pick.route,
      });
    } else {
      const type = rng.pick(depFleet)!;
      departures.push(type);
      const prefix = rng.nextBool(0.5) ? 'JAL' : 'ANA';
      scheduledDepartures.push({
        id: uniqueId(prefix, 101 + i * 18),
        route: routes.out[i % routes.out.length]!,
      });
    }
  }

  for (let i = 0; i < arrCount; i++) {
    if ((kix || fuk) && rng.nextBool(kix ? 0.68 : 0.45)) {
      const pick = rng.pick(KIX_CALLSIGN_POOL)!;
      arrivals.push(pick.type);
      scheduledArrivals.push({
        id: uniqueId(pick.prefix, 204 + i * 14),
        route: pick.route,
      });
    } else {
      const type = rng.pick(fleetPool)!;
      arrivals.push(type);
      const prefix =
        type === 'DH8D' ? 'ANA' : type === 'E170' ? 'JAL' : rng.nextBool(0.5) ? 'ANA' : 'JAL';
      scheduledArrivals.push({
        id: uniqueId(prefix, 202 + i * 14),
        route: routes.incoming[i % routes.incoming.length]!,
      });
    }
  }

  const baseDir = kix ? rng.nextInt(45, 75) : fuk ? rng.nextInt(325, 355) : rng.nextInt(300, 340);
  const shiftDir = kix ? rng.nextInt(35, 85) : fuk ? rng.nextInt(315, 360) : rng.nextInt(290, 350);
  const limit = Math.ceil(Math.max(out.at(-1)! + 600, incoming.at(-1)! + 420) / 60) * 60;

  return {
    title: 'エンドレス・サバイバル',
    hour: rng.nextInt(8, 15),
    limit,
    difficulty: 4,
    endless: true,
    randomSeed: seed >>> 0,
    customKey: `endless.${seed >>> 0}`,
    wind: [baseDir, rng.nextInt(6, 13)],
    windShift: { at: 1500, wind: [shiftDir, rng.nextInt(12, 18)] },
    out,
    incoming,
    departures,
    arrivals,
    scheduledDepartures,
    scheduledArrivals,
    emergencyArrivals: [
      { index: 9, kind: 'medical', personsOnBoard: rng.nextInt(165, 290) },
      { index: 18, kind: 'fuel', fuelMinutes: 9, personsOnBoard: rng.nextInt(180, 310) },
    ],
    reassign: true,
    rain: rng.nextBool(0.3),
    brief:
      '時間とともに交通密度が上がっていくサバイバル勤務。復行が3回に達するか事故が起きると終了します（一時停止から途中精算も可能）。20便達成で星3・実績解除！',
  };
}

export function makeCustomDay(cfg: CustomFlightConfig): Day {
  const seed = cfg.seed >>> 0;
  const rng = createSeededRandom(seed);
  const depCount = Math.max(1, Math.min(12, Math.round(cfg.departures)));
  const arrCount = Math.max(1, Math.min(14, Math.round(cfg.arrivals)));
  const gapRange: [number, number] =
    cfg.spacing === 'relaxed' ? [235, 280] : cfg.spacing === 'rush' ? [135, 165] : [175, 215];

  const out: number[] = [];
  let depT = 0;
  for (let i = 0; i < depCount; i++) {
    out.push(depT);
    depT += rng.nextInt(Math.max(180, gapRange[0]), Math.max(220, gapRange[1] + 30));
  }

  const incoming: number[] = [];
  let arrT = 300;
  for (let i = 0; i < arrCount; i++) {
    incoming.push(arrT);
    arrT += rng.nextInt(gapRange[0], gapRange[1]);
  }

  const depPool: Aircraft[] = cfg.heavyMix
    ? ['E170', 'A320', 'B738', 'B788', 'B77W']
    : ['E170', 'A320', 'B738'];
  const arrPool: Aircraft[] = cfg.heavyMix
    ? ['DH8D', 'E170', 'A320', 'B738', 'B788', 'B77W']
    : ['DH8D', 'E170', 'A320', 'B738'];

  const departures = Array.from({ length: depCount }, () => rng.pick(depPool)!);
  const arrivals = Array.from({ length: arrCount }, () => rng.pick(arrPool)!);

  const baseDir = kix ? 60 : fuk ? 340 : 320;
  const limit =
    Math.ceil(Math.max((out.at(-1) ?? 0) + 600, (incoming.at(-1) ?? 300) + 420, 1800) / 60) * 60;
  const emIndex = Math.min(arrCount - 1, Math.max(0, Math.floor(arrCount / 2)));

  const key = [
    depCount,
    arrCount,
    cfg.spacing,
    cfg.hour,
    Number(cfg.rain),
    Number(cfg.windShift),
    Number(cfg.birdStrike),
    cfg.emergency,
    Number(cfg.heavyMix),
    seed,
  ].join('-');

  return {
    title: 'カスタム運航シフト',
    hour: Math.max(5, Math.min(22, cfg.hour)),
    limit,
    difficulty:
      cfg.spacing === 'rush' || cfg.emergency !== 'none' ? 4 : cfg.spacing === 'normal' ? 3 : 2,
    randomSeed: seed,
    customKey: key,
    wind: [baseDir, cfg.rain ? 13 : 8],
    ...(cfg.windShift
      ? {
          windShift: {
            at: Math.round(limit * 0.36),
            wind: [(baseDir + 180) % 360, 14] as [number, number],
          },
        }
      : {}),
    ...(cfg.birdStrike
      ? {
          birdStrike: [Math.round(limit * 0.42), Math.round(limit * 0.42) + 100] as [
            number,
            number,
          ],
        }
      : {}),
    ...(cfg.emergency !== 'none'
      ? {
          emergencyArrivals: [
            cfg.emergency === 'fuel'
              ? { index: emIndex, kind: 'fuel' as const, fuelMinutes: 8, personsOnBoard: 214 }
              : { index: emIndex, kind: 'medical' as const, personsOnBoard: 246 },
          ],
        }
      : {}),
    out,
    incoming,
    departures,
    arrivals,
    reassign: true,
    rain: cfg.rain,
    brief: `出発${depCount}便・到着${arrCount}便（間隔: ${cfg.spacing === 'rush' ? '過密' : cfg.spacing === 'relaxed' ? 'ゆとり' : '標準'}${cfg.rain ? '・雨天' : ''}${cfg.windShift ? '・風向急変あり' : ''}${cfg.birdStrike ? '・緊急点検あり' : ''}）。URLで同じ条件を共有できます。`,
  };
}

export function customConfigToSearch(cfg: CustomFlightConfig): URLSearchParams {
  const q = new URLSearchParams();
  q.set('mode', 'custom');
  q.set('dep', String(cfg.departures));
  q.set('arr', String(cfg.arrivals));
  q.set('sp', cfg.spacing);
  q.set('hr', String(cfg.hour));
  if (cfg.rain) q.set('rain', '1');
  if (cfg.windShift) q.set('ws', '1');
  if (cfg.birdStrike) q.set('bs', '1');
  if (cfg.emergency !== 'none') q.set('em', cfg.emergency);
  if (!cfg.heavyMix) q.set('heavy', '0');
  q.set('seed', String(cfg.seed >>> 0));
  return q;
}

export function parseCustomConfigFromSearch(search: URLSearchParams): CustomFlightConfig {
  const int = (key: string, fallback: number, min: number, max: number): number => {
    const raw = Number.parseInt(search.get(key) ?? '', 10);
    return Number.isFinite(raw) ? Math.max(min, Math.min(max, raw)) : fallback;
  };
  const sp = search.get('sp');
  const em = search.get('em');
  const seedRaw = Number.parseInt(search.get('seed') ?? '', 10);
  return {
    departures: int('dep', DEFAULT_CUSTOM_CONFIG.departures, 1, 12),
    arrivals: int('arr', DEFAULT_CUSTOM_CONFIG.arrivals, 1, 14),
    spacing: sp === 'relaxed' || sp === 'rush' ? sp : 'normal',
    hour: int('hr', DEFAULT_CUSTOM_CONFIG.hour, 5, 22),
    rain: search.get('rain') === '1',
    windShift: search.get('ws') === '1',
    birdStrike: search.get('bs') === '1',
    emergency: em === 'fuel' || em === 'medical' ? em : 'none',
    heavyMix: search.get('heavy') !== '0',
    seed: Number.isFinite(seedRaw) && seedRaw >= 0 ? seedRaw >>> 0 : createScenarioSeed(),
  };
}

export function renderCustomBuilderHtml(cfg: CustomFlightConfig): string {
  return `<h2>カスタム運航ビルダー</h2>
  <p>便数・間隔・気象変化・緊急イベントを自由に組み合わせて管制シフトを作成します。</p>
  <div class="builder-grid">
    <label class="pref">出発便数<input type="number" id="cb-dep" min="1" max="12" value="${cfg.departures}"></label>
    <label class="pref">到着便数<input type="number" id="cb-arr" min="1" max="14" value="${cfg.arrivals}"></label>
    <label class="pref">交通密度<select id="cb-spacing">
      <option value="relaxed" ${cfg.spacing === 'relaxed' ? 'selected' : ''}>ゆとり（約4分間隔）</option>
      <option value="normal" ${cfg.spacing === 'normal' ? 'selected' : ''}>標準（約3分間隔）</option>
      <option value="rush" ${cfg.spacing === 'rush' ? 'selected' : ''}>過密ラッシュ（約2分半）</option>
    </select></label>
    <label class="pref">開始時刻<select id="cb-hour">
      ${[7, 10, 14, 16, 17, 18, 20]
        .map(
          (h) =>
            `<option value="${h}" ${cfg.hour === h ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`,
        )
        .join('')}
    </select></label>
    <label class="pref">緊急イベント<select id="cb-em">
      <option value="none" ${cfg.emergency === 'none' ? 'selected' : ''}>なし</option>
      <option value="medical" ${cfg.emergency === 'medical' ? 'selected' : ''}>急病人優先着陸 (PAN-PAN)</option>
      <option value="fuel" ${cfg.emergency === 'fuel' ? 'selected' : ''}>燃料非常事態 (MAYDAY)</option>
    </select></label>
    <label class="pref">大型機（787 / 777）を含む<input type="checkbox" id="cb-heavy" ${cfg.heavyMix ? 'checked' : ''}></label>
    <label class="pref">雨天・視程変化<input type="checkbox" id="cb-rain" ${cfg.rain ? 'checked' : ''}></label>
    <label class="pref">途中の風向急変（追い風変化）<input type="checkbox" id="cb-ws" ${cfg.windShift ? 'checked' : ''}></label>
    <label class="pref">バードストライク緊急滑走路点検<input type="checkbox" id="cb-bs" ${cfg.birdStrike ? 'checked' : ''}></label>
    <label class="pref">シード値<input type="number" id="cb-seed" min="1" max="4294967295" value="${cfg.seed}"></label>
  </div>
  <div class="builder-actions">
    <button class="primary" id="cb-launch" type="button">この条件で管制を開始</button>
    <button id="cb-random-seed" type="button" class="mode-btn">🎲 シード変更</button>
  </div>`;
}
