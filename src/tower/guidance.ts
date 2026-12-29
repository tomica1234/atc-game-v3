import { kix, fuk, designator } from '../content/airports/kansai';
import {
  duration,
  circuitDuration,
  orders,
  miles,
  returning,
  orbiting,
  orbitSeconds,
  onFinal,
  labels,
  groundTime,
  stopping,
  timing,
  parallel,
  reciprocal,
  physicalStrip,
  kixEntryCode,
  fukEntryCode,
  runway,
  type Tower,
  type Plane,
  type Order,
} from './operations';

export function actionName(p: Plane, o: Order): string {
  if (o === 'far' && fuk && p.arriving) return '外周誘導路で迂回';
  if (o === 'cross' && !p.arriving) return 'C1 通過許可';
  if (o === 'cross' && fuk)
    return designator(parallel(p.strip)) + ' 横断許可（' + (p.strip === '32L' ? 'C2' : 'C8') + '）';
  if (o === 'cross') return runway(parallel(p.strip)) + ' 横断許可';
  if (o === 'clearance') return 'デリバリー承認 (+15pt)';
  if (o === 'handoff') return 'デパーチャーへ移管 (+25pt)';
  if (o === 'spotChange') return '空きスポットへ変更';
  if (o === 'expedite')
    return p.phase === 'land'
      ? '早期離脱を督促'
      : p.phase === 'lineup'
        ? '迅速進入を督促'
        : '迅速横断を督促';
  if ((kix || fuk) && o === 'taxi')
    return '地上走行許可（' + (fuk ? fukEntryCode(p, 'C1') : kixEntryCode(p, 'C1')) + '）';
  if ((kix || fuk) && o === 'taxiW2')
    return (fuk ? fukEntryCode(p, 'W2') : kixEntryCode(p, 'W2')) + ' 短縮進入で誘導';
  if (o === 'taxi' && (p.type === 'B738' || p.type === 'A320')) return 'W2 経由で誘導';
  if (o === 'change') return designator(parallel(p.strip)) + ' に変更';
  if (o === 'reverse') return designator(reciprocal(p.strip)) + ' 方向に変更';
  return orders[o];
}
export function urgent(p: Plane, game: Tower): boolean {
  if (p.phase === 'done') return false;
  if (p.emergency) return true;
  return (
    ((p.phase === 'inbound' && !returning(p, game.time)) ||
      (!p.arriving && !p.delay && !['depart', 'climb'].includes(p.phase))) &&
    p.eta - game.time <= 60
  );
}
export function waiting(p: Plane, game: Tower): boolean {
  if (p.phase === 'inbound') return onFinal(p, game.time);
  if (['final', 'land', 'crossIn', 'crossOut', 'lineup'].includes(p.phase)) return false;
  return game.options(p).length > 0;
}
function actionable(p: Plane, game: Tower): boolean {
  return game
    .options(p)
    .some(
      (o) =>
        ![
          'around',
          'slow',
          'resumeSpeed',
          'change',
          'continue',
          'orbit',
          'expedite',
          'spotChange',
          'turnLeft',
          'turnRight',
          'clearance',
        ].includes(o) && !game.reason(p, o),
    );
}
export function nextRequest(game: Tower, selected: Plane | undefined): Plane | undefined {
  return game.visible
    .filter((p) => p !== selected && waiting(p, game) && actionable(p, game))
    .sort((a, b) => a.eta - b.eta)[0];
}
export function priority(game: Tower): Plane | undefined {
  const score = (p: Plane): number =>
    (urgent(p, game) ? 100 : 0) + (waiting(p, game) ? 20 : 0) + (actionable(p, game) ? 10 : 0);
  return game.visible.sort((a, b) => score(b) - score(a) || a.eta - b.eta)[0];
}
export function status(p: Plane, game: Tower): string {
  if (p.phase === 'done') return p.arriving ? '駐機完了' : '上昇中';
  if (returning(p, game.time)) return '復行中';
  if (orbiting(p, game.time)) return '360°旋回待機中';
  if (p.phase === 'inbound' && p.emergency?.type === 'medical')
    return onFinal(p, game.time) ? '急病人・着陸許可待ち' : 'PAN-PAN 急病人';
  if (p.phase === 'inbound' && p.emergency)
    return onFinal(p, game.time) ? '緊急着陸許可待ち' : 'MAYDAY FUEL・進入中';
  if (p.phase === 'inbound')
    return onFinal(p, game.time) ? '着陸許可待ち' : p.continued ? '進入継続中' : '進入中';
  if (stopping(p, game.time)) return 'ブレーキ中';
  if (p.phase === 'returnWait') return designator(parallel(p.strip)) + ' 横断待ち';
  if (p.phase === 'crossIn') return designator(parallel(p.strip)) + ' 横断中';
  if (p.phase === 'depart' && p.end - game.time > timing.roll) return '滑走路へ進入中';
  return labels[p.phase];
}
export function countdown(p: Plane, game: Tower): string {
  if (returning(p, game.time))
    return '再進入 ' + duration(p.missed + circuitDuration(p) - game.time);
  if (orbiting(p, game.time))
    return '旋回残り ' + duration((p.orbitStart ?? 0) + orbitSeconds - game.time);
  if (p.emergency?.type === 'fuel' && p.emergency.fuelDeadline !== undefined && p.phase !== 'done')
    return (
      '燃料 ' +
      duration(p.emergency.fuelDeadline - game.time) +
      (p.phase === 'inbound' || p.phase === 'final'
        ? ' · 接地まで ' + duration(p.eta - game.time)
        : '')
    );
  if (p.emergency?.type === 'medical' && p.phase !== 'done')
    return (
      '救急優先 · ' +
      (['inbound', 'final'].includes(p.phase)
        ? miles(p, game.time).toFixed(1) + ' NM'
        : duration(groundTime(p, game.time)))
    );
  if (['inbound', 'final'].includes(p.phase)) return miles(p, game.time).toFixed(1) + ' NM';
  if (p.phase === 'groundHold') return stopping(p, game.time) ? '減速中' : '待機中';
  if (p.end > game.time) return duration(p.end - game.time);
  if (p.arriving) return '待機 ' + duration(groundTime(p, game.time));
  return p.delay ? '遅延' : duration(p.eta - game.time);
}
export function remaining(p: Plane, game: Tower): string {
  if (p.phase === 'done') return '管制完了　+' + p.award + ' pt';
  if (p.phase === 'inbound' || p.phase === 'final')
    return '接地まで ' + duration(p.eta - game.time);
  if (p.phase === 'groundHold')
    return stopping(p, game.time) ? '停止に向けて減速中' : 'その場で待機中';
  if (p.phase === 'climb') return '移管まで ' + duration(p.end - game.time);
  if (!p.arriving && p.phase !== 'depart')
    return p.delay
      ? '出発遅延　+' + duration(game.time - p.eta)
      : '定刻まで ' + duration(p.eta - game.time);
  if (p.phase === 'returnWait' || p.phase === 'exit')
    return '地上待ち ' + duration(groundTime(p, game.time));
  return '残り ' + duration(p.end - game.time);
}
export function hint(p: Plane, g: Tower): string {
  const next = g.options(p)[0];
  const a = g.next(p.strip);
  const air = a ? '　' + a.id + ' の接地まで ' + duration(a.eta - g.time) : '';
  const wait = g.options(p).some((o) => !g.reason(p, o));
  if (returning(p, g.time))
    return (
      '再進入まで ' + duration(p.missed + circuitDuration(p) - g.time) + '。他の便を進めましょう。'
    );
  if (orbiting(p, g.time))
    return (
      '右360°旋回待機中（残り ' +
      duration((p.orbitStart ?? 0) + orbitSeconds - g.time) +
      '）。旋回完了後に進入コースへ復帰します。'
    );
  if (p.phase === 'inbound') {
    const r = g.reason(p, 'clear');
    if (!onFinal(p, g.time))
      return (
        '8 NMの進入報告まで ' +
        duration(p.eta - g.time - 200 / p.speed) +
        '。報告を受けたら着陸許可を出せます。'
      );
    if (urgent(p, g))
      return (
        '着陸許可の期限まで ' +
        duration(p.eta - g.time - 15) +
        '。' +
        (r ? r + '。' : '許可がないと復行します。')
      );
    if (r) return r + '。進入を継続させ、滑走路の空きを確保しましょう。';
    return p.continued
      ? '進入を継続中です。着陸には別途、許可が必要です。'
      : '着陸許可を出せます。許可後は直前の離陸や横断が制限されます。';
  }
  if (p.phase === 'groundHold')
    return stopping(p, g.time)
      ? '機体はブレーキをかけて停止します。'
      : '停止しました。進路を確認してから走行を再開できます。';
  if (next && !wait) return g.reason(p, next) + '。先行便の状況を確認しましょう。';
  switch (p.phase) {
    case 'gate':
      return p.clearedDelivery
        ? 'デリバリー承認済み。スポット ' + p.spot + ' からプッシュバックを許可しましょう。'
        : 'デリバリー承認（SID・SQUAWK付与で＋15pt）またはスポット ' +
            p.spot +
            ' からプッシュバックを許可しましょう。';
    case 'climb':
      return '離陸上昇中。デパーチャー（出域管制）へ移管すると＋25pt。平行滑走路や復行機と近いときは左右旋回クライムで進路を分離できます。';
    case 'ready':
      if (kix || fuk) {
        const entryFn = fuk ? fukEntryCode : kixEntryCode;
        return (
          (p.heavy
            ? '大型機は ' + entryFn(p, 'C1') + ' の滑走路端まで地上走行します。'
            : entryFn(p, 'W2') + ' 短縮進入や平行滑走路への変更も選べます。') +
          ' 先行機と重なるときは待機位置を分けられます。'
        );
      }
      return (
        (p.heavy
          ? '787は滑走路端のW1を使います。'
          : p.type === 'B738' || p.type === 'A320'
            ? 'W2ならW1より44秒早く到着します。'
            : '小型機は手前の32Rから離陸します。') + ' 誘導路では必要に応じて待機を指示できます。'
      );
    case 'hold':
    case 'lined':
      return (
        (next && g.risk(p, next)) ||
        (p.phase === 'lined'
          ? '滑走路を使用中です。離陸許可を忘れずに。'
          : '離陸許可でそのまま滑走を開始します。') + air
      );
    case 'returnWait':
      return fuk
        ? designator(parallel(p.strip)) +
            ' の空きを見て中央誘導路で横断させるか、混雑・点検中は外周誘導路で迂回させてスポット ' +
            p.spot +
            ' へ案内します。'
        : '32Rを横断してから、スポット ' + p.spot + ' へ案内します。';
    case 'crossWait':
      return 'C1から32Rの端を回り、B誘導路で' + p.entry + 'に向かいます。';
    case 'exit':
      return fuk
        ? (p.spot >= 50 ? '西側B誘導路経由で国際線スポット ' : '東側A誘導路経由で国内線スポット ') +
            p.spot +
            ' へ案内すると完了です。'
        : kix
          ? (physicalStrip(p.strip) === '32L'
              ? '連絡誘導路J4経由でスポット '
              : '平行誘導路L・R経由でスポット ') +
            p.spot +
            ' へ案内すると完了です。'
          : '誘導路Aからスポット ' + p.spot + ' へ案内すると、この便は完了です。';
    case 'final':
      return '着陸許可済み。緊急時のみ復行を指示してください。';
    case 'push':
      return '機体が誘導路を向いたら、地上走行を指示できます。';
    case 'taxi':
    case 'taxiQueue':
    case 'taxiC1':
      if (kix || fuk)
        return p.arriving
          ? '滑走路を離れたらスポットへ誘導してください。'
          : '滑走路手前で停止します。';
      return physicalStrip(p.strip) === '32L'
        ? 'C1で停止します。' +
            runway(parallel(p.strip)) +
            'の到着機を確認してから通過を許可しましょう。'
        : 'C1で停止します。点検予定と' + runway(p.strip) + 'の空きを確認しましょう。';
    case 'land':
      if (kix || fuk)
        return p.arriving
          ? '滑走路を離れたらスポットへ誘導してください。'
          : '滑走路手前で停止します。';
      return physicalStrip(p.strip) === '32L'
        ? 'W9から離脱後、C4で' + runway(parallel(p.strip)) + 'の横断許可を待ちます。'
        : 'C6から離脱後、スポット ' + p.spot + ' までの地上走行を指示します。';
    case 'bravo':
    case 'crossOut':
      return (
        p.entry +
        'で停止します。離陸許可は' +
        runway(p.strip) +
        'への進入機との間隔を確かめてから。'
      );
    case 'crossIn':
      return '32Rを渡り切ったら、誘導路Aからスポット ' + p.spot + ' へ案内します。';
    case 'lineup':
      return '滑走路上で機首がそろったら、離陸許可を出します。';
    case 'depart':
      return '離陸後に滑走路が空きます。続く便の運航予定を確認しましょう。';
    case 'done':
      return '滑走路が空きました。運航便から次の機体を選べます。';
    case 'park':
      return kix || fuk
        ? 'スポット ' + p.spot + ' に到着すると、後続機のエプロン進入がスムーズになります。'
        : 'スポット ' + p.spot + ' に停止すると、次の便が誘導路Aを使えます。';
    default:
      return '';
  }
}
