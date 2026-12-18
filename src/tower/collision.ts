import { getAircraftDefinition } from '../content/aircraft/catalog';
import { airTrafficAt, type AircraftImpact } from './engine';
import { mix, pose, spans, type Pose } from './itami';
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
export function groundConflict(game: Tower, time: number): AircraftImpact | undefined {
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
        return impactAt('ground', a, b, pa, pb);
    }
  }
  return undefined;
}

/** Sweep the relative motion through an aircraft-sized contact volume. */
export function airConflict(game: Tower, from: number, to: number): AircraftImpact | undefined {
  const airborne = game.planes.filter((p) => airTrafficAt(p, to));
  let earliest = Infinity;
  let impact: AircraftImpact | undefined;
  for (const [i, a] of airborne.entries()) {
    for (let j = i + 1; j < airborne.length; j++) {
      const b = airborne[j]!;
      const start = Math.max(from, a.release, b.release, a.start, b.start);
      const a0 = pose(a, start),
        a1 = pose(a, to);
      const b0 = pose(b, start),
        b1 = pose(b, to);
      // At least one frame of each flight must be off the runway in this interval.
      if (Math.max(a0.alt, a1.alt) <= 1 || Math.max(b0.alt, b1.alt) <= 1) continue;
      const da = getAircraftDefinition(a.type),
        db = getAircraftDefinition(b.type);
      const horizontal = (Math.max(da.span, da.length) + Math.max(db.span, db.length)) * 0.46;
      const vertical = (da.height + db.height) * 0.26;
      const center = (da.height - db.height) * 0.43;
      const x = (a0.x - b0.x) / horizontal;
      const y = (a0.alt - b0.alt + center) / vertical;
      const z = (a0.z - b0.z) / horizontal;
      const dx = (a1.x - b1.x) / horizontal - x;
      const dy = (a1.alt - b1.alt + center) / vertical - y;
      const dz = (a1.z - b1.z) / horizontal - z;
      const speed2 = dx * dx + dy * dy + dz * dz;
      const dot = x * dx + y * dy + z * dz;
      const distance2 = x * x + y * y + z * z;
      let enter = 0;
      let exit = 1;
      if (speed2 > 1e-9) {
        const discriminant = dot * dot - speed2 * (distance2 - 1);
        if (discriminant < 0) continue;
        const root = Math.sqrt(discriminant);
        enter = Math.max(0, (-dot - root) / speed2);
        exit = Math.min(1, (-dot + root) / speed2);
      } else if (distance2 > 1) continue;
      for (const [before, after] of [
        [a0.alt, a1.alt],
        [b0.alt, b1.alt],
      ] as const) {
        if (before <= 1) enter = Math.max(enter, (1 - before) / (after - before));
        else if (after <= 1) exit = Math.min(exit, (1 - before) / (after - before));
      }
      if (enter > exit) continue;
      const when = mix(start, to, enter);
      if (when >= earliest) continue;
      earliest = when;
      impact = impactAt('air', a, b, pose(a, when), pose(b, when));
    }
  }
  return impact;
}

function impactAt(
  kind: AircraftImpact['kind'],
  a: Plane,
  b: Plane,
  pa: Pose,
  pb: Pose,
): AircraftImpact {
  return {
    kind,
    first: a.id,
    second: b.id,
    x: (pa.x + pb.x) / 2,
    y:
      (pa.alt + pb.alt) / 2 +
      (getAircraftDefinition(a.type).height + getAircraftDefinition(b.type).height) * 0.215,
    z: (pa.z + pb.z) / 2,
    types: [a.type, b.type],
    poses: [pa, pb],
  };
}
