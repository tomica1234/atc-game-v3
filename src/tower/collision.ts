import { pose, spans } from './itami';
import { physicalStrip, timing, type Order, type Plane, type Tower } from './operations';

function commandedPose(plane: Plane, order: Order, time: number): Plane {
  const copy = { ...plane };
  copy.start = time;
  switch (order) {
    case 'lineup':
      copy.phase = 'lineup';
      copy.end = time + timing.lineup;
      break;
    case 'depart':
      copy.phase = 'depart';
      copy.end = time + (plane.phase === 'lined' ? timing.roll : timing.depart);
      break;
    case 'cross':
      copy.phase = plane.arriving ? 'crossIn' : 'crossOut';
      copy.end = time + timing.cross;
      break;
    case 'clear':
      copy.phase = 'final';
      copy.end = plane.eta;
      break;
  }
  return copy;
}

/** Check positions along the actual animated paths while either aircraft uses a runway. */
export function runwayConflict(game: Tower, plane: Plane, order: Order): Plane | undefined {
  if (!['lineup', 'depart', 'cross', 'clear'].includes(order)) return;
  const duration =
    order === 'clear'
      ? Math.min(plane.eta - game.time, 210)
      : order === 'lineup'
        ? timing.lineup
        : order === 'cross'
          ? timing.cross
          : timing.depart;
  const maneuver = commandedPose(plane, order, game.time);
  const step = duration > 80 ? 2 : 0.5;
  for (let dt = 0; dt <= duration; dt += step) {
    const t = game.time + dt;
    const a = pose(maneuver, t);
    if (a.alt > 18) continue;
    const strip = order === 'cross' ? game.near : plane.strip;
    for (const other of game.planes) {
      if (other === plane || other.phase === 'done' || other.release > t) continue;
      const usesSameRunway =
        physicalStrip(other.strip) === physicalStrip(strip) &&
        ['land', 'depart', 'lined', 'lineup', 'final'].includes(other.phase);
      const crossesNear =
        physicalStrip(strip) === physicalStrip(game.near) &&
        ['crossIn', 'crossOut'].includes(other.phase);
      if (!usesSameRunway && !crossesNear) continue;
      if (
        t > other.end &&
        ['land', 'depart', 'lineup', 'crossIn', 'crossOut'].includes(other.phase)
      )
        continue;
      const b = pose(other, t);
      if (b.alt > 18) continue;
      const horizontal = Math.hypot(a.x - b.x, a.z - b.z);
      const vertical = Math.abs(a.alt - b.alt);
      if (horizontal < (spans[plane.type] + spans[other.type]) * 0.5 + 12 && vertical < 12)
        return other;
    }
  }
  return undefined;
}

/** Detect actual contact between aircraft using or holding on a taxi route. */
export function groundConflict(game: Tower, time: number): [Plane, Plane] | undefined {
  const ground = game.planes.filter((p) => {
    const phase = p.phase === 'groundHold' ? p.heldPhase : p.phase;
    return p.release <= time && ['taxi', 'taxiQueue', 'taxiC1', 'park'].includes(phase ?? '');
  });
  for (let i = 0; i < ground.length; i++) {
    const a = ground[i]!;
    const pa = pose(a, time);
    for (let j = i + 1; j < ground.length; j++) {
      const b = ground[j]!;
      const pb = pose(b, time);
      if (
        Math.hypot(pa.x - pb.x, pa.z - pb.z, pa.alt - pb.alt) <
        (spans[a.type] + spans[b.type]) * 0.5
      )
        return [a, b];
    }
  }
  return undefined;
}
