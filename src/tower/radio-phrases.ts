import { parallel, runway, type Order, type Phase, type Plane, type Tower } from './operations';

/** A readback is a pilot response, not a second controller instruction. */
export function radioReadback(game: Tower, p: Plane, order: Order): string {
  switch (order) {
    case 'groundHold':
      return 'holding';
    case 'holdShort':
      return 'holding short of runway ' + runway(p.strip);
    case 'continue':
      return 'continuing approach';
    case 'around':
      return 'going around';
    case 'slow':
      return 'reducing speed to one three zero knots';
    case 'push':
      return 'pushback approved, facing southeast';
    case 'reverse':
      return (p.arriving ? 'going around, ' : '') + 'expect runway ' + runway(p.strip);
    default:
      return game.phrase(p, order);
  }
}

export function radioReport(p: Plane, phase: Phase | 'approach' | 'around'): string | undefined {
  const line: Partial<Record<Phase | 'approach' | 'around', string>> = {
    gate: 'request pushback',
    ready: 'ready to taxi',
    taxiQueue: 'holding short of Charlie one',
    taxiC1: 'taxiing to Charlie one',
    hold: 'ready for departure, runway ' + runway(p.strip),
    crossWait: 'holding short of Charlie one',
    returnWait:
      'runway ' +
      runway(p.strip) +
      ' vacated, holding short of runway ' +
      runway(parallel(p.strip)),
    approach: 'eight mile final, runway ' + runway(p.strip),
    exit: 'runway ' + runway(parallel(p.strip)) + ' vacated',
    around: 'going around',
  };
  return line[phase];
}
