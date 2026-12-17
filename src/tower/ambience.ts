import { activeAirport, airportAsset } from '../content/airports';
import { explosionOffset, fetchExplosion, fireDelay, groundContactSound } from './contact-sound';
import type { AircraftImpact } from './engine';
import type { Options } from './interface';
import { clamp, pose, smooth, tower, type Pose } from './itami';
import { timing, type Plane, type Tower } from './operations';

export interface Observer {
  x: number;
  z: number;
  alt: number;
  rightX: number;
  rightZ: number;
}
const controlRoom: Observer = { x: tower[0], z: tower[1], alt: 63.5, rightX: 1, rightZ: 0 };
type Clip = 'ramp' | 'jet' | 'prop' | 'contact';
interface Track {
  source: AudioBufferSourceNode;
  volume: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode;
  distance: number;
}

export function enginePower(p: Plane, a: Pose, t: number): number {
  if (p.phase === 'gate' || (p.phase === 'done' && p.arriving)) return 0;
  if (p.phase === 'push') return smooth((t - p.start - 10) / 29) * 0.26;
  if (p.phase === 'depart') return 0.29 + 0.71 * smooth((t - p.end + timing.roll + 4) / 7);
  if (p.phase === 'done') return 1 - smooth((t - p.end - 13) / 9);
  if (p.phase === 'land') {
    const rollout = t - p.start;
    return 0.38 + 0.38 * smooth(rollout / 3) * (1 - smooth((rollout - 12) / 14));
  }
  if (p.phase === 'inbound' || p.phase === 'final')
    return p.missed >= 0 && t - p.missed < 51 ? 0.92 : 0.53;
  if (p.phase === 'park') return (0.29 + a.speed * 0.009) * smooth((p.end - t) / 10);
  return 0.26 + Math.min(0.19, a.speed * 0.014);
}

