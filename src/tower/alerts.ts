import { designator } from '../content/airports/kansai';
import type { Options } from './interface';
import { pose } from './itami';
import { physicalStrip, returning, timing, type Plane, type Tower } from './operations';

export interface ConflictAlert {
  kind: 'stca' | 'runway';
  ids: readonly [string, string];
  runway: string;
  label: string;
}

const activeRunwayPhases = new Set(['lined', 'lineup', 'land', 'depart', 'crossIn', 'crossOut']);

/**
 * Predict imminent Short-Term Conflict Alerts (STCA) on final approach / airborne paths
 * and Runway Occupancy conflicts before actual collision occurs.
 */
export function detectConflicts(game: Tower): ConflictAlert[] {
  const now = game.time;
  const alerts: ConflictAlert[] = [];
  const seenPairs = new Set<string>();
  const addAlert = (
    kind: ConflictAlert['kind'],
    a: string,
    b: string,
    runway: string,
    label: string,
  ): void => {
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seenPairs.has(pair)) return;
    seenPairs.add(pair);
    alerts.push({ kind, ids: [a, b], runway, label });
  };

  const inbound = game.planes.filter(
    (p) =>
      p.arriving &&
      p.release <= now &&
      (p.phase === 'inbound' || p.phase === 'final') &&
      !returning(p, now),
  );

  // 1. Same-runway arrival separation conflict (< timing.land apart within 8.5 NM window)
  for (let i = 0; i < inbound.length; i++) {
    const a = inbound[i]!;
    for (let j = i + 1; j < inbound.length; j++) {
      const b = inbound[j]!;
      if (physicalStrip(a.strip) !== physicalStrip(b.strip)) continue;
      const soonest = Math.min(a.eta - now, b.eta - now);
      if (soonest > 215) continue;
      const sep = Math.abs(a.eta - b.eta);
      if (sep < timing.land - 2) {
        const rwy = designator(a.strip);
        addAlert(
          'stca',
          a.id,
          b.id,
          rwy,
          `STCA 進入間隔不足 ${a.id} / ${b.id} (RWY ${rwy}・${Math.round(sep)}秒差)`,
        );
      }
    }
  }

  // 2. Airborne 3D proximity lookahead over next 28 seconds
  const airborne = game.planes.filter(
    (p) =>
      p.release <= now &&
      (p.phase === 'inbound' ||
        p.phase === 'final' ||
        p.phase === 'climb' ||
        (p.phase === 'depart' && pose(p, now).alt > 20)),
  );
  for (let i = 0; i < airborne.length; i++) {
    const a = airborne[i]!;
    for (let j = i + 1; j < airborne.length; j++) {
      const b = airborne[j]!;
      const pair = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (seenPairs.has(pair)) continue;
      for (let dt = 0; dt <= 28; dt += 4) {
        const pa = pose(a, now + dt);
        const pb = pose(b, now + dt);
        if (pa.alt < 25 || pb.alt < 25) continue;
        const horiz = Math.hypot(pa.x - pb.x, pa.z - pb.z);
        const vert = Math.abs(pa.alt - pb.alt);
        if (horiz < 820 && vert < 95) {
          const rwy = designator(a.strip);
          addAlert('stca', a.id, b.id, rwy, `STCA 接近警報 ${a.id} / ${b.id}`);
          break;
        }
      }
    }
  }

  // 3. Runway occupancy alert when an arrival is < 38s from touchdown
  for (const arr of inbound) {
    const ttl = arr.eta - now;
    if (ttl <= 0 || ttl > 38) continue;
    const phys = physicalStrip(arr.strip);
    const blocker: Plane | undefined = game.planes.find((other) => {
      if (other === arr || other.release > now || !activeRunwayPhases.has(other.phase)) {
        return false;
      }
      const sameRunway =
        physicalStrip(other.strip) === phys ||
        (phys === physicalStrip(game.near) &&
          (other.phase === 'crossIn' || other.phase === 'crossOut'));
      if (!sameRunway) return false;
      if (other.phase === 'lined') return true;
      return other.end > arr.eta - 4;
    });
    if (blocker) {
      const rwy = designator(arr.strip);
      addAlert(
        'runway',
        arr.id,
        blocker.id,
        rwy,
        `RWY ALERT ${rwy} 占有中 (${blocker.id} / 着陸機 ${arr.id} まで ${Math.ceil(ttl)}秒)`,
      );
    }
  }

  return alerts;
}

export function conflictedCallsigns(alerts: readonly ConflictAlert[]): Set<string> {
  const ids = new Set<string>();
  for (const alert of alerts) {
    ids.add(alert.ids[0]);
    ids.add(alert.ids[1]);
  }
  return ids;
}

export interface AlertChime {
  notify: (alerts: readonly ConflictAlert[]) => void;
  close: () => void;
}

/**
 * Dual-tone avionics caution chime synthesized via OscillatorNode with per-pair cooldown.
 */
export function createAlertChime(options: Options): AlertChime {
  let ctx: AudioContext | null = null;
  const lastPlayed = new Map<string, number>();

  const playTone = (kind: ConflictAlert['kind']): void => {
    if (options.muted || options.effects <= 0) return;
    const Ctor =
      globalThis.AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      ctx ??= new Ctor();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.value = Math.min(0.22, 0.06 + options.effects * 0.2);
      master.connect(ctx.destination);

      const notes = kind === 'runway' ? [988, 740, 988] : [880, 660];
      notes.forEach((freq, index) => {
        if (!ctx) return;
        const start = now + index * 0.115;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(1, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.105);
        osc.connect(gain);
        gain.connect(master);
        osc.start(start);
        osc.stop(start + 0.11);
      });
    } catch {
      // Headless or restricted audio contexts fail silently.
    }
  };

  return {
    notify(alerts: readonly ConflictAlert[]): void {
      if (!alerts.length) return;
      const stamp = performance.now();
      for (const alert of alerts) {
        const key = `${alert.kind}:${alert.ids[0]}:${alert.ids[1]}`;
        const prev = lastPlayed.get(key) ?? -Infinity;
        if (stamp - prev >= 14000) {
          lastPlayed.set(key, stamp);
          playTone(alert.kind);
          break;
        }
      }
    },
    close(): void {
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
