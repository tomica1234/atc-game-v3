export const contactAt = 1.45;
export const fireDelay = 0.32;

const explosion = new URL('../../collision-preview/explosion.mp3', import.meta.url);

export async function fetchExplosion(): Promise<ArrayBuffer> {
  const response = await fetch(explosion);
  if (!response.ok) throw new Error(`Explosion sound HTTP ${response.status}`);
  return response.arrayBuffer();
}

/** The recorded explosion is played separately, after this metal strike and tearing sound. */
export function contactSound(ac: AudioContext, ground: boolean): AudioBuffer {
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.85), ac.sampleRate);
  const output = buffer.getChannelData(0);
  const pitch = ground ? 0.67 : 1;
  const thudLevel = ground ? 0.38 : 0.14;
  let seed = 2407;
  let peak = 0;
  for (let i = 0; i < output.length; i++) {
    const t = i / ac.sampleRate;
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const noise = seed / 2 ** 31 - 1;
    const strike = Math.min(1, t * 450) * Math.exp(-36 * t);
    const metal =
      Math.sin(2 * Math.PI * 713 * pitch * t) + 0.58 * Math.sin(2 * Math.PI * 1187 * pitch * t);
    const grind = Math.min(1, t * 80) * Math.exp(-9 * t) * (0.55 + 0.45 * Math.sin(260 * t) ** 2);
    const thud = Math.exp(-21 * t) * Math.sin(2 * Math.PI * 77 * t);
    const sample = strike * (0.38 * metal + 0.53 * noise) + 0.38 * grind * noise + thudLevel * thud;
    output[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  for (let i = 0; i < output.length; i++) output[i] = output[i]! * (0.83 / peak);
  return buffer;
}
