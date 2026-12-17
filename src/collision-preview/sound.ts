export const contactAt = 1.45;
export const fireDelay = 0.16;

/** Synthesize a metal strike, tearing rattle, and a later burst in a single sound. */
export function contactSound(ac: AudioContext): AudioBuffer {
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * 1.65), ac.sampleRate);
  const output = buffer.getChannelData(0);
  let seed = 2407;
  let bass = 0;
  let peak = 0;
  for (let i = 0; i < output.length; i++) {
    const t = i / ac.sampleRate;
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const noise = seed / 2 ** 31 - 1;
    bass += 0.014 * (noise - bass);
    const strike = Math.min(1, t * 450) * Math.exp(-36 * t);
    const metal = Math.sin(2 * Math.PI * 713 * t) + 0.58 * Math.sin(2 * Math.PI * 1187 * t);
    const grind = Math.min(1, t * 80) * Math.exp(-9 * t) * (0.55 + 0.45 * Math.sin(260 * t) ** 2);
    const sinceFire = Math.max(0, t - fireDelay);
    const fire = Math.min(1, sinceFire * 70) * Math.exp(-4.7 * sinceFire);
    const thud = Math.sin(2 * Math.PI * (70 * sinceFire - 10 * sinceFire ** 2));
    const sample =
      strike * (0.38 * metal + 0.53 * noise) +
      0.38 * grind * noise +
      fire * (2.2 * bass + 0.24 * thud);
    output[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  for (let i = 0; i < output.length; i++) output[i] = output[i]! * (0.83 / peak);
  return buffer;
}