// Browser speech stays dry and separate from this stereo bus.
export function ambience(
  game: Tower,
  options: Options,
): {
  activate: () => void;
  render: (
    listener: Observer | undefined,
    paused: boolean,
    speaking: boolean,
    speed: number,
  ) => void;
  impact: (kind: AircraftImpact['kind']) => void;
  close: () => void;
} {
  let context: AudioContext | undefined, bus: GainNode | undefined;
  let ramp: Track | undefined,
    previous = -1,
    lastFrame = -1,
    level = -1;
  const tracks = new Map<Plane, Track>();
  const samples = new Map<Clip, AudioBuffer>();
  let explosion: Promise<AudioBuffer | undefined> | undefined;
  let recordedBlast: AudioBuffer | undefined;
  let scrape: AudioBuffer | undefined;
  function activate(): void {
    if (options.muted || options.effects <= 0 || typeof AudioContext === 'undefined') return;
    if (context) {
      if (context.state === 'suspended') void context.resume().catch(() => {});
      return;
    }
    try {
      const ac = new AudioContext();
      context = ac;
      bus = ac.createGain();
      bus.gain.value = 0;
      bus.connect(ac.destination);
      explosion = fetchExplosion()
        .then((data) => ac.decodeAudioData(data))
        .then((buffer) => {
          if (ac === context) recordedBlast = buffer;
          return buffer;
        })
        .catch(() => undefined);
      for (const name of ['jet', 'ramp', 'prop', 'contact'] as const) {
        void fetch(airportAsset(activeAirport, name + '.wav'))
          .then(async (r) => {
            if (!r.ok) return;
            const buffer = await ac.decodeAudioData(await r.arrayBuffer());
            if (ac === context) samples.set(name, buffer);
          })
          .catch(() => {});
      }
    } catch {
      context = undefined;
    }
  }
  function start(clip: Clip, offset = 0): Track | undefined {
    const ac = context,
      sample = samples.get(clip);
    if (!sample || !ac || !bus) return;
    const source = ac.createBufferSource(),
      filter = ac.createBiquadFilter();
    const pan = ac.createStereoPanner(),
      volume = ac.createGain();
    source.buffer = sample;
    source.loop = clip !== 'contact';
    filter.type = 'lowpass';
    filter.Q.value = -2;
    filter.frequency.value = 6800;
    volume.gain.value = 0;
    source.connect(filter).connect(pan).connect(volume).connect(bus);
    source.start(0, offset % sample.duration);
    return { source, filter, pan, volume, distance: 0 };
  }
  function render(
    listener: Observer | undefined,
    paused: boolean,
    speaking: boolean,
    speed: number,
  ): void {
    const ac = context;
    if (!ac || !bus || ac.state !== 'running') return;
    const now = ac.currentTime;
    const audible = !paused && !options.muted && options.effects > 0;
    const target = audible ? options.effects * (speaking ? 0.23 : 1) * (speed > 2 ? 0.42 : 1) : 0;
    if (target !== level) {
      bus.gain.setTargetAtTime(target, now, target < level ? 0.043 : 0.235);
      level = target;
    }
    if (!audible) {
      previous = -1;
      return;
    }
    if (now - lastFrame < 0.033) return;
    lastFrame = now;
    const eye = listener ?? controlRoom;
    const t = game.time,
      dt = t - previous;
    const continuous = previous >= 0 && dt > 0 && dt < 1.5;
    previous = t;
    ramp ??= start('ramp');
    ramp?.volume.gain.setTargetAtTime(
      listener?.alt && listener.alt > 150 ? 0.025 : listener ? 0.098 : 0.026,
      now,
      0.38,
    );
    for (const p of game.planes) {
      const a = pose(p, t);
      const power = p.release > t ? 0 : enginePower(p, a, t);
      const dx = a.x - eye.x,
        dz = a.z - eye.z;
      const distance = Math.hypot(dx, dz, a.alt - eye.alt);
      let channel = tracks.get(p);
      if (!power || distance > 2900) {
        if (channel) {
          channel.volume.gain.setTargetAtTime(0, now, 0.086);
          channel.source.stop(now + 0.49);
          tracks.delete(p);
        }
        continue;
      }
      const prop = p.type === 'DH8D';
      if (!channel) {
        channel = start(prop ? 'prop' : 'jet', p.index * 1.33 + (p.arriving ? 0.57 : 0));
        if (!channel) continue;
        tracks.set(p, channel);
        channel.distance = distance;
      }
      const away = continuous ? Math.max(-92, Math.min(92, (distance - channel.distance) / dt)) : 0;
      channel.distance = distance;
      const pan = listener
        ? Math.max(-0.9, Math.min(0.9, (dx * eye.rightX + dz * eye.rightZ) / Math.max(distance, 1)))
        : 0;
      const gain =
        ((listener ? 1 : 0.36) * power * (p.heavy ? 1 : 0.83)) / (1 + (distance / 133) ** 1.42);
      const pitch = (prop ? 0.86 : p.heavy ? 0.61 : 0.74) + power * (prop ? 0.24 : 0.44);
      channel.source.playbackRate.setTargetAtTime((pitch * 343) / (343 + away), now, 0.18);
      channel.pan.pan.setTargetAtTime(pan, now, 0.063);
      channel.filter.frequency.setTargetAtTime(
        (1600 + 6760 * clamp(power)) / (1 + distance / 680),
        now,
        0.14,
      );
      channel.volume.gain.setTargetAtTime(gain, now, 0.099);
      if (continuous && p.phase === 'land' && t >= p.start && t - dt < p.start) {
        const thump = start('contact');
        if (thump) {
          thump.pan.pan.value = pan;
          thump.volume.gain.value = gain * 1.43;
        }
      }
    }
  }
  function impact(kind: AircraftImpact['kind']): void {
    const ac = context;
    if (!ac || ac.state !== 'running' || options.muted || options.effects <= 0) return;
    const accident = game.impact;
    const when = ac.currentTime + (kind === 'air' ? fireDelay : 0);
    function play(sample: AudioBuffer | undefined, volume: number, offset: number): void {
      if (
        !ac ||
        !sample ||
        ac !== context ||
        accident !== game.impact ||
        options.muted ||
        options.effects <= 0
      )
        return;
      if (ac.currentTime > when + 1.5) return;
      const gain = ac.createGain();
      gain.gain.value = options.effects * volume;
      const source = ac.createBufferSource();
      source.buffer = sample;
      source.connect(gain).connect(ac.destination);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.start(when, offset);
    }
    if (kind === 'ground') {
      scrape ??= groundContactSound(ac);
      play(scrape, 0.72, 0);
    } else if (recordedBlast) {
      play(recordedBlast, 0.9, explosionOffset);
    } else {
      void explosion?.then((sample) => play(sample, 0.9, explosionOffset));
    }
  }
  function close(): void {
    if (context) void context.close().catch(() => {});
    context = bus = ramp = undefined;
    explosion = recordedBlast = scrape = undefined;
    previous = lastFrame = level = -1;
    tracks.clear();
    samples.clear();
  }
  return { activate, render, impact, close };
}
