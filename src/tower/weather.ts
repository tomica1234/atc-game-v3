import { smooth } from './flightpath';

// A passing shower over the field. The same clock drives the visibility report,
// the view from the tower, tire spray and the wet surface in live play and replay.
export function rainfall(seconds: number): number {
  return (
    0.29 +
    0.46 * smooth(seconds / 300) +
    0.25 * smooth((seconds - 500) / 200) -
    0.57 * smooth((seconds - 820) / 290) -
    0.32 * smooth((seconds - 1380) / 370)
  );
}

export function visibility(seconds: number): number {
  return 9000 - 5000 * rainfall(seconds);
}

export function rainReport(seconds: number): string {
  const range = Math.round(visibility(seconds) / 500) * 0.5;
  return (rainfall(seconds) > 0.5 ? '雨' : '小雨') + '　視程 ' + range + ' km';
}
