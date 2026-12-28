import { kix } from '../content/airports/kansai';
import { createSeededRandom } from '../core/rng/seeded-random';
import type { Aircraft } from '../content/aircraft/catalog';
import type { Day } from '../content/airports/rjoo';

const departures: Aircraft[] = ['E170', 'B738', 'B788'];
const arrivals: Aircraft[] = ['E170', 'B738', 'B788', 'DH8D'];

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
  const emergency = random.nextBool()
    ? {
        index: random.nextInt(2, 3),
        fuelMinutes: random.nextInt(8, 10),
        personsOnBoard: random.nextInt(92, 226),
      }
    : undefined;
  const brief = emergency
    ? `便と時刻、気象条件を毎回生成。開始から約${Math.round((incoming[emergency.index]! - 300) / 60)}分後、ANA${202 + emergency.index * 14}が燃料残り${emergency.fuelMinutes}分で緊急進入する。先行便との間隔を確保し、着陸を優先しよう。`
    : '便と時刻、気象条件を毎回生成。今回は燃料非常事態の通報なし。先行便との間隔を確保し、効率よく管制しよう。';

  return {
    title: 'ランダム運航',
    hour,
    limit: 1800,
    difficulty: random.nextInt(3, 4),
    randomSeed: seed >>> 0,
    wind: [kix ? random.nextInt(40, 80) : random.nextInt(290, 350), random.nextInt(4, 17)],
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
