import { kix, fuk } from '../content/airports/kansai';
import { createSeededRandom } from '../core/rng/seeded-random';
import type { Aircraft } from '../content/aircraft/catalog';
import type { Day } from '../content/airports/rjoo';

const departures: Aircraft[] = ['E170', 'A320', 'B738', 'B788', 'B77W'];
const arrivals: Aircraft[] = ['E170', 'A320', 'B738', 'B788', 'B77W', 'DH8D'];

export function createScenarioSeed(): number {
  const seed = new Uint32Array(1);
  globalThis.crypto.getRandomValues(seed);
  return seed[0]!;
}

export function makeRandomDay(seed: number): Day {
  const random = createSeededRandom(seed);
  const hour = random.nextInt(7, 18);
  const departureCount = random.nextInt(4, 5);
  const out: number[] = [];
  for (let i = 0; i < departureCount; i++) {
    out.push(i === 0 ? random.nextInt(0, 90) : out[i - 1]! + random.nextInt(270, 340));
  }

  const incoming = [
    random.nextInt(300, 380),
    random.nextInt(640, 720),
    random.nextInt(1000, 1080),
    random.nextInt(1410, 1510),
  ];
  const emergencyRoll = random.nextInt(0, 2);
  const emergency =
    emergencyRoll === 1
      ? {
          index: random.nextInt(2, 3),
          kind: 'fuel' as const,
          fuelMinutes: random.nextInt(8, 10),
          personsOnBoard: random.nextInt(92, 226),
        }
      : emergencyRoll === 2
        ? {
            index: random.nextInt(1, 3),
            kind: 'medical' as const,
            personsOnBoard: random.nextInt(118, 248),
          }
        : undefined;
  const brief =
    emergency?.kind === 'fuel'
      ? `便と時刻、気象条件を毎回生成。開始から約${Math.round((incoming[emergency.index]! - 300) / 60)}分後、ANA${202 + emergency.index * 14}が燃料残り${emergency.fuelMinutes}分で緊急進入する。先行便を360°旋回待機させるか滑走路を分けて優先着陸させよう。`
      : emergency?.kind === 'medical'
        ? `便と時刻、気象条件を毎回生成。途中でANA${202 + emergency.index * 14}が急病人発生（PAN-PAN MEDICAL）を通報する。復行させずに優先着陸・スポット誘導しよう。`
        : '便と時刻、気象条件を毎回生成。今回は緊急通報なし。大型機の後方乱気流と進入間隔に注意し、効率よく管制しよう。';

  return {
    title: 'ランダム運航',
    hour,
    limit: 1800,
    difficulty: random.nextInt(3, 4),
    randomSeed: seed >>> 0,
    wind: [
      kix ? random.nextInt(40, 80) : fuk ? random.nextInt(320, 355) : random.nextInt(290, 350),
      random.nextInt(4, 17),
    ],
    out,
    incoming,
    departures: Array.from({ length: departureCount }, () => random.pick(departures)!),
    arrivals: Array.from({ length: incoming.length }, () => random.pick(arrivals)!),
    ...(emergency ? { emergencyArrivals: [emergency] } : {}),
    reassign: random.nextBool(),
    rain: random.nextBool(0.25),
    brief,
  };
}
